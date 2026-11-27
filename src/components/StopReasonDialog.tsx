import { useEffect, useRef, useState } from 'react';
import {
  Car,
  Coffee,
  Construction,
  Droplets,
  Shield,
  TriangleAlert,
} from 'lucide-react';
import { RoadReportReason, StopReason } from '../utils/reports';

const AUTO_DISMISS_MS = 60_000;

interface StopReasonDialogProps {
  open: boolean;
  onSelectReason: (reason: StopReason) => void;
  onSkip: () => void;
}

const ROAD_OPTIONS: readonly {
  reason: RoadReportReason;
  label: string;
  accentClass: string;
  icon: typeof Droplets;
}[] = [
  {
    reason: 'waterlogging',
    label: 'Waterlogging',
    accentClass: 'text-blue-600',
    icon: Droplets,
  },
  {
    reason: 'heavy_traffic',
    label: 'Heavy traffic',
    accentClass: 'text-orange-500',
    icon: Car,
  },
  {
    reason: 'accident',
    label: 'Accident',
    accentClass: 'text-red-500',
    icon: TriangleAlert,
  },
  {
    reason: 'vip_movement',
    label: 'VIP movement',
    accentClass: 'text-violet-600',
    icon: Shield,
  },
  {
    reason: 'bad_road',
    label: 'Bad road condition',
    accentClass: 'text-amber-600',
    icon: Construction,
  },
];

export function StopReasonDialog({
  open,
  onSelectReason,
  onSkip,
}: StopReasonDialogProps) {
  const firstOptionRef = useRef<HTMLButtonElement | null>(null);
  const onSkipRef = useRef(onSkip);
  const [progressStarted, setProgressStarted] = useState<boolean>(false);

  useEffect(() => {
    onSkipRef.current = onSkip;
  }, [onSkip]);

  useEffect(() => {
    if (!open) {
      setProgressStarted(false);
      return;
    }

    // Subtle vibration on supported mobile devices
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      try {
        navigator.vibrate(200);
      } catch {
        // Ignore unsupported vibration errors
      }
    }

    const focusFrame = window.requestAnimationFrame(() => {
      firstOptionRef.current?.focus();
      setProgressStarted(true);
    });

    const autoDismissTimer = window.setTimeout(() => {
      onSkipRef.current();
    }, AUTO_DISMISS_MS);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onSkipRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.clearTimeout(autoDismissTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-end justify-center bg-slate-950/20 p-0 sm:items-center sm:p-4"
      data-testid="stop-reason-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="stop-reason-title"
        aria-describedby="stop-reason-subtitle"
        data-testid="stop-reason-dialog"
        className="relative w-full max-h-[82dvh] overflow-y-auto rounded-t-2xl border border-slate-200 bg-white px-4 pt-4 pb-5 shadow-2xl sm:max-w-sm sm:rounded-2xl sm:p-5"
      >
        {/* Thin 60s countdown progress bar */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1 overflow-hidden rounded-t-2xl bg-slate-100"
        >
          <div
            className="h-full origin-left bg-blue-600 transition-transform ease-linear motion-reduce:transition-none"
            style={{
              transform: progressStarted ? 'scaleX(0)' : 'scaleX(1)',
              transitionDuration: `${AUTO_DISMISS_MS}ms`,
            }}
          />
        </div>

        <div className="pt-1">
          <h2
            id="stop-reason-title"
            className="text-base font-semibold tracking-tight text-slate-900"
          >
            You&apos;ve stopped — what&apos;s happening?
          </h2>
          <p
            id="stop-reason-subtitle"
            className="mt-1 text-xs leading-relaxed text-slate-600"
          >
            Only answer if it&apos;s safe. Passengers can tap for you.
          </p>
        </div>

        <div className="mt-3.5">
          {/* Private option visually separated from road reports */}
          <div className="mb-2.5 border-b border-slate-200 pb-2.5">
            <button
              ref={firstOptionRef}
              type="button"
              onClick={() => onSelectReason('personal')}
              className="flex min-h-[48px] w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Coffee
                className="h-5 w-5 shrink-0 text-slate-600"
                aria-hidden="true"
              />
              <span>Personal stop</span>
            </button>
          </div>

          <div className="space-y-2">
            {ROAD_OPTIONS.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.reason}
                  type="button"
                  onClick={() => onSelectReason(option.reason)}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <Icon
                    className={`h-5 w-5 shrink-0 ${option.accentClass}`}
                    aria-hidden="true"
                  />
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={onSkip}
            className="inline-flex min-h-[40px] items-center justify-center rounded-lg px-3 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}
