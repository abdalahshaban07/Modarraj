import type { ReactNode } from 'react';
const P: Record<string, ReactNode> = {
  heart: <path d="M12 21s-7-4.6-9.3-9.2C1.2 8.6 3 5 6.4 5c2 0 3.6 1.1 5.6 3.2C14 6.100 15.600 5 17.600 5 21 5 22.800 8.600 21.300 11.800 19 16.400 12 21 12 21z" />,
  thumb: <><path d="M7 10v12" /><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" /></>,
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  comment: <path d="M4 4h16v12H8l-4 4z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M4.900 19.100L7 17M17 7l2.100-2.100" /></>,
  moon: <path d="M20 14.500A8 8 0 019.500 4 8 8 0 1020 14.500z" />,
  cloud: <path d="M7 18a4 4 0 010-8 5.500 5.500 0 0110.600 1.500A3.300 3.300 0 0117 18z" />,
  fog: <path d="M4 8h16M2 12h16M6 16h16M4 20h12" />,
  rain: <><path d="M7 14a4 4 0 010-8 5.500 5.500 0 0110.600 1.500A3.300 3.300 0 0117 14z" /><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3" /></>,
  snow: <path d="M12 2v20M3.500 7l17 10M3.500 17l17-10" />,
  storm: <><path d="M7 13a4 4 0 010-8 5.500 5.500 0 0110.600 1.500A3.300 3.300 0 0117 13z" /><path d="M12 11l-3 5h4l-2 5" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="M16 16l5 5" /></>,
  pin: <><path d="M12 22s7-6.200 7-12a7 7 0 10-14 0c0 5.800 7 12 7 12z" /><circle cx="12" cy="10" r="2.500" /></>,
  drop: <path d="M12 3s6 6.500 6 11a6 6 0 01-12 0c0-4.500 6-11 6-11z" />,
  star: <path d="M12 3l2.800 5.800 6.200.9-4.500 4.400 1.100 6.200L12 17.400 6.400 20.300l1.100-6.200L3 9.700l6.200-.9z" />,
  check: <path d="M4 12.500l5 5L20 6.500" />,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  arrow: <path d="M7 17L17 7M8 7h9v9" />,
};
export function Icon({ name, size = 18, fill = false }: { name: keyof typeof P | string; size?: number; fill?: boolean }) {
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: '-0.2em', flexShrink: 0 }}>
      {P[name]}
    </svg>
  );
}
