// Where the player may walk: on roads, sidewalks and footpaths only.
// Built from the same OpenStreetMap lines as the background.

import type { Background } from "./background";
import type { Point } from "./sim";

const CELL_M = 3; // grid cell size in metres
const HALF_M = 3300; // the grid covers the background square

// Half width that may be walked on, in metres: the road itself plus a sidewalk
const HALF_WIDTH: Record<string, number> = { path: 3.5, minor: 7.5, medium: 13, major: 16 };
const LINK_HALF_WIDTH = 4; // joins from bus stops and homes to the nearest road
const SPOT_RADIUS = 14; // free area around bus stops, homes and KENTECH

export type WalkMask = { ok: (p: Point) => boolean };

export function buildWalkMask(bg: Background, links: number[][], spots: Point[]): WalkMask {
  const n = Math.ceil((2 * HALF_M) / CELL_M);
  const grid = new Uint8Array(n * n);
  const cell = (v: number) => Math.floor((v + HALF_M) / CELL_M);

  const stamp = (ax: number, ay: number, bx: number, by: number, r: number) => {
    const x0 = Math.max(0, cell(Math.min(ax, bx) - r));
    const x1 = Math.min(n - 1, cell(Math.max(ax, bx) + r));
    const y0 = Math.max(0, cell(Math.min(ay, by) - r));
    const y1 = Math.min(n - 1, cell(Math.max(ay, by) + r));
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    for (let gy = y0; gy <= y1; gy++) {
      const py = (gy + 0.5) * CELL_M - HALF_M;
      for (let gx = x0; gx <= x1; gx++) {
        const px = (gx + 0.5) * CELL_M - HALF_M;
        const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        const ex = px - ax - f * dx;
        const ey = py - ay - f * dy;
        if (ex * ex + ey * ey <= r * r) grid[gy * n + gx] = 1;
      }
    }
  };

  for (const [kind, r] of Object.entries(HALF_WIDTH)) {
    for (const line of bg.lines[kind as keyof Background["lines"]] ?? []) {
      for (let i = 2; i < line.length; i += 2) stamp(line[i - 2], line[i - 1], line[i], line[i + 1], r);
    }
  }
  for (const [ax, ay, bx, by] of links) stamp(ax, ay, bx, by, LINK_HALF_WIDTH);
  for (const p of spots) stamp(p.x, p.y, p.x, p.y, SPOT_RADIUS);

  return {
    ok: (p) => {
      const gx = cell(p.x);
      const gy = cell(p.y);
      return gx >= 0 && gy >= 0 && gx < n && gy < n && grid[gy * n + gx] === 1;
    },
  };
}

/**
 * Moves from `from` by (dx, dy) in small steps. A blocked step slides along the edge,
 * so the player can still move along a road when pushing diagonally into a wall.
 */
export function moveWithin(mask: WalkMask | null, from: Point, dx: number, dy: number): Point {
  if (!mask) return { x: from.x + dx, y: from.y + dy };
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 1.5));
  let p = from;
  for (let s = 0; s < steps; s++) {
    const sx = dx / steps;
    const sy = dy / steps;
    const tries = [
      { x: p.x + sx, y: p.y + sy },
      { x: p.x + sx, y: p.y },
      { x: p.x, y: p.y + sy },
    ];
    const next = tries.find((q) => mask.ok(q));
    if (!next) break;
    p = next;
  }
  return p;
}
