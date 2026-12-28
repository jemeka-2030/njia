import { RouteEstimate } from '@njia/domain';
import { distanceMeters } from '../common/geo.js';

export interface LatLng {
  lat: number;
  lng: number;
}

/** The map abstraction: swap providers without touching business logic. */
export abstract class MapProvider {
  abstract readonly name: string;
  abstract estimateRoute(origin: LatLng, destination: LatLng): Promise<RouteEstimate>;
  /** Road ETA in seconds from a driver to a pickup. */
  abstract etaSeconds(from: LatLng, to: LatLng): Promise<number>;
  abstract nearestZoneName(point: LatLng): Promise<string | null>;
}

const URBAN_ROAD_FACTOR = 1.35; // roads wind; distance is not as the crow flies
const URBAN_SPEED_MPS = 22 * 1000 / 3600; // ~22 km/h average in Nairobi traffic
const FIXED_DELAY_SECONDS = 120; // start, park, exit

/**
 * A deterministic geometric estimator. Good enough to prove the system; the
 * Nairobi mapping test (Phase 0) decides the real provider behind this interface.
 */
export class MockMapProvider extends MapProvider {
  readonly name = 'mock';
  constructor(private readonly zones: Array<{ name: string; lat: number; lng: number; radius_m: number }> = []) {
    super();
  }

  async estimateRoute(origin: LatLng, destination: LatLng): Promise<RouteEstimate> {
    const road = distanceMeters(origin.lat, origin.lng, destination.lat, destination.lng) * URBAN_ROAD_FACTOR;
    return { distanceMeters: Math.round(road), durationSeconds: Math.round(road / URBAN_SPEED_MPS + FIXED_DELAY_SECONDS), provider: this.name };
  }

  async etaSeconds(from: LatLng, to: LatLng): Promise<number> {
    const road = distanceMeters(from.lat, from.lng, to.lat, to.lng) * URBAN_ROAD_FACTOR;
    return Math.round(road / URBAN_SPEED_MPS + 60);
  }

  async nearestZoneName(point: LatLng): Promise<string | null> {
    let best: { name: string; d: number } | null = null;
    for (const z of this.zones) {
      const d = distanceMeters(point.lat, point.lng, z.lat, z.lng);
      if (d <= z.radius_m && (!best || d < best.d)) best = { name: z.name, d };
    }
    return best?.name ?? null;
  }
}
