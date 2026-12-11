import {
  BoxGeometry,
  Cartesian2,
  Cartesian3,
  ClassificationType,
  Color,
  ColorGeometryInstanceAttribute,
  Credit,
  DistanceDisplayCondition,
  GeometryInstance,
  GroundPolylineGeometry,
  GroundPolylinePrimitive,
  HeadingPitchRoll,
  LabelCollection,
  LabelStyle,
  Matrix4,
  PerInstanceColorAppearance,
  PointPrimitiveCollection,
  PolylineColorAppearance,
  Primitive,
  Transforms,
  VerticalOrigin,
  type CesiumWidget,
  type PointPrimitive,
} from 'cesium';
import { busClock, loadBuses, type BusSchedule } from '../services/buses';
import type { LonLat } from '../types';
import { BUS_TYPE_COLORS } from './busColors';

/**
 * Scheduled buses on the map. Every bus on the road is a dot coloured by service type; close to the camera it
 * becomes a bus-sized 3D model (12 × 2.6 × 3.1 m) turned along its path. Positions come from the timetable
 * (services/buses.ts), at the time of day in India shifted by the panel's offset.
 */
export const BUS_CREDIT = new Credit(
  'Buses (scheduled, not live): timetable © reclaim.city, github.com/reclaimchennai/apsrtc (ODbL 1.0), from APSRTC Live Track; paths © OpenStreetMap contributors',
);

/** Models are drawn within this distance of the camera (metres), the nearest first. */
const MODEL_RANGE = 2200;
const MAX_MODELS = 60;
/** Dots are drawn over terrain and buildings up to this distance: depth-testing them cuts them in half from high up. */
const SHOW_THROUGH = 40_000;

export interface BusId {
  bus: number;
}

const VF = PerInstanceColorAppearance.VERTEX_FORMAT;
const box = (x: number, y: number, z: number) =>
  BoxGeometry.createGeometry(BoxGeometry.fromDimensions({ dimensions: new Cartesian3(x, y, z), vertexFormat: VF }))!;

export class BusLayer {
  private schedule: BusSchedule | undefined;
  private on = false;
  private offset = 0;
  private route: number | null = null;
  private trip: number | null = null;
  private timer = 0;
  private points: PointPrimitiveCollection | undefined;
  private readonly dots = new Map<number, PointPrimitive>();
  private readonly models = new Map<number, Primitive>();
  private lines: GroundPolylinePrimitive[] = [];
  private stopDots: PointPrimitiveCollection | undefined;
  private stopLabels: LabelCollection | undefined;
  private shownRoute: number | null = null;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
  ) {}

  async setState(next: { on: boolean; offset: number; route: number | null; trip: number | null }) {
    const toggled = next.on !== this.on;
    ({ on: this.on, offset: this.offset, route: this.route, trip: this.trip } = next);
    if (toggled) {
      if (this.on) this.widget.creditDisplay.addStaticCredit(BUS_CREDIT);
      else this.widget.creditDisplay.removeStaticCredit(BUS_CREDIT);
    }
    if (!this.on) return this.clear();
    this.schedule = await loadBuses();
    if (this.widget.isDestroyed() || !this.on) return;
    this.showRoute();
    this.tick();
  }

  /** The points of a route, for framing it. */
  async routePoints(route: number): Promise<LonLat[]> {
    const schedule = await loadBuses();
    return schedule.routeGeometry(route).paths.flatMap((p) => Array.from(p.lon, (lon, i) => ({ lon, lat: p.lat[i] })));
  }

  /** Moves the buses, then sleeps: often when close (smooth motion), rarely from high up. */
  private tick = () => {
    window.clearTimeout(this.timer);
    if (!this.on || this.widget.isDestroyed()) return;
    const height = this.widget.camera.positionCartographic.height;
    if (!document.hidden && this.widget.useDefaultRenderLoop) this.update();
    this.timer = window.setTimeout(this.tick, height < 3000 ? 50 : 300);
  };

  private update() {
    const schedule = this.schedule!;
    const { scene, camera } = this.widget;
    const minute = busClock(this.offset);
    this.points ??= scene.primitives.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;

    const seen = new Set<number>();
    const near: { trip: number; distance: number; position: Cartesian3; heading: number; type: number }[] = [];
    for (const trip of schedule.running(minute)) {
      const at = schedule.position(trip, minute)!;
      const route = schedule.patterns[schedule.trips[trip].pattern].route;
      const type = schedule.routes[route].type;
      const ground = this.heightAt(at.lon, at.lat);
      const position = Cartesian3.fromDegrees(at.lon, at.lat, ground + 4);
      const chosen = trip === this.trip;
      const faded = this.route !== null && route !== this.route;
      seen.add(trip);

      let dot = this.dots.get(trip);
      if (!dot) {
        dot = this.points.add({ id: { bus: trip } satisfies BusId, position, disableDepthTestDistance: SHOW_THROUGH });
        this.dots.set(trip, dot);
      }
      dot.position = position;
      dot.color = Color.fromCssColorString(BUS_TYPE_COLORS[type]).withAlpha(faded ? 0.25 : 1);
      dot.pixelSize = chosen ? 15 : faded ? 6 : 9;
      dot.outlineColor = chosen ? Color.fromCssColorString('#1e1a15') : Color.WHITE.withAlpha(faded ? 0.3 : 1);
      dot.outlineWidth = chosen ? 3 : 1.5;
      dot.show = true;

      const distance = Cartesian3.distance(camera.positionWC, position);
      if (distance < MODEL_RANGE && !faded) {
        near.push({ trip, distance, position: Cartesian3.fromDegrees(at.lon, at.lat, ground), heading: at.heading, type });
      }
    }
    for (const [trip, dot] of this.dots) {
      if (seen.has(trip)) continue;
      this.points.remove(dot);
      this.dots.delete(trip);
    }

    near.sort((a, b) => a.distance - b.distance);
    const modelled = new Set<number>();
    for (const bus of near.slice(0, MAX_MODELS)) {
      modelled.add(bus.trip);
      let model = this.models.get(bus.trip);
      if (!model) {
        model = scene.primitives.add(this.model(bus.trip, bus.type)) as Primitive;
        this.models.set(bus.trip, model);
      }
      model.modelMatrix = Transforms.headingPitchRollToFixedFrame(bus.position, new HeadingPitchRoll(bus.heading, 0, 0));
      // The dot stays only on the selected bus, as its marker.
      if (bus.trip !== this.trip) this.dots.get(bus.trip)!.show = false;
    }
    for (const [trip, model] of this.models) {
      if (modelled.has(trip)) continue;
      scene.primitives.remove(model);
      this.models.delete(trip);
    }
    scene.requestRender();
  }

  /** One bus: x right, y forward, z up from the road. */
  private model(trip: number, type: number): Primitive {
    const part = (size: [number, number, number], z: number, css: string) =>
      new GeometryInstance({
        id: { bus: trip } satisfies BusId,
        geometry: box(...size),
        modelMatrix: Matrix4.fromTranslation(new Cartesian3(0, 0, z)),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(css)) },
      });
    return new Primitive({
      geometryInstances: [
        part([2.3, 10, 0.7], 0.35, '#2b2723'), // wheels and chassis
        part([2.6, 12, 2.1], 1.65, BUS_TYPE_COLORS[type]),
        part([2.66, 11.2, 0.8], 2.15, '#33434d'), // windows
        part([2.5, 11.7, 0.35], 2.9, '#faf6ef'), // roof
      ],
      appearance: new PerInstanceColorAppearance({ translucent: false, closed: true }),
      asynchronous: false,
    });
  }

  /** The selected route: its paths on the ground and its stops, named when the camera is close. */
  private showRoute() {
    if (this.route === this.shownRoute) return;
    this.clearRoute();
    this.shownRoute = this.route;
    if (this.route === null || !this.schedule) return;
    const { scene } = this.widget;
    const { paths, stops } = this.schedule.routeGeometry(this.route);
    const color = Color.fromCssColorString(BUS_TYPE_COLORS[this.schedule.routes[this.route].type]);
    for (const [width, c] of [[8, Color.fromCssColorString('#faf6ef')], [4, color]] as const) {
      const line = new GroundPolylinePrimitive({
        geometryInstances: paths.map(
          (p) =>
            new GeometryInstance({
              geometry: new GroundPolylineGeometry({ positions: Array.from(p.lon, (lon, i) => Cartesian3.fromDegrees(lon, p.lat[i])), width }),
              attributes: { color: ColorGeometryInstanceAttribute.fromColor(c) },
            }),
        ),
        appearance: new PolylineColorAppearance(),
        // On the ground only: draped over buildings too, the line would run across their roofs.
        classificationType: ClassificationType.TERRAIN,
        asynchronous: true,
      });
      scene.groundPrimitives.add(line);
      this.lines.push(line);
    }
    this.stopDots = scene.primitives.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;
    this.stopLabels = scene.primitives.add(new LabelCollection()) as LabelCollection;
    for (const stop of stops) {
      const position = Cartesian3.fromDegrees(stop.lon, stop.lat, this.heightAt(stop.lon, stop.lat) + 3);
      this.stopDots.add({ position, pixelSize: 7, color: Color.fromCssColorString('#faf6ef'), outlineColor: color, outlineWidth: 2.5, disableDepthTestDistance: SHOW_THROUGH });
      this.stopLabels.add({
        position,
        text: stop.name,
        font: '600 12px Manrope, sans-serif',
        fillColor: Color.fromCssColorString('#1e1a15'),
        outlineColor: Color.fromCssColorString('#faf6ef'),
        outlineWidth: 4,
        style: LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: VerticalOrigin.BOTTOM,
        pixelOffset: new Cartesian2(0, -8),
        distanceDisplayCondition: new DistanceDisplayCondition(0, 3500),
        disableDepthTestDistance: SHOW_THROUGH,
      });
    }
  }

  private clearRoute() {
    this.shownRoute = null;
    if (this.widget.isDestroyed()) return;
    const { scene } = this.widget;
    for (const line of this.lines) scene.groundPrimitives.remove(line);
    this.lines = [];
    if (this.stopDots) scene.primitives.remove(this.stopDots);
    if (this.stopLabels) scene.primitives.remove(this.stopLabels);
    this.stopDots = this.stopLabels = undefined;
  }

  private clear() {
    window.clearTimeout(this.timer);
    this.clearRoute();
    if (this.widget.isDestroyed()) return;
    const { scene } = this.widget;
    if (this.points) scene.primitives.remove(this.points);
    this.points = undefined;
    this.dots.clear();
    for (const model of this.models.values()) scene.primitives.remove(model);
    this.models.clear();
    scene.requestRender();
  }

  destroy() {
    this.on = false;
    this.clear();
  }
}
