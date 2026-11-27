import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LAYER_PREFS,
  loadLayerPreferences,
  saveLayerPreferences,
} from './layerPrefs.ts';

test('loadLayerPreferences falls back safely to defaults when window is unavailable', () => {
  assert.deepEqual(loadLayerPreferences(), DEFAULT_LAYER_PREFS);
});

test('saveLayerPreferences and loadLayerPreferences round-trip valid preferences including viewMode', () => {
  const store = new Map<string, string>();
  const originalWindow = globalThis.window;

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
      },
    },
  });

  try {
    saveLayerPreferences({
      basemap: 'standard',
      viewMode: 'detailed',
      showHotspots: false,
      showWeather: true,
      showReports: false,
    });

    assert.deepEqual(loadLayerPreferences(), {
      basemap: 'standard',
      viewMode: 'detailed',
      showHotspots: false,
      showWeather: true,
      showReports: false,
    });

    store.set('floodroute.layerPrefs.v2', '{bad-json');
    assert.deepEqual(loadLayerPreferences(), DEFAULT_LAYER_PREFS);
  } finally {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: originalWindow,
    });
  }
});
