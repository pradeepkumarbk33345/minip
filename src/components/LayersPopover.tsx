import { useEffect, useRef } from 'react';
import {
  AlertCircle,
  Crosshair,
  Droplets,
  Layers,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  FLOOD_RISK_CONFIG,
  RainSimulationPreset,
} from '../config/floodRiskConfig';
import { RainSimulationState } from '../utils/floodRisk';
import { AppViewMode, BasemapStyle, LayerPreferences } from '../utils/layerPrefs';
import { ROAD_REPORT_META, RoadReportReason } from '../utils/reports';
import { RAIN_INTENSITY_LEGEND, formatTimeHHMM } from '../utils/weather';
import { getHotspots, getImportReport } from '../data/hotspotDatabase';
import { Z_INDEX } from './layout/zIndex';

const REPORT_LEGEND_ORDER: readonly RoadReportReason[] = [
  'waterlogging',
  'heavy_traffic',
  'accident',
  'vip_movement',
  'bad_road',
];

const SIMULATION_PRESET_ORDER: readonly RainSimulationPreset[] = [
  'off',
  'light',
  'moderate',
  'heavy',
];

export interface LayersPanelContentProps {
  prefs: LayerPreferences;
  onChangePrefs: (updater: (prev: LayerPreferences) => LayerPreferences) => void;
  activeHotspotCount: number;
  activeReportCount: number;
  lastUpdated: Date | null;
  isRefreshing: boolean;
  weatherError: string | null;
  onRefresh: () => void;
  isDemoModeEnabled: boolean;
  rainSimulation: RainSimulationState;
  onChangeSimulation: (
    updater: (prev: RainSimulationState) => RainSimulationState
  ) => void;
  onPickSimCenterMode: () => void;
  onClose?: () => void;
  changeLog?: any[];
}

interface SwitchRowProps {
  label: string;
  checked: boolean;
  onToggle: () => void;
  testId?: string;
}

function SwitchRow({ label, checked, onToggle, testId }: SwitchRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={onToggle}
      className="flex min-h-[40px] w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-blue-600' : 'bg-slate-300'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

export function LayersPanelContent({
  prefs,
  onChangePrefs,
  activeHotspotCount,
  activeReportCount,
  lastUpdated,
  isRefreshing,
  weatherError,
  onRefresh,
  isDemoModeEnabled,
  rainSimulation,
  onChangeSimulation,
  onPickSimCenterMode,
  onClose,
}: LayersPanelContentProps) {
  const anyLayerVisible =
    prefs.showHotspots || prefs.showWeather || prefs.showReports;
  const updatedText = lastUpdated ? formatTimeHHMM(lastUpdated) : '—';

  const setBasemap = (basemap: BasemapStyle) => {
    onChangePrefs((prev) => ({ ...prev, basemap }));
  };

  const setViewMode = (viewMode: AppViewMode) => {
    onChangePrefs((prev) => ({ ...prev, viewMode }));
  };

  return (
    <div className="space-y-3 text-xs text-slate-800">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <span className="text-sm font-semibold text-slate-900">
          Map layers &amp; legend
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close layers panel"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* View mode switch (Simple vs Detailed) */}
      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          View mode
        </p>
        <div
          role="radiogroup"
          aria-label="App view mode"
          className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
        >
          <button
            type="button"
            role="radio"
            aria-checked={prefs.viewMode === 'simple'}
            data-testid="view-mode-simple-btn"
            onClick={() => setViewMode('simple')}
            className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              prefs.viewMode === 'simple'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Simple
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={prefs.viewMode === 'detailed'}
            data-testid="view-mode-detailed-btn"
            onClick={() => setViewMode('detailed')}
            className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              prefs.viewMode === 'detailed'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Detailed
          </button>
        </div>
      </div>

      {/* Map style */}
      <div className="border-t border-slate-100 pt-2">
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Map style
        </p>
        <div
          role="radiogroup"
          aria-label="Map basemap style"
          className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
        >
          <button
            type="button"
            role="radio"
            aria-checked={prefs.basemap === 'light'}
            data-testid="basemap-light-btn"
            onClick={() => setBasemap('light')}
            className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              prefs.basemap === 'light'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Light
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={prefs.basemap === 'standard'}
            data-testid="basemap-standard-btn"
            onClick={() => setBasemap('standard')}
            className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              prefs.basemap === 'standard'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Standard
          </button>
        </div>
      </div>

      {/* Layer toggles (Detailed mode only) */}
      {prefs.viewMode === 'detailed' && (
        <div className="border-t border-slate-100 pt-2">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Layers (Detailed)
          </p>
          <div className="space-y-0.5">
            <SwitchRow
              label={`Flood hotspots${activeHotspotCount > 0 ? ` (${activeHotspotCount} active)` : ''}`}
              checked={prefs.showHotspots}
              testId="toggle-hotspots-switch"
              onToggle={() =>
                onChangePrefs((prev) => ({
                  ...prev,
                  showHotspots: !prev.showHotspots,
                }))
              }
            />
            <SwitchRow
              label="Rainfall by locality"
              checked={prefs.showWeather}
              testId="toggle-weather-switch"
              onToggle={() =>
                onChangePrefs((prev) => ({
                  ...prev,
                  showWeather: !prev.showWeather,
                }))
              }
            />
            <SwitchRow
              label={`Road reports${activeReportCount > 0 ? ` (${activeReportCount})` : ''}`}
              checked={prefs.showReports}
              testId="toggle-reports-switch"
              onToggle={() =>
                onChangePrefs((prev) => ({
                  ...prev,
                  showReports: !prev.showReports,
                }))
              }
            />
          </div>

          {/* Data import summary */}
          <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-2 text-[11px] text-slate-600">
            <p className="font-semibold text-slate-800">
              Data import
            </p>
            <p className="mt-0.5 text-slate-700">
              {getHotspots().length} hotspots · {getImportReport().matchedToRegisterCount} road-matched · {getImportReport().newHotspotsCount} new{getImportReport().skippedRows.length > 0 ? ` · ${getImportReport().skippedRows.length} skipped` : ''} · updated from CSV
            </p>
            {getImportReport().duplicatesMergedCount > 0 && (
              <p className="mt-0.5 text-[10px] text-slate-500">
                {getImportReport().duplicatesMergedCount} duplicate points merged (within 50 m).
              </p>
            )}
            {getImportReport().lowConfidenceCount > 0 && (
              <p className="mt-0.5 text-[10px] text-slate-500">
                {getImportReport().lowConfidenceCount} low-confidence matches treated as approximate.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Legend */}
      <div
        data-testid="layers-legend"
        className="space-y-2 border-t border-slate-100 pt-2"
      >
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Legend
        </p>

        {prefs.viewMode === 'simple' ? (
          <div data-testid="legend-simple" className="space-y-1.5 text-[11px] text-slate-700">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full bg-emerald-600 shadow-sm" aria-hidden="true" />
              <span><strong>Clear</strong> — no known issues</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full bg-amber-500 shadow-sm" aria-hidden="true" />
              <span><strong>Caution</strong> — possible slowdown</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full bg-red-600 shadow-sm" aria-hidden="true" />
              <span><strong>High risk</strong> — likely waterlogging or blockage</span>
            </div>
            <p className="pt-1 text-[10.5px] text-slate-500 italic">
              Combines rain, past flood spots and road reports.
            </p>
          </div>
        ) : (
          anyLayerVisible && (
            <div className="space-y-2.5">
              {prefs.showHotspots && (
                <div data-testid="legend-section-hotspots">
                  <p className="mb-1 text-[11px] font-semibold text-slate-700">
                    Flood hotspots
                  </p>
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
                    <li className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-600 bg-slate-400" aria-hidden="true" />
                      <span>Inactive (z≥14)</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-dashed border-blue-600 bg-blue-100" aria-hidden="true" />
                      <span>Watch</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white bg-amber-300 ring-1 ring-amber-400" aria-hidden="true" />
                      <span>Low</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white bg-amber-500 ring-1 ring-amber-300" aria-hidden="true" />
                      <span>Moderate</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white bg-orange-500 ring-1 ring-orange-300" aria-hidden="true" />
                      <span>High</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white bg-red-600 ring-1 ring-red-300" aria-hidden="true" />
                      <span>Severe</span>
                    </li>
                  </ul>
                </div>
              )}

              {prefs.showWeather && (
                <div data-testid="legend-section-weather">
                  <p className="mb-1 text-[11px] font-semibold text-slate-700">
                    Rainfall
                  </p>
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
                    {RAIN_INTENSITY_LEGEND.map((item) => (
                      <li key={item.intensity} className="flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full border"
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
                </div>
              )}

              {prefs.showReports && (
                <div data-testid="legend-section-reports">
                  <p className="mb-1 text-[11px] font-semibold text-slate-700">
                    Road reports
                  </p>
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
                    {REPORT_LEGEND_ORDER.map((reason) => {
                      const meta = ROAD_REPORT_META[reason];
                      return (
                        <li key={reason} className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full border border-white ring-1 ring-slate-300"
                            style={{ backgroundColor: meta.fillColor }}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {reason === 'bad_road' ? 'Bad road' : meta.label}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )
        )}
      </div>

      {/* Data updated hh:mm + refresh */}
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <span className="font-mono-tabular text-[11px] text-slate-600">
          Data updated {updatedText}
        </span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-label="Refresh weather and rainfall data"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin motion-reduce:animate-none text-blue-600' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {weatherError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{weatherError}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 rounded border border-rose-200 bg-white px-2 py-0.5 font-medium text-rose-800 hover:bg-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {/* Demo Rain Simulation section */}
      {isDemoModeEnabled && (
        <div
          data-testid="layers-demo-section"
          className="space-y-2 border-t border-slate-200 pt-2.5"
        >
          <div className="flex items-center gap-1.5">
            <Droplets className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Demo
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] font-medium text-slate-700">
              Simulate rain
            </p>
            <div className="grid grid-cols-2 gap-1">
              {SIMULATION_PRESET_ORDER.map((presetKey) => {
                const selected = rainSimulation.preset === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`rain-sim-option-${presetKey}`}
                    onClick={() =>
                      onChangeSimulation((prev) => ({
                        ...prev,
                        preset: presetKey,
                      }))
                    }
                    className={`min-h-[34px] rounded-lg border px-2 py-1 text-left text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                      selected
                        ? presetKey !== 'off'
                          ? 'border-red-500 bg-red-50 text-red-800'
                          : 'border-blue-500 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {presetKey === 'off'
                      ? 'Off'
                      : presetKey.charAt(0).toUpperCase() + presetKey.slice(1)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              data-testid="rain-sim-scope-all"
              onClick={() =>
                onChangeSimulation((prev) => ({ ...prev, scope: 'all' }))
              }
              className={`min-h-[34px] rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                rainSimulation.scope === 'all'
                  ? 'border-slate-800 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              All hotspots
            </button>
            <button
              type="button"
              data-testid="rain-sim-scope-point"
              onClick={onPickSimCenterMode}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                rainSimulation.scope === 'point'
                  ? 'border-slate-800 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Crosshair className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>3 km click</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface LayersControlProps extends LayersPanelContentProps {
  isDesktop: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onClosePopover: () => void;
}

export function LayersControl({
  isDesktop,
  open,
  onToggleOpen,
  onClosePopover,
  ...contentProps
}: LayersControlProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !isDesktop) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        onClosePopover();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClosePopover();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDesktop, onClosePopover, open]);

  return (
    <div ref={containerRef} className="pointer-events-auto relative flex flex-col items-end">
      <button
        type="button"
        data-testid="layers-toggle-btn"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-label="Map layers and legend"
        title="Map layers and legend"
        className={`flex h-11 w-11 md:h-10 md:w-10 items-center justify-center rounded-full border shadow-md backdrop-blur-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
          open
            ? 'border-blue-500 bg-blue-600 text-white hover:bg-blue-700'
            : 'border-slate-200 bg-white/95 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        <Layers className="h-4.5 w-4.5" aria-hidden="true" />
      </button>

      {isDesktop && open && (
        <div
          role="dialog"
          aria-label="Map layers and legend"
          data-testid="layers-popover"
          style={{ zIndex: Z_INDEX.popovers }}
          className="absolute right-0 top-full mt-2 w-72 max-h-[calc(100dvh-var(--overlay-banner-h,0px)-236px)] overflow-y-auto rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-md"
        >
          <LayersPanelContent {...contentProps} onClose={onClosePopover} />
        </div>
      )}
    </div>
  );
}
