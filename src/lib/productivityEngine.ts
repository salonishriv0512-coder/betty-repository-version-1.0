import type {
  HourlyProductivityPoint,
  InteractionLog,
  ScheduleItem,
  ScheduleOptimizationProposal,
  SubjectEnergySummary,
  UserProfile,
} from '../types/betty';

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60;
  return h * 60 + m;
}

function formatHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function analyzeSubjectEnergy(interactions: InteractionLog[]): SubjectEnergySummary[] {
  const grouped = new Map<
    string,
    {
      subject: string;
      category: InteractionLog['category'];
      energySum: number;
      prodSum: number;
      exhaustedCount: number;
      count: number;
    }
  >();

  for (const log of interactions) {
    const key = `${log.category}::${log.subject.trim().toLowerCase()}`;
    const existing = grouped.get(key);
    const isStrained = log.reaction === 'strained' || log.reaction === 'exhausted';
    if (existing) {
      existing.energySum += log.energyDelta;
      existing.prodSum += log.productivityScore;
      existing.exhaustedCount += isStrained ? 1 : 0;
      existing.count += 1;
    } else {
      grouped.set(key, {
        subject: log.subject.trim(),
        category: log.category,
        energySum: log.energyDelta,
        prodSum: log.productivityScore,
        exhaustedCount: isStrained ? 1 : 0,
        count: 1,
      });
    }
  }

  const summaries: SubjectEnergySummary[] = [];
  for (const entry of grouped.values()) {
    const avgEnergyDelta = Number((entry.energySum / entry.count).toFixed(2));
    const avgProductivity = Number((entry.prodSum / entry.count).toFixed(1));
    const exhaustionRate = Number((entry.exhaustedCount / entry.count).toFixed(2));
    const netImpactScore = Number((entry.energySum - entry.exhaustedCount * 1.5).toFixed(2));

    let classification: SubjectEnergySummary['classification'] = 'steady';
    if (avgEnergyDelta >= 1.5) classification = 'energizing';
    else if (avgEnergyDelta <= -2 || exhaustionRate >= 0.6) classification = 'exhausting';
    else if (avgEnergyDelta < 0 || exhaustionRate >= 0.3) classification = 'draining';

    summaries.push({
      subject: entry.subject,
      category: entry.category,
      occurrences: entry.count,
      avgEnergyDelta,
      avgProductivity,
      exhaustionRate,
      netImpactScore,
      classification,
    });
  }

  return summaries.sort((a, b) => a.avgEnergyDelta - b.avgEnergyDelta);
}

export function computeHourlyProductivityCurve(
  interactions: InteractionLog[],
  startHour = 7,
  endHour = 21
): HourlyProductivityPoint[] {
  const buckets = new Map<number, { prodSum: number; energySum: number; count: number }>();
  for (let h = startHour; h <= endHour; h++) {
    buckets.set(h, { prodSum: 0, energySum: 0, count: 0 });
  }

  for (const log of interactions) {
    const h = Math.max(startHour, Math.min(endHour, log.hourOfDay));
    const bucket = buckets.get(h);
    if (bucket) {
      bucket.prodSum += log.productivityScore;
      bucket.energySum += log.energyDelta;
      bucket.count += 1;
    }
  }

  const result: HourlyProductivityPoint[] = [];
  for (let h = startHour; h <= endHour; h++) {
    const b = buckets.get(h)!;
    const avgProductivity = b.count > 0 ? Number((b.prodSum / b.count).toFixed(1)) : 0;
    const avgEnergyDelta = b.count > 0 ? Number((b.energySum / b.count).toFixed(1)) : 0;
    result.push({
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      avgProductivity,
      avgEnergyDelta,
      sampleCount: b.count,
    });
  }
  return result;
}

export function detectPeakWindow(
  curve: HourlyProductivityPoint[],
  fallbackPeak = '09:00-12:00'
): string {
  const populated = curve.filter((p) => p.sampleCount > 0);
  if (populated.length < 2) return fallbackPeak;
  const best = [...populated].sort((a, b) => b.avgProductivity - a.avgProductivity)[0];
  const start = String(best.hour).padStart(2, '0') + ':00';
  const end = String(Math.min(22, best.hour + 2)).padStart(2, '0') + ':00';
  return `${start}-${end}`;
}

export function buildDeterministicScheduleProposal(
  scheduleItems: ScheduleItem[],
  interactions: InteractionLog[],
  profile: UserProfile | null,
  targetDate: string
): ScheduleOptimizationProposal {
  const pending = scheduleItems.filter(
    (item) => item.scheduledDate === targetDate && item.status !== 'completed'
  );
  const subjectEnergy = analyzeSubjectEnergy(interactions);
  const drainSet = new Set(
    subjectEnergy
      .filter((s) => s.classification === 'exhausting' || s.classification === 'draining')
      .map((s) => s.subject.toLowerCase())
  );

  const curve = computeHourlyProductivityCurve(interactions);
  const populated = curve.filter((p) => p.sampleCount > 0);
  const peakHour =
    populated.length > 0
      ? [...populated].sort((a, b) => b.avgProductivity - a.avgProductivity)[0].hour
      : parseHHMM(profile?.workHoursStart || '09:00') / 60;

  const workStartMin = parseHHMM(profile?.workHoursStart || '09:00');
  const workEndMin = parseHHMM(profile?.workHoursEnd || '18:00');
  const peakStartMin = Math.max(workStartMin, Math.round(peakHour) * 60);

  const isDrainingItem = (item: ScheduleItem) => {
    const titleLower = item.title.toLowerCase();
    const personLower = item.personInvolved.trim().toLowerCase();
    for (const trigger of drainSet) {
      if (
        (personLower && personLower.includes(trigger)) ||
        titleLower.includes(trigger)
      ) {
        return true;
      }
    }
    return false;
  };

  const priorityRank = (item: ScheduleItem) => {
    if (item.cognitiveLoad === 'deep_focus') return 0;
    if (item.cognitiveLoad === 'collaborative' && !isDrainingItem(item)) return 1;
    if (item.cognitiveLoad === 'recovery') return 2;
    if (item.cognitiveLoad === 'admin') return 3;
    return 4; // draining collaborative at buffered end
  };

  const sorted = [...pending].sort((a, b) => priorityRank(a) - priorityRank(b));

  let cursor = Math.max(workStartMin, peakStartMin);
  let hasDrainTrigger = false;
  let recoveryInsertTime = '';
  let recoveryTriggerName = '';

  const optimizedBlocks: ScheduleOptimizationProposal['optimizedBlocks'] = [];

  for (const item of sorted) {
    const draining = isDrainingItem(item);
    if (cursor + item.durationMin > workEndMin) {
      cursor = Math.max(workStartMin, workEndMin - item.durationMin);
    }

    const startTime = formatHHMM(cursor);
    let rationale = 'Aligned with your baseline stamina window.';
    if (item.cognitiveLoad === 'deep_focus') {
      rationale = `Placed in your high-focus window (${startTime}) before cognitive load accumulates.`;
    } else if (draining) {
      hasDrainTrigger = true;
      recoveryTriggerName = item.personInvolved || item.title;
      rationale = `Buffered outside peak focus hours because ${recoveryTriggerName} historically lowers energy reserves.`;
    } else if (item.cognitiveLoad === 'admin') {
      rationale = 'Sequenced in a lower-demand window to preserve peak hours for deep work.';
    }

    optimizedBlocks.push({
      id: item.id,
      title: item.title,
      oldStartTime: item.startTime,
      startTime,
      durationMin: item.durationMin,
      cognitiveLoad: item.cognitiveLoad,
      rationale,
    });

    cursor += item.durationMin + (draining ? 20 : 10);
    if (draining && !recoveryInsertTime) {
      recoveryInsertTime = formatHHMM(cursor - 20);
    }
  }

  return {
    summaryAdvice: hasDrainTrigger
      ? `Deep work is anchored in your sharpest hours, while high-drain interaction (${recoveryTriggerName}) is buffered with a 20-minute recovery pause so exhaustion does not cascade.`
      : 'Your highest-demand focus blocks are anchored inside your empirical peak window, with lighter administrative work deferred to lower-strain hours.',
    optimizedBlocks,
    suggestedRecoveryBlock: hasDrainTrigger
      ? {
          include: true,
          title: 'Decompression & Reset Walk',
          startTime: recoveryInsertTime,
          durationMin: 20,
          rationale: `Scheduled immediately after ${recoveryTriggerName} to restore baseline composure and prevent afternoon drift.`,
        }
      : undefined,
  };
}
