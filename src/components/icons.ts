/**
 * FarView icon specs — a tiny, dependency-free outline icon set.
 *
 * Each icon is a list of primitives on a 24×24 grid. `Icon.tsx` renders the
 * primitives as plain Views (no SVG/native deps), and
 * `scripts/preview-icons.mjs` rasterizes the same specs for visual review.
 */

export type Shape =
  | {
      kind: 'ring';
      /** centre x, y; radius; stroke thickness. */
      x: number;
      y: number;
      r: number;
      t: number;
      o?: number;
    }
  | {
      kind: 'arc';
      x: number;
      y: number;
      r: number;
      t: number;
      half: 'top' | 'bottom';
      o?: number;
    }
  | { kind: 'dot'; x: number; y: number; r: number; o?: number }
  | {
      kind: 'bar';
      /** top-left corner before rotation. */
      x: number;
      y: number;
      w: number;
      h: number;
      rr?: number;
      rot?: number;
      skewX?: number;
      o?: number;
    }
  | {
      kind: 'box';
      x: number;
      y: number;
      w: number;
      h: number;
      rr?: number;
      t: number;
      o?: number;
    };

/** A stroked line between two points, as a rotated bar. */
function line(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  t = 2.2,
  o?: number,
): Shape {
  const w = Math.hypot(bx - ax, by - ay);
  const rot = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
  return { kind: 'bar', x: (ax + bx) / 2 - w / 2, y: (ay + by) / 2 - t / 2, w, h: t, rr: t / 2, rot, o };
}

export const ICON_NAMES = [
  'home',
  'camera',
  'clock',
  'gear',
  'eye',
  'eyeOff',
  'wifi',
  'wifiOff',
  'battery',
  'bolt',
  'shield',
  'plus',
  'alert',
  'back',
  'close',
  'check',
  'refresh',
  'filter',
  'power',
  'arrowRight',
  'person',
  'activity',
  'info',
  'trash',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export const ICON_SPECS: Record<IconName, Shape[]> = {
  home: [
    line(12, 3.2, 3.6, 10.2),
    line(12, 3.2, 20.4, 10.2),
    { kind: 'box', x: 4.8, y: 10, w: 14.4, h: 10, rr: 2.4, t: 2 },
    { kind: 'bar', x: 10.9, y: 14, w: 2.2, h: 6, rr: 1.1 },
  ],
  camera: [
    { kind: 'box', x: 3, y: 6.6, w: 18, h: 11.8, rr: 3.4, t: 2 },
    { kind: 'ring', x: 12, y: 12.5, r: 3.2, t: 2 },
    { kind: 'bar', x: 8.4, y: 4.4, w: 5.2, h: 2.2, rr: 1.1 },
    { kind: 'dot', x: 17.6, y: 9.2, r: 0.9 },
  ],
  clock: [
    { kind: 'ring', x: 12, y: 12.5, r: 8.3, t: 2 },
    { kind: 'bar', x: 10.9, y: 7.2, w: 2.2, h: 5.6, rr: 1.1 },
    { kind: 'bar', x: 11.9, y: 11.4, w: 5, h: 2.2, rr: 1.1 },
  ],
  gear: [
    { kind: 'ring', x: 12, y: 12, r: 5.9, t: 2 },
    { kind: 'ring', x: 12, y: 12, r: 2.2, t: 1.8 },
    // 8 teeth
    ...[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
      const rad = (deg * Math.PI) / 180;
      const cx = 12 + 8.4 * Math.cos(rad);
      const cy = 12 + 8.4 * Math.sin(rad);
      return {
        kind: 'bar' as const,
        x: cx - 1.1,
        y: cy - 2.1,
        w: 2.2,
        h: 4.2,
        rr: 1.1,
        rot: deg,
      };
    }),
  ],
  eye: [
    { kind: 'box', x: 2, y: 6.8, w: 20, h: 10.8, rr: 5.4, t: 2 },
    { kind: 'ring', x: 12, y: 12.2, r: 3.4, t: 2 },
    { kind: 'dot', x: 12, y: 12.2, r: 1.1 },
  ],
  eyeOff: [
    { kind: 'box', x: 2, y: 7.4, w: 20, h: 10, rr: 5, t: 2, o: 0.45 },
    { kind: 'ring', x: 12, y: 12.4, r: 3.2, t: 2, o: 0.45 },
    line(3.6, 3.6, 20.4, 20.4, 2.2),
  ],
  wifi: [
    { kind: 'arc', x: 12, y: 12, r: 8.6, t: 2, half: 'top' },
    { kind: 'arc', x: 12, y: 12, r: 5.4, t: 2, half: 'top' },
    { kind: 'arc', x: 12, y: 12, r: 2.2, t: 2, half: 'top' },
    { kind: 'dot', x: 12, y: 18.6, r: 1.2 },
  ],
  wifiOff: [
    { kind: 'arc', x: 12, y: 12, r: 8.6, t: 2, half: 'top', o: 0.3 },
    { kind: 'arc', x: 12, y: 12, r: 5.4, t: 2, half: 'top', o: 0.45 },
    { kind: 'dot', x: 12, y: 18.6, r: 1.2, o: 0.55 },
    line(3.6, 3.6, 20.4, 20.4, 2.2),
  ],
  battery: [
    { kind: 'box', x: 2.6, y: 7.8, w: 17.2, h: 9, rr: 2.6, t: 2 },
    { kind: 'bar', x: 20.8, y: 10.4, w: 1.8, h: 3.8, rr: 0.9 },
    { kind: 'bar', x: 4.9, y: 10, w: 4.2, h: 4.6, rr: 1 },
  ],
  bolt: [
    { kind: 'bar', x: 10.7, y: 2.6, w: 5.6, h: 10.6, rr: 1.2, skewX: -20 },
    { kind: 'bar', x: 7.9, y: 10.4, w: 5.6, h: 10.6, rr: 1.2, skewX: 20 },
  ],
  shield: [
    { kind: 'box', x: 5, y: 3.6, w: 14, h: 16.8, rr: 6.4, t: 2 },
    line(8.8, 12, 11.2, 14.4, 2.2),
    line(11.2, 14.4, 15.4, 9.6, 2.2),
  ],
  plus: [
    { kind: 'bar', x: 10.9, y: 4.6, w: 2.2, h: 14.8, rr: 1.1 },
    { kind: 'bar', x: 4.6, y: 11, w: 14.8, h: 2.2, rr: 1.1 },
  ],
  alert: [
    { kind: 'ring', x: 12, y: 12, r: 8.6, t: 2 },
    { kind: 'bar', x: 10.9, y: 6.8, w: 2.2, h: 6.4, rr: 1.1 },
    { kind: 'dot', x: 12, y: 15.9, r: 1.2 },
  ],
  back: [line(13.6, 4.6, 6.4, 12), line(6.4, 12, 13.6, 19.4)],
  close: [line(5, 5, 19, 19), line(19, 5, 5, 19)],
  check: [line(4.4, 12.4, 9.8, 17.8, 2.4), line(9.8, 17.8, 19.6, 7, 2.4)],
  refresh: [
    { kind: 'arc', x: 12, y: 12, r: 8.2, t: 2, half: 'top' },
    { kind: 'arc', x: 12, y: 12, r: 8.2, t: 2, half: 'bottom', o: 0.35 },
    line(20.2, 12, 17.4, 8.8),
    line(20.2, 12, 23, 10),
  ],
  filter: [
    { kind: 'bar', x: 4, y: 5.6, w: 16, h: 2.2, rr: 1.1 },
    { kind: 'bar', x: 7, y: 10.9, w: 10, h: 2.2, rr: 1.1 },
    { kind: 'bar', x: 10, y: 16.2, w: 4, h: 2.2, rr: 1.1 },
  ],
  power: [
    { kind: 'arc', x: 12, y: 11, r: 8.4, t: 2, half: 'bottom' },
    { kind: 'bar', x: 10.9, y: 3.2, w: 2.2, h: 9.4, rr: 1.1 },
  ],
  arrowRight: [
    { kind: 'bar', x: 4.6, y: 10.9, w: 14, h: 2.2, rr: 1.1 },
    line(14.2, 5.8, 19.8, 12),
    line(19.8, 12, 14.2, 18.2),
  ],
  activity: [
    { kind: 'bar', x: 2.6, y: 10.9, w: 5.4, h: 2.2, rr: 1.1 },
    line(7.4, 12, 10.2, 5.4),
    line(10.2, 5.4, 13.4, 18.8),
    line(13.4, 18.8, 16.2, 12),
    { kind: 'bar', x: 16, y: 10.9, w: 5.4, h: 2.2, rr: 1.1 },
  ],
  person: [
    { kind: 'ring', x: 12, y: 8.2, r: 3.6, t: 2 },
    { kind: 'arc', x: 12, y: 16.6, r: 6.4, t: 2, half: 'bottom' },
  ],
  info: [
    { kind: 'ring', x: 12, y: 12, r: 8.6, t: 2 },
    { kind: 'bar', x: 10.9, y: 10.4, w: 2.2, h: 6.8, rr: 1.1 },
    { kind: 'dot', x: 12, y: 7.2, r: 1.2 },
  ],
  trash: [
    line(4, 6.4, 20, 6.4, 2),
    line(9.4, 6.4, 9.4, 3.6, 2),
    line(9.4, 3.6, 14.6, 3.6, 2),
    line(14.6, 3.6, 14.6, 6.4, 2),
    { kind: 'box', x: 6, y: 6.4, w: 12, h: 14, rr: 2.4, t: 2 },
    line(10, 10.4, 10, 16.8, 1.8),
    line(14, 10.4, 14, 16.8, 1.8),
  ],
};
