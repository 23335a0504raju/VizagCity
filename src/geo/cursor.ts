/**
 * The map's pointer cursor, shared by the layers that hover things (landmark pins, buses): each says whether it
 * has something under the mouse, and the hand shows while any of them does, so one can't clear the other's.
 */
const owners = new WeakMap<HTMLCanvasElement, Set<string>>();

export function setPointer(canvas: HTMLCanvasElement, owner: string, on: boolean) {
  let set = owners.get(canvas);
  if (!set) owners.set(canvas, (set = new Set()));
  if (on) set.add(owner);
  else set.delete(owner);
  canvas.style.cursor = set.size ? 'pointer' : '';
}
