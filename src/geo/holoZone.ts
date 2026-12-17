import {
  Cartesian3,
  ClassificationType,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  GroundPrimitive,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
  PolylineColorAppearance,
  type CesiumWidget,
} from 'cesium';
import { FACADE_SHADER } from './sources/buildings';
import type { LonLat } from '../types';

/** The area the dark overlay covers (west, south, east, north): the whole study area and a margin. */
const AREA = [83.0, 17.5, 83.6, 18.05] as const;
const SIDES = 96;
const DARK = Color.fromCssColorString('#030f26').withAlpha(0.7);
const RING = Color.fromCssColorString('#7be4ff').withAlpha(0.95);

/**
 * The Control Room's hologram zone: a circle on the ground. Inside it the city is the real model; outside, the
 * buildings are the glowing hologram (the facade shader's u_holoCentre / u_holoRadius), the ground is darkened by a
 * translucent overlay on the terrain only (never on the buildings), and a bright ring marks the edge. The zone is
 * rebuilt when the view has moved or zoomed enough to matter, not every frame.
 */
export class HoloZone {
  private overlay: GroundPrimitive | undefined;
  private ring: GroundPolylinePrimitive | undefined;
  private centre: LonLat | undefined;
  private radius = 0;
  private on = false;

  constructor(private readonly widget: CesiumWidget) {}

  /** Moves the zone to `centre` with `radius` metres, unless it is already close enough to that. */
  update(centre: LonLat, radius: number, force = false) {
    if (!this.on) return;
    const kx = 111_320 * Math.cos((centre.lat * Math.PI) / 180);
    const moved = this.centre ? Math.hypot((centre.lon - this.centre.lon) * kx, (centre.lat - this.centre.lat) * 110_574) : Infinity;
    if (!force && moved < this.radius * 0.15 && Math.abs(radius / this.radius - 1) < 0.2) return;
    this.centre = centre;
    this.radius = radius;
    FACADE_SHADER.setUniform('u_holoCentre', Cartesian3.fromDegrees(centre.lon, centre.lat, 0));
    FACADE_SHADER.setUniform('u_holoRadius', radius);
    this.build();
    this.widget.scene.requestRender();
  }

  setActive(on: boolean) {
    this.on = on;
    if (!on) {
      this.remove(this.overlay, this.ring);
      this.overlay = this.ring = undefined;
      this.centre = undefined;
      FACADE_SHADER.setUniform('u_holoRadius', 1e9);
      this.widget.scene.requestRender();
    }
  }

  private circle(): { lon: number; lat: number }[] {
    const c = this.centre!;
    const kx = 111_320 * Math.cos((c.lat * Math.PI) / 180);
    return Array.from({ length: SIDES }, (_, i) => {
      const a = (i / SIDES) * Math.PI * 2;
      return { lon: c.lon + (Math.cos(a) * this.radius) / kx, lat: c.lat + (Math.sin(a) * this.radius) / 110_574 };
    });
  }

  private build() {
    const { scene } = this.widget;
    const pts = this.circle();
    const [w, s, e, n] = AREA;
    const outer = Cartesian3.fromDegreesArray([w, s, e, s, e, n, w, n]);
    // The hole is wound the other way round the outer ring, as Cesium expects.
    const hole = Cartesian3.fromDegreesArray([...pts].reverse().flatMap((p) => [p.lon, p.lat]));
    const overlay = new GroundPrimitive({
      geometryInstances: new GeometryInstance({
        geometry: new PolygonGeometry({ polygonHierarchy: new PolygonHierarchy(outer, [new PolygonHierarchy(hole)]), perPositionHeight: false }),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(DARK) },
      }),
      appearance: new PerInstanceColorAppearance({ flat: true, translucent: true }),
      classificationType: ClassificationType.TERRAIN,
      asynchronous: true,
    });
    const closed = [...pts, pts[0]];
    const ring = new GroundPolylinePrimitive({
      geometryInstances: new GeometryInstance({
        geometry: new GroundPolylineGeometry({ positions: Cartesian3.fromDegreesArray(closed.flatMap((p) => [p.lon, p.lat])), width: 5 }),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(RING) },
      }),
      appearance: new PolylineColorAppearance(),
      asynchronous: true,
    });
    const old = [this.overlay, this.ring];
    scene.groundPrimitives.add(overlay);
    scene.groundPrimitives.add(ring);
    this.overlay = overlay;
    this.ring = ring;
    // The old zone goes once the new one can be drawn, so the ground never flashes back to bright.
    let removed = false;
    const swap = () => {
      if (removed) return;
      removed = true;
      this.remove(...old);
      scene.requestRender();
    };
    const off = scene.preRender.addEventListener(() => {
      if (overlay.ready || overlay.isDestroyed()) {
        off();
        swap();
      }
    });
    window.setTimeout(() => {
      off();
      swap();
    }, 5000);
  }

  private remove(...items: (GroundPrimitive | GroundPolylinePrimitive | undefined)[]) {
    if (this.widget.isDestroyed()) return;
    for (const p of items) if (p && !p.isDestroyed()) this.widget.scene.groundPrimitives.remove(p);
  }

  destroy() {
    this.setActive(false);
  }
}
