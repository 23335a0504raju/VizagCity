import {
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  PolylineColorAppearance,
  type CesiumWidget,
} from 'cesium';

/**
 * The OpenStreetMap road network (scripts/data/build_roads.py), draped on the
 * terrain. Major roads are always drawn; local streets, service roads and paths
 * appear as the camera comes closer.
 */

interface RoadsDoc {
  attribution: string;
  osmTimestamp?: string;
  classes: string[];
  roads: [number, string, number[]][];
}

/**
 * Model-map road style: warm gold arterials, white streets (like painted roads on a model), thin lines so
 * the network gives the city structure without covering it. Minor classes appear only as the camera comes closer.
 */
const STYLE: { color: Color; width: number; maxHeight: number }[] = [
  { color: Color.fromCssColorString('#e8b24f').withAlpha(0.9), width: 2.6, maxHeight: Infinity }, // major
  { color: Color.fromCssColorString('#fffaf0').withAlpha(0.95), width: 2.0, maxHeight: Infinity }, // secondary
  { color: Color.fromCssColorString('#ffffff').withAlpha(0.8), width: 1.3, maxHeight: 6000 }, // local
  { color: Color.fromCssColorString('#ffffff').withAlpha(0.6), width: 1.0, maxHeight: 3000 }, // service
  { color: Color.fromCssColorString('#7a9a6a').withAlpha(0.7), width: 1.0, maxHeight: 2500 }, // path
];

export class RoadsLayer {
  private primitives: (GroundPolylinePrimitive | undefined)[] = [];
  private visible = false;
  private loaded: Promise<void> | undefined;
  private removeListener: (() => void) | undefined;

  constructor(private readonly widget: CesiumWidget) {}

  private async load() {
    const res = await fetch(`${import.meta.env.BASE_URL}data/roads/vizag-roads.json`);
    if (!res.ok) throw new Error(`roads: HTTP ${res.status}`);
    const doc = (await res.json()) as RoadsDoc;
    const byClass: GeometryInstance[][] = STYLE.map(() => []);
    for (const [cls, , flat] of doc.roads) {
      const pos: number[] = [];
      let x = flat[0];
      let y = flat[1];
      pos.push(x / 1e5, y / 1e5);
      for (let i = 2; i < flat.length; i += 2) {
        x += flat[i];
        y += flat[i + 1];
        pos.push(x / 1e5, y / 1e5);
      }
      byClass[cls].push(
        new GeometryInstance({
          geometry: new GroundPolylineGeometry({ positions: Cartesian3.fromDegreesArray(pos), width: STYLE[cls].width }),
          attributes: { color: ColorGeometryInstanceAttribute.fromColor(STYLE[cls].color) },
        }),
      );
    }
    if (this.widget.isDestroyed()) return;
    // Draw minor classes first so major roads sit on top.
    this.primitives = byClass.map((instances) =>
      instances.length
        ? new GroundPolylinePrimitive({ geometryInstances: instances, appearance: new PolylineColorAppearance(), asynchronous: true })
        : undefined,
    );
    for (let c = STYLE.length - 1; c >= 0; c--) {
      const p = this.primitives[c];
      if (p) this.widget.scene.groundPrimitives.add(p);
    }
    this.removeListener = this.widget.scene.preRender.addEventListener(() => this.updateDetail());
    this.updateDetail();
  }

  private updateDetail() {
    const h = this.widget.camera.positionCartographic.height;
    this.primitives.forEach((p, c) => {
      if (p) p.show = this.visible && h < STYLE[c].maxHeight;
    });
  }

  async setVisible(visible: boolean) {
    this.visible = visible;
    if (visible && !this.loaded) this.loaded = this.load();
    if (this.loaded) await this.loaded;
    this.updateDetail();
    if (!this.widget.isDestroyed()) this.widget.scene.requestRender();
  }

  destroy() {
    this.removeListener?.();
    if (this.widget.isDestroyed()) return;
    for (const p of this.primitives) if (p) this.widget.scene.groundPrimitives.remove(p);
    this.primitives = [];
  }
}
