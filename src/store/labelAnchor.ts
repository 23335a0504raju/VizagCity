/**
 * The DOM element of the floating pin label. PinLabel registers it, and
 * LandmarkPins positions it every frame by projecting the active pin to the
 * screen, without causing React re-renders.
 */
export const labelAnchor: { el: HTMLDivElement | null } = { el: null };

/** The DOM element of the hovered bus's card (BusHoverCard); BusLayer moves it with the bus. */
export const busCardAnchor: { el: HTMLDivElement | null } = { el: null };

/** The live bus card's element, moved by geo/liveBusLayer.ts. */
export const liveCardAnchor: { el: HTMLElement | null } = { el: null };
