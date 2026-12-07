import type { ScheduleItem } from '../types/betty';

export interface ScheduledAlertEntry {
  id: string;
  title: string;
  message: string;
  scheduledLabel: string;
  createdAt: string;
}

export interface PhoneNotifySettings {
  topic: string;
  leadMinutes: number;
  browserAlertsEnabled: boolean;
  scheduledLog: ScheduledAlertEntry[];
}

const STORAGE_KEY = 'betty_phone_notify_v1';

export function generatePrivateTopic(): string {
  const bytes = new Uint8Array(5);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const suffix = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `betty-${suffix}`;
}

export function loadPhoneNotifySettings(): PhoneNotifySettings {
  if (typeof window === 'undefined') {
    return {
      topic: '',
      leadMinutes: 10,
      browserAlertsEnabled: false,
      scheduledLog: [],
    };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PhoneNotifySettings>;
      return {
        topic: typeof parsed.topic === 'string' ? parsed.topic : '',
        leadMinutes: typeof parsed.leadMinutes === 'number' ? parsed.leadMinutes : 10,
        browserAlertsEnabled: Boolean(parsed.browserAlertsEnabled),
        scheduledLog: Array.isArray(parsed.scheduledLog) ? parsed.scheduledLog.slice(0, 15) : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    topic: '',
    leadMinutes: 10,
    browserAlertsEnabled: false,
    scheduledLog: [],
  };
}

export function savePhoneNotifySettings(settings: PhoneNotifySettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...settings,
        scheduledLog: settings.scheduledLog.slice(0, 15),
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function localDateTimeToUnix(dateStr: string, timeStr: string, subtractMinutes = 0): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(timeStr)) {
    return null;
  }
  const dt = new Date(`${dateStr}T${timeStr}:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return Math.floor((dt.getTime() - subtractMinutes * 60_000) / 1000);
}

export async function dispatchPhoneAlert(params: {
  topic: string;
  title: string;
  message: string;
  delayOrAt?: string;
  unixTimestamp?: number;
  scheduledLabel: string;
}): Promise<ScheduledAlertEntry> {
  const cleanTopic = params.topic.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanTopic)) {
    throw new Error(
      'Phone channel topic must be 4-64 characters using only letters, numbers, hyphens, or underscores.'
    );
  }

  const cleanMessage = params.message.trim().slice(0, 1000);
  if (!cleanMessage) {
    throw new Error('Notification message is required.');
  }

  const cleanTitle = (params.title || 'Betty Reminder')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 120);

  const headers: Record<string, string> = {
    Title: cleanTitle || 'Betty Reminder',
    Priority: 'default',
    Tags: 'bell',
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof params.unixTimestamp === 'number' && Number.isFinite(params.unixTimestamp)) {
    const ts = Math.floor(params.unixTimestamp);
    const diffSec = ts - nowSec;
    if (diffSec < -60) {
      throw new Error('Target notification time is already in the past.');
    }
    if (diffSec > 259200) {
      throw new Error(
        'Free timed push supports up to 72 hours ahead. Use Export Day Alarms (.ics) for longer-range reminders.'
      );
    }
    if (diffSec >= 10) {
      headers.Delay = String(ts);
    }
  } else if (
    params.delayOrAt &&
    params.delayOrAt.trim() &&
    params.delayOrAt.trim().toLowerCase() !== 'now'
  ) {
    const cleanDelay = params.delayOrAt.trim().toLowerCase();
    if (!/^[0-9]{1,4}[smhd]$/.test(cleanDelay)) {
      throw new Error('Delay must use a valid duration like 15m, 2h, 30s, or 1d.');
    }
    headers.Delay = cleanDelay;
  }

  const res = await fetch(`https://ntfy.sh/${encodeURIComponent(cleanTopic)}`, {
    method: 'POST',
    headers,
    body: cleanMessage,
  });

  const rawText = await res.text();
  let parsed: { id?: string; error?: string } = {};
  try {
    parsed = JSON.parse(rawText) as { id?: string; error?: string };
  } catch {
    // ignore non-json response
  }

  if (!res.ok) {
    throw new Error(parsed.error || rawText || `Notification relay failed (${res.status})`);
  }

  const entry: ScheduledAlertEntry = {
    id: parsed.id || `${Date.now()}`,
    title: cleanTitle,
    message: cleanMessage,
    scheduledLabel: params.scheduledLabel,
    createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };

  const current = loadPhoneNotifySettings();
  savePhoneNotifySettings({
    ...current,
    topic: cleanTopic,
    scheduledLog: [entry, ...current.scheduledLog].slice(0, 15),
  });

  return entry;
}

export function exportDayCalendarAlarmsIcs(
  items: ScheduleItem[],
  leadMinutes: number,
  targetDate: string
): number {
  const pending = items.filter((i) => i.scheduledDate === targetDate && i.status !== 'completed');
  if (pending.length === 0) return 0;

  const events = pending.map((item) => {
    const startDt = new Date(`${item.scheduledDate}T${item.startTime}:00`);
    const endDt = new Date(startDt.getTime() + item.durationMin * 60_000);
    const fmt = (d: Date) =>
      `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
        d.getDate()
      ).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(
        d.getMinutes()
      ).padStart(2, '0')}00`;

    return [
      'BEGIN:VEVENT',
      `UID:betty-${item.id}@betty.local`,
      `DTSTART:${fmt(startDt)}`,
      `DTEND:${fmt(endDt)}`,
      `SUMMARY:${item.title.replace(/[\r\n]/g, ' ')}`,
      `DESCRIPTION:${(item.rationale || item.cognitiveLoad.replace('_', ' ')).replace(/[\r\n]/g, ' ')}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:Upcoming: ${item.title.replace(/[\r\n]/g, ' ')}`,
      `TRIGGER:-PT${Math.max(1, leadMinutes)}M`,
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  });

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Betty Personal Intelligence//EN',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `betty-alerts-${targetDate}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  return pending.length;
}
