import { useMemo, useState } from 'react';
import { Loader2, Plus, Sparkles, Trash2, Check, X } from 'lucide-react';
import { EnergyBalanceChart } from './Charts';
import { analyzeSubjectEnergy } from '../lib/productivityEngine';
import { analyzePatternsWithBetty } from '../lib/bettyApi';
import type {
  InsightCategory,
  InsightStatus,
  InteractionCategory,
  InteractionLog,
  LearnedInsight,
  ReactionLevel,
  ScheduleItem,
  UserProfile,
} from '../types/betty';

interface ReactionMonitorViewProps {
  profile: UserProfile | null;
  interactions: InteractionLog[];
  scheduleItems: ScheduleItem[];
  learnedInsights: LearnedInsight[];
  onAddInteraction: (input: {
    subject: string;
    category: InteractionCategory;
    reaction: ReactionLevel;
    energyDelta: number;
    productivityScore: number;
    hourOfDay: number;
    notes: string;
  }) => Promise<void>;
  onDeleteInteraction: (id: string) => Promise<void>;
  onSaveInsights: (
    items: Array<{
      title: string;
      advice: string;
      category: InsightCategory;
      triggerSubject: string;
    }>
  ) => Promise<void>;
  onUpdateInsightStatus: (id: string, status: InsightStatus) => Promise<void>;
  onPrimeAudio?: () => void;
  onSpeak: (text: string) => void;
}

export function ReactionMonitorView({
  profile,
  interactions,
  scheduleItems,
  learnedInsights,
  onAddInteraction,
  onDeleteInteraction,
  onSaveInsights,
  onUpdateInsightStatus,
  onPrimeAudio,
  onSpeak,
}: ReactionMonitorViewProps) {
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<InteractionCategory>('person');
  const [reaction, setReaction] = useState<ReactionLevel>('strained');
  const [energyDelta, setEnergyDelta] = useState(-2);
  const [productivityScore, setProductivityScore] = useState(6);
  const [hourOfDay, setHourOfDay] = useState(() => new Date().getHours());
  const [notes, setNotes] = useState('');
  const [filterCat, setFilterCat] = useState<'all' | InteractionCategory>('all');
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const subjectSummaries = useMemo(() => analyzeSubjectEnergy(interactions), [interactions]);

  const filteredLogs = useMemo(() => {
    if (filterCat === 'all') return interactions;
    return interactions.filter((i) => i.category === filterCat);
  }, [interactions, filterCat]);

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || saving) return;
    setSaving(true);
    try {
      await onAddInteraction({
        subject: subject.trim(),
        category,
        reaction,
        energyDelta,
        productivityScore,
        hourOfDay,
        notes: notes.trim(),
      });
      setSubject('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  const handleSynthesize = async () => {
    if (analyzing) return;
    onPrimeAudio?.();
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const res = await analyzePatternsWithBetty({
        profile,
        interactions,
        scheduleItems,
      });
      if (res.insights?.length) {
        await onSaveInsights(res.insights);
      }
      if (profile?.autoSpeak && res.dailyBriefing) {
        onSpeak(res.dailyBriefing);
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Pattern synthesis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleLogSubmit}
          className="lg:col-span-5 bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="text-lg font-semibold text-[#ECEFF4]">Log Reaction Signal</h2>
            <p className="text-xs text-[#8B95A5] mt-0.5">
              Record how a person, task, or setting affected your stamina and output.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#CBD2DC]">
              Person, Task, or Context
            </label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Marcus Vance, Deep Coding, Weekly Standup"
              className="w-full px-3.5 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] placeholder-[#677284] focus:outline-none focus:border-[#C9A461]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as InteractionCategory)}
                className="w-full px-3 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              >
                <option value="person">Person</option>
                <option value="task">Task</option>
                <option value="environment">Environment</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Reaction</label>
              <select
                value={reaction}
                onChange={(e) => {
                  const val = e.target.value as ReactionLevel;
                  setReaction(val);
                  if (val === 'energized') setEnergyDelta(4);
                  else if (val === 'steady') setEnergyDelta(2);
                  else if (val === 'neutral') setEnergyDelta(0);
                  else if (val === 'strained') setEnergyDelta(-2);
                  else setEnergyDelta(-4);
                }}
                className="w-full px-3 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              >
                <option value="energized">Energized</option>
                <option value="steady">Steady</option>
                <option value="neutral">Neutral</option>
                <option value="strained">Strained</option>
                <option value="exhausted">Exhausted</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#CBD2DC] font-mono tabular-nums">
                Energy ({energyDelta > 0 ? `+${energyDelta}` : energyDelta})
              </label>
              <input
                type="range"
                min={-5}
                max={5}
                value={energyDelta}
                onChange={(e) => setEnergyDelta(Number(e.target.value))}
                className="w-full accent-[#C9A461]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#CBD2DC] font-mono tabular-nums">
                Output ({productivityScore}/10)
              </label>
              <input
                type="range"
                min={1}
                max={10}
                value={productivityScore}
                onChange={(e) => setProductivityScore(Number(e.target.value))}
                className="w-full accent-[#C9A461]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#CBD2DC]">Hour (0–23)</label>
              <input
                type="number"
                min={0}
                max={23}
                value={hourOfDay}
                onChange={(e) => setHourOfDay(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#CBD2DC]">Observation / Trigger</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What specifically caused the lift or exhaustion?"
              className="w-full px-3.5 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] placeholder-[#677284] focus:outline-none focus:border-[#C9A461]"
            />
          </div>

          <button
            type="submit"
            disabled={!subject.trim() || saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Record Signal
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#ECEFF4]">
                People &amp; Task Exhaustion Matrix
              </h2>
              <p className="text-xs text-[#8B95A5] mt-0.5">
                Ranked from highest exhaustion drain to strongest energy lift.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSynthesize}
              disabled={analyzing || interactions.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[#1A2230] text-[#ECEFF4] border border-[#2A3548] rounded-lg hover:bg-[#232D3F] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {analyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#C9A461]" />
              )}
              Synthesize Advice
            </button>
          </div>

          {analysisError && (
            <p className="text-xs text-[#F87171] bg-[#7F1D1D]/25 border border-[#EF4444]/30 rounded-lg px-3 py-2">
              {analysisError}
            </p>
          )}

          <EnergyBalanceChart summaries={subjectSummaries} />
        </div>
      </div>

      {learnedInsights.filter((i) => i.status !== 'dismissed').length > 0 && (
        <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4">
          <h3 className="text-base font-semibold text-[#ECEFF4]">
            Actionable Counsel Synthesized by Betty
          </h3>
          <div className="divide-y divide-[#1E2633]">
            {learnedInsights
              .filter((i) => i.status !== 'dismissed')
              .map((insight) => (
                <div
                  key={insight.id}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="text-xs text-[#8B95A5] font-mono">
                      {insight.category.replace('_', ' ')} · Trigger: {insight.triggerSubject || 'General'} · {insight.status}
                    </div>
                    <h4 className="text-sm font-semibold text-[#ECEFF4]">{insight.title}</h4>
                    <p className="text-sm text-[#B8C1CE] leading-relaxed">{insight.advice}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {insight.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onUpdateInsightStatus(insight.id, 'applied')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-md hover:bg-[#D7B679] whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Apply
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUpdateInsightStatus(insight.id, 'dismissed')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-[#1E2633] text-[#8B95A5] hover:text-[#ECEFF4] rounded-md whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[#ECEFF4]">Reaction Ledger</h3>
          <div className="flex items-center gap-1 p-1 bg-[#0B0E13] border border-[#1E2633] rounded-lg">
            {(['all', 'person', 'task', 'environment'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterCat(cat)}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                  filterCat === cat
                    ? 'bg-[#C9A461] text-[#0B0E13]'
                    : 'text-[#8B95A5] hover:text-[#ECEFF4]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="text-sm text-[#8B95A5] py-6 text-center">
            No reaction logs match this filter yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E2633] text-xs font-medium text-[#8B95A5]">
                  <th className="py-2.5 pr-4">Subject</th>
                  <th className="py-2.5 pr-4">Category</th>
                  <th className="py-2.5 pr-4">Reaction</th>
                  <th className="py-2.5 pr-4 text-right">Energy</th>
                  <th className="py-2.5 pr-4 text-right">Output</th>
                  <th className="py-2.5 pr-4 text-right">Hour</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2633] text-sm">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#161D29]/70">
                    <td className="py-3 pr-4">
                      <div className="font-medium text-[#ECEFF4]">{log.subject}</div>
                      {log.notes && (
                        <div className="text-xs text-[#8B95A5] max-w-md truncate">
                          {log.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#8B95A5] capitalize">
                      {log.category}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium capitalize text-[#CBD2DC]">
                      {log.reaction}
                    </td>
                    <td
                      className={`py-3 pr-4 text-right font-mono text-xs tabular-nums font-medium ${
                        log.energyDelta >= 0 ? 'text-[#4ADE80]' : 'text-[#F87171]'
                      }`}
                    >
                      {log.energyDelta > 0 ? `+${log.energyDelta}` : log.energyDelta}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums text-[#ECEFF4]">
                      {log.productivityScore}/10
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums text-[#8B95A5]">
                      {String(log.hourOfDay).padStart(2, '0')}:00
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteInteraction(log.id)}
                        className="p-1.5 text-[#8B95A5] hover:text-[#F87171] transition-colors"
                        title="Delete log"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
