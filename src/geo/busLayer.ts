import {
  Axis,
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
  Model,
  PointPrimitiveCollection,
  PolylineColorAppearance,
  Transforms,
  VerticalOrigin,
  type CesiumWidget,
  type PointPrimitive,
} from 'cesium';
import { AXLE_M, busClock, loadBuses, type BusSchedule } from '../services/buses';
import type { LonLat } from '../types';
import { BUS_TYPE_COLORS } from './busColors';

/**
 * Scheduled buses on the map. Every bus on the road is a dot coloured by service type; near the camera it is
 * also a 3D bus (busGeometry.ts), turned and tilted to the road, and close up the dot goes. Positions come from
 * the timetable (services/buses.ts), at the time of day in India shifted by the panel's offset.
 */
export const BUS_CREDIT = new Credit(
  'Buses (scheduled, not live): timetable © reclaim.city, github.com/reclaimchennai/apsrtc (ODbL 1.0), from APSRTC Live Track; paths © OpenStreetMap contributors; bus models are stylised',
);

/** Models are drawn within this distance of the camera (metres), the nearest first. */
const MODEL_RANGE = 1400;
const MAX_MODELS = 60;
/** Models are true size this close (m); further off they grow with distance, up to MAX_SCALE. */
const TRUE_SIZE_WITHIN = 220;
const MAX_SCALE = 2.2;
/** A modelled bus keeps its dot beyond this distance (m), where the model alone is easy to miss. */
const DOT_BEYOND = 320;
/** Buses closer than this (m) and going the same way are drawn one behind another. */
const QUEUE_GAP = 12;
/** Dots are drawn over terrain and buildings up to this distance: depth-testing them cuts them in half from high up. */
const SHOW_THROUGH = 40_000;

export interface BusId {
  bus: number;
}

interface Spot {
  lon: number;
  lat: number;
  /** Ground height, ellipsoidal metres. */
  height: number;
  /** Radians clockwise from north. */
  heading: number;
  pitch: number;
  position: Cartesian3;
}

export class BusLayer {
  private schedule: BusSchedule | undefined;
  private on = false;
  private offset = 0;
  private route: number | null = null;
  private trip: number | null = null;
  private timer = 0;
  private points: PointPrimitiveCollection | undefined;
  private readonly dots = new Map<number, PointPrimitive>();
  private readonly models = new Map<number, { model: Model; type: number }>();
  /** Hidden models waiting to stand for another trip, by service type. */
  private readonly spare: Model[][] = BUS_TYPE_COLORS.map(() => []);
  private readonly loading = BUS_TYPE_COLORS.map(() => 0);
  private readonly urls: Promise<string>[] = [];
  private lines: GroundPolylinePrimitive[] = [];
  private stopDots: PointPrimitiveCollection | undefined;
  private stopLabels: LabelCollection | undefined;
  private shownRoute: number | null = null;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
    private readonly light: (model: Model) => void,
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
    this.timer = window.setTimeout(this.tick, height < 3000 ? 33 : 300);
  };

  private update() {
    const schedule = this.schedule!;
    const { scene, camera } = this.widget;
    const minute = busClock(this.offset);
    this.points ??= scene.primitives.add(new PointPrimitiveCollection()) as PointPrimitiveCollection;

    const seen = new Set<number>();
    const near: (Spot & { trip: number; distance: number; type: number })[] = [];
    /** Places already taken by nearby buses, so that buses waiting at the same spot stand in a queue. */
    const taken: Spot[] = [];
    for (const trip of schedule.running(minute)) {
      const at = schedule.progress(trip, minute)!;
      const route = schedule.patterns[schedule.trips[trip].pattern].route;
      const type = schedule.routes[route].type;
      const chosen = trip === this.trip;
      const faded = this.route !== null && route !== this.route;
      seen.add(trip);

      let spot = this.spot(at.shape, at.metres);
      let distance = Cartesian3.distance(camera.positionWC, spot.position);
      const modelled = distance < MODEL_RANGE && !faded;
      if (modelled) {
        const free = this.freeSpot(at.shape, at.metres, spot, taken);
        if (free) {
          spot = free;
          distance = Cartesian3.distance(camera.positionWC, spot.position);
          taken.push(spot);
          near.push({ ...spot, trip, distance, type });
        }
      }

      let dot = this.dots.get(trip);
      if (!dot) {
        dot = this.points.add({ id: { bus: trip } satisfies BusId, position: spot.position, disableDepthTestDistance: SHOW_THROUGH });
        this.dots.set(trip, dot);
      }
      // Lifted clear of the roof, so the selected bus's marker doesn't cover it.
      dot.position = Cartesian3.fromDegrees(spot.lon, spot.lat, spot.height + (chosen ? 9 : 4));
      dot.color = Color.fromCssColorString(BUS_TYPE_COLORS[type]).withAlpha(faded ? 0.25 : 1);
      dot.pixelSize = chosen ? 15 : faded ? 6 : 9;
      dot.outlineColor = chosen ? Color.fromCssColorString('#1e1a15') : Color.WHITE.withAlpha(faded ? 0.3 : 1);
      dot.outlineWidth = chosen ? 3 : 1.5;
      dot.show = true;
    }
    for (const [trip, dot] of this.dots) {
      if (seen.has(trip)) continue;
      this.points.remove(dot);
      this.dots.delete(trip);
    }

    near.sort((a, b) => a.distance - b.distance);
    const modelled = new Set<number>();
    for (const bus of near.slice(0, MAX_MODELS)) {
      const model = this.modelFor(bus.trip, bus.type);
      if (!model) continue;
      modelled.add(bus.trip);
      model.modelMatrix = Transforms.headingPitchRollToFixedFrame(bus.position, new HeadingPitchRoll(bus.heading - Math.PI / 2, bus.pitch, 0));
      // A little larger than life further off, so a bus doesn't shrink to a few pixels.
      model.scale = Math.min(MAX_SCALE, Math.max(1, bus.distance / TRUE_SIZE_WITHIN));
      model.show = true;
      // Close up the model is enough; the selected bus keeps its marker.
      if (bus.distance < DOT_BEYOND && bus.trip !== this.trip) this.dots.get(bus.trip)!.show = false;
    }
    for (const [trip, used] of this.models) {
      if (modelled.has(trip)) continue;
      used.model.show = false;
      this.spare[used.type].push(used.model);
      this.models.delete(trip);
    }
    scene.requestRender();
  }

  /** Position, heading and slope of a bus at a distance along its path. */
  private spot(shape: number, metres: number): Spot {
    const { lon, lat, heading, front, back } = this.schedule!.pose(shape, metres);
    const ahead = this.heightAt(front.lon, front.lat);
    const behind = this.heightAt(back.lon, back.lat);
    const height = (ahead + behind) / 2;
    return {
      lon,
      lat,
      height,
      heading,
      pitch: Math.atan2(ahead - behind, 2 * AXLE_M),
      position: Cartesian3.fromDegrees(lon, lat, height + 0.1),
    };
  }

  /** The bus's own spot, or one just behind or ahead if another bus going the same way is standing there. */
  private freeSpot(shape: number, metres: number, own: Spot, taken: Spot[]): Spot | undefined {
    const length = this.schedule!.shapes[shape].along.at(-1)!;
    const blocked = (s: Spot) =>
      taken.some((o) => Math.cos(o.heading - s.heading) > 0.5 && Cartesian3.distanceSquared(o.position, s.position) < QUEUE_GAP ** 2);
    if (!blocked(own)) return own;
    for (let i = 1; i <= 4; i++) {
      for (const at of [metres - i * (QUEUE_GAP + 0.5), metres + i * (QUEUE_GAP + 0.5)]) {
        if (at < 0 || at > length) continue;
        const spot = this.spot(shape, at);
        if (!blocked(spot)) return spot;
      }
    }
    return undefined; // too crowded: this one stays a dot
  }

  /** The model standing for a trip: its own, a spare one of its colour, or a new one (ready in a moment). */
  private modelFor(trip: number, type: number): Model | undefined {
    const used = this.models.get(trip);
    if (used) return used.model;
    const model = this.spare[type].pop();
    if (model) {
      model.id = { bus: trip } satisfies BusId;
      this.models.set(trip, { model, type });
      return model;
    }
    if (this.loading[type] < 4) void this.load(type);
    return undefined;
  }

  private async load(type: number) {
    this.loading[type]++;
    try {
      this.urls[type] ??= import('./busGeometry').then(async (m) => URL.createObjectURL(await m.buildBus(BUS_TYPE_COLORS[type])));
      const model = await Model.fromGltfAsync({
        url: await this.urls[type],
        upAxis: Axis.Z,
        forwardAxis: Axis.X,
        show: false,
      });
      if (this.widget.isDestroyed() || !this.on) return model.destroy();
      this.widget.scene.primitives.add(model);
      this.light(model);
      this.spare[type].push(model);
    } catch (e) {
      console.warn('[vizag] bus model unavailable', e);
    } finally {
      this.loading[type]--;
    }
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
    for (const { model } of this.models.values()) scene.primitives.remove(model);
    this.models.clear();
    for (const list of this.spare) for (const model of list.splice(0)) scene.primitives.remove(model);
    scene.requestRender();
  }

  destroy() {
    this.on = false;
    this.clear();
  }
}
