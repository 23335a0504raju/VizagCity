import {
  Cartesian2,
  Cartesian3,
  Color,
  HorizontalOrigin,
  LabelCollection,
  LabelStyle,
  NearFarScalar,
  PointPrimitiveCollection,
  SceneTransforms,
  VerticalOrigin,
  type CesiumWidget,
  type Label,
  type PointPrimitive,
} from 'cesium';
import type { BusSchedule } from '../services/buses';
import { ageSeconds, fetchLive, liveRoute, POLL_MS, STALE_S, type LiveBus } from '../services/liveBuses';
import { liveCardAnchor } from '../store/labelAnchor';
import { useCityStore } from '../store/useCityStore';
import { BUS_TYPE_COLORS } from './busColors';
import { drawAfterPostProcess } from './overlayPass';

/** The ring and label colour that mean "live GPS", on buses only. */
const LIVE = Color.fromCssColorString('#15803d');
const LIVE_RING = Color.fromCssColorString('#22c55e');
/** For live buses that are on no city route of the timetable (mostly long-distance). */
const OTHER = Color.fromCssColorString('#57534e');
const LABEL_RANGE = 9000;
const SHOW_THROUGH = 40_000;
/** How close (px) a tap or the mouse must be to a live bus. */
const HIT_PX = 16;

/**
 * Buses where their GPS last put them (services/liveBuses.ts): a ringed dot and the route code, with the age of
 * the position once it is over 90 s. No 3D model and no movement between reports, because neither would be data.
 */
export class LiveBusLayer {
  private buses: LiveBus[] = [];
  private points: PointPrimitiveCollection | undefined;
  private labels: LabelCollection | undefined;
  private readonly drawn = new Map<string, { dot: PointPrimitive; label: Label; top: Cartesian3 }>();
  private poll = 0;
  private abort: AbortController | undefined;
  private schedule: BusSchedule | undefined;
  private route: number | null = null;
  /** The bus whose card was opened by a tap or click; otherwise the card follows the mouse. */
  private pinned: string | null = null;
  private down: { x: number; y: number } | undefined;
  private readonly scratch = new Cartesian2();
  private readonly listeners: [keyof HTMLElementEventMap, (e: PointerEvent) => void][];
  private readonly removePostRender: () => void;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly heightAt: (lon: number, lat: number) => number,
  ) {
    this.listeners = [
      ['pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY })],
      [
        'pointerup',
        (e) => {
          // A drag of the map is not a tap.
          if (!this.down || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6) return;
          this.pinned = this.at(e);
          this.card(this.pinned);
        },
      ],
      ['pointermove', (e) => e.pointerType !== 'touch' && !this.pinned && this.card(this.at(e))],
    ];
    for (const [type, fn] of this.listeners) widget.canvas.addEventListener(type, fn as EventListener);
    this.removePostRender = widget.scene.postRender.addEventListener(() => this.placeCard());
  }

  /** Polls while `active` (buses on, and the clock at the real time). */
  setState(active: boolean, schedule: BusSchedule | undefined, route: number | null) {
    this.schedule = schedule;
    this.route = route;
    if (!active) return this.stop();
    if (!this.poll) {
      this.poll = window.setInterval(() => void this.refresh(), POLL_MS);
      void this.refresh();
    }
    this.draw();
  }

  /** The live buses recent enough to show. */
  fresh(): LiveBus[] {
    return this.buses.filter((b) => ageSeconds(b) <= STALE_S);
  }

  private async refresh() {
    if (document.hidden) return;
    this.abort?.abort();
    const abort = (this.abort = new AbortController());
    try {
      this.buses = await fetchLive(abort.signal);
      if (abort.signal.aborted) return;
      useCityStore.setState({ liveError: false });
    } catch {
      if (abort.signal.aborted) return;
      useCityStore.setState({ liveError: true });
    }
    this.draw();
  }

  private draw() {
    if (this.widget.isDestroyed() || !this.poll) return;
    const { scene } = this.widget;
    this.points ??= scene.primitives.add(drawAfterPostProcess(new PointPrimitiveCollection())) as PointPrimitiveCollection;
    this.labels ??= scene.primitives.add(drawAfterPostProcess(new LabelCollection())) as LabelCollection;
    const fresh = this.fresh();
    const seen = new Set<string>();
    for (const bus of fresh) {
      seen.add(bus.id);
      const route = this.schedule && liveRoute(bus, this.schedule);
      const colour = route === undefined ? OTHER : Color.fromCssColorString(BUS_TYPE_COLORS[this.schedule!.routes[route].type]);
      const faded = this.route !== null && (route === undefined || this.schedule!.routes[route].code !== this.schedule!.routes[this.route].code);
      const ground = this.heightAt(bus.lon, bus.lat);
      const position = Cartesian3.fromDegrees(bus.lon, bus.lat, ground + 4);
      const age = ageSeconds(bus);
      const text = `● ${bus.code}${age > 90 ? ` · ${Math.round(age / 60)}m` : ''}`;
      let item = this.drawn.get(bus.id);
      if (!item) {
        item = {
          dot: this.points.add({ position, disableDepthTestDistance: SHOW_THROUGH }),
          label: this.labels.add({
            position,
            text,
            font: '700 12px "JetBrains Mono", ui-monospace, monospace',
            fillColor: Color.WHITE,
            style: LabelStyle.FILL,
            showBackground: true,
            backgroundColor: LIVE,
            backgroundPadding: new Cartesian2(5, 3),
            horizontalOrigin: HorizontalOrigin.CENTER,
            verticalOrigin: VerticalOrigin.BOTTOM,
            pixelOffset: new Cartesian2(0, -10),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scaleByDistance: new NearFarScalar(400, 1, LABEL_RANGE, 0.8),
            translucencyByDistance: new NearFarScalar(LABEL_RANGE * 0.8, 1, LABEL_RANGE, 0),
          }),
          top: position,
        };
        this.drawn.set(bus.id, item);
      }
      item.top = position;
      item.dot.position = position;
      item.dot.color = faded ? colour.withAlpha(0.3) : colour;
      item.dot.outlineColor = faded ? LIVE_RING.withAlpha(0.3) : LIVE_RING;
      item.dot.outlineWidth = 3;
      item.dot.pixelSize = faded ? 7 : 11;
      item.label.position = position;
      item.label.text = text;
      item.label.show = !faded;
    }
    for (const [id, item] of this.drawn) {
      if (seen.has(id)) continue;
      this.points.remove(item.dot);
      this.labels.remove(item.label);
      this.drawn.delete(id);
      if (this.pinned === id) this.pinned = null;
    }
    useCityStore.setState({ liveBuses: fresh });
    scene.requestRender();
  }

  private at(e: PointerEvent): string | null {
    const rect = this.widget.canvas.getBoundingClientRect();
    let best: string | null = null;
    let bestD = HIT_PX;
    for (const [id, item] of this.drawn) {
      const screen = SceneTransforms.worldToWindowCoordinates(this.widget.scene, item.top, this.scratch);
      if (!screen) continue;
      const d = Math.hypot(screen.x - (e.clientX - rect.left), screen.y - (e.clientY - rect.top));
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  private card(id: string | null) {
    if (useCityStore.getState().liveCard !== id) useCityStore.setState({ liveCard: id });
    this.widget.scene.requestRender();
  }

  private placeCard() {
    const el = liveCardAnchor.el;
    if (!el) return;
    const id = useCityStore.getState().liveCard;
    const item = id ? this.drawn.get(id) : undefined;
    const screen = item && SceneTransforms.worldToWindowCoordinates(this.widget.scene, item.top, this.scratch);
    if (!screen) {
      el.style.opacity = '0';
      el.style.visibility = 'hidden';
      return;
    }
    // Kept on screen: the card is up to 260 px wide.
    const x = Math.min(Math.max(screen.x, 134), this.widget.canvas.clientWidth - 134);
    el.style.transform = `translate3d(${x}px, ${screen.y - 30}px, 0)`;
    el.style.opacity = '1';
    el.style.visibility = 'visible';
  }

  private stop() {
    window.clearInterval(this.poll);
    this.poll = 0;
    this.abort?.abort();
    this.buses = [];
    this.pinned = null;
    this.drawn.clear();
    if (useCityStore.getState().liveBuses.length || useCityStore.getState().liveCard) useCityStore.setState({ liveBuses: [], liveCard: null, liveError: false });
    if (this.widget.isDestroyed()) return;
    const { scene } = this.widget;
    if (this.points) scene.primitives.remove(this.points);
    if (this.labels) scene.primitives.remove(this.labels);
    this.points = this.labels = undefined;
    scene.requestRender();
  }

  destroy() {
    for (const [type, fn] of this.listeners) this.widget.canvas.removeEventListener(type, fn as EventListener);
    this.removePostRender();
    this.stop();
  }
}
