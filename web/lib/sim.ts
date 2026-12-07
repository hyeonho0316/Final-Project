// Simulation logic for the commute game.
// This file has no drawing code. The canvas only asks it for positions and times,
// so the same logic can later drive a 3D view.

import raw from "../public/data/game_data.json";
import routesRaw from "../public/data/routes.json";

export type Stop = {
  ids: string[];
  names: string[];
  lat: number;
  lon: number;
  distKm: number;
};

export type Point = { x: number; y: number }; // metres, x east, y north, origin = KENTECH stop

export const DATA = raw as {
  source: { stops: string; routes: string };
  kentech: { lat: number; lon: number };
  radiusKm: number;
  recordsWithinRadius: number;
  stops: Stop[];
};

export type RouteInfo = { ref: string; headwayRange: string; headwayMin: number; first: string; last: string; from: string; note: string };

export const ROUTE_DATA = routesRaw as {
  source: { path: string; routes: string; walk: string; osm: string };
  routes: RouteInfo[];
  path: number[]; // flat [x1, y1, x2, y2, ...] in metres
  stops: { name: string; ids: string[]; pos: [number, number]; d: number; board: boolean }[];
  homes: { key: string; names: string[]; ids: string[]; pos: [number, number]; walkToKentech: number; walkToStops: (number | null)[] }[];
  walkLinks: number[][]; // short joins from stops and homes to the walking network
};
export const ROUTES = ROUTE_DATA.routes;

// ---------------------------------------------------------------------------
// Assumptions. Every value here is shown on the "Data and method" panel.
// ---------------------------------------------------------------------------
export const WALK_KMH = 4.8; // walking speed used in the Task 1 report
export const BUS_KMH = 20; // demo average bus speed, to be replaced by TAGO ride times
export const DWELL_SEC = 30; // demo time a bus waits at each stop
export const BOARD_RADIUS_M = 40; // how close the player must be to board
export const GOAL_RADIUS_M = 40; // how close counts as arriving at KENTECH

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------
export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

const pt = (p: [number, number]): Point => ({ x: p[0], y: p[1] });

export const KENTECH: Point = { x: 0, y: 0 };
const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = 111_320 * Math.cos((DATA.kentech.lat * Math.PI) / 180);
export const STOP_POINTS: Point[] = DATA.stops.map((s) => ({
  x: (s.lon - DATA.kentech.lon) * M_PER_DEG_LON,
  y: (s.lat - DATA.kentech.lat) * M_PER_DEG_LAT,
}));

// ---------------------------------------------------------------------------
// Start points. Each start is a real stop named after a housing complex.
// The team will replace them with the five chosen homes in Task 2.
// Walking distances are along roads and paths, computed by scripts/build_routes.py.
// ---------------------------------------------------------------------------
export type Home = { key: string; label: string; pos: Point; walkToKentech: number; walkToStops: (number | null)[] };

export const HOMES: Home[] = ROUTE_DATA.homes.map((h) => ({
  key: h.key,
  label: h.names.join(" / "),
  pos: pt(h.pos),
  walkToKentech: h.walkToKentech,
  walkToStops: h.walkToStops,
}));

// ---------------------------------------------------------------------------
// Bus line of 1001 and 1002 inside the map. Both routes use the same road here.
// LINE[0] is where the road enters the map (no boarding), the last stop is KENTECH.
// ---------------------------------------------------------------------------
export const BUS_PATH: Point[] = [];
for (let i = 0; i < ROUTE_DATA.path.length; i += 2) BUS_PATH.push({ x: ROUTE_DATA.path[i], y: ROUTE_DATA.path[i + 1] });
const CUM: number[] = [0];
for (let i = 1; i < BUS_PATH.length; i++) CUM.push(CUM[i - 1] + dist(BUS_PATH[i - 1], BUS_PATH[i]));

/** Point at distance d (metres) along the bus path. */
export function pointAlong(d: number): Point {
  let lo = 0;
  let hi = CUM.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (CUM[mid] <= d) lo = mid;
    else hi = mid;
  }
  const f = CUM[hi] === CUM[lo] ? 0 : Math.max(0, Math.min(1, (d - CUM[lo]) / (CUM[hi] - CUM[lo])));
  const p = BUS_PATH[lo];
  const q = BUS_PATH[hi];
  return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f };
}

export type LineStop = { name: string; pos: Point; d: number; board: boolean; arriveSec: number; leaveSec: number };

export const LINE: LineStop[] = (() => {
  const v = (BUS_KMH * 1000) / 3600; // m/s
  let dwell = 0;
  return ROUTE_DATA.stops.map((s, i) => {
    const arriveSec = s.d / v + dwell;
    const stays = s.board && i > 0;
    if (stays) dwell += DWELL_SEC;
    return { name: s.name, pos: pt(s.pos), d: s.d, board: s.board, arriveSec, leaveSec: arriveSec + (stays ? DWELL_SEC : 0) };
  });
})();
export const LAST = LINE.length - 1;

// ---------------------------------------------------------------------------
// Time. All times are seconds after midnight.
// ---------------------------------------------------------------------------
export function hmToSec(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return h * 3600 + m * 60;
}

export function secToHM(sec: number): string {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600) % 24;
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function secToHMS(sec: number): string {
  const s = Math.floor(sec);
  return `${secToHM(s)}:${String(s % 60).padStart(2, "0")}`;
}

/** Every bus of both routes, by the time it enters the map, earliest first. Index k is used everywhere. */
export const BUSES: { start: number; ref: string }[] = ROUTES.flatMap((r) => {
  const out = [];
  for (let t = hmToSec(r.first); t <= hmToSec(r.last); t += r.headwayMin * 60) out.push({ start: t, ref: r.ref });
  return out;
}).sort((a, b) => a.start - b.start);

/** Time bus `k` arrives at line stop `i`. It stays DWELL_SEC at stops where people board. */
export function arriveAt(k: number, i: number): number {
  return BUSES[k].start + LINE[i].arriveSec;
}
export function leaveAt(k: number, i: number): number {
  return BUSES[k].start + LINE[i].leaveSec;
}

/** First bus that leaves stop i at or after time t. */
export function nextBusAt(i: number, t: number): number | null {
  for (let k = 0; k < BUSES.length; k++) if (leaveAt(k, i) >= t) return k;
  return null;
}

/** Position of bus k at time t, or null if it is not in the map. */
export function busPosition(k: number, t: number): { pos: Point; atStop: number | null } | null {
  if (t < arriveAt(k, 0) || t > arriveAt(k, LAST)) return null;
  const v = (BUS_KMH * 1000) / 3600;
  for (let i = 0; i < LAST; i++) {
    const a = arriveAt(k, i);
    const l = leaveAt(k, i);
    if (t >= a && t <= l) return { pos: pointAlong(LINE[i].d), atStop: i }; // the bus stays on the road
    if (t > l && t < arriveAt(k, i + 1)) return { pos: pointAlong(LINE[i].d + (t - l) * v), atStop: null };
  }
  return { pos: pointAlong(LINE[LAST].d), atStop: LAST };
}

export function busesOnRoad(t: number): { k: number; ref: string; pos: Point; atStop: number | null }[] {
  const out = [];
  for (let k = 0; k < BUSES.length; k++) {
    const b = busPosition(k, t);
    if (b) out.push({ k, ref: BUSES[k].ref, ...b });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Plan: the three arrival times shown in the result table
// ---------------------------------------------------------------------------
export function walkSec(meters: number): number {
  return meters / ((WALK_KMH * 1000) / 3600);
}

export type Plan = {
  walkOnly: number; // arrival time at KENTECH by walking only
  bus: { stopIndex: number; reachStop: number; board: number; arrive: number; ref: string } | null;
  missed: { board: number; arrive: number; ref: string } | null;
};

export function planFor(home: Home, t0: number): Plan {
  const walkOnly = t0 + walkSec(home.walkToKentech);
  let best: Plan["bus"] = null;
  let bestK = -1;
  // try every stop where people board, and keep the one that arrives earliest
  for (let i = 0; i < LAST; i++) {
    const w = home.walkToStops[i];
    if (!LINE[i].board || w === null) continue;
    const reachStop = t0 + walkSec(w);
    const k = nextBusAt(i, reachStop);
    if (k === null) continue;
    const arrive = arriveAt(k, LAST);
    if (!best || arrive < best.arrive) {
      best = { stopIndex: i, reachStop, board: leaveAt(k, i), arrive, ref: BUSES[k].ref };
      bestK = k;
    }
  }
  let missed: Plan["missed"] = null;
  if (best && bestK + 1 < BUSES.length) {
    const k = bestK + 1;
    missed = { board: leaveAt(k, best.stopIndex), arrive: arriveAt(k, LAST), ref: BUSES[k].ref };
  }
  return { walkOnly, bus: best, missed };
}
