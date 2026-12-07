# Walk or Bus? 2D commute game (Next.js)

A 2D prototype of the commute simulator. The user picks a start point and a departure time, sees the expected arrival times by walking, by bus and after missing a bus, and then plays the commute on a map.

## Run locally

```
cd web
npm install
npm run dev
```

Open http://localhost:3000

Controls: arrow keys or WASD to walk, Space to pause. On a phone, use the on-screen pad.

## Where the numbers come from

- `public/data/game_data.json` is built from the CSV files in `../data/` by `../scripts/build_game_data.py`.
  - Bus stops: data.go.kr 15067528, Gwangju BIS and Naju BIS records within 3 km of the KENTECH stop. Records from the two systems that are closer than 30 m are merged into one stop.
- `public/data/background.json` is the map background, built by `../scripts/build_background.py` from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0). `lib/background.ts` draws it. Its roads and paths also decide where the player may walk (`lib/walk.ts`).
- `public/data/routes.json` is built by `../scripts/build_routes.py`. It holds the road path and stops of buses 1001 and 1002 inside the map, and the walking distance along roads from each start point to each bus stop and to KENTECH.
  - Route 좌석02 was split into 1001 and 1002 on 2026-10-31. Inside the innovation city both use the same road as 좌석02 (한빛1교, 부영3단지, 한국에너지공과대학교입구), so the path is OpenStreetMap relation 19780269 (좌석02 toward KENTECH).
  - Headways: 1001 every 26 min and 1002 every 25 min, from the ranges on Wikipedia (20-35 and 20-30 min) and the 26 min average reported by Asia Economy on 2026-11-26. The first bus times are assumptions.
- `lib/sim.ts` has all calculation logic (walking time, bus schedule, plan for walk, bus and missed bus). It has no drawing code, so a 3D view can reuse it later.
- `components/CommuteGame.tsx` draws the map on a canvas and runs the game loop.

## Prototype limits (to replace in Task 2 and 3)

- The five start points are real stops named after housing complexes, not the five homes the team will choose.
- The bus path of 1001 and 1002 is the OpenStreetMap path of 좌석02. Check it against TAGO route data.
- Headways and first bus times are not measured. They will be replaced by TAGO logs.
- Bus speed (20 km/h) and dwell time (30 s) are assumptions. They will be replaced by ride times from TAGO logs.
- Walking uses OpenStreetMap roads and paths at 4.8 km/h. Shortcuts missing from the map are not walkable.

## Rebuild the data file

```
pip install pandas
python scripts/build_game_data.py
python scripts/build_background.py
python scripts/build_routes.py
```

## Deploy on Vercel

Import the GitHub repository in Vercel and set **Root Directory** to `web`. No environment variables are needed.
