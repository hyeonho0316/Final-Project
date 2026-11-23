# Walk or Bus? Commute Simulator from Bitgaram-dong to KENTECH

Data Literacy Foundations, Final Project, Task 1 (Data Exploration and Service Proposal)

Team: Kim Hyeonho (20260832), (add other members and student IDs)

## What is in this repository

| File | Purpose |
|---|---|
| `data_exploration.ipynb` | Loads the datasets and reproduces every number, table and figure in the Task 1 report |
| `data/` | Put the two CSV files here (see below) |
| `figures/` | The notebook saves `stops_near_kentech.png` here |
| `Task1_Report.tex`, `Task1_Report.pdf` | Task 1 report (Overleaf source and PDF) |

## Datasets

1. National bus stop location information (Ministry of Land, Infrastructure and Transport)
   - URL: https://www.data.go.kr/data/15067528/fileData.do
   - One row is one bus stop. Fields include stop number, stop name, latitude, longitude, collection date and local government.
   - License: free, no restriction on use (data.go.kr policy). Please keep the source.
2. Gwangju city bus route information (KEPCO KDN)
   - URL: https://www.data.go.kr/data/15038335/fileData.do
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

## Planned data (Task 2)

Real bus arrival times will be collected from the TAGO bus arrival information API on data.go.kr. The API key must not be uploaded. Keep it in a local `.env` file.
