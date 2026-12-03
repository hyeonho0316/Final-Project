// Simulation logic for the commute game.
// This file has no drawing code. The canvas only asks it for positions and times,
// so the same logic can later drive a 3D view.

import raw from "../public/data/game_data.json";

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
  route: { name: string; first: string; last: string; intervalMin: number; note: string };
};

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
const M_PER_DEG_LAT = 111_320;
const M_PER_DEG_LON = 111_320 * Math.cos((DATA.kentech.lat * Math.PI) / 180);

export function project(lat: number, lon: number): Point {
  return {
    x: (lon - DATA.kentech.lon) * M_PER_DEG_LON,
    y: (lat - DATA.kentech.lat) * M_PER_DEG_LAT,
  };
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export const KENTECH: Point = { x: 0, y: 0 };
export const STOP_POINTS: Point[] = DATA.stops.map((s) => project(s.lat, s.lon));

function findStop(name: string): Stop {
  const s = DATA.stops.find((st) => st.names.some((n) => n.startsWith(name)));
  if (!s) throw new Error(`Stop not found in data: ${name}`);
  return s;
}

// ---------------------------------------------------------------------------
// Start points. Each start is a real stop named after a housing complex.
// The team will replace them with the five chosen homes in Task 2.
// ---------------------------------------------------------------------------
export type Home = { key: string; label: string; stop: Stop; pos: Point };

const HOME_STOPS: [string, string][] = [
  ["lh5", "LH5단지"],
  ["buyoung1", "루멘하임아파트"],
  ["lh3", "LH3단지"],
  ["lh2", "LH2단지"],
  ["lh1", "LH1단지"],
];

export const HOMES: Home[] = HOME_STOPS.map(([key, name]) => {
  const stop = findStop(name);
  return { key, label: stop.names.join(" / "), stop, pos: project(stop.lat, stop.lon) };
});

// ---------------------------------------------------------------------------
// Demo bus line. The stops are real, but the order is a demo path toward KENTECH.
// It is NOT the official path of route 좌석02. Task 2 replaces it with TAGO data.
// ---------------------------------------------------------------------------
const LINE_STOP_NAMES = [
  "LH1단지",
  "LH2단지",
  "LH3단지",
  "LH6단지",
  "LH5단지",
  "금천중학교",
  "한국에너지공과대학입구",
  "한국에너지공과대학",
];

export type LineStop = { name: string; pos: Point; offsetSec: number };

export const LINE: LineStop[] = (() => {
  const stops = LINE_STOP_NAMES.map((n) => {
    const s = findStop(n);
    return { name: s.names[0], pos: project(s.lat, s.lon) };
  });
  // the last stop is the KENTECH stop itself
  stops[stops.length - 1].pos = KENTECH;
  const speed = (BUS_KMH * 1000) / 3600; // m/s
  let t = 0;
  return stops.map((s, i) => {
    if (i > 0) t += dist(stops[i - 1].pos, s.pos) / speed + DWELL_SEC;
    return { ...s, offsetSec: t };
  });
})();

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

const FIRST_SEC = hmToSec(DATA.route.first);
const LAST_SEC = hmToSec(DATA.route.last);
const INTERVAL_SEC = DATA.route.intervalMin * 60;

/** Departure times from the first line stop, from the first to the last bus. */
export function busStartTimes(): number[] {
  const out: number[] = [];
  for (let t = FIRST_SEC; t <= LAST_SEC; t += INTERVAL_SEC) out.push(t);
  return out;
}
const STARTS = busStartTimes();

/** Time bus `k` arrives at line stop `i`. It stays DWELL_SEC there (except at the end), also before it leaves the first stop. */
export function arriveAt(k: number, i: number): number {
  return STARTS[k] + LINE[i].offsetSec - DWELL_SEC;
}
export function leaveAt(k: number, i: number): number {
  return STARTS[k] + LINE[i].offsetSec;
}

/** First bus index whose departure from stop i is at or after time t. */
export function nextBusAt(i: number, t: number): number | null {
  for (let k = 0; k < STARTS.length; k++) if (leaveAt(k, i) >= t) return k;
  return null;
}

/** Position of bus k at time t, or null if it is not on the road. */
export function busPosition(k: number, t: number): { pos: Point; atStop: number | null } | null {
  const end = LINE.length - 1;
  if (t < arriveAt(k, 0) || t > arriveAt(k, end)) return null;
  for (let i = 0; i < end; i++) {
    const a = arriveAt(k, i);
    const l = leaveAt(k, i);
    const nextA = arriveAt(k, i + 1);
    if (t >= a && t <= l) return { pos: LINE[i].pos, atStop: i };
    if (t > l && t < nextA) {
      const f = (t - l) / (nextA - l);
      const p = LINE[i].pos;
      const q = LINE[i + 1].pos;
      return { pos: { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f }, atStop: null };
    }
  }
  return { pos: LINE[end].pos, atStop: end };
}

export function busesOnRoad(t: number): { k: number; pos: Point; atStop: number | null }[] {
  const out = [];
  for (let k = 0; k < STARTS.length; k++) {
    const b = busPosition(k, t);
    if (b) out.push({ k, ...b });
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
  bus: { stopIndex: number; reachStop: number; board: number; arrive: number } | null;
  missed: { board: number; arrive: number } | null;
};

export function planFor(home: Point, t0: number): Plan {
  const walkOnly = t0 + walkSec(dist(home, KENTECH));
  let best: Plan["bus"] = null;
  let bestK = -1;
  // try every stop before KENTECH and keep the one that arrives earliest
  for (let i = 0; i < LINE.length - 1; i++) {
    const reachStop = t0 + walkSec(dist(home, LINE[i].pos));
    const k = nextBusAt(i, reachStop);
    if (k === null) continue;
    const arrive = arriveAt(k, LINE.length - 1);
    if (!best || arrive < best.arrive) {
      best = { stopIndex: i, reachStop, board: leaveAt(k, i), arrive };
      bestK = k;
    }
  }
  let missed: Plan["missed"] = null;
  if (best && bestK + 1 < STARTS.length) {
    missed = { board: leaveAt(bestK + 1, best.stopIndex), arrive: arriveAt(bestK + 1, LINE.length - 1) };
  }
  return { walkOnly, bus: best, missed };
}
