import { Cesium3DTileset, Cesium3DTileStyle, Credit, type CesiumWidget } from 'cesium';

/**
 * Stylised 3D trees (scripts/data/build_trees.py): instanced low-poly broadleaf trees, palms and shrubs.
 * Trees mapped individually in OpenStreetMap stand at their real positions; elsewhere they are a scatter
 * inside the mapped woods, scrub, parks and grass, kept off buildings and roads. The tileset only loads
 * cells within about 3 km of the camera, so city-wide views are unaffected.
 */
const URL = `${import.meta.env.BASE_URL}data/trees/tileset.json`;

export const TREES_CREDIT = new Credit('Trees: stylised, placed from OpenStreetMap land use and mapped trees (© OpenStreetMap contributors, ODbL)');

// Each tree has a random `tone` (0-255) so neighbours differ slightly in hue and brightness.
const STYLE = new Cesium3DTileStyle({
  color: "mix(color('#dfe8d2'), color('#fff3cf'), ${tone} / 255.0)",
});

export class TreesLayer {
  private tileset: Cesium3DTileset | undefined;
  private loading: Promise<Cesium3DTileset | undefined> | undefined;
  private visible = false;

  constructor(
    private readonly widget: CesiumWidget,
    private readonly lowPower: boolean,
    private readonly onReady: (tileset: Cesium3DTileset) => void,
  ) {}

  private async load(): Promise<Cesium3DTileset | undefined> {
    const tileset = await Cesium3DTileset.fromUrl(URL, {
      // Close views only: a cell's trees appear when the camera is within about 3 km (2 km in low-power mode).
      maximumScreenSpaceError: this.lowPower ? 24 : 16,
      cullRequestsWhileMoving: true,
    });
    if (this.widget.isDestroyed()) return undefined;
    tileset.style = STYLE;
    tileset.show = this.visible;
    this.widget.scene.primitives.add(tileset);
    this.tileset = tileset;
    this.onReady(tileset);
    return tileset;
  }

  async setVisible(visible: boolean) {
    this.visible = visible;
    if (visible && !this.loading) this.loading = this.load();
    const tileset = await this.loading;
    if (!tileset || this.widget.isDestroyed()) return;
    tileset.show = this.visible;
    if (this.visible) this.widget.creditDisplay.addStaticCredit(TREES_CREDIT);
    else this.widget.creditDisplay.removeStaticCredit(TREES_CREDIT);
    this.widget.scene.requestRender();
  }

  /** Pending tile requests, for the loading indicator. */
  /** The loaded tileset, if any (walking ignores trees: see CameraController.walkExclude). */
  get primitive(): Cesium3DTileset | undefined {
    return this.tileset;
  }

  get tilesLoaded() {
    return !this.tileset || !this.tileset.show || this.tileset.tilesLoaded;
  }

  destroy() {
    if (this.tileset && !this.widget.isDestroyed()) this.widget.scene.primitives.remove(this.tileset);
    this.tileset = undefined;
  }
}
