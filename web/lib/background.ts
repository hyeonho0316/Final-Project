// Draws the map background of the game (roads, buildings, water, fields).
// The shapes come from OpenStreetMap through scripts/build_background.py.
// They are only decoration and are not used in any calculation.

import type { Point } from "./sim";

type AreaKind = "urban" | "school" | "farm" | "forest" | "park" | "pitch" | "water" | "building";
type LineKind = "river" | "stream" | "path" | "minor" | "medium" | "major";

export type Background = {
  source: string;
  osmDate: string;
  // coordinates are flat [x1, y1, x2, y2, ...] in metres from the KENTECH stop, like Point in sim.ts
  areas: Partial<Record<AreaKind, number[][][]>>;
  lines: Partial<Record<LineKind, number[][]>>;
};

const DAY = {
  ground: "#d5e8b5",
  urban: "#ece7da",
  school: "#f6e3bd",
  farm: "#e6dd9f",
  farmRow: "#d3c780",
  forest: "#9ccb83",
  tree: "#6ba65a",
  park: "#b5dd92",
  pitch: "#86c98a",
  water: "#83c9ee",
  shore: "#5aaedb",
  path: "#cdbd98",
  road: "#ffffff",
  major: "#ffe08a",
  casing: "#b9b3a3",
  shadow: "rgba(60,50,30,0.3)",
  roof: "#d99a7c",
  wall: "#a9694d",
};

const NIGHT: typeof DAY = {
  ground: "#1c2f2a",
  urban: "#27303f",
  school: "#3b3830",
  farm: "#2f3524",
  farmRow: "#3b422c",
  forest: "#173a2a",
  tree: "#25573c",
  park: "#20442f",
  pitch: "#2a5c42",
  water: "#143a5c",
  shore: "#25587f",
  path: "#4a4a45",
  road: "#586479",
  major: "#8a7642",
  casing: "#171e2b",
  shadow: "rgba(0,0,0,0.45)",
  roof: "#6b5560",
  wall: "#a08560",
};

/** Small repeated tile, drawn at device resolution so that it stays sharp. It starts at `origin`, so it stays in place on the map. */
function pattern(ctx: CanvasRenderingContext2D, dpr: number, size: number, unit: number, origin: Point, paint: (c: CanvasRenderingContext2D) => void) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = Math.round(size * dpr);
  const c = tile.getContext("2d")!;
  c.scale(tile.width / unit, tile.height / unit);
  paint(c);
  const p = ctx.createPattern(tile, "repeat")!;
  p.setTransform(new DOMMatrix().translate(origin.x, origin.y).scale(size / tile.width));
  return p;
}

const boxes = new WeakMap<number[], [number, number, number, number]>();

/** Bounding box of a shape, computed once. */
function boxOf(pts: number[]) {
  let b = boxes.get(pts);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pts.length; i += 2) {
      b[0] = Math.min(b[0], pts[i]);
      b[1] = Math.min(b[1], pts[i + 1]);
      b[2] = Math.max(b[2], pts[i]);
      b[3] = Math.max(b[3], pts[i + 1]);
    }
    boxes.set(pts, b);
  }
  return b;
}

/** Renders the square of `halfM` metres around `center`. The game loop copies this canvas and renders a new one only when needed. */
export function renderBackground(bg: Background, size: number, dpr: number, dark: boolean, center: Point, halfM: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  const c = dark ? NIGHT : DAY;
  const s = size / (2 * halfM); // pixels per metre
  const origin = { x: size / 2 - center.x * s, y: size / 2 + center.y * s };
  const margin = 30; // metres, for road width and shadows
  const visible = (pts: number[]) => {
    const [x0, y0, x1, y1] = boxOf(pts);
    const r = halfM + margin;
    return x1 > center.x - r && x0 < center.x + r && y1 > center.y - r && y0 < center.y + r;
  };

  const trace = (pts: number[], dx = 0, dy = 0) => {
    for (let i = 0; i < pts.length; i += 2) {
      const x = origin.x + pts[i] * s + dx;
      const y = origin.y - pts[i + 1] * s + dy;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };
  const fillAreas = (kind: AreaKind, fill: string | CanvasPattern, stroke?: string, dx = 0, dy = 0) => {
    ctx.fillStyle = fill;
    for (const rings of bg.areas[kind] ?? []) {
      if (!rings.some(visible)) continue;
      ctx.beginPath();
      for (const r of rings) {
        trace(r, dx, dy);
        ctx.closePath();
      }
      ctx.fill("evenodd"); // inner rings are holes
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 0.75;
        ctx.stroke();
      }
    }
  };
  const strokeLines = (kind: LineKind, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const l of bg.lines[kind] ?? []) if (visible(l)) trace(l);
    ctx.stroke();
  };

  ctx.lineCap = ctx.lineJoin = "round";
  ctx.fillStyle = c.ground;
  ctx.fillRect(0, 0, size, size);

  const rows = pattern(ctx, dpr, Math.max(6, 20 * s), 6, origin, (t) => {
    t.fillStyle = c.farm;
    t.fillRect(0, 0, 6, 6);
    t.fillStyle = c.farmRow;
    t.fillRect(0, 0, 6, 1.5);
  });
  const trees = pattern(ctx, dpr, Math.max(14, 50 * s), 14, origin, (t) => {
    t.fillStyle = c.forest;
    t.fillRect(0, 0, 14, 14);
    t.fillStyle = c.tree;
    for (const [x, y, r] of [[4, 4, 2.6], [11, 10, 2.8], [10.5, 3, 1.7], [4, 11, 1.8]]) {
      t.beginPath();
      t.arc(x, y, r, 0, Math.PI * 2);
      t.fill();
    }
  });

  fillAreas("urban", c.urban);
  fillAreas("farm", rows);
  fillAreas("school", c.school);
  fillAreas("park", c.park);
  fillAreas("forest", trees);
  fillAreas("pitch", c.pitch);
  // widths are in metres, with a minimum in pixels for the zoomed out map
  const w = (metres: number, minPx: number) => Math.max(metres * s, minPx);
  strokeLines("stream", c.water, w(6, 1));
  strokeLines("river", c.water, w(30, 3));
  fillAreas("water", c.water, c.shore);

  // roads: dark edge first, then the surface, so that crossings join cleanly
  const minor = w(9, 0.9);
  const medium = w(20, 1.8);
  const major = w(26, 2.4);
  const edge = w(3, 0.7);
  strokeLines("path", c.path, w(3, 0.5));
  strokeLines("minor", c.casing, minor + edge);
  strokeLines("medium", c.casing, medium + edge);
  strokeLines("major", c.casing, major + edge);
  strokeLines("minor", c.road, minor);
  strokeLines("medium", c.road, medium);
  strokeLines("major", c.major, major);

  const shadow = w(7, 1);
  fillAreas("building", c.shadow, undefined, shadow, shadow);
  fillAreas("building", c.roof, c.wall);
  return canvas;
}
