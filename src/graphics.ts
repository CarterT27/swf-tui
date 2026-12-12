/** Kitty graphics protocol: upload card images once, then place them each frame. */

import { deflateSync } from "node:zlib";

import { renderCardRGBA } from "./cards.js";
import type { Card } from "./game.js";

const ESC = "\x1b";
const apc = (body: string) => `${ESC}_G${body}${ESC}\\`;

export interface Placement {
  card: Card;
  /** Cell position and size. */
  x: number;
  y: number;
  cols: number;
  rows: number;
  /** Pixel size to render the image at. */
  pxW: number;
  pxH: number;
  /** Card turned 90° (tall). */
  rotated: boolean;
}

export class Graphics {
  private ids = new Map<string, number>();
  private nextId = 1000;
  private lastSignature = "";

  /** Returns escape sequences that upload (if needed) and place images, replacing the previous frame's placements. */
  frame(placements: Placement[]): string {
    const sig = placements.map((p) => `${p.card}${p.rotated ? "r" : ""}@${p.x},${p.y},${p.cols}x${p.rows}`).join("|");
    if (sig === this.lastSignature) return "";
    this.lastSignature = sig;
    let out = apc("a=d,d=a,q=2"); // remove all placements, keep image data
    for (const p of placements) {
      const id = this.ensure(p, (s) => (out += s));
      out += `${ESC}[${p.y + 1};${p.x + 1}H` + apc(`a=p,i=${id},c=${p.cols},r=${p.rows},C=1,q=2`);
    }
    return out;
  }

  /** Forget every uploaded image (e.g. after a resize changes card sizes). */
  reset(): string {
    let out = "";
    for (const id of this.ids.values()) out += apc(`a=d,d=I,i=${id},q=2`);
    this.ids.clear();
    this.lastSignature = "";
    return out;
  }

  /** Force the next frame to re-place images even if nothing changed. */
  invalidate(): void {
    this.lastSignature = "";
  }

  private ensure(p: Placement, emit: (s: string) => void): number {
    const key = `${p.card}:${p.pxW}x${p.pxH}:${p.rotated ? "r" : ""}`;
    let id = this.ids.get(key);
    if (id !== undefined) return id;
    id = this.nextId++;
    this.ids.set(key, id);
    const data = deflateSync(renderCardRGBA(p.card, p.pxW, p.pxH, p.rotated)).toString("base64");
    const CHUNK = 4096;
    for (let i = 0; i < data.length; i += CHUNK) {
      const more = i + CHUNK < data.length ? 1 : 0;
      const head =
        i === 0 ? `a=t,f=32,o=z,s=${p.pxW},v=${p.pxH},i=${id},q=2,m=${more}` : `m=${more}`;
      emit(apc(`${head};${data.slice(i, i + CHUNK)}`));
    }
    return id;
  }
}
