import { ClassificationType, Color, Credit, Entity, Cartesian3, PolygonHierarchy, type CesiumWidget } from 'cesium';
import { CATEGORIES } from '../data/categories';

/**
 * Real outlines from OpenStreetMap (extracted once to public/data, ODbL):
 * Kambalakonda Wildlife Sanctuary, RK, Rushikonda and Yarada beaches, Tenneti Park.
 * They are draped on the terrain and coloured by category.
 */
const URL = `${import.meta.env.BASE_URL}data/vizag-overlays.geojson`;

type Ring = [number, number][];
interface Feature {
  properties: { name: string; kind: string; osm: string };
  geometry: { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };
}

const colourFor = (kind: string) =>
  Color.fromCssColorString(kind === 'beach' ? CATEGORIES.beach.color : CATEGORIES.nature.color);

export class OverlayLayer {
  private entities: Entity[] = [];
  private credit = new Credit('Outlines © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>', false);

  constructor(private readonly widget: CesiumWidget) {}

  async load(): Promise<void> {
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`Could not load ${URL} (${res.status})`);
    const data = (await res.json()) as { features: Feature[] };
    if (this.widget.isDestroyed()) return;
    for (const f of data.features) {
      const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      const colour = colourFor(f.properties.kind);
      for (const rings of polygons) {
        const outer = Cartesian3.fromDegreesArray(rings[0].flat());
        this.entities.push(
          this.widget.entities.add({
            name: f.properties.name,
            polygon: {
              hierarchy: new PolygonHierarchy(outer),
              // Beaches: outline only. The drawn map paints the sand itself, and a tint over it read as green.
              material: colour.withAlpha(f.properties.kind === 'nature_reserve' ? 0.08 : f.properties.kind === 'beach' ? 0 : 0.22),
              classificationType: ClassificationType.TERRAIN,
            },
            polyline: {
              positions: outer,
              width: f.properties.kind === 'nature_reserve' ? 2.5 : 1.5,
              material: colour.withAlpha(0.9),
              clampToGround: true,
            },
          }),
        );
      }
    }
    this.widget.creditDisplay.addStaticCredit(this.credit);
  }

  setVisible(visible: boolean) {
    for (const e of this.entities) e.show = visible;
    this.widget.scene.requestRender();
  }

  destroy() {
    if (this.widget.isDestroyed()) return;
    for (const e of this.entities) this.widget.entities.remove(e);
    this.widget.creditDisplay.removeStaticCredit(this.credit);
  }
}
