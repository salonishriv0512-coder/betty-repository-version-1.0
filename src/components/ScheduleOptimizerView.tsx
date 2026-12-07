import { useMemo, useState } from 'react';
import {
  BellRing,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Loader2,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react';
import { HourlyProductivityChart } from './Charts';
import {
  buildDeterministicScheduleProposal,
  computeHourlyProductivityCurve,
  detectPeakWindow,
} from '../lib/productivityEngine';
import { optimizeScheduleWithBetty } from '../lib/bettyApi';
import {
  dispatchPhoneAlert,
  exportDayCalendarAlarmsIcs,
  loadPhoneNotifySettings,
  localDateTimeToUnix,
} from '../lib/phoneNotifications';
import type {
  CognitiveLoad,
  InteractionLog,
  ScheduleItem,
  ScheduleOptimizationProposal,
  ScheduleStatus,
  UserProfile,
} from '../types/betty';

interface ScheduleOptimizerViewProps {
  profile: UserProfile | null;
  interactions: InteractionLog[];
  scheduleItems: ScheduleItem[];
  targetDate: string;
  onChangeDate: (date: string) => void;
  onAddTask: (input: {
    title: string;
    scheduledDate: string;
    startTime: string;
    durationMin: number;
    cognitiveLoad: CognitiveLoad;
    personInvolved: string;
  }) => Promise<void>;
  onUpdateStatus: (id: string, status: ScheduleStatus) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onApplyOptimization: (
    blocks: Array<{ id: string; startTime: string; durationMin: number; rationale: string }>,
    recoveryBlock?: {
      include: boolean;
      title: string;
      startTime: string;
      durationMin: number;
      rationale: string;
    },
    targetDate?: string
  ) => Promise<void>;
  onPrimeAudio?: () => void;
  onSpeak: (text: string) => void;
}

export function ScheduleOptimizerView({
  profile,
  interactions,
  scheduleItems,
  targetDate,
  onChangeDate,
  onAddTask,
  onUpdateStatus,
  onDeleteTask,
  onApplyOptimization,
  onPrimeAudio,
  onSpeak,
}: ScheduleOptimizerViewProps) {
  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [durationMin, setDurationMin] = useState(60);
  const [cognitiveLoad, setCognitiveLoad] = useState<CognitiveLoad>('deep_focus');
  const [personInvolved, setPersonInvolved] = useState('');
  const [adding, setAdding] = useState(false);

  const [optimizing, setOptimizing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposal, setProposal] = useState<ScheduleOptimizationProposal | null>(null);
  const [optError, setOptError] = useState<string | null>(null);
  const [pushingAlerts, setPushingAlerts] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  const curve = useMemo(() => computeHourlyProductivityCurve(interactions), [interactions]);
  const empiricalPeak = useMemo(
    () => detectPeakWindow(curve, profile?.focusPeakHours || '09:00-12:00'),
    [curve, profile?.focusPeakHours]
  );

  const dayItems = useMemo(
    () =>
      scheduleItems
        .filter((s) => s.scheduledDate === targetDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [scheduleItems, targetDate]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || adding) return;
    setAdding(true);
    try {
      await onAddTask({
        title: title.trim(),
        scheduledDate: targetDate,
        startTime,
        durationMin,
        cognitiveLoad,
        personInvolved: personInvolved.trim(),
      });
      setTitle('');
      setPersonInvolved('');
      setProposal(null);
    } finally {
      setAdding(false);
    }
  };

  const handleRunOptimization = async () => {
    const activeItems = dayItems.filter((i) => i.status !== 'completed');
    if (activeItems.length === 0) {
      setOptError('Add at least one pending block on this date to optimize.');
      return;
    }

    onPrimeAudio?.();
    setOptimizing(true);
    setOptError(null);

    const baseline = buildDeterministicScheduleProposal(
      scheduleItems,
      interactions,
      profile,
      targetDate
    );

    try {
      const apiRes = await optimizeScheduleWithBetty(targetDate, {
        profile,
        interactions,
        scheduleItems: activeItems,
      });

      const mergedBlocks = apiRes.optimizedBlocks.map((b) => {
        const orig = dayItems.find((d) => d.id === b.id);
        return {
          id: b.id,
          title: orig?.title || 'Scheduled Block',
          oldStartTime: orig?.startTime || b.startTime,
          startTime: b.startTime,
          durationMin: b.durationMin,
          cognitiveLoad: orig?.cognitiveLoad || 'deep_focus',
          rationale: b.rationale,
        };
      });

      setProposal({
        summaryAdvice: apiRes.summaryAdvice,
        optimizedBlocks: mergedBlocks.length > 0 ? mergedBlocks : baseline.optimizedBlocks,
        suggestedRecoveryBlock: apiRes.suggestedRecoveryBlock || baseline.suggestedRecoveryBlock,
      });

      if (profile?.autoSpeak && apiRes.summaryAdvice) {
        onSpeak(apiRes.summaryAdvice);
      }
    } catch {
      setProposal(baseline);
    } finally {
      setOptimizing(false);
    }
  };

  const handleApplyProposal = async () => {
    if (!proposal || applying) return;
    setApplying(true);
    try {
      await onApplyOptimization(
        proposal.optimizedBlocks.map((b) => ({
          id: b.id,
          startTime: b.startTime,
          durationMin: b.durationMin,
          rationale: b.rationale,
        })),
        proposal.suggestedRecoveryBlock,
        targetDate
      );
      setProposal(null);
    } finally {
      setApplying(false);
    }
  };

  const handlePushScheduleToPhone = async () => {
    const cfg = loadPhoneNotifySettings();
    if (!cfg.topic.trim()) {
      setAlertFeedback('Pair your free phone channel in the System tab first, or use .ics export.');
      return;
    }
    const pending = dayItems.filter((i) => i.status !== 'completed');
    if (pending.length === 0) {
      setAlertFeedback('No pending blocks to schedule alerts for.');
      return;
    }
    setPushingAlerts(true);
    setAlertFeedback(null);
    let sent = 0;
    const nowSec = Math.floor(Date.now() / 1000);
    try {
      for (const item of pending) {
        const ts = localDateTimeToUnix(item.scheduledDate, item.startTime, cfg.leadMinutes);
        if (!ts || ts < nowSec + 10) continue;
        await dispatchPhoneAlert({
          topic: cfg.topic.trim(),
          title: `In ${cfg.leadMinutes}m: ${item.title}`,
          message:
            item.rationale ||
            `${item.startTime} (${item.durationMin}m · ${item.cognitiveLoad.replace('_', ' ')})`,
          unixTimestamp: ts,
          scheduledLabel: `${item.scheduledDate} ${item.startTime} (-${cfg.leadMinutes}m)`,
        });
        sent++;
      }
      setAlertFeedback(
        sent > 0
          ? `Queued ${sent} timed phone notification${sent === 1 ? '' : 's'} (-${cfg.leadMinutes}m lead).`
          : 'No future blocks within the next 72 hours; use .ics export for calendar alarms.'
      );
    } catch (err) {
      setAlertFeedback(err instanceof Error ? err.message : 'Unable to send phone alerts.');
    } finally {
      setPushingAlerts(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#ECEFF4]">
              Circadian Productivity &amp; Stamina Curve
            </h2>
            <p className="text-xs text-[#8B95A5] mt-0.5">
              Empirical Focus Peak: <span className="font-mono font-medium text-[#C9A461]">{empiricalPeak}</span> · Work Window: <span className="font-mono">{profile?.workHoursStart || '09:00'}–{profile?.workHoursEnd || '18:00'}</span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="date"
              value={targetDate}
              onChange={(e) => {
                onChangeDate(e.target.value);
                setProposal(null);
              }}
              className="px-3 py-1.5 text-xs font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
            />
            <button
              type="button"
              onClick={handleRunOptimization}
              disabled={optimizing || dayItems.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {optimizing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" />
              )}
              Reorganize Schedule
            </button>
          </div>
        </div>

        <HourlyProductivityChart points={curve} />

        {optError && (
          <p className="text-xs text-[#F87171] bg-[#7F1D1D]/25 border border-[#EF4444]/30 rounded-lg px-3 py-2">
            {optError}
          </p>
        )}
      </div>

      {proposal && (
        <div className="bg-[#11161F] border border-[#C9A461]/50 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-mono text-[#C9A461]">
                Proposed Schedule Reorganization
              </div>
              <p className="text-sm text-[#ECEFF4] leading-relaxed">{proposal.summaryAdvice}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setProposal(null)}
                className="px-3 py-2 text-xs font-medium border border-[#1E2633] rounded-lg text-[#8B95A5] hover:text-[#ECEFF4] whitespace-nowrap"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleApplyProposal}
                disabled={applying}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] whitespace-nowrap"
              >
                {applying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Commit Optimization
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#1E2633] border-t border-[#1E2633]">
            {proposal.optimizedBlocks.map((blk) => (
              <div key={blk.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-sm font-medium text-[#ECEFF4]">{blk.title}</div>
                  <div className="text-xs text-[#8B95A5]">{blk.rationale}</div>
                </div>
                <div className="text-xs font-mono tabular-nums text-[#C9A461] shrink-0">
                  {blk.oldStartTime !== blk.startTime ? `${blk.oldStartTime} → ` : ''}
                  <span className="font-semibold">{blk.startTime}</span> · {blk.durationMin}m
                </div>
              </div>
            ))}
            {proposal.suggestedRecoveryBlock?.include && (
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#0B0E13] px-3 rounded-lg">
                <div className="space-y-0.5">
                  <div className="text-sm font-medium text-[#4ADE80]">
                    + {proposal.suggestedRecoveryBlock.title}
                  </div>
                  <div className="text-xs text-[#8B95A5]">
                    {proposal.suggestedRecoveryBlock.rationale}
                  </div>
                </div>
                <div className="text-xs font-mono tabular-nums text-[#4ADE80] shrink-0">
                  {proposal.suggestedRecoveryBlock.startTime} · {proposal.suggestedRecoveryBlock.durationMin}m
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleAdd}
          className="lg:col-span-4 bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-semibold text-[#ECEFF4]">Schedule Time Block</h3>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#CBD2DC]">Task or Meeting Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Architecture Specification"
              className="w-full px-3.5 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] placeholder-[#677284]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Start Time</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Minutes</label>
              <input
                type="number"
                min={10}
                max={360}
                step={5}
                value={durationMin}
                onChange={(e) => setDurationMin(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#CBD2DC]">Cognitive Demand</label>
            <select
              value={cognitiveLoad}
              onChange={(e) => setCognitiveLoad(e.target.value as CognitiveLoad)}
              className="w-full px-3 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
            >
              <option value="deep_focus">Deep Focus</option>
              <option value="collaborative">Collaborative / Meeting</option>
              <option value="admin">Administrative</option>
              <option value="recovery">Recovery / Reset</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#CBD2DC]">Person Involved (optional)</label>
            <input
              type="text"
              value={personInvolved}
              onChange={(e) => setPersonInvolved(e.target.value)}
              placeholder="e.g. Marcus Vance"
              className="w-full px-3.5 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] placeholder-[#677284]"
            />
          </div>

          <button
            type="submit"
            disabled={!title.trim() || adding}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#1A2230] text-[#ECEFF4] border border-[#2A3548] rounded-lg hover:bg-[#232D3F] transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Queue Block
          </button>
        </form>

        <div className="lg:col-span-8 bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-[#ECEFF4] inline-flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#C9A461]" />
              Execution Timeline · {targetDate}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handlePushScheduleToPhone}
                disabled={pushingAlerts || dayItems.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-[#1E2633] rounded-md text-[#ECEFF4] hover:bg-[#19212E] disabled:opacity-40 whitespace-nowrap"
              >
                {pushingAlerts ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <BellRing className="w-3 h-3 text-[#C9A461]" />
                )}
                Notify Phone
              </button>
              <button
                type="button"
                onClick={() => {
                  const n = exportDayCalendarAlarmsIcs(scheduleItems, 10, targetDate);
                  setAlertFeedback(
                    n > 0
                      ? `Downloaded ${n} calendar alarm${n === 1 ? '' : 's'} (.ics).`
                      : 'No pending blocks to export.'
                  );
                }}
                disabled={dayItems.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border border-[#1E2633] rounded-md text-[#8B95A5] hover:text-[#ECEFF4] disabled:opacity-40 whitespace-nowrap"
              >
                <CalendarPlus className="w-3 h-3" />
                .ics
              </button>
              <span className="text-xs text-[#8B95A5] font-mono tabular-nums pl-1">
                {dayItems.filter((i) => i.status === 'completed').length}/{dayItems.length} complete
              </span>
            </div>
          </div>

          {alertFeedback && (
            <p className="text-xs text-[#C9A461] bg-[#0B0E13] border border-[#1E2633] rounded-lg px-3 py-2">
              {alertFeedback}
            </p>
          )}

          {dayItems.length === 0 ? (
            <p className="text-sm text-[#8B95A5] py-8 text-center">
              No blocks queued for {targetDate}. Add a block on the left or instruct Betty by voice.
            </p>
          ) : (
            <div className="divide-y divide-[#1E2633]">
              {dayItems.map((item) => {
                const isDone = item.status === 'completed';
                return (
                  <div
                    key={item.id}
                    className={`py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isDone ? 'opacity-50' : ''
                    }`}
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="font-mono text-xs tabular-nums text-[#C9A461] pt-0.5 shrink-0 w-20">
                        <div>{item.startTime}</div>
                        <div className="text-[#8B95A5]">{item.durationMin}m</div>
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <div className={`text-sm font-medium text-[#ECEFF4] ${isDone ? 'line-through' : ''}`}>
                          {item.title}
                        </div>
                        <div className="text-xs text-[#8B95A5]">
                          {item.cognitiveLoad.replace('_', ' ')}
                          {item.personInvolved ? ` · ${item.personInvolved}` : ''}
                          {item.rationale ? ` · ${item.rationale}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isDone ? (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(item.id, 'completed')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-[#1E2633] rounded-md text-[#ECEFF4] hover:bg-[#19212E] whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#4ADE80]" />
                          Complete
                        </button>
                      ) : (
                        <span className="text-xs font-medium text-[#4ADE80] px-2">Completed</span>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteTask(item.id)}
                        className="p-1.5 text-[#8B95A5] hover:text-[#F87171] transition-colors"
                        title="Remove block"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
