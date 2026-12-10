import {
  Camera,
  Cartesian2,
  Cartesian3,
  EasingFunction,
  HeadingPitchRange,
  KeyboardEventModifier,
  Math as CMath,
  Matrix4,
  PerspectiveFrustum,
  CameraEventType,
  Transforms,
  type CesiumWidget,
} from 'cesium';
import type { CameraView, LonLat } from '../types';

/** The camera never comes closer than this to the point it zooms towards (metres). */
const MIN_ZOOM_DISTANCE = 35;
/** Cesium's default is 5; at 5 a mouse notch moved the camera only about 2 % of the way to the ground. */
const ZOOM_FACTOR = 9;
/** Touchpad pinch steps are much smaller than wheel notches; this scales them up (see the constructor). */
const PINCH_GAIN = 5;
/** Minimum height of the camera above the terrain under it (metres). */
const GROUND_CLEARANCE = 15;
/**
 * Below this ellipsoidal height (metres) the globe's ground atmosphere is switched off. CesiumJS's
 * ground-atmosphere shader assumes the camera is above the WGS84 ellipsoid and paints the whole globe
 * black below it. In Vizag the ellipsoid lies about 72 m above sea level, so close views of the coast
 * are often below it. The atmosphere adds nothing visible at that range.
 */
const ATMOSPHERE_MIN_HEIGHT = 20;

/** Pixels the right-hand landmark panel covers on desktop (panel width + margins). */
const PANEL_PX = 444;
const isDesktop = () => window.matchMedia('(min-width: 768px)').matches;
/** On phones the drawer is a bottom sheet 66svh tall (LandmarkDrawer.tsx) under a navbar about 64 px tall. */
const SHEET_SHARE = 0.66;
const NAVBAR_PX = 64;

export class CameraController {
  private rotating = false;
  private lastTick = 0;
  private userActive = false;
  private flying = false;
  private zoomRaf = 0;
  private readonly removeTick: () => void;
  private readonly cleanupPointer: () => void;

  constructor(private readonly widget: CesiumWidget) {
    const { scene } = widget;
    const ctl = scene.screenSpaceCameraController;
    ctl.minimumZoomDistance = MIN_ZOOM_DISTANCE;
    ctl.maximumZoomDistance = 160_000;
    ctl.enableCollisionDetection = true; // never below terrain or buildings' ground
    ctl.zoomFactor = ZOOM_FACTOR;
    // A touchpad pinch arrives as a wheel event with Ctrl held. Cesium ignores Ctrl+wheel by default, so the
    // browser zoomed the whole page instead of the map. Treat it as map zoom (this also stops the page zoom).
    ctl.zoomEventTypes = [
      CameraEventType.RIGHT_DRAG,
      CameraEventType.WHEEL,
      CameraEventType.PINCH,
      { eventType: CameraEventType.WHEEL, modifier: KeyboardEventModifier.CTRL },
    ];
    scene.camera.percentageChanged = 0.01;

    this.removeTick = scene.preRender.addEventListener(() => this.tick());

    const canvas = widget.canvas;
    const down = () => (this.userActive = true);
    const up = () => (this.userActive = false);
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    // Touchpad pinch: Ctrl+wheel with small steps (a whole pinch is worth less than one mouse notch).
    // Re-send it to Cesium as a plain wheel event, scaled up, so pinching zooms the map at a useful rate.
    const parent = canvas.parentElement ?? canvas;
    const pinch = (e: WheelEvent) => {
      if (!e.ctrlKey || e.target !== canvas) return;
      e.preventDefault();
      e.stopPropagation();
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaX: e.deltaX,
          deltaY: e.deltaY * PINCH_GAIN,
          deltaMode: e.deltaMode,
          clientX: e.clientX,
          clientY: e.clientY,
          screenX: e.screenX,
          screenY: e.screenY,
          bubbles: true,
          cancelable: true,
        }),
      );
    };
    parent.addEventListener('wheel', pinch, { capture: true, passive: false });
    this.cleanupPointer = () => {
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      parent.removeEventListener('wheel', pinch, { capture: true });
    };
  }

  /**
   * Flies to `target` with the given heading/pitch/range. When the landmark
   * panel is open, the final pose is shifted so the target sits in the middle
   * of the visible map rather than behind the panel: sideways on desktop,
   * upwards on phones, where the panel is a bottom sheet.
   */
  flyTo(target: LonLat, height: number, view: CameraView, opts: { panel: boolean; duration?: number }) {
    const { scene } = this.widget;
    const pose = this.pose(target, height, view, opts.panel);

    scene.camera.cancelFlight();
    scene.camera.flyTo({
      destination: Cartesian3.clone(pose.positionWC),
      orientation: { direction: Cartesian3.clone(pose.directionWC), up: Cartesian3.clone(pose.upWC) },
      duration: opts.duration ?? 2.4,
      easingFunction: EasingFunction.QUADRATIC_IN_OUT,
      complete: () => (this.flying = false),
      cancel: () => (this.flying = false),
    });
    this.flying = true;
  }

  /** Frames a set of points (a route, a place) from the current heading, looking down at 45°. */
  flyToFit(points: LonLat[], height: number, opts: { panel: boolean; minRange?: number }) {
    if (!points.length) return;
    let w = Infinity;
    let s = Infinity;
    let e = -Infinity;
    let n = -Infinity;
    for (const p of points) {
      w = Math.min(w, p.lon);
      e = Math.max(e, p.lon);
      s = Math.min(s, p.lat);
      n = Math.max(n, p.lat);
    }
    const centre = { lon: (w + e) / 2, lat: (s + n) / 2 };
    const spanM = Math.max((e - w) * 111_320 * Math.cos((centre.lat * Math.PI) / 180), (n - s) * 110_574);
    const heading = CMath.toDegrees(this.widget.camera.heading);
    this.flyTo(centre, height, { heading, pitch: -50, range: Math.max(opts.minRange ?? 600, spanM * 1.9) }, { panel: opts.panel });
  }

  /** The camera pose looking at `target`, shifted clear of the landmark panel when it is open. */
  private pose(target: LonLat, height: number, view: CameraView, panel: boolean): Camera {
    const { scene } = this.widget;
    const center = Cartesian3.fromDegrees(target.lon, target.lat, height);
    const hpr = new HeadingPitchRange(CMath.toRadians(view.heading), CMath.toRadians(view.pitch), view.range);

    const pose = new Camera(scene);
    pose.frustum = scene.camera.frustum.clone();
    pose.lookAt(center, hpr);
    pose.lookAtTransform(Matrix4.IDENTITY);

    if (panel && isDesktop()) {
      const frustum = scene.camera.frustum;
      const width = scene.canvas.clientWidth;
      if (frustum instanceof PerspectiveFrustum && frustum.fov !== undefined && width > PANEL_PX * 1.6) {
        const aspect = width / Math.max(1, scene.canvas.clientHeight);
        // Cesium's fov is horizontal when the view is wider than tall.
        const hfov = aspect >= 1 ? frustum.fov : 2 * Math.atan(Math.tan(frustum.fov / 2) * aspect);
        const metresPerPx = (2 * view.range * Math.tan(hfov / 2)) / width;
        pose.moveRight((PANEL_PX / 2) * metresPerPx);
      }
    } else if (panel) {
      const frustum = scene.camera.frustum;
      const height = scene.canvas.clientHeight;
      if (frustum instanceof PerspectiveFrustum && frustum.fov !== undefined && height > 0) {
        const aspect = scene.canvas.clientWidth / height;
        // Cesium's fov is vertical when the view is taller than wide.
        const vfov = aspect < 1 ? frustum.fov : 2 * Math.atan(Math.tan(frustum.fov / 2) / aspect);
        // Tilt down (rather than move down) so the camera keeps its height above the target.
        const focalPx = height / 2 / Math.tan(vfov / 2);
        const visibleCentre = (NAVBAR_PX + height * (1 - SHEET_SHARE)) / 2;
        pose.lookDown(Math.atan((height / 2 - visibleCentre) / focalPx));
      }
    }
    return pose;
  }

  setView(target: LonLat, height: number, view: CameraView, panel = false) {
    if (!panel) {
      const center = Cartesian3.fromDegrees(target.lon, target.lat, height);
      this.widget.camera.lookAt(center, new HeadingPitchRange(CMath.toRadians(view.heading), CMath.toRadians(view.pitch), view.range));
      this.widget.camera.lookAtTransform(Matrix4.IDENTITY);
      return;
    }
    const pose = this.pose(target, height, view, true);
    this.widget.camera.setView({
      destination: Cartesian3.clone(pose.positionWC),
      orientation: { direction: Cartesian3.clone(pose.directionWC), up: Cartesian3.clone(pose.upWC) },
    });
  }

  /** factor < 1 zooms in (moves `1 - factor` of the way to the view centre); > 1 zooms out. */
  zoom(factor: number) {
    const { scene } = this.widget;
    const camera = scene.camera;
    const focus = this.pickCentre();
    const distance = focus ? Cartesian3.distance(camera.positionWC, focus) : camera.positionCartographic.height;
    // moveForward bypasses the controller's collision checks, so stop short of the focus point here.
    const total = factor < 1 ? Math.max(0, Math.min(distance * (1 - factor), distance - MIN_ZOOM_DISTANCE)) : -distance * (factor - 1);
    cancelAnimationFrame(this.zoomRaf);
    const start = performance.now();
    let done = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 420);
      const e = 1 - (1 - t) ** 3;
      const target = total * e;
      camera.moveForward(target - done);
      done = target;
      scene.requestRender();
      if (t < 1) this.zoomRaf = requestAnimationFrame(step);
    };
    this.zoomRaf = requestAnimationFrame(step);
  }

  setAutoRotate(on: boolean) {
    this.rotating = on;
    this.lastTick = performance.now();
    if (on) this.widget.scene.requestRender();
  }

  private pickCentre(): Cartesian3 | undefined {
    const { scene } = this.widget;
    const centre = new Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2);
    const ray = scene.camera.getPickRay(centre);
    return ray ? scene.globe.pick(ray, scene) : undefined;
  }

  /** Auto-rotate: orbit slowly around the point in the centre of the view. */
  private tick() {
    this.keepAboveGround();
    if (!this.rotating) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    const { scene } = this.widget;
    if (this.userActive || this.flying) return;
    const centre = this.pickCentre();
    if (centre) {
      const camera = scene.camera;
      camera.lookAtTransform(Transforms.eastNorthUpToFixedFrame(centre));
      camera.rotateRight(CMath.toRadians(4) * dt);
      camera.lookAtTransform(Matrix4.IDENTITY);
    }
    scene.requestRender();
  }

  /**
   * Lifts the camera back above the terrain if it ends up below it (the zoom buttons move it directly, and
   * finer terrain tiles can load in higher than the coarse ones it was placed on), and switches the ground
   * atmosphere off while the camera is below the ellipsoid (see ATMOSPHERE_MIN_HEIGHT).
   */
  private keepAboveGround() {
    const { scene } = this.widget;
    const camera = scene.camera;
    const carto = camera.positionCartographic;
    const atmosphere = carto.height > ATMOSPHERE_MIN_HEIGHT;
    if (scene.globe.showGroundAtmosphere !== atmosphere) {
      scene.globe.showGroundAtmosphere = atmosphere;
      scene.requestRender();
    }
    const ground = scene.globe.getHeight(carto);
    if (ground === undefined) return;
    const floor = ground + GROUND_CLEARANCE;
    if (carto.height >= floor) return;
    cancelAnimationFrame(this.zoomRaf);
    camera.setView({
      destination: Cartesian3.fromRadians(carto.longitude, carto.latitude, floor),
      orientation: { heading: camera.heading, pitch: camera.pitch, roll: camera.roll },
    });
  }

  destroy() {
    cancelAnimationFrame(this.zoomRaf);
    this.removeTick();
    this.cleanupPointer();
  }
}
