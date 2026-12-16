import type { Part } from './landmarkModels';

/**
 * The ACA-VDCA cricket stadium at Madhurawada (scripts/data/build_stadium.py).
 *
 * Real: the outlines of the three stands and the gaps between them (OpenStreetMap), and that it has two tiers
 * of seats (Wikipedia). The look follows Wikimedia Commons photos: a cream front with green floor bands, a
 * pale roof, coloured seat blocks and tall floodlight masts. Invented: every height, the number of rows, which
 * block has which colour, the mast positions and height, and which way the pitch runs. The field markings use
 * cricket's standard sizes (20.12 m pitch, 27.4 m fielding circle).
 */
export interface StadiumDoc {
  lon: number;
  lat: number;
  /** Ellipsoidal height the terrain is padded to under the whole stadium. */
  ground: number;
  stands: { osm: string; sections: [angle: number, inner: number, outer: number][] }[];
  masts: [number, number][];
}

type Vec = [number, number, number];
type Section = StadiumDoc['stands'][number]['sections'][number];

const CREAM = '#e9dfc4';
const SHADE = '#6f6a5e';
const GREEN = '#4f9a6b';
const CONCRETE = '#b8b2a4';
const ROOF = '#c3c7c4';
const LOWER = ['#e8c04a', '#3f6fb5', '#e8c04a', '#3f9a76'];
const UPPER = ['#3f6fb5', '#a34a45'];
/** Seat blocks: this many degrees of the ring share a colour, with a grey stairway between blocks. */
const BLOCK = 18;

/** Collects triangles by colour, so each colour becomes one mesh. */
class Mesh {
  private readonly tris = new Map<string, number[]>();

  quad(a: Vec, b: Vec, c: Vec, d: Vec, color: string) {
    let list = this.tris.get(color);
    if (!list) this.tris.set(color, (list = []));
    list.push(...a, ...b, ...c, ...a, ...c, ...d);
  }

  parts(): Part[] {
    return [...this.tris].map(([color, tri]) => ({ shape: { tri }, at: [0, 0, 0], color }));
  }
}

/** A point of a cross-section: `t` from the inner edge (0) to the outer (1), `d` extra metres outwards. */
function at([angle, inner, outer]: Section, t: number, z: number, d = 0): Vec {
  const r = inner + (outer - inner) * t + d;
  const a = (angle * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a), z];
}

/** One stand: seating steps, the walkway between the tiers, roof, back wall and facade, and closed ends. */
function stand(mesh: Mesh, sections: Section[]) {
  for (let i = 0; i + 1 < sections.length; i++) {
    const p = sections[i];
    const q = sections[i + 1];
    const mid = (p[0] + q[0]) / 2 + 360;
    const block = Math.floor(mid / BLOCK);
    const stairs = mid % BLOCK < 1.6;
    /** A strip of surface between two points of the cross-section. */
    const strip = (t0: number, z0: number, t1: number, z1: number, color: string, d0 = 0, d1 = 0) =>
      mesh.quad(at(p, t0, z0, d0), at(q, t0, z0, d0), at(q, t1, z1, d1), at(p, t1, z1, d1), color);
    const rows = (t0: number, t1: number, z0: number, z1: number, count: number, colors: string[]) => {
      const seat = stairs ? CONCRETE : colors[block % colors.length];
      for (let k = 0; k < count; k++) {
        const a = t0 + ((t1 - t0) * k) / count;
        const b = t0 + ((t1 - t0) * (k + 1)) / count;
        const low = z0 + ((z1 - z0) * k) / count;
        const high = z0 + ((z1 - z0) * (k + 1)) / count;
        strip(a, low, a, high, CONCRETE);
        strip(a, high, b, high, seat);
      }
    };

    // Ground to the front wall, the lower tier, the walkway's fascia, the upper tier.
    strip(0, -1, 0, 1.4, '#2f5f9e');
    rows(0, 0.46, 1.4, 8, 8, LOWER);
    strip(0.46, 8, 0.46, 9.2, CREAM);
    strip(0.46, 9.2, 0.46, 9.8, GREEN);
    strip(0.46, 9.8, 0.52, 9.8, CONCRETE);
    rows(0.52, 0.92, 9.8, 16.6, 7, UPPER);
    strip(0.92, 16.6, 1, 16.6, CONCRETE);
    // The back of the stands under the roof, then the roof with its green edge.
    strip(1, 16.6, 1, 20, SHADE);
    strip(0.56, 20.6, 1, 19.6, ROOF, 0, 2);
    strip(0.56, 20, 0.56, 20.6, GREEN);
    strip(1, 19, 1, 19.6, GREEN, 2, 2);
    // Outer front: parapets and floor bands with shaded openings between them.
    strip(1, -1, 1, 3.2, CREAM);
    for (const floor of [3.2, 7.6, 12]) {
      strip(1, floor, 1, floor + 0.6, GREEN, 1.2, 1.2);
      strip(1, floor + 0.6, 1, floor + 0.6, CREAM, 1.2, 0);
      strip(1, floor + 0.6, 1, floor + 1.8, CREAM, 1.2, 1.2);
      strip(1, floor + 0.6, 1, floor + 4.4, SHADE);
      strip(1, floor, 1, floor, CONCRETE, 0, 1.2);
    }
  }

  // Columns up the front and posts to the roof, every third section.
  const pier = (s: Section, d: number, w: number, z0: number, z1: number, color: string) => {
    const half = ((w / 2 / s[2]) * 180) / Math.PI;
    const l: Section = [s[0] - half, s[1], s[2]];
    const r: Section = [s[0] + half, s[1], s[2]];
    mesh.quad(at(l, 1, z0, d), at(r, 1, z0, d), at(r, 1, z1, d), at(l, 1, z1, d), color);
    for (const side of [l, r]) mesh.quad(at(side, 1, z0), at(side, 1, z0, d), at(side, 1, z1, d), at(side, 1, z1), color);
  };
  for (let i = 0; i < sections.length; i += 3) pier(sections[i], 1.5, 0.9, -1, 19.2, CREAM);

  // Ends: the solid under the seats, and the back frame up to the roof.
  const profile: [number, number][] = [[0, 1.4], [0.46, 9.8], [0.52, 9.8], [0.92, 16.6], [1, 16.6]];
  for (const s of [sections[0], sections[sections.length - 1]]) {
    for (let k = 0; k + 1 < profile.length; k++) {
      const [t0, z0] = profile[k];
      const [t1, z1] = profile[k + 1];
      mesh.quad(at(s, t0, -1), at(s, t1, -1), at(s, t1, z1), at(s, t0, z0), CREAM);
    }
    mesh.quad(at(s, 0.94, 16.6), at(s, 1, 16.6), at(s, 1, 19.6), at(s, 0.94, 19.7), CREAM);
  }
}

/** A flat ring (or disc) sector on the field. */
function ring(mesh: Mesh, r0: number, r1: number, z: number, color: string, segments = 96, dash = 1) {
  for (let i = 0; i < segments; i += dash) {
    const [a, b] = [(i / segments) * 2 * Math.PI, ((i + 1) / segments) * 2 * Math.PI];
    mesh.quad([r0 * Math.cos(a), r0 * Math.sin(a), z], [r1 * Math.cos(a), r1 * Math.sin(a), z], [r1 * Math.cos(b), r1 * Math.sin(b), z], [r0 * Math.cos(b), r0 * Math.sin(b), z], color);
  }
}

function rect(mesh: Mesh, x0: number, y0: number, x1: number, y1: number, z: number, color: string) {
  mesh.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], color);
}

/** Mown bands, boundary rope, fielding circle, and the pitch square with its strip and creases. */
function field(mesh: Mesh) {
  const R = 63;
  const band = 9;
  for (let k = -7; k < 7; k++) {
    // Each band follows the circle, in short slices.
    for (let s = 0; s < 4; s++) {
      const x0 = Math.max(-R, (k + s / 4) * band);
      const x1 = Math.min(R, (k + (s + 1) / 4) * band);
      if (x1 <= x0) continue;
      const [h0, h1] = [Math.sqrt(R * R - x0 * x0), Math.sqrt(R * R - x1 * x1)];
      mesh.quad([x0, -h0, 0.25], [x1, -h1, 0.25], [x1, h1, 0.25], [x0, h0, 0.25], k % 2 ? '#7fb563' : '#8dc270');
    }
  }
  ring(mesh, R - 0.6, R, 0.32, '#f4f4ee');
  ring(mesh, 27.15, 27.65, 0.32, '#f4f4ee', 120, 2);
  rect(mesh, -12, -13, 12, 13, 0.32, '#b9b978');
  rect(mesh, -1.53, -11.3, 1.53, 11.3, 0.38, '#d9c58f');
  for (const y of [-10.06, -8.84, 8.84, 10.06]) rect(mesh, -1.9, y - 0.09, 1.9, y + 0.09, 0.42, '#f8f8f2');
}

/** A mast with its bank of lamps facing the middle of the field. */
function mast([x, y]: [number, number]): Part[] {
  const H = 50;
  const yaw = (Math.atan2(y, x) * 180) / Math.PI + 90;
  const inward = 1 / Math.hypot(x, y);
  const [ux, uy] = [-x * inward, -y * inward];
  const [sx, sy] = [-uy, ux];
  const parts: Part[] = [
    { shape: { cyl: { length: H + 8, top: 0.55, bottom: 1.2, slices: 10 } }, at: [x, y, H / 2 - 4], color: '#c9ced2' },
    { shape: { box: [12.6, 0.8, 9.6] }, at: [x, y, H + 3.6], yaw, color: '#59636b' },
  ];
  for (let row = 0; row < 5; row++) {
    for (let col = -3; col <= 3; col++) {
      parts.push({ shape: { box: [1.2, 0.5, 1.2] }, at: [x + sx * col * 1.7 + ux * 0.6, y + sy * col * 1.7 + uy * 0.6, H + 0.2 + row * 1.7], yaw, color: '#f4f6ee', glow: true });
    }
  }
  return parts;
}

export function stadiumParts(doc: StadiumDoc): Part[] {
  const mesh = new Mesh();
  field(mesh);
  for (const s of doc.stands) stand(mesh, s.sections);
  return [...mesh.parts(), ...doc.masts.flatMap(mast)];
}
