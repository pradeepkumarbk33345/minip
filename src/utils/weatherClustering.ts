import { Locality } from '../data/localities';
import { calculateDistanceMeters, isValidCoordinate } from './geolocation';
import { LocalityWeather } from './weather';

const DEFAULT_CLUSTER_RADIUS_METERS = 3500;

export interface SpatialPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface WeatherClusterResult {
  /** Representative centroids fetched in one batched Open-Meteo call. */
  clusters: Locality[];
  /** Map from input point id -> cluster locality id. */
  pointToClusterId: Record<string, string>;
}

/**
 * Greedy spatial clustering that groups nearby localities within
 * `radiusMeters` around representative centroids.
 */
export function clusterWeatherPoints(
  points: readonly SpatialPoint[],
  radiusMeters: number = DEFAULT_CLUSTER_RADIUS_METERS
): WeatherClusterResult {
  const safeRadius =
    typeof radiusMeters === 'number' && Number.isFinite(radiusMeters) && radiusMeters > 0
      ? radiusMeters
      : DEFAULT_CLUSTER_RADIUS_METERS;

  const clusters: Locality[] = [];
  const memberCounts: number[] = [];
  const pointToClusterId: Record<string, string> = {};

  for (const pt of points) {
    if (!isValidCoordinate(pt.lat, pt.lng)) continue;

    let bestClusterIndex = -1;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let i = 0; i < clusters.length; i++) {
      const d = calculateDistanceMeters(pt, clusters[i]);
      if (d <= safeRadius && d < bestDistance) {
        bestDistance = d;
        bestClusterIndex = i;
      }
    }

    if (bestClusterIndex === -1) {
      const clusterId = `cluster-${clusters.length}`;
      clusters.push({
        id: clusterId,
        name: pt.name,
        lat: pt.lat,
        lng: pt.lng,
      });
      memberCounts.push(1);
      pointToClusterId[pt.id] = clusterId;
    } else {
      const cluster = clusters[bestClusterIndex];
      const prevCount = memberCounts[bestClusterIndex];
      const nextCount = prevCount + 1;
      // Update centroid smoothly while checking distance keeps points tight
      const nextLat = (cluster.lat * prevCount + pt.lat) / nextCount;
      const nextLng = (cluster.lng * prevCount + pt.lng) / nextCount;
      clusters[bestClusterIndex] = {
        ...cluster,
        lat: Math.round(nextLat * 10000) / 10000,
        lng: Math.round(nextLng * 10000) / 10000,
      };
      memberCounts[bestClusterIndex] = nextCount;
      pointToClusterId[pt.id] = cluster.id;
    }
  }

  return { clusters, pointToClusterId };
}

/**
 * Finds the best weather reading for an arbitrary hotspot coordinate:
 * prefers direct cluster assignment if mapped, otherwise falls back to
 * nearest available LocalityWeather entry.
 */
export function resolveWeatherForPoint(
  point: { id?: string; lat: number; lng: number },
  weatherList: readonly LocalityWeather[],
  pointToClusterId?: Readonly<Record<string, string>>
): LocalityWeather | null {
  if (weatherList.length === 0) return null;

  if (point.id && pointToClusterId && point.id in pointToClusterId) {
    const clusterId = pointToClusterId[point.id];
    const direct = weatherList.find((w) => w.locality.id === clusterId);
    if (direct) return direct;
  }

  if (!isValidCoordinate(point.lat, point.lng)) return null;

  let nearest: LocalityWeather | null = null;
  let minDistance = Number.POSITIVE_INFINITY;

  for (const item of weatherList) {
    const d = calculateDistanceMeters(point, item.locality);
    if (d < minDistance) {
      minDistance = d;
      nearest = item;
    }
  }

  return nearest;
}
