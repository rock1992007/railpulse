import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { PlatformAlert } from '../types/rail';

interface LiveAlertToastProps {
  alert: PlatformAlert | null;
  onDismiss: () => void;
  onInspect: () => void;
}

export function LiveAlertToast({ alert, onDismiss, onInspect }: LiveAlertToastProps) {
  if (!alert) return null;

  const isUrgent = alert.type === 'platform_change' || alert.type === 'delay';
  const isResolved = alert.type === 'resolved';

  const containerClass = isUrgent
    ? 'bg-[#FFF8F6] border-[#F4C4BC] text-[#7A1E0F]'
    : isResolved
      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#14532D]'
      : 'bg-[#F0F6FC] border-[#C5DAF0] text-[#0F2942]';

  const Icon = isUrgent ? AlertTriangle : isResolved ? CheckCircle2 : Info;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`border-b ${containerClass}`}
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon className="h-4 w-4 shrink-0" />
          <p className="text-xs sm:text-sm font-medium truncate">
            {!alert.message.startsWith(alert.trainNumber) && (
              <span className="font-mono font-semibold mr-2">{alert.trainNumber}</span>
            )}
            {alert.message}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onInspect}
            className="text-xs font-semibold underline hover:opacity-80 whitespace-nowrap cursor-pointer"
          >
            View Board
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss platform notification"
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
