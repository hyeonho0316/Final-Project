"""Make DUMMY TAGO files so the processing code can be tried without an API key.

Everything this script writes is made up. The bus times come from the game's
assumed timetable (1001 about every 26 min, 1002 about every 25 min) plus random
noise. Do not use these files as real observations.

Usage (run from the repository folder)
    python tago/make_sample_data.py
    python tago/process_arrivals.py --input "data/tago/sample/SAMPLE_arrivals_*.csv" --out-dir data/tago/sample --prefix SAMPLE_
"""

import csv
import math
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from collect_arrivals import ARRIVAL_FIELDS, POLL_FIELDS  # same columns as the real logger

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "data" / "tago" / "sample"
DAY = "2026-12-09"
START, END, INTERVAL = "07:00", "10:00", 150
SHOW_MIN = 30          # the API lists buses expected within about this many minutes
SEED = 20261209

# made-up route ids; the real ones come from the API
ROUTES = {
    "1001": {"route_id": "SAMPLE-1001", "type": "좌석버스", "headway": 26, "first": "06:00"},
    "1002": {"route_id": "SAMPLE-1002", "type": "좌석버스", "headway": 25, "first": "06:13"},
    "700": {"route_id": "SAMPLE-700", "type": "일반버스", "headway": 40, "first": "06:20"},
}
# stop -> (city code, name, routes, minutes after the route's departure)
STOPS = {
    "KJB4485": ("24", "한국에너지공과대학교입구", ["1001", "1002"], 31),
    "KJB4486": ("24", "한국에너지공과대학교입구", ["1001", "1002"], 44),
    "KJB4487": ("24", "한국에너지공과대학교", ["1001", "1002"], 33),
    "KJB4488": ("24", "한국에너지공과대학교", ["1001", "1002"], 42),
    "NJB1907": ("36040", "한국에너지공과대학입구", ["700"], 18),
    "NJB1908": ("36040", "한국에너지공과대학입구", ["700"], 52),
    "NJB5100": ("36040", "한국에너지공과대학", ["700"], 20),
    "NJB5138": ("36040", "한국에너지공과대학", ["700"], 50),
}


def at(hhmm):
    hour, minute = map(int, hhmm.split(":"))
    return datetime.fromisoformat(DAY).replace(hour=hour, minute=minute, tzinfo=KST)


def true_passes(rng):
    """Made-up real pass times for every route and stop."""
    passes = {}
    for route, info in ROUTES.items():
        departures, t = [], at(info["first"])
        while t < at("11:00"):
            departures.append(t)
            t += timedelta(minutes=info["headway"] + rng.uniform(-4, 4))
        for node, (_, _, routes, offset) in STOPS.items():
            if route in routes:
                # traffic delay grows a little in the 08:00 rush
                passes[(node, route)] = [
                    d + timedelta(minutes=offset + max(0, rng.gauss(2, 2))
                                  + (3 if at("07:40") <= d <= at("08:40") else 0))
                    for d in departures
                ]
    return passes


def main():
    rng = random.Random(SEED)
    passes = true_passes(rng)
    arrivals, polls = [], []
    t = at(START)
    while t < at(END):
        stamp = t.isoformat(timespec="seconds")
        for node, (city, name, routes, _) in STOPS.items():
            poll = {"collected_at": stamp, "city_code": city, "node_id": node}
            if city == "24" and rng.random() < 0.03:
                polls.append({**poll, "status": "error", "n_items": 0,
                              "message": "99 LIMITED NUMBER OF SERVICE REQUESTS EXCEEDS ERROR (SAMPLE)"})
                continue
            items = 0
            for route in routes:
                # the API gives the next bus of each route
                coming = [p for p in passes[(node, route)] if 0 < (p - t).total_seconds() <= SHOW_MIN * 60]
                if not coming:
                    continue
                left = (coming[0] - t).total_seconds()
                guess = max(5, round(left + rng.gauss(0, 15 + 0.08 * left)))
                arrivals.append({
                    "collected_at": stamp, "city_code": city, "node_id": node, "node_name": name,
                    "route_id": ROUTES[route]["route_id"], "route_no": route,
                    "route_type": ROUTES[route]["type"],
                    "vehicle_type": "저상버스" if rng.random() < 0.4 else "일반차량",
                    "stops_away": max(1, math.ceil(guess / 75)), "arr_time_sec": guess,
                    "expected_arrival": (t + timedelta(seconds=guess)).strftime("%H:%M:%S"),
                })
                items += 1
            polls.append({**poll, "status": "ok", "n_items": items, "message": ""})
        t += timedelta(seconds=INTERVAL)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name, fields, rows in ((f"SAMPLE_arrivals_{DAY}.csv", ARRIVAL_FIELDS, arrivals),
                               (f"SAMPLE_polls_{DAY}.csv", POLL_FIELDS, polls)):
        with open(OUT_DIR / name, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fields)
            writer.writeheader()
            writer.writerows(rows)
    print(f"Wrote {len(arrivals)} dummy predictions and {len(polls)} dummy polls to {OUT_DIR}")


if __name__ == "__main__":
    main()
