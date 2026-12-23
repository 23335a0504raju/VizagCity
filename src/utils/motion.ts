/** True when the person has asked their system for less motion: flights jump, scrolling doesn't glide. */
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
