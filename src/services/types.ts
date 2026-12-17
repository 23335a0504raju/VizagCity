import type { LonLat } from '../types';

/**
 * Provider-independent service contracts. The UI and the 3D engine only use
 * these types; each external API lives behind one adapter in ./providers, so a
 * provider can be swapped without touching rendering code.
 */

export interface ProviderInfo {
  id: string;
  name: string;
  /** Text that must be shown wherever the provider's results appear. */
  attribution: string;
  termsUrl: string;
}

export type TravelMode = 'walk' | 'cycle' | 'drive';

export interface RouteRequest {
  from: LonLat;
  to: LonLat;
  mode: TravelMode;
}

export interface Route {
  mode: TravelMode;
  /** [lon, lat, elevation?] along the route. */
  coordinates: [number, number, number?][];
  distanceM: number;
  durationS: number;
  ascentM?: number;
  descentM?: number;
  provider: ProviderInfo;
  fromCache: boolean;
}

export interface RoutingProvider {
  readonly info: ProviderInfo;
  route(req: RouteRequest, signal?: AbortSignal): Promise<Route>;
}

export interface Place {
  id: string;
  name: string;
  label: string;
  location: LonLat;
  kind?: string;
  /** Metres from the point the list was measured from (Discover only). */
  distance?: number;
}

export interface GeocodingProvider {
  readonly info: ProviderInfo;
  search(text: string, signal?: AbortSignal): Promise<Place[]>;
}

export interface ElevationProvider {
  readonly info: ProviderInfo;
  /** Metres above mean sea level, or undefined when the point is not covered. */
  elevation(points: LonLat[]): Promise<(number | undefined)[]>;
}

export class ServiceError extends Error {
  constructor(
    message: string,
    readonly kind: 'quota' | 'rate' | 'auth' | 'network' | 'not-found' | 'provider' | 'disabled',
  ) {
    super(message);
  }
}
