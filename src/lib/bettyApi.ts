import type {
  GroundedSource,
  InsightCategory,
  InteractionCategory,
  InteractionLog,
  ReactionLevel,
  ScheduleItem,
  UserProfile,
} from '../types/betty';

interface ContextPayload {
  profile: UserProfile | null;
  interactions: InteractionLog[];
  scheduleItems: ScheduleItem[];
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data as T;
}

export interface PhoneActionPayload {
  actionType: 'call' | 'sms' | 'email' | 'calendar';
  target: string;
  subject?: string;
  body?: string;
  scheduledDate?: string;
  startTime?: string;
  durationMin?: number;
}

export interface PhoneNotifyPayload {
  title: string;
  message: string;
  delayOrAt?: string;
  scheduledDate?: string;
  startTime?: string;
}

export interface SpotifyActionPayload {
  action: 'play' | 'pause' | 'resume' | 'next' | 'previous' | 'stop' | 'volume';
  query?: string;
  volumePercent?: number;
}

export interface CommandResult {
  intent:
    | 'log_interaction'
    | 'add_task'
    | 'optimize_schedule'
    | 'phone_notification'
    | 'phone_action'
    | 'spotify_action'
    | 'brainstorm_qa'
    | 'advise';
  revealPanel?: 'none' | 'stats' | 'schedule';
  spokenReply: string;
  writtenBrief: string;
  verdict: string;
  interactionPayload?: {
    subject: string;
    category: InteractionCategory;
    reaction: ReactionLevel;
    energyDelta: number;
    productivityScore: number;
    hourOfDay: number;
    notes: string;
  };
  taskPayload?: {
    title: string;
    scheduledDate: string;
    startTime: string;
    durationMin: number;
    cognitiveLoad: 'deep_focus' | 'collaborative' | 'admin' | 'recovery';
    personInvolved: string;
    rationale: string;
  };
  phoneActionPayload?: PhoneActionPayload;
  phoneNotifyPayload?: PhoneNotifyPayload;
  spotifyActionPayload?: SpotifyActionPayload;
}

export function sendBettyCommand(
  command: string,
  currentDate: string,
  ctx: ContextPayload & { history?: Array<{ role: string; text: string }> }
): Promise<CommandResult> {
  return postJson<CommandResult>('/api/betty/command', {
    command,
    currentDate,
    ...ctx,
  });
}

export interface BrainstormResult {
  response: string;
  verdict: string;
  spokenSummary: string;
}

export function askBettyBrainstorm(
  prompt: string,
  mode: 'evaluate' | 'brainstorm' | 'qa',
  history: Array<{ role: string; text: string }>,
  ctx: ContextPayload
): Promise<BrainstormResult> {
  return postJson<BrainstormResult>('/api/betty/brainstorm', {
    prompt,
    mode,
    history,
    ...ctx,
  });
}

export interface ResearchTeachResult {
  response: string;
  verdict: string;
  spokenSummary: string;
  sources: GroundedSource[];
}

export function askBettyResearchTeach(
  topic: string,
  goal: string,
  history: Array<{ role: string; text: string }>,
  profile: UserProfile | null
): Promise<ResearchTeachResult> {
  return postJson<ResearchTeachResult>('/api/betty/research-teach', {
    topic,
    goal,
    history,
    profile,
  });
}

export interface OptimizeScheduleApiResult {
  summaryAdvice: string;
  optimizedBlocks: Array<{
    id: string;
    startTime: string;
    durationMin: number;
    rationale: string;
  }>;
  suggestedRecoveryBlock?: {
    include: boolean;
    title: string;
    startTime: string;
    durationMin: number;
    rationale: string;
  };
}

export function optimizeScheduleWithBetty(
  targetDate: string,
  ctx: ContextPayload
): Promise<OptimizeScheduleApiResult> {
  return postJson<OptimizeScheduleApiResult>('/api/betty/optimize-schedule', {
    targetDate,
    ...ctx,
  });
}

export interface PatternAnalysisResult {
  dailyBriefing: string;
  insights: Array<{
    title: string;
    advice: string;
    category: InsightCategory;
    triggerSubject: string;
  }>;
}

export function analyzePatternsWithBetty(ctx: ContextPayload): Promise<PatternAnalysisResult> {
  return postJson<PatternAnalysisResult>('/api/betty/analyze-patterns', ctx);
}

export interface SpeakResponse {
  audioBase64: string;
  mimeType: string;
  modelUsed: string;
  voiceName: string;
}

export function synthesizeBettySpeech(
  text: string,
  voiceName = 'Fenrir',
  styleOverride?: string
): Promise<SpeakResponse> {
  return postJson<SpeakResponse>('/api/betty/speak', {
    text,
    voiceName,
    styleOverride,
  });
}

export function transcribeAudioCommand(
  audioBase64: string,
  mimeType: string
): Promise<{ transcript: string }> {
  return postJson<{ transcript: string }>('/api/betty/transcribe', {
    audioBase64,
    mimeType,
  });
}

export interface PhoneNotifyApiResponse {
  ok: boolean;
  id: string;
  topic: string;
  scheduledTimeUnix: number;
  isScheduled: boolean;
}

export function sendPhoneNotification(payload: {
  topic: string;
  title?: string;
  message: string;
  delayOrAt?: string;
  unixTimestamp?: number;
  priority?: 'min' | 'low' | 'default' | 'high' | 'urgent';
}): Promise<PhoneNotifyApiResponse> {
  return postJson<PhoneNotifyApiResponse>('/api/betty/phone-notify', payload);
}
