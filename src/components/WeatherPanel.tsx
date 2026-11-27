import { useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  RAIN_INTENSITY_LEGEND,
  formatTimeHHMM,
} from '../utils/weather';
import { ROAD_REPORT_META, RoadReportReason } from '../utils/reports';

const REPORT_LEGEND_ORDER: readonly RoadReportReason[] = [
  'waterlogging',
  'heavy_traffic',
  'accident',
  'vip_movement',
  'bad_road',
];

interface WeatherToggleButtonProps {
  visible: boolean;
  isLoading: boolean;
  onToggle: () => void;
}

export function WeatherToggleButton({
  visible,
  isLoading,
  onToggle,
}: WeatherToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={visible}
      aria-label={visible ? 'Hide locality weather layer' : 'Show locality weather layer'}
      className={`pointer-events-auto inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium shadow-sm backdrop-blur-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap ${
        visible
          ? 'border-blue-500/80 bg-blue-600 text-white hover:bg-blue-700'
          : 'border-slate-200/90 bg-white/95 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      {isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none shrink-0" aria-hidden="true" />
      ) : (
        <CloudRain className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span>Weather</span>
    </button>
  );
}

interface WeatherLegendProps {
  visible: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  lastUpdated: Date | null;
  activeReportCount?: number;
  onRefresh: () => void;
}

export function WeatherLegend({
  visible,
  isLoading,
  isRefreshing,
  error,
  lastUpdated,
  activeReportCount = 0,
  onRefresh,
}: WeatherLegendProps) {
  const [mobileExpanded, setMobileExpanded] = useState<boolean>(false);

  if (!visible && !error && activeReportCount === 0) {
    return null;
  }

  const updatedLabel = isLoading && !lastUpdated
    ? 'Loading…'
    : `Updated ${formatTimeHHMM(lastUpdated)}`;

  return (
    <section
      aria-label="Rainfall and road reports legend"
      className="pointer-events-auto w-full sm:fixed sm:bottom-5 sm:left-4 sm:z-[1000] sm:w-auto sm:max-w-xs rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <span className="truncate font-semibold text-slate-900">
            {visible ? 'Rainfall & Reports' : `Reports (${activeReportCount})`}
          </span>
          {visible && (
            <>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden font-mono-tabular text-slate-500 sm:inline whitespace-nowrap">
                {updatedLabel}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {visible && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              aria-label="Refresh weather data"
              title="Refresh weather data"
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin motion-reduce:animate-none text-blue-600' : ''}`}
                aria-hidden="true"
              />
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileExpanded((prev) => !prev)}
            aria-expanded={mobileExpanded}
            aria-label={mobileExpanded ? 'Collapse map legend' : 'Expand map legend'}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:hidden focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            {mobileExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div
        className={`mt-2 space-y-2 border-t border-slate-100 pt-2 ${
          mobileExpanded ? 'block' : 'hidden sm:block'
        }`}
      >
        {visible && (
          <p className="font-mono-tabular text-[11px] text-slate-500 sm:hidden">
            {updatedLabel}
          </p>
        )}
        {visible && (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700 sm:grid-cols-3">
            {RAIN_INTENSITY_LEGEND.map((item) => (
              <li key={item.intensity} className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border"
                  style={{
                    backgroundColor: item.fillColor,
                    borderColor: item.strokeColor,
                  }}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        )}

        <div className={visible ? 'border-t border-slate-100 pt-1.5' : ''}>
          <p className="mb-1 text-[11px] font-semibold text-slate-800">
            Reports{activeReportCount > 0 ? ` (${activeReportCount})` : ''}
          </p>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
            {REPORT_LEGEND_ORDER.map((reason) => {
              const meta = ROAD_REPORT_META[reason];
              return (
                <li key={reason} className="flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white ring-1 ring-slate-300"
                    style={{ backgroundColor: meta.fillColor }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{meta.label}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-xs text-rose-700"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-rose-600"
          >
            Retry
          </button>
        </div>
      )}
    </section>
  );
}
