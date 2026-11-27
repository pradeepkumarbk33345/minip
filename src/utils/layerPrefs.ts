export type BasemapStyle = 'light' | 'standard';
export type AppViewMode = 'simple' | 'detailed';

export interface LayerPreferences {
  basemap: BasemapStyle;
  viewMode: AppViewMode;
  showHotspots: boolean;
  showWeather: boolean;
  showReports: boolean;
}

export const DEFAULT_LAYER_PREFS: LayerPreferences = {
  basemap: 'light',
  viewMode: 'simple',
  showHotspots: true,
  showWeather: false,
  showReports: true,
};

const STORAGE_KEY = 'floodroute.layerPrefs.v2';

export function loadLayerPreferences(): LayerPreferences {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_LAYER_PREFS;
    }
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.localStorage.getItem('floodroute.layerPrefs.v1');
    if (!raw) return DEFAULT_LAYER_PREFS;
    const parsed = JSON.parse(raw) as Partial<LayerPreferences>;
    return {
      basemap: parsed.basemap === 'standard' ? 'standard' : 'light',
      viewMode: parsed.viewMode === 'detailed' ? 'detailed' : 'simple',
      showHotspots:
        typeof parsed.showHotspots === 'boolean'
          ? parsed.showHotspots
          : DEFAULT_LAYER_PREFS.showHotspots,
      showWeather:
        typeof parsed.showWeather === 'boolean'
          ? parsed.showWeather
          : DEFAULT_LAYER_PREFS.showWeather,
      showReports:
        typeof parsed.showReports === 'boolean'
          ? parsed.showReports
          : DEFAULT_LAYER_PREFS.showReports,
    };
  } catch {
    return DEFAULT_LAYER_PREFS;
  }
}

export function saveLayerPreferences(prefs: LayerPreferences): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private-browsing or storage quota errors
  }
}
