import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Music2,
  Pause,
  Play,
  Radio,
  Send,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { AcousticCore } from './AcousticCore';
import type { MusicTrack } from '../hooks/useMusicPlayer';
import type { CommandResult } from '../lib/bettyApi';

export interface ConversationTurn {
  id: string;
  role: 'user' | 'betty';
  text: string;
  verdict?: string;
  intent?: CommandResult['intent'];
  spokenReply?: string;
  phoneActionPayload?: CommandResult['phoneActionPayload'];
  phoneNotifyStatus?: { ok: boolean; text: string } | null;
  spotifyUrl?: string;
  timestamp: string;
}

interface CommandConsoleProps {
  isListening: boolean;
  isTranscribing: boolean;
  isSpeaking: boolean;
  isSynthesizing: boolean;
  isProcessing: boolean;
  voiceError: string | null;
  convoMode: boolean;
  conversation: ConversationTurn[];
  currentTrack: MusicTrack | null;
  isMusicPlaying: boolean;
  musicVolume: number;
  spotifySearchUrl: string;
  onOpenPhoneSetup?: () => void;
  onSubmitCommand: (text: string) => void;
  onToggleListen: () => void;
  onToggleConvoMode: () => void;
  onClearConversation: () => void;
  onSpeakText: (text: string) => void;
  onStopSpeaking: () => void;
  onMusicTogglePlay: () => void;
  onMusicNext: () => void;
  onMusicPrev: () => void;
  onMusicVolume: (pct: number) => void;
  onMusicStop: () => void;
}

const SUGGESTED_PROMPTS = [
  "I'm about to do that meeting again",
  'Play Miles Davis',
  'What is on my schedule today?',
  'Remind me on my phone in 15 minutes',
];

export function CommandConsole({
  isListening,
  isTranscribing,
  isSpeaking,
  isSynthesizing,
  isProcessing,
  voiceError,
  convoMode,
  conversation,
  currentTrack,
  isMusicPlaying,
  musicVolume,
  spotifySearchUrl,
  onOpenPhoneSetup,
  onSubmitCommand,
  onToggleListen,
  onToggleConvoMode,
  onClearConversation,
  onSpeakText,
  onStopSpeaking,
  onMusicTogglePlay,
  onMusicNext,
  onMusicPrev,
  onMusicVolume,
  onMusicStop,
}: CommandConsoleProps) {
  const [input, setInput] = useState('');
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [conversation.length, isProcessing]);

  const coreMode = isListening
    ? 'listening'
    : isProcessing || isTranscribing || isSynthesizing
      ? 'processing'
      : isSpeaking
        ? 'speaking'
        : 'idle';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isProcessing) return;
    onSubmitCommand(input.trim());
    setInput('');
  };

  const stateLabel = isListening
    ? convoMode
      ? 'Live Convo · Listening'
      : 'Listening'
    : isTranscribing
      ? 'Transcribing'
      : isProcessing
        ? 'Thinking'
        : isSpeaking
          ? convoMode
            ? 'Live Convo · Speaking'
            : 'Speaking'
          : convoMode
            ? 'Live Convo · Ready'
            : 'At your service';

  return (
    <section className="bg-[#0E131B] border border-[#1E2633] rounded-xl p-6 md:p-10 space-y-7">
      {/* Centered Jarvis Core Focal Anchor */}
      <div className="flex flex-col items-center text-center space-y-3">
        <button
          type="button"
          onClick={onToggleListen}
          disabled={isTranscribing || isProcessing}
          className="rounded-full p-2 hover:bg-[#141B26] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C9A461]"
          title={isListening ? 'Stop listening' : 'Speak to Betty'}
        >
          <AcousticCore mode={coreMode} size={conversation.length > 0 ? 132 : 168} />
        </button>

        <div className="space-y-1">
          <div className="text-xs font-mono text-[#C9A461] tracking-wide">
            {stateLabel}
          </div>
          {conversation.length === 0 && (
            <>
              <h1 className="text-2xl md:text-3xl font-semibold text-[#ECEFF4] tracking-tight">
                Betty
              </h1>
              <p className="text-sm text-[#8B95A5] max-w-md mx-auto">
                Speak or write to think through problems, play music, or summon your stats and schedule on request.
              </p>
            </>
          )}
        </div>
      </div>

      {/* Slim Now Playing Strip (Appears only when music is active) */}
      {(currentTrack || spotifySearchUrl) && (
        <div className="bg-[#0B0E13] border border-[#1E2633] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {currentTrack?.artworkUrl ? (
              <img
                src={currentTrack.artworkUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded object-cover shrink-0 border border-[#1E2633]"
              />
            ) : (
              <div className="w-10 h-10 rounded bg-[#151C28] border border-[#1E2633] flex items-center justify-center shrink-0">
                <Music2 className="w-4 h-4 text-[#C9A461]" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#ECEFF4] truncate">
                {currentTrack ? currentTrack.title : 'Music Ready'}
              </div>
              <div className="text-xs text-[#8B95A5] truncate">
                {currentTrack ? currentTrack.artist : 'Open directly in Spotify'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {currentTrack && (
              <>
                <button
                  type="button"
                  onClick={onMusicPrev}
                  className="p-1.5 rounded-md border border-[#1E2633] text-[#ECEFF4] hover:bg-[#19212E]"
                  title="Previous track"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onMusicTogglePlay}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#C9A461] text-[#0B0E13] text-xs font-medium hover:bg-[#D7B679] whitespace-nowrap"
                >
                  {isMusicPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Play
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onMusicNext}
                  className="p-1.5 rounded-md border border-[#1E2633] text-[#ECEFF4] hover:bg-[#19212E]"
                  title="Next track"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={musicVolume}
                  onChange={(e) => onMusicVolume(Number(e.target.value))}
                  aria-label="Music volume"
                  className="w-20 accent-[#C9A461] hidden sm:block"
                />
              </>
            )}

            {(currentTrack?.spotifyUrl || spotifySearchUrl) && (
              <a
                href={currentTrack?.spotifyUrl || spotifySearchUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#1E2633] rounded-md text-[#1DB954] hover:bg-[#19212E] whitespace-nowrap"
              >
                Open in Spotify
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            <button
              type="button"
              onClick={onMusicStop}
              className="p-1.5 rounded-md text-[#8B95A5] hover:text-[#ECEFF4]"
              title="Close music bar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Conversation Dialogue Stream */}
      {conversation.length > 0 && (
        <div className="border-t border-[#1E2633] pt-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs font-mono text-[#677284]">
              Dialogue · {conversation.length}{' '}
              {conversation.length === 1 ? 'exchange' : 'exchanges'}
            </span>
            <button
              type="button"
              onClick={onClearConversation}
              className="inline-flex items-center gap-1.5 text-xs text-[#8B95A5] hover:text-[#ECEFF4] transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>

          <div className="max-h-[380px] overflow-y-auto space-y-3 pr-1">
            {conversation.map((turn) => (
              <div
                key={turn.id}
                className={`rounded-lg px-4 py-3.5 space-y-2 ${
                  turn.role === 'user'
                    ? 'bg-[#0B0E13] border border-[#1A212D] ml-auto max-w-2xl'
                    : 'bg-[#121822] border border-[#1E2633] mr-auto max-w-3xl'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span
                    className={`text-xs font-mono ${
                      turn.role === 'user' ? 'text-[#8B95A5]' : 'text-[#C9A461]'
                    }`}
                  >
                    {turn.role === 'user' ? 'You' : 'Betty'}
                  </span>
                  <div className="flex items-center gap-3">
                    {turn.role === 'betty' && (
                      <button
                        type="button"
                        onClick={() => onSpeakText(turn.spokenReply || turn.text)}
                        disabled={isSynthesizing}
                        className="inline-flex items-center gap-1.5 text-xs text-[#CBD2DC] hover:text-[#ECEFF4] transition-colors whitespace-nowrap"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[#C9A461]" />
                        Listen
                      </button>
                    )}
                    <span className="text-xs font-mono text-[#677284]">{turn.timestamp}</span>
                  </div>
                </div>

                <p className="text-sm text-[#DCE2EC] leading-relaxed whitespace-pre-line">
                  {turn.text}
                </p>

                {turn.role === 'betty' && turn.spotifyUrl && (
                  <div className="pt-1">
                    <a
                      href={turn.spotifyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1DB954] text-[#0B0E13] rounded-md hover:bg-[#1ED760] whitespace-nowrap"
                    >
                      Open in Spotify
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                {turn.role === 'betty' && turn.phoneActionPayload && (
                  <PhoneActionLauncher payload={turn.phoneActionPayload} />
                )}

                {turn.role === 'betty' &&
                  turn.intent === 'phone_notification' &&
                  turn.phoneNotifyStatus && (
                    <div className="pt-1 flex flex-wrap items-center gap-3">
                      <span
                        className={`text-xs px-3 py-1.5 rounded-lg border ${
                          turn.phoneNotifyStatus.ok
                            ? 'text-[#4ADE80] bg-[#14532D]/20 border-[#22C55E]/30'
                            : 'text-[#FBBF24] bg-[#78350F]/20 border-[#F59E0B]/30'
                        }`}
                      >
                        {turn.phoneNotifyStatus.text}
                      </span>
                      {!turn.phoneNotifyStatus.ok && onOpenPhoneSetup && (
                        <button
                          type="button"
                          onClick={onOpenPhoneSetup}
                          className="px-3.5 py-1.5 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] whitespace-nowrap"
                        >
                          Connect Phone Channel
                        </button>
                      )}
                    </div>
                  )}
              </div>
            ))}

            {isProcessing && (
              <div className="rounded-lg border border-[#1E2633] bg-[#121822] px-4 py-3 flex items-center gap-2.5 text-xs font-mono text-[#C9A461] max-w-xs">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Evaluating...
              </div>
            )}
            <div ref={threadEndRef} />
          </div>
        </div>
      )}

      {voiceError && (
        <p className="text-xs text-[#FBBF24] bg-[#78350F]/20 border border-[#F59E0B]/30 rounded-lg px-3 py-2">
          {voiceError}
        </p>
      )}

      {/* Unified Jarvis Command Bar */}
      <div className="space-y-3 pt-2 border-t border-[#1E2633]">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Speak or type to Betty..."
            className="flex-1 px-4 py-3 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] placeholder-[#677284] focus:outline-none focus:border-[#C9A461]"
          />

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={!input.trim() || isProcessing}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium bg-[#1A2230] text-[#ECEFF4] border border-[#2A3548] rounded-lg hover:bg-[#232D3F] transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              {isProcessing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Send
            </button>

            <button
              type="button"
              onClick={onToggleListen}
              disabled={isTranscribing || isProcessing}
              className={`inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isListening
                  ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                  : 'bg-[#C9A461] text-[#0B0E13] hover:bg-[#D7B679]'
              } disabled:opacity-50`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-4 h-4" />
                  Stop
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  Speak
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleConvoMode}
              className={`inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap ${
                convoMode
                  ? 'bg-[#1D283A] border-[#C9A461] text-[#C9A461]'
                  : 'border-[#1E2633] text-[#ECEFF4] hover:bg-[#19212E]'
              }`}
              title="Hands-free continuous conversation loop"
            >
              <Radio className="w-4 h-4" />
              {convoMode ? 'Live Convo: On' : 'Live Convo'}
            </button>

            {(isSpeaking || isSynthesizing) && (
              <button
                type="button"
                onClick={onStopSpeaking}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium border border-[#1E2633] text-[#ECEFF4] hover:bg-[#19212E] transition-colors whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                Mute
              </button>
            )}
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {SUGGESTED_PROMPTS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => onSubmitCommand(cmd)}
              disabled={isProcessing}
              className="text-xs text-[#8B95A5] hover:text-[#ECEFF4] bg-[#0B0E13] hover:bg-[#161D29] border border-[#1E2633] rounded-md px-3 py-1.5 transition-colors whitespace-nowrap"
            >
              {cmd}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function PhoneActionLauncher({
  payload,
}: {
  payload: NonNullable<CommandResult['phoneActionPayload']>;
}) {
  const cleanTarget = (payload.target || '').trim();
  const isPhoneNumber = /^[+\d][\d\s().-]{2,}$/.test(cleanTarget);
  const isEmailAddress = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTarget);

  const handleTrigger = () => {
    if (payload.actionType === 'call') {
      if (isPhoneNumber) {
        window.location.href = `tel:${cleanTarget.replace(/[^\d+]/g, '')}`;
      } else {
        window.location.href = 'tel:';
      }
    } else if (payload.actionType === 'sms') {
      const recipient = isPhoneNumber ? cleanTarget.replace(/[^\d+]/g, '') : '';
      const bodyParam = payload.body ? `?body=${encodeURIComponent(payload.body)}` : '';
      window.location.href = `sms:${recipient}${bodyParam}`;
    } else if (payload.actionType === 'email') {
      const params = new URLSearchParams();
      if (payload.subject) params.set('subject', payload.subject);
      if (payload.body) params.set('body', payload.body);
      const recipient = isEmailAddress ? cleanTarget : '';
      window.location.href = `mailto:${recipient}?${params.toString()}`;
    } else if (payload.actionType === 'calendar') {
      const dateStr = (payload.scheduledDate || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
      const timeStr = (payload.startTime || '09:00').replace(':', '') + '00';
      const startIso = `${dateStr}T${timeStr}`;
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Betty Intelligence//EN',
        'BEGIN:VEVENT',
        `DTSTART:${startIso}`,
        `SUMMARY:${payload.subject || cleanTarget || 'Betty Reminder'}`,
        `DESCRIPTION:${(payload.body || '').replace(/\n/g, '\\n')}`,
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'betty-event.ics';
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const label =
    payload.actionType === 'call'
      ? isPhoneNumber
        ? `Dial ${cleanTarget}`
        : `Open Dialer (${cleanTarget || 'Contact'})`
      : payload.actionType === 'sms'
        ? `Open SMS${cleanTarget ? ` (${cleanTarget})` : ' Draft'}`
        : payload.actionType === 'email'
          ? `Open Email${cleanTarget ? ` (${cleanTarget})` : ' Draft'}`
          : `Add "${payload.subject || cleanTarget || 'Reminder'}" to Phone Calendar`;

  return (
    <div className="pt-1 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={handleTrigger}
        className="px-3.5 py-1.5 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-md hover:bg-[#D7B679] transition-colors whitespace-nowrap"
      >
        {label}
      </button>
      {payload.body && (
        <span className="text-xs text-[#8B95A5] truncate max-w-md">
          Draft: &ldquo;{payload.body}&rdquo;
        </span>
      )}
    </div>
  );
}
