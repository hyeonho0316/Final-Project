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
  - Interval and first bus: data.go.kr 15038335, route 좌석02.
- `public/data/background.json` is the map background, built by `../scripts/build_background.py` from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0). `lib/background.ts` draws it. It is decoration and is not used in any calculation.
- `lib/sim.ts` has all calculation logic (walking time, bus schedule, plan for walk, bus and missed bus). It has no drawing code, so a 3D view can reuse it later.
- `components/CommuteGame.tsx` draws the map on a canvas and runs the game loop.

## Prototype limits (to replace in Task 2 and 3)

- The five start points are real stops named after housing complexes, not the five homes the team will choose.
- The bus line uses real stop coordinates, but the order of stops is a demo path. It is not the official path of 좌석02.
- Bus speed (20 km/h) and dwell time (30 s) are assumptions. They will be replaced by ride times from TAGO logs.
- Walking uses straight line distance at 4.8 km/h.

## Rebuild the data file

```
pip install pandas
python scripts/build_game_data.py
python scripts/build_background.py
```

## Deploy on Vercel

Import the GitHub repository in Vercel and set **Root Directory** to `web`. No environment variables are needed.
