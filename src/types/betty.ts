export type InteractionCategory = 'person' | 'task' | 'environment';
export type ReactionLevel = 'energized' | 'steady' | 'neutral' | 'strained' | 'exhausted';
export type CognitiveLoad = 'deep_focus' | 'collaborative' | 'admin' | 'recovery';
export type ScheduleStatus = 'pending' | 'in_progress' | 'completed' | 'deferred';
export type BrainstormMode = 'evaluate' | 'brainstorm' | 'qa' | 'voice_command';
export type InsightCategory =
  | 'energy_drain'
  | 'productivity_peak'
  | 'schedule_strategy'
  | 'relationship_boundary';
export type InsightStatus = 'active' | 'applied' | 'dismissed';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  workHoursStart: string;
  workHoursEnd: string;
  focusPeakHours: string;
  personalContext: string;
  autoSpeak: boolean;
  voiceRate: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InteractionLog {
  id: string;
  ownerId: string;
  subject: string;
  category: InteractionCategory;
  reaction: ReactionLevel;
  energyDelta: number;
  productivityScore: number;
  hourOfDay: number;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScheduleItem {
  id: string;
  ownerId: string;
  title: string;
  scheduledDate: string;
  startTime: string;
  durationMin: number;
  cognitiveLoad: CognitiveLoad;
  personInvolved: string;
  status: ScheduleStatus;
  rationale: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BrainstormNote {
  id: string;
  ownerId: string;
  mode: BrainstormMode;
  prompt: string;
  response: string;
  verdict: string;
  pinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LearnedInsight {
  id: string;
  ownerId: string;
  title: string;
  advice: string;
  category: InsightCategory;
  triggerSubject: string;
  status: InsightStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GroundedSource {
  title: string;
  uri: string;
}

export interface SubjectEnergySummary {
  subject: string;
  category: InteractionCategory;
  occurrences: number;
  avgEnergyDelta: number;
  avgProductivity: number;
  exhaustionRate: number;
  netImpactScore: number;
  classification: 'energizing' | 'steady' | 'draining' | 'exhausting';
}

export interface HourlyProductivityPoint {
  hour: number;
  label: string;
  avgProductivity: number;
  avgEnergyDelta: number;
  sampleCount: number;
}

export interface ScheduleOptimizationProposal {
  summaryAdvice: string;
  optimizedBlocks: Array<{
    id: string;
    title: string;
    oldStartTime: string;
    startTime: string;
    durationMin: number;
    cognitiveLoad: CognitiveLoad;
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
