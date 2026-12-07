import { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center gap-2 rounded-lg bg-[#C9A461] text-[#0B0E13] font-medium hover:bg-[#D7B679] transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        Install on Phone
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-2 rounded-lg border border-[#1E2633] bg-[#0B0E13] text-[#ECEFF4] hover:bg-[#19212E] font-medium transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 text-[#C9A461]" />
          Install on iPhone
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-sm rounded-xl bg-[#11161F] border border-[#1E2633] p-6 space-y-4">
              <h3 className="text-lg font-semibold text-[#ECEFF4]">
                Add Betty to Home Screen
              </h3>
              <ol className="space-y-2 text-sm text-[#B8C1CE] list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="text-[#ECEFF4]">Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and select <strong className="text-[#ECEFF4]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#ECEFF4]">Add</strong> to launch Betty as a full-screen mobile app.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-[#C9A461] py-2 text-sm font-medium text-[#0B0E13] hover:bg-[#D7B679]"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 rounded-lg bg-[#11161F] border border-[#F59E0B]/50 px-3.5 py-2 text-xs font-medium text-[#FBBF24]">
      Offline — Cached workspace data is active.
    </div>
  );
}
