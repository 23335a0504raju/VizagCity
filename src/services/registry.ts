import { loadLocalDem } from './elevation/localDem';
import { ORS_ENDPOINT, ORS_INFO, ORS_QUOTAS, OrsGeocoding, OrsRouting } from './providers/openrouteservice';
import type { ElevationProvider, GeocodingProvider, ProviderInfo, RoutingProvider } from './types';

/**
 * The one place that decides which provider backs each service. Swap a
 * provider here (or add an env switch) and nothing else changes.
 */

export const routing: RoutingProvider | undefined = ORS_ENDPOINT ? new OrsRouting() : undefined;
export const geocoding: GeocodingProvider | undefined = ORS_ENDPOINT ? new OrsGeocoding() : undefined;

const COPERNICUS: ProviderInfo = {
  id: 'copernicus-glo30',
  name: 'Copernicus DEM GLO-30',
  attribution: 'Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA',
  termsUrl: 'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM',
};

/** Elevation comes from the Copernicus grid served with the site: no API, no quota. */
export const elevation: ElevationProvider = {
  info: COPERNICUS,
  async elevation(points) {
    const dem = await loadLocalDem();
    return points.map((p) => dem.aboveSeaLevel(p.lon, p.lat));
  },
};

export const usageGuards = [...ORS_QUOTAS];

export const servicesStatus = {
  routing: ORS_ENDPOINT
    ? { provider: ORS_INFO, via: ORS_ENDPOINT.via }
    : { provider: ORS_INFO, via: undefined as undefined, reason: 'No openrouteservice key configured.' },
};
