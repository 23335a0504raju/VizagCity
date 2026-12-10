export type TimeOfDay = 'morning' | 'sunset' | 'night';

export type CategoryId = 'beach' | 'heritage' | 'nature' | 'temple' | 'modern';

/** A WGS84 position in decimal degrees. Always longitude first, as in GeoJSON. */
export interface LonLat {
  lon: number;
  lat: number;
}

/** Where a fact, a coordinate or an image came from, and when it was checked. */
export interface SourceRef {
  label: string;
  url: string;
  /** ISO date (YYYY-MM-DD) the source was last checked for this project. */
  accessed: string;
}

export interface LandmarkFact {
  label: string;
  /** `null` means the value could not be verified; the UI shows "Not verified". */
  value: string | null;
}

/** A freely licensed photograph, shown with its attribution. */
export interface LandmarkImage {
  src: string;
  /** The file's description page (licence and full credit). */
  page: string;
  author: string;
  license: string;
  licenseUrl: string;
  caption: string;
}

/** How the camera frames a landmark: degrees, degrees, metres. */
export interface CameraView {
  heading: number;
  pitch: number;
  range: number;
}

export interface Landmark {
  id: string;
  name: string;
  shortName: string;
  category: CategoryId;
  /** Locality shown under the title. */
  area: string;
  /** Real position of the pin. */
  location: LonLat;
  /** The dataset element the coordinate was taken from. */
  locationSource: SourceRef;
  /** Optional note on what exactly the pin marks (e.g. an entrance of a large area). */
  locationNote?: string;
  view: CameraView;
  tagline: string;
  /** `null` when no reliable source gives a recommendation. */
  best: string | null;
  experience: string;
  history: string;
  culture: string;
  facts: string[];
  /** Two short label/value pairs for the at-a-glance grid. */
  glance: LandmarkFact[];
  /** Ids of geographically nearby landmarks. */
  near: string[];
  image: LandmarkImage | null;
  sources: SourceRef[];
}
