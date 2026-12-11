import type { ReactNode, SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

const base: IconProps = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

const icon = (children: ReactNode) => (p: IconProps) => (
  <svg {...base} {...p}>
    {children}
  </svg>
);

export const SunriseIcon = icon(<path d="M12 3v4M4.9 8.9l1.4 1.4M19.1 8.9l-1.4 1.4M3 17h18M7 17a5 5 0 0 1 10 0M5 21h14" />);
export const SunsetIcon = icon(<path d="M3 15h18M7 15a5 5 0 0 1 10 0M5 19h14M9 22h6M12 2v5l-2-2M12 7l2-2" />);
export const MoonIcon = icon(<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />);
export const ResetIcon = icon(
  <>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </>,
);
export const CloseIcon = icon(<path d="M6 6l12 12M18 6L6 18" />);
export const SearchIcon = icon(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </>,
);
export const ZoomInIcon = icon(<path d="M12 5v14M5 12h14" />);
export const ZoomOutIcon = icon(<path d="M5 12h14" />);
export const OrbitIcon = icon(
  <>
    <ellipse cx="12" cy="12" rx="10" ry="4" />
    <circle cx="12" cy="12" r="2.2" />
  </>,
);
export const LensIcon = icon(
  <>
    <circle cx="12" cy="12" r="8" />
    <path d="M4 12h16" />
    <circle cx="12" cy="12" r="2.5" />
  </>,
);
export const BuildingIcon = icon(<path d="M4 21V9l6-3v15M10 21V3l10 4v14M3 21h18M13.5 9h3M13.5 13h3M13.5 17h3" />);
export const BusIcon = icon(
  <>
    <rect x="4" y="4" width="16" height="13" rx="3" />
    <path d="M4 11h16M7.5 17v2.5M16.5 17v2.5M8 14h.01M16 14h.01" />
  </>,
);
export const LayersIcon = icon(<path d="M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5M3 17.5l9 5 9-5" />);
export const OutlineIcon = icon(<path d="M5 6.5 10 4l5 3 4-1.5v12L15 19l-5-3-5 2.5v-12Z" strokeDasharray="2.5 2.5" />);
export const PinIcon = icon(
  <>
    <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </>,
);
export const ArrowIcon = ({ direction = 'right', ...p }: IconProps & { direction?: 'left' | 'right' | 'down' }) => (
  <svg
    {...base}
    {...p}
    style={{ transform: direction === 'left' ? 'scaleX(-1)' : direction === 'down' ? 'rotate(90deg)' : undefined, ...p.style }}
  >
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export const WaveMark = (p: IconProps) => (
  <svg viewBox="0 0 64 64" fill="none" aria-hidden {...p}>
    <defs>
      <linearGradient id="vizag-sun" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#E0A23A" />
        <stop offset="1" stopColor="#B4472B" />
      </linearGradient>
    </defs>
    <circle cx="40" cy="22" r="9" fill="url(#vizag-sun)" />
    <path d="M6 40c8-6 14-6 22 0s14 6 30 0" stroke="#13706E" strokeWidth="4" strokeLinecap="round" />
    <path d="M6 50c8-6 14-6 22 0s14 6 30 0" stroke="#13706E" strokeWidth="4" strokeLinecap="round" opacity="0.45" />
  </svg>
);
