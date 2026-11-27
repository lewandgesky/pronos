import type { ReactElement, SVGProps } from 'react';

/**
 * Original SVG icon set for the hub cards and the bottom bar. Inspired by the reference captures,
 * drawn in-house (no icon dependency). Every icon uses `currentColor`, so the colour comes from
 * the design tokens. Icons are decorative: the label next to them carries the meaning.
 */
type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'>;

function Svg({ children, ...props }: IconProps & { children: ReactElement | ReactElement[] }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

const ICONS = {
  'crown-star': (p: IconProps) => (
    <Svg {...p}>
      <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.8 11H4.8L3 8z" />
      <path d="M12 11.2l.9 1.8 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3.9-1.8z" />
    </Svg>
  ),
  crown: (p: IconProps) => (
    <Svg {...p}>
      <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.8 10H4.8L3 8z" />
      <path d="M5 21h14" />
    </Svg>
  ),
  football: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5l3.3 2.4-1.3 3.9h-4l-1.3-3.9L12 7.5z" />
      <path d="M12 3v4.5M15.3 9.9l4.6-1.6M14 13.8l2.8 3.9M10 13.8l-2.8 3.9M8.7 9.9L4.1 8.3" />
    </Svg>
  ),
  'combo-balls': (p: IconProps) => (
    <Svg {...p}>
      <circle cx="8" cy="15" r="5" />
      <circle cx="16.5" cy="8.5" r="4" />
      <path d="M3 9c1.5-3 4-5 7-5.5M12 21c2.5-.5 5-2.5 6.5-5" />
    </Svg>
  ),
  'trend-up': (p: IconProps) => (
    <Svg {...p}>
      <path d="M3 3v18h18" />
      <path d="M6 15l4-4 3 3 6-6" />
      <path d="M15 8h4v4" />
    </Svg>
  ),
  hoop: (p: IconProps) => (
    <Svg {...p}>
      <rect x="3" y="3" width="18" height="12" rx="2" />
      <path d="M9 9h6v3H9z" />
      <path d="M7 15l2 6M17 15l-2 6M10 15l1 6M14 15l-1 6M8 18h8" />
    </Svg>
  ),
  bolt: (p: IconProps) => (
    <Svg {...p} fill="currentColor" stroke="none">
      <path d="M13.5 2L5 13.5h6L9.5 22 19 9.5h-6.2L13.5 2z" />
    </Svg>
  ),
  target: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="11" cy="13" r="8" />
      <circle cx="11" cy="13" r="4.5" />
      <circle cx="11" cy="13" r="1" />
      <path d="M11 13l9-9M16.5 4.5H20V8" />
    </Svg>
  ),
  'shield-info': (p: IconProps) => (
    <Svg {...p} stroke="none">
      <path fill="currentColor" d="M12 2l8 3v6.5c0 5-3.4 9-8 10.5-4.6-1.5-8-5.5-8-10.5V5l8-3z" />
      <path fill="#fff" d="M11 10h2v7h-2zM12 6.6a1.3 1.3 0 110 2.6 1.3 1.3 0 010-2.6z" />
    </Svg>
  ),
  'badge-50': (p: IconProps) => (
    <Svg {...p} stroke="none">
      <text
        x="12"
        y="17"
        textAnchor="middle"
        fontSize="13"
        fontWeight="800"
        fontFamily="system-ui, sans-serif"
        fill="currentColor"
      >
        50
      </text>
    </Svg>
  ),
  'badge-10': (p: IconProps) => (
    <Svg {...p} stroke="none">
      <rect x="2.5" y="3.5" width="19" height="17" rx="3" fill="currentColor" />
      <text
        x="12"
        y="16.5"
        textAnchor="middle"
        fontSize="12"
        fontWeight="800"
        fontFamily="system-ui, sans-serif"
        fill="#fff"
      >
        10
      </text>
    </Svg>
  ),
  scoreboard: (p: IconProps) => (
    <Svg {...p}>
      <rect x="2.5" y="5" width="19" height="15" rx="2" />
      <path d="M7 3v3M17 3v3M12 8v10" />
      <path d="M5.5 10.5h3v2h-3v2.5h3M15.5 10.5h3V15h-3z" />
    </Svg>
  ),
  alarm: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="13" r="8" />
      <path d="M10 10v6M14 10v6M3 5l3-2.5M21 5l-3-2.5" />
    </Svg>
  ),
  gamepad: (p: IconProps) => (
    <Svg {...p}>
      <path d="M6.5 7h11a4 4 0 013.9 4.8l-1 5a2.5 2.5 0 01-4.3 1.2L14.5 16h-5l-1.6 2a2.5 2.5 0 01-4.3-1.2l-1-5A4 4 0 016.5 7z" />
      <path d="M8 10v3M6.5 11.5h3M15.5 11h.01M17.5 13h.01" />
    </Svg>
  ),
  star: (p: IconProps) => (
    <Svg {...p}>
      <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3z" />
    </Svg>
  ),
  // Bottom bar
  runner: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="14" cy="4" r="1.8" />
      <path d="M8 21l3-6 3 2v4M6 12l3-4h4l2 3 3 1M11 15l1.5-5" />
      <circle cx="19" cy="19" r="1.6" />
    </Svg>
  ),
  trophy: (p: IconProps) => (
    <Svg {...p}>
      <path d="M8 4h8v5a4 4 0 01-8 0V4zM8 6H5a3 3 0 003 4M16 6h3a3 3 0 01-3 4" />
      <path d="M12 13v4M8.5 21h7M9.5 17h5v4h-5z" />
    </Svg>
  ),
  gift: (p: IconProps) => (
    <Svg {...p}>
      <rect x="3" y="9" width="18" height="12" rx="1" />
      <path d="M3 13h18M12 9v12M12 9c-1-3-5-4-5-1.5S12 9 12 9zM12 9c1-3 5-4 5-1.5S12 9 12 9z" />
    </Svg>
  ),
  gear: (p: IconProps) => (
    <Svg {...p} strokeWidth={2.2}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
      <circle cx="12" cy="12" r="6.5" />
    </Svg>
  ),
  check: (p: IconProps) => (
    <Svg {...p} strokeWidth={2.5}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  ),
  cross: (p: IconProps) => (
    <Svg {...p} strokeWidth={2.5}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  ),
  minus: (p: IconProps) => (
    <Svg {...p} strokeWidth={2.5}>
      <path d="M6 12h12" />
    </Svg>
  ),
  clock: (p: IconProps) => (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Svg>
  ),
  shirt: (p: IconProps) => (
    <Svg {...p}>
      <path d="M8.5 3.5L4 6l1.6 4 2-.8V20.5h8.8V9.2l2 .8L20 6l-4.5-2.5a3.5 3.5 0 01-7 0z" />
    </Svg>
  ),
  lock: (p: IconProps) => (
    <Svg {...p}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V8a4 4 0 018 0v2.5" />
    </Svg>
  ),
} as const;

export type IconName = keyof typeof ICONS;

export function isIconName(value: string): value is IconName {
  return Object.hasOwn(ICONS, value);
}

/** Renders an icon by key; unknown keys (from the database) fall back to `star`. */
export function Icon({ name, ...props }: IconProps & { name: string }) {
  const Component = isIconName(name) ? ICONS[name] : ICONS.star;
  return <Component {...props} />;
}

export const ICON_NAMES = Object.keys(ICONS) as IconName[];
