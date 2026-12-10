import {
  BillboardCollection,
  Cartesian2,
  Cartesian3,
  Color,
  HeightReference,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  VerticalOrigin,
  type CesiumWidget,
} from 'cesium';
import type { Place } from '../services/types';
import { drawPin, PIN_H, PIN_W } from './landmarkLayer';

/** A single ink-coloured pin for a place found by search (not one of the landmarks). */
export class PlaceMarker {
  private readonly pins: BillboardCollection;
  private readonly labels: LabelCollection;

  constructor(private readonly widget: CesiumWidget) {
    const { scene } = widget;
    this.pins = scene.primitives.add(new BillboardCollection({ scene }));
    this.labels = scene.primitives.add(new LabelCollection({ scene }));
  }

  show(place: Place | null) {
    this.pins.removeAll();
    this.labels.removeAll();
    if (place) {
      const position = Cartesian3.fromDegrees(place.location.lon, place.location.lat, 0);
      this.pins.add({
        id: `place:${place.id}`,
        position,
        image: drawPin('#1e1a15', false),
        width: PIN_W,
        height: PIN_H,
        verticalOrigin: VerticalOrigin.BOTTOM,
        heightReference: HeightReference.CLAMP_TO_GROUND,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      this.labels.add({
        position,
        text: place.name,
        font: '600 13px Manrope, system-ui, sans-serif',
        fillColor: Color.fromCssColorString('#faf6ef'),
        style: LabelStyle.FILL,
        showBackground: true,
        backgroundColor: Color.fromCssColorString('#1e1a15').withAlpha(0.9),
        backgroundPadding: new Cartesian2(7, 4),
        horizontalOrigin: HorizontalOrigin.CENTER,
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(0, -PIN_H - 6),
        heightReference: HeightReference.CLAMP_TO_GROUND,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
    this.widget.scene.requestRender();
  }

  destroy() {
    if (this.widget.isDestroyed()) return;
    this.widget.scene.primitives.remove(this.pins);
    this.widget.scene.primitives.remove(this.labels);
  }
}
