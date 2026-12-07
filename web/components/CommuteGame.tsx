"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BOARD_RADIUS_M,
  BUSES,
  BUS_KMH,
  BUS_PATH,
  DATA,
  DWELL_SEC,
  GOAL_RADIUS_M,
  HOMES,
  KENTECH,
  LAST,
  LINE,
  Point,
  ROUTES,
  ROUTE_DATA,
  STOP_POINTS,
  WALK_KMH,
  arriveAt,
  busesOnRoad,
  dist,
  hmToSec,
  leaveAt,
  nextBusAt,
  planFor,
  secToHM,
  secToHMS,
} from "@/lib/sim";
import { Background, renderBackground } from "@/lib/background";
import { WalkMask, buildWalkMask, moveWithin } from "@/lib/walk";

type Phase = "ready" | "walking" | "riding" | "done";

type Game = {
  phase: Phase;
  t: number; // game clock, seconds after midnight
  pos: Point;
  trail: Point[];
  busK: number | null;
  arrivedBy: "walk" | "bus" | null;
  missedNotified: boolean;
  paused: boolean;
};

const VIEW_HALF_M = 3200; // the whole map is 6.4 km x 6.4 km around KENTECH
const FOLLOW_HALF_M = 700; // the follow camera shows 1.4 km x 1.4 km around the player
const FOLLOW_HALF_SMALL_M = 500; // closer on a phone, so that stop names do not overlap
const DEPARTURES = ["07:00", "07:30", "08:00", "08:15", "08:30", "09:00", "09:30"];
const SPEEDS = [30, 60, 120];
// bus colour of each route; the bus the player rides is green
const ROUTE_COLOR: Record<string, string> = { "1001": "#e11d48", "1002": "#7c3aed" };
const routeColor = (ref: string) => ROUTE_COLOR[ref] ?? "#facc15";

export default function CommuteGame() {
  const [homeKey, setHomeKey] = useState(HOMES[0].key);
  const [depart, setDepart] = useState("08:00");
  const [speed, setSpeed] = useState(60);
  const [hud, setHud] = useState({ phase: "ready" as Phase, t: hmToSec("08:00"), info: "", paused: false });
  const [toast, setToast] = useState("");
  const [result, setResult] = useState<{ arrive: number; by: "walk" | "bus" } | null>(null);

  const home = HOMES.find((h) => h.key === homeKey)!;
  const t0 = hmToSec(depart);
  const plan = useMemo(() => planFor(home, t0), [home, t0]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keys = useRef<Record<string, boolean>>({});
  const game = useRef<Game>({
    phase: "ready",
    t: t0,
    pos: home.pos,
    trail: [],
    busK: null,
    arrivedBy: null,
    missedNotified: false,
    paused: false,
  });
  const [overview, setOverview] = useState(false);
  const overviewRef = useRef(overview);
  overviewRef.current = overview;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const planRef = useRef(plan);
  planRef.current = plan;

  const reset = useCallback(() => {
    game.current = {
      phase: "ready",
      t: t0,
      pos: home.pos,
      trail: [home.pos],
      busK: null,
      arrivedBy: null,
      missedNotified: false,
      paused: false,
    };
    setResult(null);
    setToast("");
    setHud({ phase: "ready", t: t0, info: "", paused: false });
  }, [home, t0]);

  // reset whenever the home or departure time changes
  useEffect(() => {
    reset();
  }, [reset]);

  const start = () => {
    if (game.current.phase === "ready") {
      game.current.phase = "walking";
      setToast("방향키 또는 WASD로 이동하세요. 파란 정류장에서 버스가 서 있으면 자동으로 탑승해요.");
    }
  };

  // keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
      if (k === " ") {
        game.current.paused = !game.current.paused;
        return;
      }
      keys.current[k] = true;
      if (game.current.phase === "ready" && ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
        game.current.phase = "walking";
      }
    };
    const up = (e: KeyboardEvent) => {
      keys.current[e.key.toLowerCase()] = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // map background. The game still works without it if the file cannot be loaded.
  const background = useRef<Background | null>(null);
  const walkMask = useRef<WalkMask | null>(null);
  useEffect(() => {
    fetch("/data/background.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((b: Background) => {
        background.current = b;
        // roads and sidewalks only; bus stops, homes and KENTECH are joined to the nearest road
        const spots = [KENTECH, ...HOMES.map((h) => h.pos), ...LINE.filter((l) => l.board).map((l) => l.pos)];
        walkMask.current = buildWalkMask(b, ROUTE_DATA.walkLinks, spots);
      })
      .catch((e) => console.error("Map background could not be loaded", e));
  }, []);

  // main loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let hudTimer = 0;

    const step = (now: number) => {
      const dtReal = Math.min((now - last) / 1000, 0.1);
      last = now;
      const g = game.current;

      if ((g.phase === "walking" || g.phase === "riding") && !g.paused) {
        const dt = dtReal * speedRef.current;
        g.t += dt;

        if (g.phase === "walking") {
          const k = keys.current;
          let dx = 0;
          let dy = 0;
          if (k["arrowleft"] || k["a"]) dx -= 1;
          if (k["arrowright"] || k["d"]) dx += 1;
          if (k["arrowup"] || k["w"]) dy += 1;
          if (k["arrowdown"] || k["s"]) dy -= 1;
          if (dx || dy) {
            const len = Math.hypot(dx, dy);
            const v = (WALK_KMH * 1000) / 3600;
            const next = moveWithin(walkMask.current, g.pos, (dx / len) * v * dt, (dy / len) * v * dt);
            g.pos = {
              x: Math.max(-VIEW_HALF_M, Math.min(VIEW_HALF_M, next.x)),
              y: Math.max(-VIEW_HALF_M, Math.min(VIEW_HALF_M, next.y)),
            };
            const lastP = g.trail[g.trail.length - 1];
            if (!lastP || dist(lastP, g.pos) > 15) g.trail.push(g.pos);
          }

          // boarding: a bus is standing at a stop the player is close to
          for (const b of busesOnRoad(g.t)) {
            if (b.atStop !== null && LINE[b.atStop].board && dist(LINE[b.atStop].pos, g.pos) <= BOARD_RADIUS_M) {
              g.phase = "riding";
              g.busK = b.k;
              setToast(`${secToHM(g.t)} ${LINE[b.atStop].name} 정류장에서 ${b.ref}번 버스에 탔어요!`);
              break;
            }
          }

          // arrival on foot
          if (g.phase === "walking" && dist(g.pos, KENTECH) <= GOAL_RADIUS_M) {
            g.phase = "done";
            g.arrivedBy = "walk";
            setResult({ arrive: g.t, by: "walk" });
          }

          // missed the planned bus
          const p = planRef.current.bus;
          if (g.phase === "walking" && p && !g.missedNotified && g.t > p.board) {
            g.missedNotified = true;
            const kNext = nextBusAt(p.stopIndex, g.t);
            const nextTxt = kNext === null ? "오늘 버스가 끝났어요" : `다음 버스는 ${secToHM(leaveAt(kNext, p.stopIndex))} ${BUSES[kNext].ref}번`;
            setToast(`계획했던 ${secToHM(p.board)} ${p.ref}번 버스를 놓쳤어요. ${nextTxt}. 기다릴까요, 걸어갈까요?`);
          }
        } else if (g.phase === "riding" && g.busK !== null) {
          const end = LAST;
          const b = busesOnRoad(g.t).find((x) => x.k === g.busK);
          if (b) g.pos = b.pos;
          if (g.t >= arriveAt(g.busK, end)) {
            g.t = arriveAt(g.busK, end);
            g.pos = KENTECH;
            g.phase = "done";
            g.arrivedBy = "bus";
            setResult({ arrive: g.t, by: "bus" });
          }
        }
      }

      draw(canvasRef.current, g, home.pos, background.current, overviewRef.current);

      hudTimer += dtReal;
      if (hudTimer > 0.1) {
        hudTimer = 0;
        setHud({ phase: g.phase, t: g.t, info: nearInfo(g), paused: g.paused });
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [home]);

  const hold = (key: string, on: boolean) => {
    keys.current[key] = on;
    if (on) start();
  };

  return (
    <div className="flex flex-col gap-4">
      {/* setup */}
      <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 dark:border-slate-700 dark:bg-slate-900">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">출발 지점</span>
          <select className="rounded-md border border-slate-300 bg-transparent p-2 dark:border-slate-600" value={homeKey} onChange={(e) => setHomeKey(e.target.value)}>
            {HOMES.map((h, i) => (
              <option key={h.key} value={h.key} className="text-black">
                {i + 1}. {h.label} (걷는 길 {(h.walkToKentech / 1000).toFixed(2)} km)
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">출발 시각</span>
          <select className="rounded-md border border-slate-300 bg-transparent p-2 dark:border-slate-600" value={depart} onChange={(e) => setDepart(e.target.value)}>
            {DEPARTURES.map((d) => (
              <option key={d} value={d} className="text-black">
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold">게임 속도</span>
          <select className="rounded-md border border-slate-300 bg-transparent p-2 dark:border-slate-600" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => (
              <option key={s} value={s} className="text-black">
                실제 1초 = {s}초
              </option>
            ))}
          </select>
        </label>
      </section>

      {/* plan table: the data result */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <h2 className="mb-2 font-semibold">예상 도착 시각 (KENTECH 정류장)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1 pr-3">방법</th>
                <th className="py-1 pr-3">도착</th>
                <th className="py-1 pr-3">소요</th>
                <th className="py-1">설명</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-slate-200 dark:border-slate-700">
                <td className="py-1 pr-3">🚶 걷기만</td>
                <td className="py-1 pr-3 font-mono">{secToHM(plan.walkOnly)}</td>
                <td className="py-1 pr-3">{Math.round((plan.walkOnly - t0) / 60)}분</td>
                <td className="py-1">걷는 길 {(home.walkToKentech / 1000).toFixed(2)} km</td>
              </tr>
              <tr className="border-t border-slate-200 dark:border-slate-700">
                <td className="py-1 pr-3">🚌 버스</td>
                <td className="py-1 pr-3 font-mono">{plan.bus ? secToHM(plan.bus.arrive) : "-"}</td>
                <td className="py-1 pr-3">{plan.bus ? `${Math.round((plan.bus.arrive - t0) / 60)}분` : "-"}</td>
                <td className="py-1">{plan.bus ? `${LINE[plan.bus.stopIndex].name}에서 ${secToHM(plan.bus.board)} ${plan.bus.ref}번 탑승` : "탈 수 있는 버스 없음"}</td>
              </tr>
              <tr className="border-t border-slate-200 dark:border-slate-700">
                <td className="py-1 pr-3">😵 버스 놓침</td>
                <td className="py-1 pr-3 font-mono">{plan.missed ? secToHM(plan.missed.arrive) : "-"}</td>
                <td className="py-1 pr-3">{plan.missed ? `${Math.round((plan.missed.arrive - t0) / 60)}분` : "-"}</td>
                <td className="py-1">{plan.missed ? `다음 버스 ${secToHM(plan.missed.board)} ${plan.missed.ref}번 탑승` : "-"}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-500">{fastestText(plan, t0)}</p>
      </section>

      {/* game */}
      <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="font-mono text-2xl font-bold">{secToHMS(hud.t)}</span>
          <span>{phaseText(hud.phase, hud.paused)}</span>
          <span className="text-slate-500">{hud.info}</span>
        </div>
        <canvas ref={canvasRef} className="aspect-square w-full touch-none rounded-lg bg-slate-100 dark:bg-slate-800" />
        <p className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-slate-500">
          <span className="flex gap-3">
            {ROUTES.map((r) => (
              <span key={r.ref} className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-4 rounded-sm" style={{ background: routeColor(r.ref) }} />
                {r.ref}번
              </span>
            ))}
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-4 rounded-sm bg-green-600" />내가 탄 버스
            </span>
          </span>
          <span>
          배경 지도 ©{" "}
          <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap contributors
          </a>
          </span>
        </p>
        {toast && <p className="mt-2 rounded-md bg-amber-100 p-2 text-sm text-amber-900">{toast}</p>}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" onClick={start} disabled={hud.phase !== "ready"}>
              시작
            </button>
            <button className="rounded-md border border-slate-300 px-4 py-2 text-sm dark:border-slate-600" onClick={() => (game.current.paused = !game.current.paused)}>
              {hud.paused ? "계속" : "일시정지"}
            </button>
            <button className="rounded-md border border-slate-300 px-4 py-2 text-sm dark:border-slate-600" onClick={reset}>
              다시 하기
            </button>
            <button className="rounded-md border border-slate-300 px-4 py-2 text-sm dark:border-slate-600" onClick={() => setOverview((v) => !v)}>
              {overview ? "캐릭터 따라가기" : "전체 지도"}
            </button>
          </div>
          {/* touch pad */}
          <div className="grid grid-cols-3 gap-1 select-none sm:hidden">
            <span />
            <Pad label="▲" k="arrowup" hold={hold} />
            <span />
            <Pad label="◀" k="arrowleft" hold={hold} />
            <Pad label="▼" k="arrowdown" hold={hold} />
            <Pad label="▶" k="arrowright" hold={hold} />
          </div>
        </div>
      </section>

      {result && (
        <section className="rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 text-emerald-950">
          <h2 className="text-lg font-bold">도착! {secToHM(result.arrive)}</h2>
          <p className="text-sm">
            {result.by === "bus" ? "버스를 타고" : "걸어서"} {Math.round((result.arrive - t0) / 60)}분 걸렸어요.
            {plan.bus && ` 계획대로 버스를 탔다면 ${secToHM(plan.bus.arrive)}, 걷기만 했다면 ${secToHM(plan.walkOnly)} 도착이에요.`}
          </p>
        </section>
      )}

      <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-900">
        <summary className="cursor-pointer font-semibold">데이터와 계산 방법</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>정류장: {DATA.source.stops}. KENTECH 정류장 반경 {DATA.radiusKm} km 안의 광주BIS, 나주BIS 기록 {DATA.recordsWithinRadius}개를 30 m 이내 중복끼리 합쳐 {DATA.stops.length}개로 표시했어요.</li>
          <li>
            버스 노선: 2026년 10월 31일 좌석02가 1001번({ROUTES[0].from} 출발)과 1002번({ROUTES[1].from} 출발)으로 나뉘었어요. 혁신도시 안에서는 두 노선이 같은 길(한빛1교, 부영3단지, 한국에너지공과대학교입구)로 다닌다고 보고, OpenStreetMap에 있는 좌석02의 실제 도로 경로를 썼어요.
          </li>
          <li>
            배차 간격: 위키백과 기준 {ROUTES.map((r) => `${r.ref}번 ${r.headwayRange}분`).join(", ")}이에요. 게임에서는 {ROUTES.map((r) => `${r.ref}번 ${r.headwayMin}분`).join(", ")} 간격으로 운행하고, 첫차 시각({ROUTES.map((r) => `${r.ref}번 ${r.first}`).join(", ")}에 지도 진입)은 가정이에요. TAGO 실측 기록으로 바꿀 예정이에요.
          </li>
          <li>출발 지점: 아파트 이름이 붙은 실제 정류장 5곳이에요. 팀이 정할 아파트 5곳으로 바뀔 예정이에요.</li>
          <li>배경 지도: OpenStreetMap의 도로, 건물, 물, 녹지 모양이에요. 지도에 등록되지 않은 건물은 보이지 않을 수 있어요.</li>
          <li>걷는 길: OpenStreetMap의 도로와 보행로 위로만 걸을 수 있어요. 걷기 시간도 직선이 아니라 이 길을 따라 잰 최단 거리예요. 지도에 없는 지름길은 반영되지 않아요.</li>
          <li>걷기: 시속 {WALK_KMH} km. 버스: 평균 시속 {BUS_KMH} km와 정류장 정차 {DWELL_SEC}초를 가정했어요.</li>
        </ul>
      </details>
    </div>
  );
}

function Pad({ label, k, hold }: { label: string; k: string; hold: (k: string, on: boolean) => void }) {
  return (
    <button
      className="h-12 w-12 rounded-md bg-slate-200 text-lg active:bg-slate-400 dark:bg-slate-700"
      onPointerDown={() => hold(k, true)}
      onPointerUp={() => hold(k, false)}
      onPointerLeave={() => hold(k, false)}
      onPointerCancel={() => hold(k, false)}
    >
      {label}
    </button>
  );
}

function phaseText(p: Phase, paused: boolean) {
  if (paused) return "⏸ 일시정지";
  return { ready: "준비: 시작을 누르거나 방향키를 누르세요", walking: "🚶 걷는 중", riding: "🚌 버스 타는 중", done: "🏁 도착" }[p];
}

function fastestText(plan: ReturnType<typeof planFor>, t0: number) {
  if (!plan.bus) return "이 시각에는 탈 수 있는 버스가 없어요.";
  const diff = Math.round((plan.walkOnly - plan.bus.arrive) / 60);
  const lost = plan.missed ? Math.round((plan.missed.arrive - plan.bus.arrive) / 60) : 0;
  const head = diff > 0 ? `버스가 걷기보다 ${diff}분 빨라요.` : diff < 0 ? `걷는 쪽이 버스보다 ${-diff}분 빨라요.` : "버스와 걷기가 비슷해요.";
  return `${head} 버스를 한 대 놓치면 ${lost}분 늦어져요. 출발 ${secToHM(t0)} 기준.`;
}

function nearInfo(g: Game): string {
  if (g.phase !== "walking") return "";
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < LAST; i++) {
    if (!LINE[i].board) continue;
    const d = dist(LINE[i].pos, g.pos);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const k = nextBusAt(best, g.t);
  const toKentech = Math.round(dist(g.pos, KENTECH));
  const next = k === null ? "버스 없음" : `${secToHM(leaveAt(k, best))} ${BUSES[k].ref}번`;
  return `가까운 정류장 ${LINE[best].name} ${Math.round(bestD)} m, 다음 버스 ${next} · KENTECH까지 ${toKentech} m`;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
type BgCache = { key: string; center: Point; image: HTMLCanvasElement };
let mainCache: BgCache | null = null;
let miniCache: BgCache | null = null;

/** Camera centre: the player, but never past the edge of the map. */
function cameraAt(pos: Point, halfM: number): Point {
  const max = VIEW_HALF_M - halfM;
  const clamp = (v: number) => Math.max(-max, Math.min(max, v));
  return { x: clamp(pos.x), y: clamp(pos.y) };
}

/** Text with an outline, so that it stays readable on top of the map. */
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, outline: string) {
  ctx.strokeStyle = outline;
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function draw(canvas: HTMLCanvasElement | null, g: Game, homePos: Point, background: Background | null, overview: boolean) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const size = canvas.clientWidth;
  if (canvas.width !== Math.round(size * dpr)) {
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const halfM = overview ? VIEW_HALF_M : size < 480 ? FOLLOW_HALF_SMALL_M : FOLLOW_HALF_M;
  const cam = cameraAt(g.pos, halfM);
  const s = size / (2 * halfM);
  const toPx = (p: Point) => ({ x: size / 2 + (p.x - cam.x) * s, y: size / 2 - (p.y - cam.y) * s });

  ctx.clearRect(0, 0, size, size);

  const outline = dark ? "#0f172a" : "#ffffff";

  // map background. The follow camera uses an image twice as wide as the view and
  // renders a new one only when the view would leave it.
  if (background && size > 0) {
    const key = `${size}|${dpr}|${dark}|${halfM}`;
    const f = overview ? 1 : 2;
    const room = halfM * (f - 1);
    if (mainCache?.key !== key || Math.abs(mainCache.center.x - cam.x) > room || Math.abs(mainCache.center.y - cam.y) > room) {
      mainCache = { key, center: cam, image: renderBackground(background, size * f, dpr, dark, cam, halfM * f) };
    }
    const c = toPx(mainCache.center);
    ctx.drawImage(mainCache.image, c.x - (size * f) / 2, c.y - (size * f) / 2, size * f, size * f);
  }

  // 1 km and 3 km rings
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = dark ? "#94a3b8" : "#64748b";
  for (const r of [1000, 2000, 3000]) {
    ctx.beginPath();
    const o = toPx(KENTECH);
    ctx.arc(o.x, o.y, r * s, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // all stops (real data)
  ctx.fillStyle = dark ? "#cbd5e1" : "#475569";
  for (const p of STOP_POINTS) {
    const q = toPx(p);
    ctx.beginPath();
    ctx.arc(q.x, q.y, overview ? 2 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // bus line along the road
  ctx.strokeStyle = "#2563eb";
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = overview ? 3 : 4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  BUS_PATH.forEach((p, i) => {
    const q = toPx(p);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.font = "11px sans-serif";
  LINE.forEach((l) => {
    if (!l.board) return;
    const q = toPx(l.pos);
    ctx.fillStyle = "#2563eb";
    ctx.beginPath();
    ctx.arc(q.x, q.y, 5, 0, Math.PI * 2);
    ctx.fill();
    label(ctx, l.name, q.x + 7, q.y - 6, dark ? "#bfdbfe" : "#1e3a8a", outline);
  });

  // homes
  HOMES.forEach((h, i) => {
    const q = toPx(h.pos);
    const me = h.pos === homePos;
    ctx.fillStyle = me ? "#ea580c" : "#fdba74";
    ctx.fillRect(q.x - 6, q.y - 6, 12, 12);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px sans-serif";
    ctx.fillText(String(i + 1), q.x - 3, q.y + 4);
  });

  // KENTECH
  const k = toPx(KENTECH);
  ctx.fillStyle = "#dc2626";
  star(ctx, k.x, k.y, 10);
  ctx.font = "bold 12px sans-serif";
  label(ctx, "KENTECH", k.x + 12, k.y + 4, dark ? "#fca5a5" : "#dc2626", outline);

  // trail
  if (g.trail.length > 1) {
    ctx.strokeStyle = "#16a34a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    g.trail.forEach((p, i) => {
      const q = toPx(p);
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    });
    ctx.stroke();
  }

  // buses
  for (const b of busesOnRoad(g.t)) {
    const q = toPx(b.pos);
    const w = overview ? 18 : 30;
    const h = overview ? 12 : 15;
    ctx.fillStyle = b.k === g.busK ? "#16a34a" : routeColor(b.ref);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(q.x - w / 2, q.y - h / 2, w, h, 3);
    ctx.fill();
    ctx.stroke();
    if (!overview) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(b.ref, q.x, q.y + 3.5);
      ctx.textAlign = "start";
    }
  }

  // player
  if (g.phase !== "riding") {
    const q = toPx(g.pos);
    ctx.fillStyle = "#16a34a";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(q.x, q.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  if (!overview) drawMinimap(ctx, g, background, size, dpr, dark, cam, halfM);

  // scale bar
  ctx.fillStyle = dark ? "#e2e8f0" : "#0f172a";
  const barM = overview ? 500 : 200;
  ctx.fillRect(12, size - 16, barM * s, 3);
  ctx.font = "11px sans-serif";
  label(ctx, `${barM} m`, 12, size - 22, dark ? "#e2e8f0" : "#0f172a", outline);
  label(ctx, "N ↑", 12, 20, dark ? "#e2e8f0" : "#0f172a", outline);
}

/** Whole map in the corner: bus line, buses, KENTECH, the player and the visible area. */
function drawMinimap(ctx: CanvasRenderingContext2D, g: Game, background: Background | null, size: number, dpr: number, dark: boolean, cam: Point, halfM: number) {
  const m = Math.round(Math.min(160, size * 0.3));
  const left = size - m - 10;
  const top = 10; // top right: the homes are west of KENTECH, so this corner rarely hides the goal
  const s = m / (2 * VIEW_HALF_M);
  const toPx = (p: Point) => ({ x: left + m / 2 + p.x * s, y: top + m / 2 - p.y * s });
  const dot = (p: Point, r: number, color: string) => {
    const q = toPx(p);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  ctx.fillStyle = dark ? "#1e293b" : "#f1f5f9";
  ctx.fillRect(left, top, m, m);
  if (background) {
    const key = `${m}|${dpr}|${dark}`;
    if (miniCache?.key !== key) miniCache = { key, center: KENTECH, image: renderBackground(background, m, dpr, dark, KENTECH, VIEW_HALF_M) };
    ctx.drawImage(miniCache.image, left, top, m, m);
  }

  ctx.strokeStyle = "#2563eb";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const p of BUS_PATH) {
    const q = toPx(p);
    ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();
  for (const b of busesOnRoad(g.t)) dot(b.pos, 2.5, b.k === g.busK ? "#16a34a" : routeColor(b.ref));
  const k = toPx(KENTECH);
  ctx.fillStyle = "#dc2626";
  star(ctx, k.x, k.y, 6);
  dot(g.pos, 4.5, "#ffffff");
  dot(g.pos, 3, "#16a34a");

  const a = toPx({ x: cam.x - halfM, y: cam.y + halfM });
  ctx.strokeStyle = dark ? "#f8fafc" : "#0f172a";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(a.x, a.y, 2 * halfM * s, 2 * halfM * s);
  ctx.strokeStyle = dark ? "#94a3b8" : "#ffffff";
  ctx.lineWidth = 2;
  ctx.strokeRect(left, top, m, m);
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r / 2.2;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}
