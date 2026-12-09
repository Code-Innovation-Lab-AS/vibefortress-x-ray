/* The design's line icons (082), drawn inline: 24-unit view box, round caps, stroke 1.8 unless given. */
import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  both: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 2v20" /></>,
  chip: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></>,
  file: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>,
  lines: <><path d="M5 6h14" /><path d="M5 12h14" /><path d="M5 18h9" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1 1" /><path d="M14 10a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1-1" /></>,
  upload: <><path d="M12 16V5" /><path d="M7 10l5-5 5 5" /><path d="M5 20h14" /></>,
  download: <><path d="M12 4v11" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  scan: <><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M3 12h18" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  warn: <><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17h.01" /></>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  left: <path d="M15 6l-6 6 6 6" />,
  right: <path d="M9 6l6 6-6 6" />,
  down: <path d="M6 9l6 6 6-6" />,
  both2: <><path d="M9 6l-6 6 6 6" /><path d="M15 6l6 6-6 6" /></>,
  dashes: <path d="M4 6h3M10 6h2M15 6h2M4 12h2M9 12h3M15 12h5M4 18h4M11 18h2M16 18h3" />,
  tag: <><path d="M4 4h7l9 9-7 7-9-9z" /><circle cx="8.5" cy="8.5" r="1.2" /></>,
  slides: <><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M12 17v3M8 20h8" /></>,
  code: <><path d="M9 8l-4 4 4 4" /><path d="M15 8l4 4-4 4" /></>,
  picture: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="M21 16l-5-5-8 8" /></>,
  bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
};
export type IconName = keyof typeof P;

export function Icon({ name, size = 18, width = 1.8 }: { name: IconName; size?: number; width?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>{P[name]}</svg>;
}

/** The small pattern under a pin: wavy (instruction), solid (hidden), dashed (hard to see), dotted (also read). */
export function PinPattern({ look, color = "#0B0B0B" }: { look: "ins" | "hid" | "hard" | "also"; color?: string }) {
  return (
    <svg aria-hidden="true" width="28" height="8" viewBox="0 0 28 8">
      {look === "ins" ? <path d="M1 5 q2.5 -5 5 0 t5 0 t5 0 t5 0 t5 0" fill="none" stroke={color} strokeWidth="2" />
        : look === "hid" ? <path d="M1 4 H27" stroke={color} strokeWidth="3" />
        : look === "hard" ? <path d="M1 4 H27" stroke={color} strokeWidth="3" strokeDasharray="5 3" />
        : <path d="M2 4 H27" stroke={color} strokeWidth="3" strokeDasharray="0.1 5" strokeLinecap="round" />}
    </svg>
  );
}
