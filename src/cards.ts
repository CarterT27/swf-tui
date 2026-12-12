/**
 * Card appearance: pixel rendering for kitty graphics and glyphs for the text fallback.
 *
 * Card digits: [color, shape, shading, count-1]
 *   color:   purple, green, red
 *   shape:   squiggle, oval, diamond
 *   shading: filled, outline, striped
 *
 * The shapes and colors are ported from setwithfriends.com (MIT licensed): its
 * card symbols are the SVG paths below, drawn in a 200×400 viewBox.
 */

import type { Card } from "./game.js";

/** setwithfriends.com light-theme card colors: purple, green, red. */
export const COLORS = ["#800080", "#008002", "#ff0101"];
/** Brighter variants for text on dark terminal backgrounds. */
export const TEXT_COLORS = ["#d98cff", "#41d96b", "#ff6b6b"];
const PAPER: [number, number, number] = [255, 255, 255];

const GLYPHS = [
  ["∿", "∼", "≋"],
  ["●", "○", "◍"],
  ["◆", "◇", "◈"],
];

export function glyph(card: Card): string {
  return GLYPHS[+card[1]][+card[2]];
}

export function count(card: Card): number {
  return +card[3] + 1;
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

type Point = [number, number];

/** The squiggle, oval, and diamond paths from setwithfriends.com's SVG defs. */
const SHAPE_PATHS = [
  "m67.892902,12.746785c43.231313,-6.717223 107.352741,6.609823 121.028973,58.746408c13.676233,52.136585 -44.848649,161.467192 -45.07116,204.650732c4.566246,56.959708 83.805481,87.929227 22.329944,105.806022c-61.475536,17.876795 -126.122496,-1.855045 -143.73294,-41.933823c-17.610444,-40.07878 49.274638,-120.109409 46.14822,-188.091997c-3.126418,-67.982588 -21.873669,-70.257464 -49.613153,-80.177084c-27.739485,-9.919618 5.678801,-52.283035 48.910115,-59.000258z",
  "m11.49999,95.866646c0,-44.557076 37.442923,-81.999998 82.000002,-81.999998l12.000015,0c44.557076,0 81.999992,37.442923 81.999992,81.999998l0,206.133354c0,44.557098 -37.442917,82 -81.999992,82l-12.000015,0c-44.557079,0 -82.000002,-37.442902 -82.000002,-82l0,-206.133354z",
  "m98.544521,10.311863l-87.830189,189.330815l88.201143,189.644391l88.942329,-190.362741l-89.313283,-188.612465z",
];

/** Flatten SVG path commands (m, l, c, z) into a closed polygon. */
function parsePath(d: string): Point[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const points: Point[] = [];
  let i = 0;
  let cmd = "";
  let x = 0;
  let y = 0;
  const num = () => Number(tokens[i++]);
  const cubic = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    const steps = 12;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const c = 3 * u * t * t;
      const e = t * t * t;
      points.push([a * x + b * x1 + c * x2 + e * x3, a * y + b * y1 + c * y2 + e * y3]);
    }
    x = x3;
    y = y3;
  };

  while (i < tokens.length) {
    const token = tokens[i];
    if (/[a-zA-Z]/.test(token)) {
      cmd = token;
      i++;
      continue;
    }
    switch (cmd) {
      case "m": {
        x += num();
        y += num();
        points.push([x, y]);
        cmd = "l";
        break;
      }
      case "M": {
        x = num();
        y = num();
        points.push([x, y]);
        cmd = "L";
        break;
      }
      case "l":
        x += num();
        y += num();
        points.push([x, y]);
        break;
      case "L":
        x = num();
        y = num();
        points.push([x, y]);
        break;
      case "c": {
        const x1 = x + num();
        const y1 = y + num();
        const x2 = x + num();
        const y2 = y + num();
        cubic(x1, y1, x2, y2, x + num(), y + num());
        break;
      }
      case "C": {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        cubic(x1, y1, x2, y2, num(), num());
        break;
      }
      default:
        // Unknown command or a stray number: skip it rather than spin.
        i++;
    }
  }
  // The closing edge wraps from the last point back to the first, so z needs no work.
  return points;
}

const SHAPE_POLYS = SHAPE_PATHS.map(parsePath);

interface ShapeMask {
  /** Mask size in pixels, including a margin for antialiasing and the stroke. */
  w: number;
  h: number;
  /** Margin around the symbol, in pixels. */
  m: number;
  /** Width/height of the symbol itself (inside the margin). */
  cw: number;
  ch: number;
  /** Pixels per viewBox unit. */
  scale: number;
  /** Signed distance in pixels (positive inside) from each pixel center. */
  dist: Float32Array;
}

const maskCache = new Map<string, ShapeMask>();

/** Signed distance to a closed polygon, in the polygon's own units. */
function polygonDistance(poly: Point[], px: number, py: number): number {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j];
    const [bx, by] = poly[i];
    const ex = bx - ax;
    const ey = by - ay;
    const wx = px - ax;
    const wy = py - ay;
    const len2 = ex * ex + ey * ey;
    const t = len2 > 0 ? Math.max(0, Math.min(1, (wx * ex + wy * ey) / len2)) : 0;
    const dx = wx - ex * t;
    const dy = wy - ey * t;
    best = Math.min(best, dx * dx + dy * dy);
    if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  return (inside ? 1 : -1) * Math.sqrt(best);
}

/** Build (once per shape and pixel height) a distance field for one symbol. */
function shapeMask(shape: number, pxH: number): ShapeMask {
  const key = `${shape}:${pxH}`;
  const cached = maskCache.get(key);
  if (cached) return cached;

  const scale = pxH / 400; // pixels per viewBox unit
  const cw = Math.max(1, Math.round(200 * scale));
  const ch = Math.max(2, Math.round(400 * scale));
  // The web draws the outline centered on the path with strokeWidth 18, so the
  // mask needs room for half of it (9 viewBox units) outside the shape.
  const m = Math.ceil(9 * scale) + 1;
  const w = cw + m * 2;
  const h = ch + m * 2;
  const poly = SHAPE_POLYS[shape];
  const dist = new Float32Array(w * h);
  for (let my = 0; my < h; my++) {
    const vy = (my + 0.5 - m) / scale;
    for (let mx = 0; mx < w; mx++) {
      const vx = (mx + 0.5 - m) / scale;
      dist[my * w + mx] = polygonDistance(poly, vx, vy) * scale;
    }
  }
  const mask = { w, h, m, cw, ch, scale, dist };
  maskCache.set(key, mask);
  return mask;
}

/**
 * Render a card to raw RGBA pixels at w×h. With `rotated`, the card is turned
 * 90° clockwise (a tall card with its shapes stacked vertically).
 */
export function renderCardRGBA(card: Card, w: number, h: number, rotated = false): Buffer {
  if (!rotated) return drawCard(card, w, h);
  // draw the card wide (h×w), then rotate clockwise into w×h
  const src = drawCard(card, h, w);
  const dst = Buffer.alloc(w * h * 4);
  for (let sy = 0; sy < w; sy++) {
    for (let sx = 0; sx < h; sx++) {
      const dx = w - 1 - sy;
      const dy = sx;
      src.copy(dst, (dy * w + dx) * 4, (sy * h + sx) * 4, (sy * h + sx) * 4 + 4);
    }
  }
  return dst;
}

function drawCard(card: Card, w: number, h: number): Buffer {
  const buf = Buffer.alloc(w * h * 4);
  const color = hexRgb(COLORS[+card[0]]);
  const shape = +card[1];
  const shade = +card[2];
  const n = count(card);

  const radius = Math.min(w, h) * 0.09;
  // Symbols are twice as tall as they are wide, as on the web. Reserve room
  // for three of them plus their gaps.
  const size = Math.min(h * 0.68, (w * 0.84) / 1.74);
  const mask = shapeMask(shape, Math.max(2, Math.round(size)));
  const spacing = size * 0.62;
  // setwithfriends strokes the path with 18 viewBox units, centered.
  const strokeHalf = 9 * mask.scale;
  const cy = h / 2;
  const centers = Array.from({ length: n }, (_, k) => w / 2 + (k - (n - 1) / 2) * spacing);
  const tops = centers.map((cx) => Math.round(cx - mask.cw / 2));
  const top = Math.round(cy - mask.ch / 2);

  const hw = w / 2 - 0.5;
  const hh = h / 2 - 0.5;
  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    // Same stripe mask as the web: a 20-unit period with an 8-unit fill band.
    const band = ((((y - top) / mask.ch) * 400) % 20 + 20) % 20;
    const striped = band < 8;
    const my = y - top + mask.m;
    const inRows = my >= 0 && my < mask.h;
    for (let x = 0; x < w; x++) {
      const px = x + 0.5;
      // rounded rectangle for the card itself
      const qx = Math.abs(px - w / 2) - (hw - radius);
      const qy = Math.abs(py - h / 2) - (hh - radius);
      const outside =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
      const cardA = clamp01(0.5 - outside);
      if (cardA <= 0) continue;

      let cov = 0;
      if (inRows) {
        for (let k = 0; k < n; k++) {
          const mx = x - tops[k] + mask.m;
          if (mx < 0 || mx >= mask.w) continue;
          const d = mask.dist[my * mask.w + mx];
          const fill = clamp01(d + 0.5);
          const outline = clamp01(strokeHalf - Math.abs(d) + 0.5);
          let c: number;
          if (shade === 0) c = Math.max(fill, outline);
          else if (shade === 1) c = outline;
          else c = Math.max(striped ? fill : 0, outline);
          if (c > cov) cov = c;
        }
      }
      const o = (y * w + x) * 4;
      buf[o] = Math.round(PAPER[0] + (color[0] - PAPER[0]) * cov);
      buf[o + 1] = Math.round(PAPER[1] + (color[1] - PAPER[1]) * cov);
      buf[o + 2] = Math.round(PAPER[2] + (color[2] - PAPER[2]) * cov);
      buf[o + 3] = Math.round(cardA * 255);
    }
  }
  return buf;
}
