/**
 * The DOM element of the floating pin label. PinLabel registers it, and
 * LandmarkPins positions it every frame by projecting the active pin to the
 * screen, without causing React re-renders.
 */
export const labelAnchor: { el: HTMLDivElement | null } = { el: null };
