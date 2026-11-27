import { useEffect, useRef } from 'react';
import L from 'leaflet';
import {
  LocalityWeather,
  classifyRainIntensity,
  describeWeatherCode,
  formatMetric,
  formatTimeHHMM,
  getRainIntensityStyle,
} from '../utils/weather';

const WEATHER_PANE_NAME = 'weatherPane';
const WEATHER_PANE_Z_INDEX = '350';
const TEMP_LABEL_MIN_ZOOM = 12;
const OPEN_METEO_ATTRIBUTION =
  'Weather data &copy; <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0)';

interface WeatherLayerProps {
  map: L.Map | null;
  weather: LocalityWeather[];
  visible: boolean;
  lastUpdated: Date | null;
}

function buildPopupRow(label: string, value: string): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'weather-popup-row';

  const labelEl = document.createElement('span');
  labelEl.className = 'weather-popup-label';
  labelEl.textContent = label;

  const valueEl = document.createElement('span');
  valueEl.className = 'weather-popup-value';
  valueEl.textContent = value;

  row.append(labelEl, valueEl);
  return row;
}

function buildWeatherPopupElement(
  item: LocalityWeather,
  lastUpdated: Date | null
): HTMLElement {
  const container = document.createElement('div');
  container.className = 'weather-popup';

  const header = document.createElement('div');
  header.className = 'weather-popup-header';

  const title = document.createElement('h3');
  title.className = 'weather-popup-title';
  title.textContent = item.locality.name;

  const condition = document.createElement('p');
  condition.className = 'weather-popup-condition';
  const conditionText = describeWeatherCode(item.weatherCode);
  const tempText = formatMetric(item.temperature, '°', 0);
  const feelsText = formatMetric(item.feelsLike, '°', 0);
  condition.textContent = `${conditionText} · ${tempText} (feels ${feelsText})`;

  header.append(title, condition);
  container.append(header);

  const grid = document.createElement('div');
  grid.className = 'weather-popup-grid';

  const intensity = classifyRainIntensity(item.rainNowMm);
  const intensityStyle = getRainIntensityStyle(intensity);
  const rainNowFormatted = formatMetric(item.rainNowMm, ' mm/h', 1);
  const rainNowDisplay =
    rainNowFormatted === '—'
      ? '—'
      : `${rainNowFormatted} (${intensityStyle.label})`;

  const rainNext3hDisplay = formatMetric(item.rainNext3hMm, ' mm', 1);
  const rainChanceDisplay = formatMetric(item.rainChanceNext3h, '%', 0);
  const next3hCombined =
    rainNext3hDisplay === '—' && rainChanceDisplay === '—'
      ? '—'
      : `${rainNext3hDisplay} · ${rainChanceDisplay} chance`;

  const humidityDisplay = formatMetric(item.humidity, '%', 0);
  const windDisplay = formatMetric(item.windSpeed, ' km/h', 0);

  grid.append(
    buildPopupRow('Rain now', rainNowDisplay),
    buildPopupRow('Next 3 h', next3hCombined),
    buildPopupRow('Humidity', humidityDisplay),
    buildPopupRow('Wind', windDisplay)
  );
  container.append(grid);

  const footer = document.createElement('div');
  footer.className = 'weather-popup-footer';

  const updatedEl = document.createElement('p');
  updatedEl.className = 'weather-popup-updated';
  updatedEl.textContent = `Updated ${formatTimeHHMM(lastUpdated ?? item.observedAt)}`;

  const noteEl = document.createElement('p');
  noteEl.className = 'weather-popup-note';
  noteEl.textContent = 'Estimated by weather model — not a flood report';

  footer.append(updatedEl, noteEl);
  container.append(footer);

  return container;
}

export function WeatherLayer({
  map,
  weather,
  visible,
  lastUpdated,
}: WeatherLayerProps) {
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.CircleMarker>>(new Map());
  const paneRef = useRef<HTMLElement | null>(null);

  // Set up dedicated weatherPane, attribution, zoom label visibility, and cleanup on unmount
  useEffect(() => {
    if (!map) return;

    let pane = map.getPane(WEATHER_PANE_NAME);
    if (!pane) {
      pane = map.createPane(WEATHER_PANE_NAME);
    }
    pane.style.zIndex = WEATHER_PANE_Z_INDEX;
    paneRef.current = pane;

    const layerGroup = L.layerGroup();
    layerGroupRef.current = layerGroup;

    map.attributionControl?.addAttribution(OPEN_METEO_ATTRIBUTION);

    const syncLabelVisibility = () => {
      if (!paneRef.current) return;
      const shouldHide = map.getZoom() < TEMP_LABEL_MIN_ZOOM;
      paneRef.current.classList.toggle('weather-labels-hidden', shouldHide);
    };

    syncLabelVisibility();
    map.on('zoomend', syncLabelVisibility);

    return () => {
      map.off('zoomend', syncLabelVisibility);
      map.attributionControl?.removeAttribution(OPEN_METEO_ATTRIBUTION);
      layerGroup.clearLayers();
      layerGroup.removeFrom(map);
      markersByIdRef.current.clear();
      layerGroupRef.current = null;
      if (paneRef.current) {
        paneRef.current.replaceChildren();
        paneRef.current.classList.remove('weather-labels-hidden');
        paneRef.current = null;
      }
    };
  }, [map]);

  // Manage visibility and update existing markers without creating duplicates
  useEffect(() => {
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    if (!visible) {
      if (map.hasLayer(layerGroup)) {
        layerGroup.removeFrom(map);
      }
      return;
    }

    if (!map.hasLayer(layerGroup)) {
      layerGroup.addTo(map);
    }

    const activeIds = new Set<string>();

    for (const item of weather) {
      const { locality } = item;
      activeIds.add(locality.id);

      const intensity = classifyRainIntensity(item.rainNowMm);
      const style = getRainIntensityStyle(intensity);
      const tempLabel = formatMetric(item.temperature, '°', 0);

      const existingMarker = markersByIdRef.current.get(locality.id);
      if (existingMarker) {
        existingMarker.setLatLng([locality.lat, locality.lng]);
        existingMarker.setStyle({
          color: style.strokeColor,
          fillColor: style.fillColor,
        });
        existingMarker.setTooltipContent(tempLabel);
        existingMarker.setPopupContent(
          buildWeatherPopupElement(item, lastUpdated)
        );
      } else {
        const marker = L.circleMarker([locality.lat, locality.lng], {
          pane: WEATHER_PANE_NAME,
          radius: 7.5,
          color: style.strokeColor,
          weight: 2,
          opacity: 0.95,
          fillColor: style.fillColor,
          fillOpacity: 0.88,
        });

        marker.bindTooltip(tempLabel, {
          permanent: true,
          direction: 'top',
          offset: [0, -8],
          pane: WEATHER_PANE_NAME,
          className: 'weather-temp-label',
        });

        marker.bindPopup(buildWeatherPopupElement(item, lastUpdated), {
          maxWidth: 260,
          closeButton: true,
        });

        marker.addTo(layerGroup);
        markersByIdRef.current.set(locality.id, marker);
      }
    }

    // Remove markers for any localities no longer in the list
    for (const [id, marker] of markersByIdRef.current.entries()) {
      if (!activeIds.has(id)) {
        layerGroup.removeLayer(marker);
        markersByIdRef.current.delete(id);
      }
    }
  }, [map, weather, visible, lastUpdated]);

  return null;
}
