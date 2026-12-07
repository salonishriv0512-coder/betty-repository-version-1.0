import { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  CalendarPlus,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  Send,
  Smartphone,
} from 'lucide-react';
import {
  dispatchPhoneAlert,
  exportDayCalendarAlarmsIcs,
  generatePrivateTopic,
  loadPhoneNotifySettings,
  localDateTimeToUnix,
  savePhoneNotifySettings,
  type PhoneNotifySettings,
} from '../lib/phoneNotifications';
import type { ScheduleItem } from '../types/betty';

interface PhoneNotificationsPanelProps {
  scheduleItems: ScheduleItem[];
  targetDate: string;
}

export function PhoneNotificationsPanel({
  scheduleItems,
  targetDate,
}: PhoneNotificationsPanelProps) {
  const [settings, setSettings] = useState<PhoneNotifySettings>(() => loadPhoneNotifySettings());
  const [copiedTopic, setCopiedTopic] = useState(false);

  const [alertTitle, setAlertTitle] = useState('Betty Focus Check-In');
  const [alertMessage, setAlertMessage] = useState(
    'Protect your peak hours—step away from low-value noise and execute one priority block.'
  );
  const [timingMode, setTimingMode] = useState<'now' | '15m' | '30m' | '1h' | 'custom'>('15m');
  const [customDate, setCustomDate] = useState(targetDate);
  const [customTime, setCustomTime] = useState(() => {
    const d = new Date(Date.now() + 20 * 60_000);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });

  const [sending, setSending] = useState(false);
  const [syncingDay, setSyncingDay] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  useEffect(() => {
    setCustomDate(targetDate);
  }, [targetDate]);

  const updateSettings = (patch: Partial<PhoneNotifySettings>) => {
    const next: PhoneNotifySettings = { ...settings, ...patch };
    setSettings(next);
    savePhoneNotifySettings(next);
  };

  const handleGenerateTopic = () => {
    const fresh = generatePrivateTopic();
    updateSettings({ topic: fresh });
    setStatusMsg('Generated a private channel topic. Subscribe to it in the free ntfy phone app.');
    setErrorMsg(null);
  };

  const handleCopyTopic = async () => {
    if (!settings.topic.trim()) return;
    try {
      await navigator.clipboard.writeText(settings.topic.trim());
      setCopiedTopic(true);
      setTimeout(() => setCopiedTopic(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSendTest = async () => {
    if (!settings.topic.trim()) {
      setErrorMsg('Enter or generate a private channel topic first.');
      return;
    }
    setSending(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await dispatchPhoneAlert({
        topic: settings.topic.trim(),
        title: 'Betty Connected',
        message: 'Your phone is paired for free timed notifications.',
        delayOrAt: 'now',
        scheduledLabel: 'Immediate test',
      });
      setSettings(loadPhoneNotifySettings());
      setStatusMsg('Test notification dispatched to your phone.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send test notification.');
    } finally {
      setSending(false);
    }
  };

  const handleScheduleCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings.topic.trim()) {
      setErrorMsg('Enter or generate a private channel topic first.');
      return;
    }
    if (!alertMessage.trim()) return;

    setSending(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      let unixTimestamp: number | undefined;
      let delayOrAt: string | undefined;
      let scheduledLabel = 'Immediate';

      if (timingMode === 'custom') {
        const ts = localDateTimeToUnix(customDate, customTime, 0);
        if (!ts) throw new Error('Enter a valid date and time.');
        unixTimestamp = ts;
        scheduledLabel = `${customDate} ${customTime}`;
      } else if (timingMode !== 'now') {
        delayOrAt = timingMode;
        scheduledLabel = `In ${timingMode}`;
      }

      await dispatchPhoneAlert({
        topic: settings.topic.trim(),
        title: alertTitle.trim() || 'Betty Reminder',
        message: alertMessage.trim(),
        delayOrAt,
        unixTimestamp,
        scheduledLabel,
      });

      setSettings(loadPhoneNotifySettings());
      setStatusMsg(
        timingMode === 'now'
          ? 'Notification sent to your phone.'
          : `Timed notification queued (${scheduledLabel}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to schedule notification.');
    } finally {
      setSending(false);
    }
  };

  const handleSyncTodaysSchedule = async () => {
    if (!settings.topic.trim()) {
      setErrorMsg('Enter or generate a private channel topic first.');
      return;
    }
    const pending = scheduleItems.filter(
      (i) => i.scheduledDate === targetDate && i.status !== 'completed'
    );
    if (pending.length === 0) {
      setErrorMsg(`No pending blocks queued for ${targetDate}.`);
      return;
    }

    setSyncingDay(true);
    setErrorMsg(null);
    setStatusMsg(null);

    let queued = 0;
    let skippedPast = 0;
    const nowSec = Math.floor(Date.now() / 1000);

    try {
      for (const item of pending) {
        const ts = localDateTimeToUnix(item.scheduledDate, item.startTime, settings.leadMinutes);
        if (!ts || ts < nowSec + 10) {
          skippedPast++;
          continue;
        }
        await dispatchPhoneAlert({
          topic: settings.topic.trim(),
          title: `In ${settings.leadMinutes}m: ${item.title}`,
          message:
            item.rationale ||
            `${item.startTime} (${item.durationMin}m · ${item.cognitiveLoad.replace('_', ' ')})`,
          unixTimestamp: ts,
          scheduledLabel: `${item.scheduledDate} ${item.startTime} (-${settings.leadMinutes}m)`,
        });
        queued++;
      }

      setSettings(loadPhoneNotifySettings());
      if (queued === 0) {
        setErrorMsg(
          'All upcoming blocks on this date are already in the past or within 72h limit; try tomorrow or export .ics alarms.'
        );
      } else {
        setStatusMsg(
          `Queued ${queued} timed phone alert${queued === 1 ? '' : 's'} for ${targetDate}${
            skippedPast ? ` (${skippedPast} past blocks skipped)` : ''
          }.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync day schedule.');
    } finally {
      setSyncingDay(false);
    }
  };

  const handleExportIcs = () => {
    const count = exportDayCalendarAlarmsIcs(scheduleItems, settings.leadMinutes, targetDate);
    if (count === 0) {
      setErrorMsg(`No pending blocks found for ${targetDate}.`);
    } else {
      setErrorMsg(null);
      setStatusMsg(
        `Downloaded .ics calendar file with ${count} timed alarm${count === 1 ? '' : 's'}—open it on your phone to add native alerts.`
      );
    }
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPerm('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    if (perm === 'granted') {
      updateSettings({ browserAlertsEnabled: true });
      setStatusMsg('Local browser alerts enabled while Betty is open.');
    } else {
      updateSettings({ browserAlertsEnabled: false });
    }
  };

  return (
    <div className="bg-[#11161F] border border-[#1E2633] rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#ECEFF4] inline-flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#C9A461]" />
            Free Timed Phone Notifications
          </h3>
          <p className="text-xs text-[#8B95A5] mt-0.5">
            Pair with the free <strong className="text-[#ECEFF4]">ntfy</strong> iOS/Android app to receive scheduled alerts on your phone even when this tab is closed—zero cost, no account required.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportIcs}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#1E2633] rounded-lg text-[#ECEFF4] hover:bg-[#19212E] whitespace-nowrap shrink-0"
        >
          <CalendarPlus className="w-3.5 h-3.5 text-[#C9A461]" />
          Export Day Alarms (.ics)
        </button>
      </div>

      {/* Step 1: Private Topic Pairing */}
      <div className="bg-[#0B0E13] border border-[#1E2633] rounded-lg p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#CBD2DC] inline-flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-[#C9A461]" />
            1. Private Phone Channel Topic (ntfy.sh)
          </span>
          <span className="text-xs text-[#8B95A5]">
            Install free <span className="text-[#ECEFF4]">ntfy</span> app → tap + → paste this topic
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={settings.topic}
            onChange={(e) => updateSettings({ topic: e.target.value.replace(/\s+/g, '') })}
            placeholder="e.g. betty-9f4a21c8"
            className="flex-1 min-w-[200px] px-3 py-2 text-xs font-mono bg-[#11161F] border border-[#1E2633] rounded-lg text-[#ECEFF4] focus:outline-none focus:border-[#C9A461]"
          />
          <button
            type="button"
            onClick={handleGenerateTopic}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#1E2633] rounded-lg text-[#ECEFF4] hover:bg-[#19212E] whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#C9A461]" />
            Generate Topic
          </button>
          <button
            type="button"
            onClick={handleCopyTopic}
            disabled={!settings.topic.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#1E2633] rounded-lg text-[#ECEFF4] hover:bg-[#19212E] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            {copiedTopic ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedTopic ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={handleSendTest}
            disabled={sending || !settings.topic.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
            Send Test Ping
          </button>
        </div>
      </div>

      {/* Step 2: Timed Reminder Composer & Schedule Push */}
      <form onSubmit={handleScheduleCustom} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
        <div className="lg:col-span-4 space-y-1.5">
          <label className="text-xs font-medium text-[#CBD2DC]">Alert Title</label>
          <input
            type="text"
            value={alertTitle}
            onChange={(e) => setAlertTitle(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
          />
        </div>

        <div className="lg:col-span-5 space-y-1.5">
          <label className="text-xs font-medium text-[#CBD2DC]">Message</label>
          <input
            type="text"
            value={alertMessage}
            onChange={(e) => setAlertMessage(e.target.value)}
            className="w-full px-3 py-2 text-xs bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
          />
        </div>

        <div className="lg:col-span-3 space-y-1.5">
          <label className="text-xs font-medium text-[#CBD2DC]">Deliver</label>
          <select
            value={timingMode}
            onChange={(e) =>
              setTimingMode(e.target.value as 'now' | '15m' | '30m' | '1h' | 'custom')
            }
            className="w-full px-3 py-2 text-xs bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
          >
            <option value="now">Immediately</option>
            <option value="15m">In 15 minutes</option>
            <option value="30m">In 30 minutes</option>
            <option value="1h">In 1 hour</option>
            <option value="custom">Exact Date &amp; Time</option>
          </select>
        </div>

        {timingMode === 'custom' && (
          <div className="lg:col-span-6 grid grid-cols-2 gap-3">
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
            />
            <input
              type="time"
              value={customTime}
              onChange={(e) => setCustomTime(e.target.value)}
              className="px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#1E2633] rounded-lg text-[#ECEFF4]"
            />
          </div>
        )}

        <div className="lg:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#8B95A5]">
              Lead Time
              <select
                value={settings.leadMinutes}
                onChange={(e) => updateSettings({ leadMinutes: Number(e.target.value) })}
                className="px-2 py-1 text-xs font-mono bg-[#0B0E13] border border-[#1E2633] rounded text-[#ECEFF4]"
              >
                <option value={5}>5m before</option>
                <option value={10}>10m before</option>
                <option value={15}>15m before</option>
              </select>
            </label>

            <button
              type="button"
              onClick={handleSyncTodaysSchedule}
              disabled={syncingDay || !settings.topic.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1A2230] text-[#ECEFF4] border border-[#2A3548] rounded-lg hover:bg-[#232D3F] disabled:opacity-40 whitespace-nowrap"
            >
              {syncingDay ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BellRing className="w-3.5 h-3.5 text-[#C9A461]" />
              )}
              Queue Today&apos;s Schedule Alerts ({targetDate})
            </button>

            {browserPerm !== 'unsupported' && (
              <button
                type="button"
                onClick={() =>
                  settings.browserAlertsEnabled
                    ? updateSettings({ browserAlertsEnabled: false })
                    : handleEnableBrowserAlerts()
                }
                className="px-3 py-2 text-xs font-medium border border-[#1E2633] rounded-lg text-[#8B95A5] hover:text-[#ECEFF4] whitespace-nowrap"
              >
                {settings.browserAlertsEnabled && browserPerm === 'granted'
                  ? 'Browser Alerts: On'
                  : 'Enable Local Browser Alerts'}
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={sending || !settings.topic.trim() || !alertMessage.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#C9A461] text-[#0B0E13] rounded-lg hover:bg-[#D7B679] disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Schedule Phone Alert
          </button>
        </div>
      </form>

      {errorMsg && (
        <p className="text-xs text-[#F87171] bg-[#7F1D1D]/25 border border-[#EF4444]/30 rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}

      {statusMsg && (
        <p className="text-xs text-[#4ADE80] bg-[#14532D]/20 border border-[#22C55E]/30 rounded-lg px-3 py-2">
          {statusMsg}
        </p>
      )}

      {settings.scheduledLog.length > 0 && (
        <div className="pt-3 border-t border-[#1E2633] space-y-2">
          <div className="text-xs font-medium text-[#8B95A5]">Recently Dispatched Phone Alerts</div>
          <div className="divide-y divide-[#1E2633]">
            {settings.scheduledLog.slice(0, 5).map((entry) => (
              <div
                key={`${entry.id}-${entry.createdAt}`}
                className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-[#ECEFF4]">{entry.title}</span>
                  <span className="text-[#8B95A5] ml-2 truncate">{entry.message}</span>
                </div>
                <span className="font-mono tabular-nums text-[#C9A461] shrink-0">
                  {entry.scheduledLabel}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
