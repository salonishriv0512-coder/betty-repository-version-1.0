import { useEffect, useState } from 'react';
import { Check, Copy, Loader2, Save, Smartphone, Volume2 } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { PhoneNotificationsPanel } from './PhoneNotificationsPanel';
import type { ScheduleItem, UserProfile } from '../types/betty';

interface VoicePersonaViewProps {
  profile: UserProfile | null;
  scheduleItems: ScheduleItem[];
  targetDate: string;
  voiceName: string;
  activeTtsModel: string;
  isSpeaking: boolean;
  isSynthesizing: boolean;
  onChangeVoiceName: (name: string) => void;
  onSaveProfile: (
    updates: Partial<
      Pick<
        UserProfile,
        | 'displayName'
        | 'workHoursStart'
        | 'workHoursEnd'
        | 'focusPeakHours'
        | 'personalContext'
        | 'autoSpeak'
        | 'voiceRate'
      >
    >
  ) => Promise<void>;
  onTestVoice: (text: string) => void;
}

const VOICE_CALIBRATION_SAMPLE =
  'Pause for a moment and examine the underlying mechanism. You do not gain confidence by pushing harder while depleted; you gain confidence by understanding the principle and protecting your sharpest hours.';

export function VoicePersonaView({
  profile,
  scheduleItems,
  targetDate,
  voiceName,
  activeTtsModel,
  isSpeaking,
  isSynthesizing,
  onChangeVoiceName,
  onSaveProfile,
  onTestVoice,
}: VoicePersonaViewProps) {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [workHoursStart, setWorkHoursStart] = useState(profile?.workHoursStart || '09:00');
  const [workHoursEnd, setWorkHoursEnd] = useState(profile?.workHoursEnd || '18:00');
  const [focusPeakHours, setFocusPeakHours] = useState(profile?.focusPeakHours || '09:00-12:00');
  const [personalContext, setPersonalContext] = useState(profile?.personalContext || '');
  const [autoSpeak, setAutoSpeak] = useState(profile?.autoSpeak ?? true);
  const [voiceRate, setVoiceRate] = useState(profile?.voiceRate ?? 1.0);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const phoneUrl =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://ais-pre-fkcrmxlhipzfcqlhtsn3sx-968414707015.asia-northeast1.run.app';

  const handleCopyPhoneLink = async () => {
    try {
      await navigator.clipboard.writeText(phoneUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setWorkHoursStart(profile.workHoursStart);
      setWorkHoursEnd(profile.workHoursEnd);
      setFocusPeakHours(profile.focusPeakHours);
      setPersonalContext(profile.personalContext);
      setAutoSpeak(profile.autoSpeak);
      setVoiceRate(profile.voiceRate);
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(false);
    try {
      await onSaveProfile({
        displayName,
        workHoursStart,
        workHoursEnd,
        focusPeakHours,
        personalContext,
        autoSpeak,
        voiceRate,
      });
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-5"
        >
          <div>
            <h2 className="text-lg font-semibold text-[#ECEFF4]">
              Personal Directives &amp; Boundaries
            </h2>
            <p className="text-xs text-[#8B95A5] mt-0.5">
              Define your operating window, cognitive boundaries, and personal context for Betty to retain.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Operator Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Peak Focus Window</label>
              <input
                type="text"
                value={focusPeakHours}
                onChange={(e) => setFocusPeakHours(e.target.value)}
                placeholder="09:00-12:00"
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Operating Start</label>
              <input
                type="time"
                value={workHoursStart}
                onChange={(e) => setWorkHoursStart(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#CBD2DC]">Operating End</label>
              <input
                type="time"
                value={workHoursEnd}
                onChange={(e) => setWorkHoursEnd(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#CBD2DC]">
              Persistent Context &amp; Rules
            </label>
            <textarea
              rows={4}
              value={personalContext}
              onChange={(e) => setPersonalContext(e.target.value)}
              placeholder="Share upcoming priorities, people who require buffer time, subjects you are studying, or stamina boundaries..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] leading-relaxed"
            />
          </div>

          <div className="pt-2 border-t border-[#1E2633] grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <label className="inline-flex items-center gap-2.5 text-sm text-[#ECEFF4] cursor-pointer">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="w-4 h-4 accent-[#C9A461] rounded"
              />
              Auto-speak Betty verdicts aloud
            </label>

            <div className="space-y-1">
              <div className="flex justify-between text-xs text-[#8B95A5] font-mono tabular-nums">
                <span>Vocal Pacing</span>
                <span>{voiceRate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.25}
                step={0.02}
                value={voiceRate}
                onChange={(e) => setVoiceRate(Number(e.target.value))}
                className="w-full accent-[#C9A461]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-[#4ADE80]">
              {savedMsg ? 'Directives committed to persistent memory.' : ''}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] transition-colors whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Commit Directives
            </button>
          </div>
        </form>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[#ECEFF4]">
                Betty Acoustic Synthesis
              </h2>
              <p className="text-xs text-[#8B95A5] mt-0.5">
                Calm, direct, supportive, and measured vocal timbre calibrated for clarity.
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-[#CBD2DC]">Acoustic Voice Preset</label>
              <select
                value={voiceName}
                onChange={(e) => onChangeVoiceName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              >
                <option value="Fenrir">Fenrir — Deep Warm Baritone (Default)</option>
                <option value="Charon">Charon — Calm Measured Baritone</option>
                <option value="Zephyr">Zephyr — Clear Steady Tenor</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => onTestVoice(VOICE_CALIBRATION_SAMPLE)}
              disabled={isSynthesizing}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#1A2230] text-[#ECEFF4] border border-[#2A3548] rounded-lg hover:bg-[#232D3F] transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              {isSynthesizing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#C9A461]" />
              )}
              {isSpeaking ? 'Transmitting Sample...' : 'Test Vocal Cadence'}
            </button>

            <div className="pt-4 border-t border-[#1E2633] space-y-3">
              <h3 className="text-sm font-semibold text-[#ECEFF4]">
                Acoustic Pipeline Parameters
              </h3>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-4 py-1 border-b border-[#1E2633]">
                  <dt className="text-[#8B95A5]">Primary Synthesis</dt>
                  <dd className="font-mono text-[#ECEFF4] text-right">{activeTtsModel}</dd>
                </div>
                <div className="flex justify-between gap-4 py-1 border-b border-[#1E2633]">
                  <dt className="text-[#8B95A5]">Acoustic Isolation</dt>
                  <dd className="text-[#ECEFF4] text-right">Dry studio vocal · Zero underscore</dd>
                </div>
                <div className="flex justify-between gap-4 py-1 border-b border-[#1E2633]">
                  <dt className="text-[#8B95A5]">Audio Stream Spec</dt>
                  <dd className="font-mono text-[#ECEFF4] text-right">24kHz · 16-bit · Mono WAV</dd>
                </div>
                <div className="flex justify-between gap-4 py-1">
                  <dt className="text-[#8B95A5]">Reasoning &amp; ASR Fallback</dt>
                  <dd className="font-mono text-[#ECEFF4] text-right">Llama 3.3 + Whisper v3</dd>
                </div>
              </dl>
            </div>
          </div>

          <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[#C9A461]" />
              <h3 className="text-base font-semibold text-[#ECEFF4]">
                Phone App Link &amp; Mobile Actions
              </h3>
            </div>
            <p className="text-xs text-[#8B95A5] leading-relaxed">
              Open this link on your iPhone or Android browser (while signed into your Google account on dev, or after sharing) and add Betty to your Home Screen. Or use the free timed notification channel below without deploying anything.
            </p>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={phoneUrl}
                className="flex-1 px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
              />
              <button
                type="button"
                onClick={handleCopyPhoneLink}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#1E2633] rounded-lg text-[#ECEFF4] hover:bg-[#19212E] whitespace-nowrap shrink-0"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Link
                  </>
                )}
              </button>
            </div>

            <PWAInstallButton />
          </div>
        </div>
      </div>

      <PhoneNotificationsPanel scheduleItems={scheduleItems} targetDate={targetDate} />
    </div>
  );
}
