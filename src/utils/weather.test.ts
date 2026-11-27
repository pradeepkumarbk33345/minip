import test from 'node:test';
import assert from 'node:assert/strict';
import { BENGALURU_LOCALITIES, Locality } from '../data/localities';
import {
  buildWeatherUrl,
  classifyRainIntensity,
  describeWeatherCode,
  findNearestLocality,
  formatMetric,
  formatTimeHHMM,
  parseWeatherResponse,
} from './weather';

const SAMPLE_LOCALITIES: Locality[] = [
  { id: 'mg-road', name: 'MG Road', lat: 12.9756, lng: 77.6066 },
  { id: 'koramangala', name: 'Koramangala', lat: 12.9352, lng: 77.6245 },
];

test('BENGALURU_LOCALITIES contains all 28 expected Bengaluru centres', () => {
  assert.equal(BENGALURU_LOCALITIES.length, 28);
  assert.equal(BENGALURU_LOCALITIES[0].name, 'Majestic');
  assert.equal(BENGALURU_LOCALITIES[27].name, 'Kengeri');
});

test('buildWeatherUrl builds a single batched Open-Meteo request URL', () => {
  const url = new URL(buildWeatherUrl(SAMPLE_LOCALITIES));
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('latitude'), '12.9756,12.9352');
  assert.equal(url.searchParams.get('longitude'), '77.6066,77.6245');
  assert.equal(
    url.searchParams.get('current'),
    'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day'
  );
  assert.equal(
    url.searchParams.get('hourly'),
    'precipitation,precipitation_probability'
  );
  assert.equal(url.searchParams.get('past_days'), '1');
  assert.equal(url.searchParams.get('forecast_days'), '2');
  assert.equal(url.searchParams.get('timezone'), 'Asia/Kolkata');
});

test('parseWeatherResponse handles multi-location JSON array and computes hourly rain metrics', () => {
  const mockArrayResponse = [
    {
      current: {
        time: '2026-11-27T14:15',
        temperature_2m: 24.4,
        apparent_temperature: 25.1,
        relative_humidity_2m: 78,
        weather_code: 61,
        wind_speed_10m: 12.4,
        is_day: 1,
      },
      hourly: {
        time: [
          '2026-11-27T11:00',
          '2026-11-27T12:00',
          '2026-11-27T13:00',
          '2026-11-27T14:00',
          '2026-11-27T15:00',
          '2026-11-27T16:00',
          '2026-11-27T17:00',
        ],
        precipitation: [3.2, 6.4, 2.0, 1.8, 2.5, 4.0, 1.2],
        precipitation_probability: [60, 70, 40, 65, 80, 90, 50],
      },
    },
    {
      current: {
        time: '2026-11-27T14:15',
        temperature_2m: 25.0,
        apparent_temperature: 25.8,
        relative_humidity_2m: 70,
        weather_code: 2,
        wind_speed_10m: 9.0,
        is_day: 1,
      },
      hourly: {
        time: ['2026-11-27T14:00', '2026-11-27T15:00', '2026-11-27T16:00', '2026-11-27T17:00'],
        precipitation: [0, 0, 0.4, 0],
        precipitation_probability: [20, 15, 45, 10],
      },
    },
  ];

  const parsed = parseWeatherResponse(mockArrayResponse, SAMPLE_LOCALITIES);
  assert.equal(parsed.length, 2);

  assert.equal(parsed[0].locality.id, 'mg-road');
  assert.equal(parsed[0].temperature, 24.4);
  assert.equal(parsed[0].feelsLike, 25.1);
  assert.equal(parsed[0].humidity, 78);
  assert.equal(parsed[0].windSpeed, 12.4);
  assert.equal(parsed[0].weatherCode, 61);
  assert.equal(parsed[0].isDay, 1);
  assert.equal(parsed[0].rainPast3hMm, 11.6); // 3.2 + 6.4 + 2.0
  assert.equal(parsed[0].rainNowMm, 1.8);
  assert.equal(parsed[0].rainNext3hMm, 7.7); // 2.5 + 4.0 + 1.2
  assert.equal(parsed[0].rainChanceNext3h, 90); // max(65, 80, 90, 50)
  assert.equal(parsed[0].observedAt, '2026-11-27T14:15');

  assert.equal(parsed[1].locality.id, 'koramangala');
  assert.equal(parsed[1].rainPast3hMm, null);
  assert.equal(parsed[1].rainNowMm, 0);
  assert.equal(parsed[1].rainNext3hMm, 0.4);
  assert.equal(parsed[1].rainChanceNext3h, 45);
});

test('parseWeatherResponse handles single-location plain object response', () => {
  const singleLocality = [SAMPLE_LOCALITIES[0]];
  const singleObjectResponse = {
    current: {
      time: '2026-11-27T09:30',
      temperature_2m: 22.1,
      apparent_temperature: 22.0,
      relative_humidity_2m: 62,
      weather_code: 0,
      wind_speed_10m: 6.5,
      is_day: 1,
    },
    hourly: {
      time: ['2026-11-27T09:00', '2026-11-27T10:00', '2026-11-27T11:00', '2026-11-27T12:00'],
      precipitation: [0, 0, 0, 0],
      precipitation_probability: [5, 10, 15, 10],
    },
  };

  const parsed = parseWeatherResponse(singleObjectResponse, singleLocality);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].temperature, 22.1);
  assert.equal(parsed[0].rainNowMm, 0);
  assert.equal(parsed[0].rainNext3hMm, 0);
  assert.equal(parsed[0].rainChanceNext3h, 15);
});

test('parseWeatherResponse safely handles missing, null, or non-finite values', () => {
  const partialResponse = [
    {
      current: {
        time: '2026-11-27T14:15',
        temperature_2m: null,
        apparent_temperature: Number.NaN,
        relative_humidity_2m: undefined,
        weather_code: null,
        wind_speed_10m: Number.POSITIVE_INFINITY,
        is_day: 1,
      },
      hourly: {
        time: ['2026-11-27T14:00'],
        precipitation: [null],
        precipitation_probability: [null],
      },
    },
  ];

  const parsed = parseWeatherResponse(partialResponse, SAMPLE_LOCALITIES);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].temperature, null);
  assert.equal(parsed[0].feelsLike, null);
  assert.equal(parsed[0].humidity, null);
  assert.equal(parsed[0].windSpeed, null);
  assert.equal(parsed[0].weatherCode, null);
  assert.equal(parsed[0].rainNowMm, null);
  assert.equal(parsed[0].rainNext3hMm, null);
  assert.equal(parsed[0].rainChanceNext3h, null);

  // Second locality missing from response array
  assert.equal(parsed[1].temperature, null);
  assert.equal(parsed[1].observedAt, null);

  assert.equal(formatMetric(parsed[0].temperature, '°'), '—');
  assert.equal(formatMetric(Number.NaN, ' mm/h', 1), '—');
});

test('classifyRainIntensity follows exact mm/h thresholds', () => {
  assert.equal(classifyRainIntensity(null), 'none');
  assert.equal(classifyRainIntensity(undefined), 'none');
  assert.equal(classifyRainIntensity(Number.NaN), 'none');
  assert.equal(classifyRainIntensity(0), 'none');
  assert.equal(classifyRainIntensity(-1), 'none');
  assert.equal(classifyRainIntensity(0.1), 'light');
  assert.equal(classifyRainIntensity(2.49), 'light');
  assert.equal(classifyRainIntensity(2.5), 'moderate');
  assert.equal(classifyRainIntensity(7.6), 'moderate');
  assert.equal(classifyRainIntensity(7.61), 'heavy');
  assert.equal(classifyRainIntensity(35), 'heavy');
  assert.equal(classifyRainIntensity(35.01), 'very_heavy');
});

test('describeWeatherCode translates standard WMO codes and handles missing values', () => {
  assert.equal(describeWeatherCode(0), 'Clear');
  assert.equal(describeWeatherCode(2), 'Partly cloudy');
  assert.equal(describeWeatherCode(45), 'Fog');
  assert.equal(describeWeatherCode(53), 'Drizzle');
  assert.equal(describeWeatherCode(61), 'Light rain');
  assert.equal(describeWeatherCode(65), 'Heavy rain');
  assert.equal(describeWeatherCode(95), 'Thunderstorm');
  assert.equal(describeWeatherCode(null), '—');
  assert.equal(describeWeatherCode(undefined), '—');
});

test('findNearestLocality selects closest locality using geodesic distance', () => {
  // Coordinates right near Koramangala (12.9352, 77.6245)
  const nearKoramangala = findNearestLocality(
    { lat: 12.936, lng: 77.625 },
    BENGALURU_LOCALITIES
  );
  assert.equal(nearKoramangala?.id, 'koramangala');

  // Coordinates right near Indiranagar (12.9784, 77.6408)
  const nearIndiranagar = findNearestLocality(
    { lat: 12.979, lng: 77.641 },
    BENGALURU_LOCALITIES
  );
  assert.equal(nearIndiranagar?.id, 'indiranagar');

  assert.equal(findNearestLocality(null, BENGALURU_LOCALITIES), null);
  assert.equal(findNearestLocality({ lat: 12.97, lng: 77.59 }, []), null);
});

test('formatTimeHHMM extracts hh:mm cleanly from ISO strings and Dates', () => {
  assert.equal(formatTimeHHMM('2026-11-27T08:05'), '08:05');
  assert.equal(formatTimeHHMM(null), '—');
});
