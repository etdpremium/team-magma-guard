/**
 * Icon set — stroke icons inline SVG (tanpa emoji).
 * Konsisten 24px, stroke 1.8, warna dari `currentColor`.
 */

interface IconProps {
  name: IconName;
  className?: string;
  size?: number;
}

export type IconName =
  | 'volcano'
  | 'alert'
  | 'users'
  | 'radio'
  | 'route'
  | 'shield'
  | 'activity'
  | 'wind'
  | 'check'
  | 'x'
  | 'arrow-right'
  | 'phone'
  | 'pin'
  | 'logout'
  | 'play'
  | 'globe'
  | 'message'
  | 'clock'
  | 'mute'
  | 'chart'
  | 'send'
  | 'inbox'
  | 'info'
  | 'download'
  | 'chevron-down'
  | 'eye'
  | 'eye-off'
  | 'edit'
  | 'trash';

const PATHS: Record<IconName, string> = {
  volcano: 'M3 20h18M5 20l6-11 3.4 6.1L16 12l3 8M9 9l3-5 3 5',
  alert: 'M12 4 2.5 20h19L12 4Zm0 7v4m0 3.5v.5',
  users: 'M16 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20m12-11a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0Zm5.5 11v-1.5a3.5 3.5 0 0 0-2.6-3.4',
  radio: 'M12 12a8 8 0 1 0 0 .1M7.8 7.8a6 6 0 0 1 8.4 0m-11 11a12 12 0 0 1 13.6 0M12 12h.01',
  route: 'M6 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm12-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8.5 16.5h7a3 3 0 0 0 0-6h-5',
  shield: 'M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6L12 3Zm0 7 1.8 1.8m-1.8 2.4v.2',
  activity: 'M3 12h4l2.5-7 3.5 14L16 12h5',
  wind: 'M3 8h10.5a2.8 2.8 0 1 0-2.8-2.8M3 16h7.5a2.8 2.8 0 1 1-2.8 2.8M3 12h17',
  check: 'm4.5 12.5 5 5L20 7',
  x: 'M6 6l12 12M18 6 6 18',
  'arrow-right': 'M4 12h15m-6-6.5L18.5 12 13 18.5',
  phone: 'M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  pin: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3m-5-4 4-4-4-4m0 4H3',
  play: 'M7 4.5v15l11-7.5-11-7.5Z',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 0c2.5-2.4 2.5-15 0-18m0 18c-2.5-2.4-2.5-15 0-18M3.5 9h17M3.5 15h17',
  message: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4 3.5V17H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3.5 2',
  mute: 'M11 5 6 9H3v6h3l5 4V5Zm5 4 4 4m0-4-4 4',
  chart: 'M4 20V10m6 10V4m6 16v-7m4 7H3',
  send: 'M21 4 3 11l7 2.5L13 21l8-17Z',
  inbox: 'M3 12 6 4h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6Zm0 0h5l1.5 3h5L16 12h5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13.5h.01M10.5 12h1.5v5h1.5',
  download: 'M12 3.5v11m0 0 4.5-4.5M12 14.5 7.5 10M4.5 19h13.5',
  'chevron-down': 'm5.5 9 6.5 6.5L18.5 9',
  eye: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Zm10 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  'eye-off': 'M3 3l18 18M4.7 4.7A18.7 18.7 0 0 0 2 12s3.6 6.5 10 6.5a9.7 9.7 0 0 0 4.3-1m3.3-2.7A18.5 18.5 0 0 0 22 12s-3.6-6.5-10-6.5c-1 0-2 .2-2.9.5M9.9 9.9a2.5 2.5 0 0 0 3.4 3.4',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  trash: 'M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 11v6m4-6v6',
};

export default function Icon({ name, className = '', size = 24 }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
