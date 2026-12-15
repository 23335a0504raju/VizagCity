import type { BusSchedule } from './buses';

/**
 * What goes in a shared link: a route by APSRTC's route code, a stop by its name. Where several share one (the feed
 * has e.g. three routes coded 222R), the later ones get "~2", "~3" in the order the feed lists them.
 */
function keyOf(values: string[], index: number): string {
  const nth = values.slice(0, index).filter((v) => v === values[index]).length;
  return nth ? `${values[index]}~${nth + 1}` : values[index];
}
function indexOf(values: string[], key: string): number | undefined {
  const [value, n] = key.split(/~(?=\d+$)/);
  let seen = 0;
  for (let i = 0; i < values.length; i++) {
    if (values[i] === value && ++seen === Number(n ?? 1)) return i;
  }
  return undefined;
}

export const routeKey = (s: BusSchedule, route: number) => keyOf(s.routes.map((r) => r.code), route);
export const routeFromKey = (s: BusSchedule, key: string) => indexOf(s.routes.map((r) => r.code), key);
export const stopKey = (s: BusSchedule, stop: number) => keyOf(s.places().map((p) => p.name), stop);
export const stopFromKey = (s: BusSchedule, key: string) => indexOf(s.places().map((p) => p.name), key);

/** Where the person is, once they allow it. Used in the browser only; nothing is sent anywhere. */
export function whereAmI(): Promise<{ lon: number; lat: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser can’t tell where you are.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lon: p.coords.longitude, lat: p.coords.latitude }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'Location is blocked for this site.' : 'Your location could not be found.')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  });
}
