import { useState } from 'react';
import { BookOpen, ExternalLink, Loader2, Mic, Pin, Send, Volume2 } from 'lucide-react';
import {
  askBettyBrainstorm,
  askBettyResearchTeach,
} from '../lib/bettyApi';
import type {
  BrainstormMode,
  BrainstormNote,
  GroundedSource,
  InteractionLog,
  ScheduleItem,
  UserProfile,
} from '../types/betty';

type StudioTab = 'evaluate' | 'brainstorm' | 'qa' | 'research_teach';

interface ExchangeItem {
  id: string;
  mode: StudioTab;
  prompt: string;
  response: string;
  verdict: string;
  spokenSummary: string;
  sources?: GroundedSource[];
}

interface BrainstormViewProps {
  profile: UserProfile | null;
  interactions: InteractionLog[];
  scheduleItems: ScheduleItem[];
  savedNotes: BrainstormNote[];
  autoSpeak: boolean;
  isListening: boolean;
  onStartVoice: (cb: (transcript: string) => void) => void;
  onPrimeAudio?: () => void;
  onSpeak: (text: string) => void;
  onSaveNote: (note: {
    mode: BrainstormMode;
    prompt: string;
    response: string;
    verdict: string;
    pinned?: boolean;
  }) => Promise<void>;
  onTogglePin: (id: string, currentPinned: boolean) => Promise<void>;
}

const MODE_META: Array<{ id: StudioTab; label: string; placeholder: string }> = [
  {
    id: 'research_teach',
    label: 'Research & Teach',
    placeholder:
      'Ask Betty to research a topic and teach it from first principles until you master it...',
  },
  {
    id: 'evaluate',
    label: 'Evaluate Idea',
    placeholder:
      'Present a decision, pitch, or strategy for Betty to stress-test toughly before yielding...',
  },
  {
    id: 'brainstorm',
    label: 'Brainstorm',
    placeholder:
      'Explore a challenge or creative direction together to surface 3 distinct angles...',
  },
  {
    id: 'qa',
    label: 'Direct Q&A',
    placeholder: 'Ask a direct question for concise first-principles synthesis...',
  },
];

export function BrainstormView({
  profile,
  interactions,
  scheduleItems,
  savedNotes,
  autoSpeak,
  isListening,
  onStartVoice,
  onPrimeAudio,
  onSpeak,
  onSaveNote,
  onTogglePin,
}: BrainstormViewProps) {
  const [mode, setMode] = useState<StudioTab>('research_teach');
  const [prompt, setPrompt] = useState('');
  const [learningGoal, setLearningGoal] = useState('Master the mechanism and explain it with quiet confidence');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionExchanges, setSessionExchanges] = useState<ExchangeItem[]>([]);

  const activeMeta = MODE_META.find((m) => m.id === mode) || MODE_META[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || loading) return;
    onPrimeAudio?.();
    const userText = prompt.trim();
    setLoading(true);
    setError(null);

    const history = sessionExchanges.flatMap((ex) => [
      { role: 'User', text: ex.prompt },
      { role: 'Betty', text: ex.response },
    ]);

    try {
      if (mode === 'research_teach') {
        const res = await askBettyResearchTeach(userText, learningGoal, history, profile);
        const item: ExchangeItem = {
          id: `${Date.now()}`,
          mode,
          prompt: userText,
          response: res.response,
          verdict: res.verdict,
          spokenSummary: res.spokenSummary,
          sources: res.sources,
        };
        setSessionExchanges((prev) => [item, ...prev]);
        setPrompt('');
        await onSaveNote({
          mode: 'qa',
          prompt: userText,
          response: res.response,
          verdict: res.verdict,
          pinned: false,
        });
        if (autoSpeak && res.spokenSummary) {
          onSpeak(res.spokenSummary);
        }
      } else {
        const res = await askBettyBrainstorm(userText, mode, history, {
          profile,
          interactions,
          scheduleItems,
        });
        const item: ExchangeItem = {
          id: `${Date.now()}`,
          mode,
          prompt: userText,
          response: res.response,
          verdict: res.verdict,
          spokenSummary: res.spokenSummary,
        };
        setSessionExchanges((prev) => [item, ...prev]);
        setPrompt('');
        await onSaveNote({
          mode,
          prompt: userText,
          response: res.response,
          verdict: res.verdict,
          pinned: false,
        });
        if (autoSpeak && res.spokenSummary) {
          onSpeak(res.spokenSummary);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Betty.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-[#ECEFF4]">
              Research, Teaching &amp; Tough Evaluation
            </h2>
            <p className="text-sm text-[#8B95A5] mt-0.5">
              Grounded research, first-principles instruction for lasting confidence, and rigorous decision testing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0B0E13] border border-[#1E2633] rounded-lg shrink-0">
            {MODE_META.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === tab.id
                    ? 'bg-[#C9A461] text-[#0B0E13]'
                    : 'text-[#8B95A5] hover:text-[#ECEFF4]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {mode === 'research_teach' && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <label className="text-xs font-medium text-[#8B95A5] shrink-0">
              Mastery Target
            </label>
            <input
              type="text"
              value={learningGoal}
              onChange={(e) => setLearningGoal(e.target.value)}
              className="flex-1 px-3 py-1.5 text-xs bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] focus:outline-none focus:border-[#C9A461]"
            />
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={activeMeta.placeholder}
            className="w-full px-4 py-3 text-sm bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4] placeholder-[#677284] focus:outline-none focus:border-[#C9A461] resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onStartVoice((t) => setPrompt((prev) => (prev ? `${prev} ${t}` : t)))}
              disabled={isListening || loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-[#1E2633] rounded-lg text-[#ECEFF4] hover:bg-[#19212E] transition-colors whitespace-nowrap shrink-0"
            >
              <Mic className="w-3.5 h-3.5 text-[#C9A461]" />
              {isListening ? 'Listening...' : 'Dictate Query'}
            </button>

            <button
              type="submit"
              disabled={!prompt.trim() || loading}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Evaluating...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  {mode === 'research_teach' ? 'Research & Teach Me' : 'Run Analysis'}
                </>
              )}
            </button>
          </div>
        </form>

        {error && (
          <p className="text-xs text-[#F87171] bg-[#7F1D1D]/25 border border-[#EF4444]/30 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
      </div>

      {sessionExchanges.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-base font-semibold text-[#ECEFF4]">Active Session</h3>
          {sessionExchanges.map((ex) => (
            <article
              key={ex.id}
              className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-[#8B95A5]">
                    {ex.mode === 'research_teach' ? 'Research & Teaching' : ex.mode} · Query
                  </div>
                  <h4 className="text-base font-semibold text-[#ECEFF4]">{ex.prompt}</h4>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onSpeak(
                      ex.response.replace(/[#*`]/g, '').slice(0, 1500) ||
                        ex.spokenSummary ||
                        ex.verdict
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#1E2633] rounded-lg text-[#ECEFF4] hover:bg-[#19212E] transition-colors whitespace-nowrap shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[#C9A461]" />
                  Listen
                </button>
              </div>

              <div className="text-sm text-[#CBD2DC] leading-relaxed whitespace-pre-line">
                {ex.response}
              </div>

              <div className="pt-3 border-t border-[#1E2633] flex flex-col gap-2">
                <div className="text-xs font-medium text-[#C9A461]">
                  Core Anchor: {ex.verdict}
                </div>
                {ex.sources && ex.sources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1">
                    <span className="text-xs text-[#8B95A5] inline-flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5" />
                      Sources:
                    </span>
                    {ex.sources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-[#C9A461] hover:underline inline-flex items-center gap-1 max-w-xs truncate"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-4">
        <div className="flex items-baseline justify-between">
          <h3 className="text-base font-semibold text-[#ECEFF4]">
            Persisted Knowledge &amp; Evaluations
          </h3>
          <span className="text-xs text-[#8B95A5] font-mono tabular-nums">
            {savedNotes.length} entries
          </span>
        </div>

        {savedNotes.length === 0 ? (
          <p className="text-sm text-[#8B95A5] py-4">
            Your research notes, tough evaluations, and brainstorm sessions are stored here across sessions.
          </p>
        ) : (
          <div className="divide-y divide-[#1E2633]">
            {savedNotes.slice(0, 12).map((note) => (
              <div key={note.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-xs text-[#8B95A5] font-mono">
                      {note.mode.replace('_', ' ')} {note.pinned ? '· Pinned' : ''}
                    </div>
                    <p className="text-sm font-medium text-[#ECEFF4] mt-0.5">{note.prompt}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSpeak(note.verdict || note.response.slice(0, 350))}
                      className="p-1.5 text-[#8B95A5] hover:text-[#C9A461] border border-[#1E2633] rounded-md"
                      title="Play spoken summary"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onTogglePin(note.id, note.pinned)}
                      className={`p-1.5 border rounded-md transition-colors ${
                        note.pinned
                          ? 'bg-[#C9A461] text-[#0B0E13] border-[#C9A461]'
                          : 'text-[#8B95A5] border-[#1E2633] hover:text-[#ECEFF4]'
                      }`}
                      title={note.pinned ? 'Unpin note' : 'Pin note'}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[#8B95A5] leading-relaxed line-clamp-3">
                  {note.verdict ? `${note.verdict} — ` : ''}
                  {note.response}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
