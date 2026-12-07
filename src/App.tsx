import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  LogOut,
  Mic,
  MicOff,
  X,
} from 'lucide-react';
import { AcousticCore } from './components/AcousticCore';
import { CommandConsole, type ConversationTurn } from './components/CommandConsole';
import { BrainstormView } from './components/BrainstormView';
import { ScheduleOptimizerView } from './components/ScheduleOptimizerView';
import { VoicePersonaView } from './components/VoicePersonaView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { useBettyData } from './hooks/useBettyData';
import { useBettyVoice } from './hooks/useBettyVoice';
import { useMusicPlayer } from './hooks/useMusicPlayer';
import { sendBettyCommand } from './lib/bettyApi';
import {
  dispatchPhoneAlert,
  loadPhoneNotifySettings,
  localDateTimeToUnix,
} from './lib/phoneNotifications';
import {
  computeHourlyProductivityCurve,
  detectPeakWindow,
} from './lib/productivityEngine';

type NavTab = 'overview' | 'brainstorm' | 'schedule' | 'persona';

export default function App() {
  const {
    user,
    authReady,
    profile,
    interactions,
    scheduleItems,
    brainstormNotes,
    loadingData,
    syncError,
    signInWithGoogle,
    signOutUser,
    updateProfileSettings,
    addInteraction,
    addScheduleItem,
    updateScheduleStatus,
    applyScheduleOptimization,
    deleteScheduleItem,
    saveBrainstormNote,
    togglePinBrainstormNote,
    seedStarterBaseline,
  } = useBettyData();

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [targetDate, setTargetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [voiceName, setVoiceName] = useState('Fenrir');
  const [commandProcessing, setCommandProcessing] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [conversation, setConversation] = useState<ConversationTurn[]>([]);
  const [convoMode, setConvoMode] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const convoModeRef = useRef(false);
  const conversationRef = useRef<ConversationTurn[]>([]);
  const handleCommandRef = useRef<(text: string) => void>(() => {});

  useEffect(() => {
    convoModeRef.current = convoMode;
  }, [convoMode]);

  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);

  const voice = useBettyVoice(profile?.voiceRate ?? 1.0, voiceName);
  const music = useMusicPlayer();

  const curve = useMemo(() => computeHourlyProductivityCurve(interactions), [interactions]);
  const focusPeak = useMemo(
    () => detectPeakWindow(curve, profile?.focusPeakHours || '09:00-12:00'),
    [curve, profile?.focusPeakHours]
  );

  const todaysTasks = useMemo(
    () =>
      scheduleItems
        .filter((s) => s.scheduledDate === targetDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [scheduleItems, targetDate]
  );

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const timer = window.setInterval(() => {
      const cfg = loadPhoneNotifySettings();
      if (!cfg.browserAlertsEnabled || Notification.permission !== 'granted') return;

      const nowMs = Date.now();
      const leadMs = cfg.leadMinutes * 60_000;
      for (const item of scheduleItems) {
        if (item.status === 'completed' || notifiedIdsRef.current.has(item.id)) continue;
        const startMs = new Date(`${item.scheduledDate}T${item.startTime}:00`).getTime();
        if (Number.isNaN(startMs)) continue;
        const notifyAtMs = startMs - leadMs;
        if (nowMs >= notifyAtMs && nowMs <= startMs + 60_000) {
          notifiedIdsRef.current.add(item.id);
          new Notification(`Upcoming in ${cfg.leadMinutes}m: ${item.title}`, {
            body: item.rationale || `${item.startTime} · ${item.durationMin}m`,
            icon: '/pwa-192x192.png',
          });
        }
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [scheduleItems]);

  const handleCommand = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || commandProcessing) return;
    voice.primeAudioElement();
    music.primeMusic();
    setCommandProcessing(true);
    setCommandError(null);

    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const historyPayload = conversationRef.current.slice(-10).map((t) => ({
      role: t.role === 'user' ? 'User' : 'Betty',
      text: t.text,
    }));

    const userTurn: ConversationTurn = {
      id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: trimmed,
      timestamp: nowLabel,
    };
    setConversation((prev) => [...prev, userTurn]);

    try {
      const res = await sendBettyCommand(trimmed, targetDate, {
        profile,
        interactions,
        scheduleItems,
        history: historyPayload,
      });

      const asksStats =
        res.revealPanel === 'stats' ||
        /\b(show|see|check|display|open)\b.*\b(stats|telemetry|metrics|focus|numbers|progress)\b/i.test(
          trimmed
        );
      const asksSchedule =
        res.revealPanel === 'schedule' ||
        /\b(show|see|check|display|what'?s on)\b.*\b(schedule|calendar|tasks|agenda)\b/i.test(
          trimmed
        );
      if (asksStats) setShowStats(true);
      if (asksSchedule) setShowSchedule(true);

      let turnNotifyStatus: { ok: boolean; text: string } | null = null;
      let turnSpotifyUrl: string | undefined;
      let startResolvedMusicAfterSpeech = false;

      if (res.intent === 'log_interaction' && res.interactionPayload) {
        await addInteraction({
          subject: res.interactionPayload.subject || 'Logged Context',
          category:
            res.interactionPayload.category === 'person' ||
            res.interactionPayload.category === 'environment'
              ? res.interactionPayload.category
              : 'task',
          reaction:
            res.interactionPayload.reaction === 'energized' ||
            res.interactionPayload.reaction === 'steady' ||
            res.interactionPayload.reaction === 'neutral' ||
            res.interactionPayload.reaction === 'strained' ||
            res.interactionPayload.reaction === 'exhausted'
              ? res.interactionPayload.reaction
              : 'neutral',
          energyDelta: res.interactionPayload.energyDelta ?? 0,
          productivityScore: res.interactionPayload.productivityScore ?? 6,
          hourOfDay: res.interactionPayload.hourOfDay ?? new Date().getHours(),
          notes: res.interactionPayload.notes || trimmed,
        });
      } else if (res.intent === 'add_task' && res.taskPayload) {
        await addScheduleItem({
          title: res.taskPayload.title || trimmed.slice(0, 80),
          scheduledDate: res.taskPayload.scheduledDate || targetDate,
          startTime: res.taskPayload.startTime || '10:00',
          durationMin: res.taskPayload.durationMin || 45,
          cognitiveLoad:
            res.taskPayload.cognitiveLoad === 'collaborative' ||
            res.taskPayload.cognitiveLoad === 'admin' ||
            res.taskPayload.cognitiveLoad === 'recovery'
              ? res.taskPayload.cognitiveLoad
              : 'deep_focus',
          personInvolved: res.taskPayload.personInvolved || '',
          rationale: res.taskPayload.rationale || res.verdict,
        });
      } else if (res.intent === 'optimize_schedule') {
        setActiveTab('schedule');
      } else if (res.intent === 'phone_notification' && res.phoneNotifyPayload) {
        const cfg = loadPhoneNotifySettings();
        if (!cfg.topic.trim()) {
          turnNotifyStatus = {
            ok: false,
            text: 'No phone channel paired yet. Set up your free ntfy topic in System.',
          };
        } else {
          try {
            const p = res.phoneNotifyPayload;
            let unixTs: number | undefined;
            let scheduledLabel = 'Immediate';
            if (p.scheduledDate && p.startTime) {
              const computed = localDateTimeToUnix(p.scheduledDate, p.startTime, 0);
              if (computed) {
                unixTs = computed;
                scheduledLabel = `${p.scheduledDate} ${p.startTime}`;
              }
            } else if (p.delayOrAt && p.delayOrAt.toLowerCase() !== 'now') {
              scheduledLabel = `In ${p.delayOrAt}`;
            }

            await dispatchPhoneAlert({
              topic: cfg.topic.trim(),
              title: p.title || 'Betty Reminder',
              message: p.message || res.verdict,
              delayOrAt: unixTs ? undefined : p.delayOrAt,
              unixTimestamp: unixTs,
              scheduledLabel,
            });
            turnNotifyStatus = {
              ok: true,
              text: `Timed notification queued for your phone (${scheduledLabel}).`,
            };
          } catch (notifyErr) {
            turnNotifyStatus = {
              ok: false,
              text:
                notifyErr instanceof Error
                  ? notifyErr.message
                  : 'Unable to dispatch notification to phone.',
            };
          }
        }
      } else if (res.intent === 'spotify_action' && res.spotifyActionPayload) {
        const sp = res.spotifyActionPayload;
        if (sp.action === 'play') {
          const query = (sp.query || trimmed).trim();
          const resolved = await music.resolveMusic(query, false);
          turnSpotifyUrl = resolved.track?.spotifyUrl || resolved.spotifySearchUrl;
          if (resolved.track) {
            startResolvedMusicAfterSpeech = true;
          }
        } else if (sp.action === 'pause') {
          music.pause();
        } else if (sp.action === 'resume') {
          await music.resume();
        } else if (sp.action === 'next') {
          await music.next();
        } else if (sp.action === 'previous') {
          await music.previous();
        } else if (sp.action === 'stop') {
          music.stop();
        } else if (sp.action === 'volume' && typeof sp.volumePercent === 'number') {
          music.setVolume(sp.volumePercent);
        }
      }

      const bettyTurn: ConversationTurn = {
        id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'betty',
        text: res.writtenBrief,
        verdict: res.verdict,
        intent: res.intent,
        spokenReply: res.spokenReply || res.writtenBrief,
        phoneActionPayload: res.phoneActionPayload,
        phoneNotifyStatus: turnNotifyStatus,
        spotifyUrl: turnSpotifyUrl,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setConversation((prev) => [...prev, bettyTurn]);

      await saveBrainstormNote({
        mode: 'voice_command',
        prompt: trimmed,
        response: res.writtenBrief,
        verdict: res.verdict,
        pinned: false,
      });

      const speechText = (res.spokenReply || res.writtenBrief || res.verdict || '').trim();
      const shouldSpeak = (profile?.autoSpeak ?? true) || convoModeRef.current;
      if (shouldSpeak && speechText) {
        voice.speak(speechText, undefined, () => {
          if (startResolvedMusicAfterSpeech) {
            music.resume();
            return;
          }
          if (convoModeRef.current) {
            voice.startListening((nextTranscript) => {
              handleCommandRef.current(nextTranscript);
            });
          }
        });
      } else {
        if (startResolvedMusicAfterSpeech) {
          music.resume();
        } else if (convoModeRef.current) {
          voice.startListening((nextTranscript) => {
            handleCommandRef.current(nextTranscript);
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process command.';
      setCommandError(msg);
      if ((profile?.autoSpeak ?? true) || convoModeRef.current) {
        voice.speak(msg);
      }
    } finally {
      setCommandProcessing(false);
    }
  };

  handleCommandRef.current = handleCommand;

  const handleHeaderVoiceClick = () => {
    if (voice.isListening) {
      voice.stopListening();
    } else {
      voice.startListening((transcript) => {
        setActiveTab('overview');
        handleCommandRef.current(transcript);
      });
    }
  };

  const handleToggleConvoMode = () => {
    if (convoMode) {
      convoModeRef.current = false;
      setConvoMode(false);
      voice.stopListening();
      voice.stopSpeaking();
    } else {
      voice.primeAudioElement();
      convoModeRef.current = true;
      setConvoMode(true);
      voice.startListening((transcript) => {
        setActiveTab('overview');
        handleCommandRef.current(transcript);
      });
    }
  };

  const handleSeedBaseline = async () => {
    if (seeding) return;
    setSeeding(true);
    try {
      await seedStarterBaseline(targetDate);
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0E13] flex items-center justify-center p-6">
        <div className="text-sm text-[#8B95A5]">Initializing Betty Core...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0B0E13] text-[#ECEFF4] flex flex-col">
        <header className="flex items-center justify-between gap-8 px-6 md:px-10 py-4 border-b border-[#1E2633] bg-[#0F131B]">
          <span className="font-display text-lg font-bold tracking-tight text-[#ECEFF4] whitespace-nowrap shrink-0">
            Betty
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#8B95A5]">
            <a href="#architecture" className="hover:text-[#ECEFF4] transition-colors whitespace-nowrap shrink-0">
              Architecture
            </a>
            <a href="#voice" className="hover:text-[#ECEFF4] transition-colors whitespace-nowrap shrink-0">
              Voice System
            </a>
            <a href="#schedule" className="hover:text-[#ECEFF4] transition-colors whitespace-nowrap shrink-0">
              Schedule Logic
            </a>
          </nav>
          <button
            type="button"
            onClick={handleSignIn}
            className="px-4 py-2 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] transition-colors whitespace-nowrap shrink-0"
          >
            Authorize Access
          </button>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-6 md:px-10 py-14 md:py-20 space-y-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-mono text-[#C9A461]">
                  Personal Intelligence System · Evaluate · Think Tough · Yield
                </p>
                <h1 className="text-4xl md:text-5xl font-semibold tracking-tight text-[#ECEFF4] leading-[1.1]">
                  A calm cognitive system built around your energy.
                </h1>
                <p className="text-base text-[#8B95A5] leading-relaxed max-w-2xl">
                  Betty listens via voice command, remembers privately what helped or hurt your focus in the past, gently reminds you how to handle recurring situations better, and keeps your day moving cleanly.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="px-6 py-3 text-sm font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] transition-colors whitespace-nowrap shrink-0"
                >
                  Authenticate with Google
                </button>
                <PWAInstallButton />
                <span className="text-xs text-[#8B95A5]">
                  Private owner-only memory · Multi-model inference
                </span>
              </div>

              {authError && (
                <p className="text-xs text-[#F87171] bg-[#7F1D1D]/25 border border-[#EF4444]/30 rounded-lg px-3 py-2">
                  {authError}
                </p>
              )}
            </div>

            <div className="lg:col-span-5 bg-[#11161F] border border-[#1E2633] rounded-xl flex flex-col items-center justify-center p-10 min-h-[300px] space-y-4">
              <AcousticCore mode="idle" size={196} />
              <div className="text-xs font-mono text-[#8B95A5] text-center">
                Acoustic Core Standing By
              </div>
            </div>
          </div>

          <section
            id="architecture"
            className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-8 border-t border-[#1E2633]"
          >
            <div id="voice" className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-2">
              <h2 className="text-base font-semibold text-[#ECEFF4]">
                01. Calm Direct Synthesis
              </h2>
              <p className="text-sm text-[#8B95A5] leading-relaxed">
                Issue commands aloud or in prose. Betty responds with composed, supportive, first-principles clarity and natural vocal synthesis.
              </p>
            </div>
            <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-2">
              <h2 className="text-base font-semibold text-[#ECEFF4]">
                02. Discreet Experience Memory
              </h2>
              <p className="text-sm text-[#8B95A5] leading-relaxed">
                Remembers what happened behind the scenes without cluttering your screen—gently reminding you what went wrong last time and how to improve when you face it again.
              </p>
            </div>
            <div id="schedule" className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-2">
              <h2 className="text-base font-semibold text-[#ECEFF4]">
                03. Autonomous Schedule Realignment
              </h2>
              <p className="text-sm text-[#8B95A5] leading-relaxed">
                Anchors deep work inside peak focus hours while sending free timed alerts directly to your phone.
              </p>
            </div>
          </section>
        </main>
        <OfflineIndicator />
      </div>
    );
  }

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'overview', label: 'Command' },
    { id: 'brainstorm', label: 'Research' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'persona', label: 'System' },
  ];

  return (
    <div className="min-h-screen bg-[#0B0E13] text-[#ECEFF4] flex flex-col">
      {/* Strict 3-zone Top Command Bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-8 px-6 md:px-10 py-3.5 bg-[#0F131B]/95 backdrop-blur border-b border-[#1E2633]">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className="font-display text-lg font-bold tracking-tight text-[#ECEFF4] whitespace-nowrap shrink-0"
        >
          Betty
        </button>

        <nav className="flex items-center gap-4 sm:gap-7 text-sm font-medium text-[#8B95A5] overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
                activeTab === item.id
                  ? 'text-[#ECEFF4] border-[#C9A461]'
                  : 'border-transparent hover:text-[#ECEFF4]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={handleHeaderVoiceClick}
          disabled={voice.isTranscribing || commandProcessing}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            voice.isListening
              ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
              : 'bg-[#C9A461] text-[#0B0E13] hover:bg-[#D7B679]'
          }`}
        >
          {voice.isListening ? (
            <>
              <MicOff className="w-3.5 h-3.5" />
              Stop Voice
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" />
              Voice Link
            </>
          )}
        </button>
      </header>

      {/* Main Unified Jarvis Viewport */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-6 md:px-10 py-6 md:py-8 space-y-6">
        {syncError && (
          <div className="text-xs text-[#F87171] bg-[#7F1D1D]/25 border border-[#EF4444]/30 rounded-lg px-4 py-2.5">
            {syncError}
          </div>
        )}

        {commandError && (
          <div className="text-xs text-[#F87171] bg-[#7F1D1D]/25 border border-[#EF4444]/30 rounded-lg px-4 py-2.5">
            {commandError}
          </div>
        )}

        {activeTab === 'overview' && (
          <div className="space-y-6">
            <CommandConsole
              isListening={voice.isListening}
              isTranscribing={voice.isTranscribing}
              isSpeaking={voice.isSpeaking}
              isSynthesizing={voice.isSynthesizing}
              isProcessing={commandProcessing}
              voiceError={voice.voiceError}
              convoMode={convoMode}
              conversation={conversation}
              currentTrack={music.currentTrack}
              isMusicPlaying={music.isPlaying}
              musicVolume={music.volume}
              spotifySearchUrl={music.spotifySearchUrl}
              onOpenPhoneSetup={() => setActiveTab('persona')}
              onSubmitCommand={handleCommand}
              onToggleListen={handleHeaderVoiceClick}
              onToggleConvoMode={handleToggleConvoMode}
              onClearConversation={() => setConversation([])}
              onSpeakText={(t) => voice.speak(t)}
              onStopSpeaking={() => {
                if (convoModeRef.current) {
                  convoModeRef.current = false;
                  setConvoMode(false);
                }
                voice.stopSpeaking();
              }}
              onMusicTogglePlay={() => (music.isPlaying ? music.pause() : music.resume())}
              onMusicNext={music.next}
              onMusicPrev={music.previous}
              onMusicVolume={music.setVolume}
              onMusicStop={music.stop}
            />

            {/* On-demand Focus & Execution Readout (shown only when requested; reaction labels remain private) */}
            {showStats && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#C9A461]">
                    Requested Readout · Focus &amp; Execution
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowStats(false)}
                    className="inline-flex items-center gap-1 text-xs text-[#8B95A5] hover:text-[#ECEFF4] whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    Hide Stats
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-[#1E2633] border border-[#1E2633] rounded-xl overflow-hidden">
                  <div className="bg-[#11161F] p-5 space-y-1">
                    <div className="text-xs text-[#8B95A5]">Empirical Focus Peak</div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-[#C9A461]">
                      {focusPeak}
                    </div>
                    <div className="text-xs text-[#8B95A5]">Highest cognitive yield window</div>
                  </div>

                  <div className="bg-[#11161F] p-5 space-y-1">
                    <div className="text-xs text-[#8B95A5]">Operating Window</div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-[#ECEFF4]">
                      {profile?.workHoursStart || '09:00'}–{profile?.workHoursEnd || '18:00'}
                    </div>
                    <div className="text-xs text-[#8B95A5]">Configured daily hours</div>
                  </div>

                  <div className="bg-[#11161F] p-5 space-y-1">
                    <div className="text-xs text-[#8B95A5]">Timeline Execution ({targetDate})</div>
                    <div className="text-2xl font-semibold font-mono tabular-nums text-[#ECEFF4]">
                      {todaysTasks.filter((t) => t.status === 'completed').length}/{todaysTasks.length}
                    </div>
                    <div className="text-xs text-[#8B95A5]">Scheduled blocks completed</div>
                  </div>
                </div>
              </div>
            )}

            {/* On-demand Schedule Matrix (shown only when requested) */}
            {showSchedule && (
              <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-base font-semibold text-[#ECEFF4]">
                    Active Schedule ({targetDate})
                  </h2>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setActiveTab('schedule')}
                      className="text-xs font-medium text-[#C9A461] hover:underline whitespace-nowrap"
                    >
                      Open Schedule Optimizer
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowSchedule(false)}
                      className="inline-flex items-center gap-1 text-xs text-[#8B95A5] hover:text-[#ECEFF4] whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      Hide
                    </button>
                  </div>
                </div>

                {todaysTasks.length === 0 ? (
                  <div className="py-6 space-y-3 text-center">
                    <p className="text-sm text-[#8B95A5]">
                      No blocks queued for {targetDate}.
                    </p>
                    {interactions.length === 0 && !loadingData && (
                      <button
                        type="button"
                        onClick={handleSeedBaseline}
                        disabled={seeding}
                        className="px-4 py-2 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679]"
                      >
                        {seeding ? 'Loading...' : 'Load Starter Baseline'}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-[#1E2633]">
                    {todaysTasks.slice(0, 5).map((item) => (
                      <div
                        key={item.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-xs tabular-nums text-[#C9A461] shrink-0">
                            {item.startTime}
                          </span>
                          <div className="min-w-0">
                            <div
                              className={`text-sm font-medium text-[#ECEFF4] truncate ${
                                item.status === 'completed' ? 'line-through opacity-50' : ''
                              }`}
                            >
                              {item.title}
                            </div>
                            <div className="text-xs text-[#8B95A5] truncate">
                              {item.cognitiveLoad.replace('_', ' ')} · {item.durationMin}m
                            </div>
                          </div>
                        </div>
                        {item.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => updateScheduleStatus(item.id, 'completed')}
                            className="p-1.5 text-[#8B95A5] hover:text-[#4ADE80] shrink-0"
                            title="Mark complete"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'brainstorm' && (
          <BrainstormView
            profile={profile}
            interactions={interactions}
            scheduleItems={scheduleItems}
            savedNotes={brainstormNotes}
            autoSpeak={profile?.autoSpeak ?? true}
            isListening={voice.isListening}
            onStartVoice={(cb) => voice.startListening(cb)}
            onPrimeAudio={voice.primeAudioElement}
            onSpeak={(t) => voice.speak(t)}
            onSaveNote={saveBrainstormNote}
            onTogglePin={togglePinBrainstormNote}
          />
        )}


        {activeTab === 'schedule' && (
          <ScheduleOptimizerView
            profile={profile}
            interactions={interactions}
            scheduleItems={scheduleItems}
            targetDate={targetDate}
            onChangeDate={setTargetDate}
            onAddTask={addScheduleItem}
            onUpdateStatus={updateScheduleStatus}
            onDeleteTask={deleteScheduleItem}
            onApplyOptimization={applyScheduleOptimization}
            onPrimeAudio={voice.primeAudioElement}
            onSpeak={(t) => voice.speak(t)}
          />
        )}

        {activeTab === 'persona' && (
          <VoicePersonaView
            profile={profile}
            scheduleItems={scheduleItems}
            targetDate={targetDate}
            voiceName={voiceName}
            activeTtsModel={voice.activeTtsModel}
            isSpeaking={voice.isSpeaking}
            isSynthesizing={voice.isSynthesizing}
            onChangeVoiceName={setVoiceName}
            onSaveProfile={updateProfileSettings}
            onTestVoice={(t) => voice.speak(t)}
          />
        )}
      </main>

      {/* Quiet Account Footer */}
      <footer className="max-w-[1380px] w-full mx-auto px-6 md:px-10 py-4 border-t border-[#1E2633] flex flex-wrap items-center justify-between gap-4 text-xs text-[#8B95A5]">
        <span>
          {profile?.displayName || user.displayName || 'Operator'} · {user.email}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <PWAInstallButton compact />
          {interactions.length === 0 && scheduleItems.length === 0 && !loadingData && (
            <button
              type="button"
              onClick={handleSeedBaseline}
              disabled={seeding}
              className="text-[#C9A461] hover:underline whitespace-nowrap"
            >
              {seeding ? 'Loading Baseline...' : 'Load Starter Baseline'}
            </button>
          )}
          <button
            type="button"
            onClick={signOutUser}
            className="inline-flex items-center gap-1.5 text-[#8B95A5] hover:text-[#ECEFF4] whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Disconnect Session
          </button>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
