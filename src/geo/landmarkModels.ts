import {
  BoxGeometry,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  Credit,
  CylinderGeometry,
  EllipsoidGeometry,
  GeometryInstance,
  Math as CMath,
  Matrix3,
  Matrix4,
  PerInstanceColorAppearance,
  PolygonGeometry,
  PolygonHierarchy,
  Primitive,
  Transforms,
  type CesiumWidget,
  type Geometry,
} from 'cesium';

/**
 * Simple 3D models of the landmark objects, built in code (no third-party models). Positions, headings
 * and sizes come from the objects' own OpenStreetMap outlines, measured by scripts/data/build_landmarks.py
 * (public/data/landmarks/vizag-landmark-objects.json). The shapes themselves (sail, wings, decks, tiers,
 * figures) are stylised. The building footprints these models stand in for are hidden in the tiles.
 */
const URL = `${import.meta.env.BASE_URL}data/landmarks/vizag-landmark-objects.json`;
const STATUES_URL = `${import.meta.env.BASE_URL}data/beach/vizag-beach-statues.json`;

export const MODELS_CREDIT = new Credit('Landmark models: stylised, built in code; positions, outlines and headings from OpenStreetMap (ODbL)');

interface ObjectDoc {
  kind: 'submarine' | 'aircraft' | 'wreck' | 'memorial' | 'lighthouse' | 'temple' | 'statue';
  osm: string;
  lon: number;
  lat: number;
  heading: number;
  length?: number;
  width?: number;
  outline?: [number, number][];
  towerHeight?: number | null;
  height?: number;
}
interface Doc {
  objects: ObjectDoc[];
  tanks: { lon: number; lat: number; diameter: number; height: number }[];
  cranes: { lon: number; lat: number; heading: number }[];
}

/** The landmark (drawer) each object belongs to. */
const LANDMARK_OF: Record<ObjectDoc['kind'] | 'tank' | 'crane', string> = {
  submarine: 'ins-kursura',
  aircraft: 'tu-142',
  memorial: 'victory-at-sea',
  statue: 'kailasagiri',
  wreck: 'tenneti-park',
  lighthouse: 'dolphins-nose',
  temple: 'simhachalam',
  tank: 'vizag-port',
  crane: 'vizag-port',
};

type Shape =
  | { box: [number, number, number] }
  | { cyl: { length: number; top: number; bottom: number; slices?: number } }
  | { ell: [number, number, number] };

/** One part in the model's frame: x right, y forward (the heading), z up, metres; `at` is the part's centre. */
interface Part {
  shape: Shape;
  at: [number, number, number];
  /** Degrees: yaw about z (counter-clockwise), pitch about x (90 lays a cylinder's top along -y; positive tilts +y upwards). */
  yaw?: number;
  pitch?: number;
  color: string;
}

const VF = PerInstanceColorAppearance.VERTEX_FORMAT;

function geometry(shape: Shape): Geometry | undefined {
  if ('box' in shape) return BoxGeometry.createGeometry(BoxGeometry.fromDimensions({ dimensions: new Cartesian3(...shape.box), vertexFormat: VF }));
  if ('cyl' in shape) {
    const c = shape.cyl;
    return CylinderGeometry.createGeometry(new CylinderGeometry({ length: c.length, topRadius: c.top, bottomRadius: c.bottom, slices: c.slices ?? 14, vertexFormat: VF }));
  }
  return EllipsoidGeometry.createGeometry(new EllipsoidGeometry({ radii: new Cartesian3(...shape.ell), stackPartitions: 10, slicePartitions: 14, vertexFormat: VF }));
}

// ------------------------------------------------------------------ the models

function submarine(o: ObjectDoc): Part[] {
  const L = o.length ?? 90;
  const R = 3.75; // beam 7.5 m (see the INS Kursura facts)
  const z = R + 1.2;
  const hull = '#3d4550';
  const Lm = 0.68 * L;
  const yc = 0.02 * L;
  return [
    { shape: { cyl: { length: Lm, top: R, bottom: R, slices: 16 } }, at: [0, yc, z], pitch: 90, color: hull },
    { shape: { ell: [R, 0.12 * L, R] }, at: [0, yc + Lm / 2, z], color: hull },
    { shape: { cyl: { length: 0.2 * L, top: 0.5, bottom: R, slices: 16 } }, at: [0, yc - Lm / 2 - 0.1 * L, z], pitch: 90, color: hull },
    { shape: { box: [2.4, Lm * 1.05, 1.0] }, at: [0, yc, z + R - 0.1], color: '#4a535f' },
    { shape: { box: [2.6, 0.13 * L, 5.5] }, at: [0, 0.1 * L, z + R + 2.6], color: hull },
    { shape: { box: [0.4, 3, 4] }, at: [0, -0.5 * L, z + 1.5], color: hull },
    ...[-0.25, 0, 0.25].map((f): Part => ({ shape: { box: [R * 2.2, 2, 1.6] }, at: [0, f * L, 0.8], color: '#cfc8bb' })),
  ];
}

function aircraft(o: ObjectDoc): Part[] {
  const L = o.length ?? 49.5;
  const W = o.width ?? 50;
  const r = 1.5;
  const z = 4.6;
  const skin = '#d3d6da';
  const dark = '#5a5f66';
  const sweep = 35;
  const tan = Math.tan(CMath.toRadians(sweep));
  const cos = Math.cos(CMath.toRadians(sweep));
  const root = 0.05 * L;
  const half = W / 2 - 1.2;
  const parts: Part[] = [
    { shape: { cyl: { length: 0.78 * L, top: r, bottom: r } }, at: [0, 0.02 * L, z], pitch: 90, color: skin },
    { shape: { ell: [r, 0.09 * L, r] }, at: [0, 0.41 * L, z], color: skin },
    { shape: { cyl: { length: 0.14 * L, top: 0.35, bottom: r } }, at: [0, -0.44 * L, z], pitch: 90, color: skin },
    // Fin, leaning back, and the main and nose gear.
    { shape: { box: [0.45, 7, 8.5] }, at: [0, -0.4 * L, z + r + 3.6], pitch: 30, color: skin },
    { shape: { box: [0.6, 0.6, z - r] }, at: [0, 0.38 * L, (z - r) / 2], color: dark },
    { shape: { box: [1.0, 3, z - r + 0.2] }, at: [4, 0, (z - r) / 2], color: dark },
    { shape: { box: [1.0, 3, z - r + 0.2] }, at: [-4, 0, (z - r) / 2], color: dark },
  ];
  for (const s of [1, -1]) {
    // Wing: a thin box along the swept span.
    const len = half / cos;
    parts.push({
      shape: { box: [len, 5.2, 0.45] },
      at: [s * (1.2 + half / 2), root - (half / 2) * tan, z - 0.2],
      yaw: -s * sweep,
      color: skin,
    });
    // Tailplane, swept 30°, low on the tail.
    parts.push({
      shape: { box: [7.4 / Math.cos(CMath.toRadians(30)), 3.0, 0.35] },
      at: [s * 3.7, -0.43 * L - 3.7 * Math.tan(CMath.toRadians(30)), z + 0.2],
      yaw: -s * 30,
      color: skin,
    });
    // Two engines per side with contra-rotating propellers (shown as discs).
    for (const f of [0.26, 0.52]) {
      const x = s * (1.2 + f * half);
      const y = root - f * half * tan;
      parts.push({ shape: { cyl: { length: 7, top: 0.85, bottom: 0.85, slices: 10 } }, at: [x, y + 1.2, z - 0.6], pitch: 90, color: skin });
      parts.push({ shape: { cyl: { length: 0.25, top: 2.6, bottom: 2.6, slices: 16 } }, at: [x, y + 5.0, z - 0.6], pitch: 90, color: dark });
    }
  }
  return parts;
}

function wreck(o: ObjectDoc): Part[] {
  const L = o.length ?? 80;
  const w = o.width ?? 12;
  const rb = w * 0.577; // triangle with side w
  const hullFront = -0.07 * L + 0.41 * L;
  return [
    { shape: { box: [w, 0.82 * L, 7] }, at: [0, -0.07 * L, 2], color: '#7d4f36' },
    { shape: { cyl: { length: 7, top: rb, bottom: rb, slices: 3 } }, at: [0, hullFront + rb / 2, 2], yaw: 90, color: '#7d4f36' },
    { shape: { box: [w * 0.82, 0.14 * L, 7] }, at: [0, -0.36 * L, 9], color: '#d9d2c3' },
    { shape: { box: [w * 0.66, 0.09 * L, 3] }, at: [0, -0.36 * L, 14], color: '#e6e0d3' },
    { shape: { cyl: { length: 5, top: 1.2, bottom: 1.4 } }, at: [0, -0.42 * L, 16.5], color: '#9a6a48' },
    { shape: { box: [0.5, 0.5, 10] }, at: [0, 0.2 * L, 10.5], color: '#9a6a48' },
  ];
}

function lighthouse(o: ObjectDoc): Part[] {
  const H = o.towerHeight ?? 12.8;
  const shaft = H - 3;
  return [
    { shape: { cyl: { length: shaft, top: 2.2, bottom: 2.7, slices: 8 } }, at: [0, 0, shaft / 2], color: '#f4f1ea' },
    { shape: { cyl: { length: 0.35, top: 3.0, bottom: 3.0, slices: 8 } }, at: [0, 0, shaft], color: '#3f444b' },
    { shape: { cyl: { length: 2, top: 1.5, bottom: 1.5, slices: 8 } }, at: [0, 0, shaft + 1.2], color: '#f1cf6a' },
    { shape: { ell: [1.6, 1.6, 1.0] }, at: [0, 0, shaft + 2.2], color: '#4a4f55' },
  ];
}

function memorial(): Part[] {
  return [
    { shape: { box: [5, 5, 1.2] }, at: [0, 0, 1.1], color: '#e9e3d6' },
    { shape: { box: [1.8, 1.8, 11] }, at: [0, 0, 7.2], color: '#f3efe6' },
    { shape: { box: [2.6, 2.6, 0.8] }, at: [0, 0, 13.1], color: '#e9e3d6' },
  ];
}

function temple(): Part[] {
  const stone = '#d6c3a0';
  const tiers: [number, number][] = [
    [16, 6],
    [13, 4],
    [10, 4],
    [7, 3.5],
    [4.5, 3],
  ];
  const parts: Part[] = [];
  let z = 0.5;
  for (const [s, h] of tiers) {
    parts.push({ shape: { box: [s, s, h] }, at: [0, 0, z + h / 2], color: stone });
    z += h;
  }
  parts.push({ shape: { ell: [2.4, 2.4, 1.8] }, at: [0, 0, z + 0.6], color: stone });
  parts.push({ shape: { cyl: { length: 1.4, top: 0.2, bottom: 0.6, slices: 8 } }, at: [0, 0, z + 2.8], color: '#d9a441' });
  return parts;
}

function statue(o: ObjectDoc): Part[] {
  const white = '#f6f4ef';
  const base = 2.2;
  const figure = (x: number, k: number, bun: boolean): Part[] => [
    { shape: { ell: [3.0 * k, 2.2 * k, 1.1 * k] }, at: [x, 0.3 * k, base + 1.1 * k], color: white },
    { shape: { ell: [1.9 * k, 1.4 * k, 2.9 * k] }, at: [x, 0, base + 4.6 * k], color: white },
    { shape: { ell: [0.95 * k, 0.95 * k, 1.15 * k] }, at: [x, 0.1 * k, base + 8.3 * k], color: white },
    ...(bun ? [{ shape: { cyl: { length: 1.4, top: 0.3, bottom: 0.8 } }, at: [x, 0, base + 10.0 * k], color: white } as Part] : []),
  ];
  const k = (o.height ?? 12.2) / 11.5;
  return [
    { shape: { box: [16, 9, base] }, at: [0, 0, base / 2], color: '#a39b8d' },
    ...figure(-3.2, k, true),
    ...figure(3.4, k * 0.85, false),
  ];
}

/**
 * A statue mapped beside a beach (OSM gives the position only): a generic standing figure on a plinth. Its
 * size, pose and material are not known, and neither is which way it faces (the data points it at the sea).
 */
function beachStatue(): Part[] {
  const stone = '#b9b1a1';
  const figure = '#d9d2c0';
  const plinth = 2.2;
  return [
    { shape: { box: [2.6, 2.6, plinth] }, at: [0, 0, plinth / 2], color: stone },
    { shape: { box: [3.0, 3.0, 0.3] }, at: [0, 0, 0.15], color: stone },
    { shape: { cyl: { length: 1.7, top: 0.38, bottom: 0.45, slices: 10 } }, at: [0, 0, plinth + 0.85], color: figure },
    { shape: { ell: [0.62, 0.38, 1.0] }, at: [0, 0, plinth + 2.5], color: figure },
    { shape: { ell: [0.34, 0.32, 0.4] }, at: [0, 0.03, plinth + 3.7], color: figure },
  ];
}

function tank(d: number, h: number): Part[] {
  const r = d / 2;
  return [
    { shape: { cyl: { length: h, top: r, bottom: r, slices: 20 } }, at: [0, 0, h / 2], color: '#eef0f2' },
    { shape: { ell: [r, r, Math.min(r * 0.15, 2)] }, at: [0, 0, h], color: '#e2e6ea' },
  ];
}

/** A harbour portal crane. Height and shape are estimated (OSM maps only the position). */
function crane(): Part[] {
  const paint = '#d8a93a';
  const jib = 32;
  const tilt = 20;
  const pivot: [number, number, number] = [0, 2, 14];
  const dy = (Math.cos(CMath.toRadians(tilt)) * jib) / 2;
  const dz = (Math.sin(CMath.toRadians(tilt)) * jib) / 2;
  return [
    ...[
      [4, 4],
      [4, -4],
      [-4, 4],
      [-4, -4],
    ].map(([x, y]): Part => ({ shape: { box: [0.8, 0.8, 10] }, at: [x, y, 5], color: paint })),
    { shape: { box: [9, 9, 1] }, at: [0, 0, 10], color: paint },
    { shape: { box: [6, 7, 5] }, at: [0, -1, 12.5], color: '#e7e2d6' },
    { shape: { box: [1.2, jib, 1.2] }, at: [pivot[0], pivot[1] + dy, pivot[2] + dz], pitch: tilt, color: paint },
  ];
}

// ------------------------------------------------------------------ assembly

interface Anchor {
  lon: number;
  lat: number;
  heading: number;
  parts: Part[];
  landmark: string;
  /** Optional ground slab from an outline (metres east/north of the anchor). */
  slab?: { outline: [number, number][]; height: number; color: string };
}

export class LandmarkModels {
  private primitive: Primitive | undefined;
  private anchors: Anchor[] = [];

  constructor(private readonly widget: CesiumWidget) {}

  async load(): Promise<void> {
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`landmark models: HTTP ${res.status}`);
    const doc = (await res.json()) as Doc;
    for (const o of doc.objects) {
      const parts =
        o.kind === 'submarine' ? submarine(o)
        : o.kind === 'aircraft' ? aircraft(o)
        : o.kind === 'wreck' ? wreck(o)
        : o.kind === 'lighthouse' ? lighthouse(o)
        : o.kind === 'memorial' ? memorial()
        : o.kind === 'temple' ? temple()
        : statue(o);
      const slab =
        o.kind === 'memorial' && o.outline ? { outline: o.outline, height: 0.5, color: '#e4dccb' }
        : undefined; // (the temple compound is on a hillside: a flat slab there reads as a block)
      this.anchors.push({ lon: o.lon, lat: o.lat, heading: o.kind === 'memorial' || o.kind === 'temple' || o.kind === 'lighthouse' ? 0 : o.heading, parts, landmark: LANDMARK_OF[o.kind], slab });
    }
    try {
      const res = await fetch(STATUES_URL);
      if (res.ok) {
        const { statues } = (await res.json()) as { statues: { osm: string; lon: number; lat: number; heading: number }[] };
        for (const s of statues) this.anchors.push({ lon: s.lon, lat: s.lat, heading: s.heading, parts: beachStatue(), landmark: `statue:${s.osm}` });
      }
    } catch (e) {
      console.warn('[vizag] beach statues unavailable', e);
    }
    for (const t of doc.tanks) this.anchors.push({ lon: t.lon, lat: t.lat, heading: 0, parts: tank(t.diameter, t.height), landmark: LANDMARK_OF.tank });
    for (const c of doc.cranes) this.anchors.push({ lon: c.lon, lat: c.lat, heading: c.heading, parts: crane(), landmark: LANDMARK_OF.crane });
  }

  /** Points whose ground height is needed (one per model). */
  points(): { lon: number; lat: number }[] {
    return this.anchors.map(({ lon, lat }) => ({ lon, lat }));
  }

  /** (Re)builds the models on the given ground heights (ellipsoidal metres, same order as points()). */
  place(heights: number[]) {
    const { scene } = this.widget;
    if (this.primitive) scene.primitives.remove(this.primitive);
    const instances: GeometryInstance[] = [];
    this.anchors.forEach((a, i) => {
      const ground = heights[i] ?? 0;
      const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(a.lon, a.lat, ground));
      const turn = Matrix4.multiplyByMatrix3(frame, Matrix3.fromRotationZ(CMath.toRadians(-a.heading)), new Matrix4());
      for (const p of a.parts) {
        const geom = geometry(p.shape);
        if (!geom) continue;
        let m = Matrix4.multiplyByTranslation(turn, new Cartesian3(...p.at), new Matrix4());
        if (p.yaw) m = Matrix4.multiplyByMatrix3(m, Matrix3.fromRotationZ(CMath.toRadians(p.yaw)), m);
        if (p.pitch) m = Matrix4.multiplyByMatrix3(m, Matrix3.fromRotationX(CMath.toRadians(p.pitch)), m);
        instances.push(
          new GeometryInstance({ geometry: geom, modelMatrix: m, id: a.landmark, attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(p.color)) } }),
        );
      }
      if (a.slab) {
        const k = 111_320 * Math.cos(CMath.toRadians(a.lat));
        const ring = a.slab.outline.flatMap(([x, y]) => [a.lon + x / k, a.lat + y / 110_574]);
        const poly = PolygonGeometry.createGeometry(
          new PolygonGeometry({
            polygonHierarchy: new PolygonHierarchy(Cartesian3.fromDegreesArray(ring)),
            height: ground - 2,
            extrudedHeight: ground + a.slab.height,
            vertexFormat: VF,
          }),
        );
        if (poly) instances.push(new GeometryInstance({ geometry: poly, id: a.landmark, attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(a.slab.color)) } }));
      }
    });
    this.primitive = scene.primitives.add(
      new Primitive({ geometryInstances: instances, appearance: new PerInstanceColorAppearance({ closed: true }), asynchronous: false }),
    );
    scene.requestRender();
  }

  destroy() {
    if (this.primitive && !this.widget.isDestroyed()) this.widget.scene.primitives.remove(this.primitive);
    this.primitive = undefined;
  }
}
