import {
  ArcGisBaseMapType,
  ArcGisMapServerImageryProvider,
  ArcGisMapService,
  buildModuleUrl,
  createWorldImageryAsync,
  ImageryLayer,
  IonImageryProvider,
  IonWorldImageryStyle,
  TileMapServiceImageryProvider,
} from 'cesium';
import { ARCGIS_KEY, ION_ASSETS, type ImagerySourceId } from '../config';

/**
 * Imagery sources. Each returns a Cesium ImageryLayer; attribution is shown by
 * Cesium's credit display from the provider's own credits.
 *
 * - bing-aerial / bing-road: Bing Maps via Cesium ion (token required)
 * - arcgis-imagery: Esri World Imagery via ArcGIS Location Platform (API key;
 *   2M free tiles a month, and service stops at the free tier unless
 *   pay-as-you-go is switched on in the ArcGIS account)
 * - natural-earth: bundled with CesiumJS, ~1 km resolution, no key
 */
export async function createImagery(id: ImagerySourceId): Promise<ImageryLayer> {
  switch (id) {
    case 'bing-aerial':
      return new ImageryLayer(await createWorldImageryAsync({ style: IonWorldImageryStyle.AERIAL }));
    case 'bing-road':
      return new ImageryLayer(await createWorldImageryAsync({ style: IonWorldImageryStyle.ROAD }));
    case 'arcgis-imagery':
      ArcGisMapService.defaultAccessToken = ARCGIS_KEY;
      return new ImageryLayer(await ArcGisMapServerImageryProvider.fromBasemapType(ArcGisBaseMapType.SATELLITE));
    case 'natural-earth':
    default:
      return new ImageryLayer(await TileMapServiceImageryProvider.fromUrl(buildModuleUrl('Assets/Textures/NaturalEarthII')));
  }
}

export async function createNightLights(): Promise<ImageryLayer> {
  const provider = await IonImageryProvider.fromAssetId(ION_ASSETS.earthAtNight);
  // Shown only for the Night preset (see LightingController.setNightLights).
  const layer = new ImageryLayer(provider, { alpha: 0.9, brightness: 1.0, contrast: 1.6, gamma: 0.8 });
  layer.show = false;
  return layer;
}
