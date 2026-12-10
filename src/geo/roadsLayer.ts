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

const STYLE: { color: Color; width: number; maxHeight: number }[] = [
  { color: Color.fromCssColorString('#d49a2a').withAlpha(0.95), width: 3.5, maxHeight: Infinity }, // major
  { color: Color.fromCssColorString('#c7834a').withAlpha(0.9), width: 2.4, maxHeight: Infinity }, // secondary
  { color: Color.fromCssColorString('#6f665b').withAlpha(0.7), width: 1.5, maxHeight: 9000 }, // local
  { color: Color.fromCssColorString('#8d8478').withAlpha(0.55), width: 1.1, maxHeight: 4000 }, // service
  { color: Color.fromCssColorString('#13706e').withAlpha(0.6), width: 1.0, maxHeight: 3000 }, // path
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
