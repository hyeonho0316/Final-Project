# Walk or Bus? Commute Simulator from Bitgaram-dong to KENTECH

Data Literacy Foundations, Final Project, Task 1 (Data Exploration and Service Proposal)

Team 1: Kim Hyeonho (20260832), Jang Junho (20260074), Roh Hyunjae (20260006), Geonu Kim (20260055)

Repository: https://github.com/hyeonho0316/Final-Project

## What is in this repository

| File | Purpose |
|---|---|
| `data_exploration.ipynb` | Loads the datasets and reproduces every number, table and figure in the Task 1 report |
| `data/` | Put the two CSV files here (see below) |
| `figures/` | The notebook saves `stops_near_kentech.png` here |
| `Task1_Report.tex`, `Task1_Report.pdf` | Task 1 report (Overleaf source and PDF) |
| `tago/` | Task 2 script that logs real bus arrivals from the TAGO API |
| `.github/workflows/` | Runs the TAGO logger every weekday morning on GitHub Actions |
| `web/` | 2D commute game (Next.js, TypeScript, Tailwind CSS) |
| `scripts/` | Build the data files that the game reads |
| `PRD.md` | Draft product requirements document |
| `data_sources.csv` | Every data source used by the game, with URL, date and terms of use |

## Datasets

1. National bus stop location information (Ministry of Land, Infrastructure and Transport)
   - URL: https://www.data.go.kr/data/15067528/fileData.do
   - One row is one bus stop. Fields include stop number, stop name, latitude, longitude, collection date and local government.
   - License: free, no restriction on use (data.go.kr policy). Please keep the source.
2. Gwangju city bus route information (KEPCO KDN)
   - URL: https://www.data.go.kr/data/15038335/fileData.do
   - Note: this file was made before the Gwangju bus network change of 31 October 2026. Route Jwaseok 02 in the file was replaced by direct routes 1001 and 1002, so its 8 minute interval does not describe the current service.
   - One row is one route. Fields include route number, start and end stop, first and last bus, and interval.
   - License: free, no restriction on use (data.go.kr policy).

## How to run

1. Install Python 3.10 or newer and the packages below.
   ```
   pip install pandas numpy matplotlib jupyter
   ```
2. Download the two CSV files from the URLs above (the "다운로드" button on each page).
3. Rename and place them like this.
   ```
   data/bus_stops.csv
   data/gwangju_routes.csv
   ```
4. Open the notebook and run all cells.
   ```
   jupyter notebook data_exploration.ipynb
   ```
5. The last cell prints the values used in the report. The figure is saved to `figures/stops_near_kentech.png`.

Main results (file collected 2026-11-09): 227,102 stop records, 6,723 in Gwangju BIS and Naju BIS, 296 within 3 km of the KENTECH stop.

The notebook reads both UTF-8 and CP949 (Korean Windows) encodings, and it finds columns by keyword, so small header changes on the portal should not break it.

## Task 2 data collection: TAGO bus arrivals

`tago/collect_arrivals.py` asks the TAGO bus arrival API (https://www.data.go.kr/data/15098530/openapi.do) which buses are coming to the KENTECH stops, and saves the answers.

- Stops: `tago/stops.csv`, all eight records of the KENTECH stop and the KENTECH entrance stop. The same physical stop is listed in both Naju BIS and Gwangju BIS, and each system reports only its own routes (Naju BIS gives 700 and Shuttle 1, Gwangju BIS gives 1001 and 1002), so both systems are logged.
- Time: weekdays 07:00 to 10:00 KST, every 150 seconds (about 580 API calls a day, capped at 800)
- Gwangju BIS sometimes answers with error 99 (no free session). The script waits 3 seconds and tries once more, and every failed call is kept in the polls file.
- Output: `data/tago/arrivals_YYYY-MM-DD.csv` (one row per predicted bus) and `data/tago/polls_YYYY-MM-DD.csv` (one row per API call, including errors)
- Automatic run: `.github/workflows/collect_tago.yml` runs on GitHub Actions at 06:45 KST from Monday to Friday and commits the files.

The API key is never uploaded. On your own computer it lives in `.env` (copy `.env.example`). On GitHub it is the repository secret `TAGO_KEY`.

| Key | Value |
|---|---|
| `TAGO_KEY` | (보안 때문에 업로드하지 않음 / not uploaded for security reasons) |

Run it on your own computer from the repository folder. It uses only the Python standard library.
```
python tago/collect_arrivals.py --check        # test the key and the stop IDs once
python tago/collect_arrivals.py --minutes 5    # collect for 5 minutes now
python tago/process_arrivals.py                # turn the logs into bus pass times and headways
```

`tago/process_arrivals.py` links the predictions of one route at one stop into buses (the API gives no vehicle number) and writes `data/tago/bus_passes.csv` (one row per bus that passed a stop) and `data/tago/headways.csv` (time between buses per route and stop).

### Dummy data (not real)

`data/tago/sample/` holds **made-up** files in the same format, so the code can be tried without a key. Every file name starts with `SAMPLE_`. They are made by `tago/make_sample_data.py` from the game's assumed timetable plus random noise. They are not observations and must not be reported as TAGO results.
```
python tago/make_sample_data.py
python tago/process_arrivals.py --input "data/tago/sample/SAMPLE_arrivals_*.csv" --out-dir data/tago/sample --prefix SAMPLE_
```

## 2D game prototype

A playable 2D prototype of the service is in `web/`. See `web/README.md` for how to run it, where the data comes from and how to deploy it on Vercel (set Root Directory to `web`).

The game runs routes 1001 and 1002 on an assumed timetable (1001 about every 26 min, 1002 about every 25 min, from news and Wikipedia figures). It will be replaced with headways measured from the TAGO logs once real data is collected.
