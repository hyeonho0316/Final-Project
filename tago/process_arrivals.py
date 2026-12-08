"""Turn the TAGO arrival logs into bus pass times and headways.

The arrival API only says "route X is expected in N seconds" each time we ask.
It gives no vehicle number, so this script links the predictions of one route
at one stop into buses: a prediction belongs to a bus we are already following
if its expected arrival time is close to that bus's last expected time
(MATCH_MIN minutes, plus 35% of the minutes still to go, because
predictions for far-away buses are rough). The pass time of a bus is the expected arrival given by its
latest prediction, which is the one closest to the real arrival.

Usage (run from the repository folder)
    python tago/process_arrivals.py
    python tago/process_arrivals.py --input "data/tago/sample/arrivals_*.csv" --out-dir data/tago/sample --prefix SAMPLE_

Output
    bus_passes.csv  one row per bus that passed a stop
    headways.csv    time between buses for each route and stop (mean, sd, min, max)
"""

import argparse
import csv
import glob
import statistics
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MATCH_MIN = 3     # predictions this close in expected time are the same bus
CLOSE_MIN = 3     # a bus is done once we are this far past its expected time
ROUTES = None     # None keeps every route; for example {"1001", "1002"}

PASS_FIELDS = [
    "date", "city_code", "node_id", "node_name", "route_no", "pass_time",
    "first_seen", "last_seen", "last_arr_time_sec", "n_predictions",
]
HEADWAY_FIELDS = [
    "date", "city_code", "node_id", "node_name", "route_no", "n_buses",
    "headway_mean_min", "headway_sd_min", "headway_min_min", "headway_max_min",
]


def read_rows(pattern):
    rows = []
    for path in sorted(glob.glob(str(ROOT / pattern)) or glob.glob(pattern)):
        with open(path, encoding="utf-8") as f:
            rows.extend(csv.DictReader(f))
    return rows


def expected_time(row):
    stamp = datetime.fromisoformat(row["collected_at"])
    return stamp + timedelta(seconds=int(float(row["arr_time_sec"] or 0)))


def link_buses(rows):
    """rows: predictions of one route at one stop, any order. Returns a list of buses."""
    rows = sorted(rows, key=lambda r: (r["collected_at"], int(float(r["arr_time_sec"] or 0))))
    open_buses, done = [], []
    for row in rows:
        now = datetime.fromisoformat(row["collected_at"])
        expect = expected_time(row)

        # buses whose expected time is well past have arrived
        still_open = []
        for bus in open_buses:
            (done if now > bus["expect"] + timedelta(minutes=CLOSE_MIN) else still_open).append(bus)
        open_buses = still_open

        # far-away predictions are rough, so allow a wider match for them
        left_min = (expect - now).total_seconds() / 60
        allowed = MATCH_MIN + 0.35 * max(0, left_min)
        match = None
        for bus in open_buses:
            gap = abs((expect - bus["expect"]).total_seconds()) / 60
            # one bus gives at most one prediction per poll
            if gap <= allowed and bus["last_seen"] != now and (match is None or gap < match[0]):
                match = (gap, bus)
        if match:
            bus = match[1]
            bus.update(expect=expect, last_seen=now, last_arr=int(float(row["arr_time_sec"] or 0)))
            bus["n"] += 1
        else:
            open_buses.append({"expect": expect, "first_seen": now, "last_seen": now,
                               "last_arr": int(float(row["arr_time_sec"] or 0)), "n": 1})
    return sorted(done + open_buses, key=lambda b: b["expect"])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default="data/tago/arrivals_*.csv")
    parser.add_argument("--out-dir", default="data/tago")
    parser.add_argument("--prefix", default="", help="added to the output file names, e.g. SAMPLE_")
    parser.add_argument("--min-predictions", type=int, default=2,
                        help="drop buses seen fewer times than this (often noise)")
    args = parser.parse_args()

    rows = read_rows(args.input)
    if not rows:
        raise SystemExit(f"No arrival files match {args.input}")

    groups = {}
    for row in rows:
        if ROUTES and row["route_no"] not in ROUTES:
            continue
        key = (row["collected_at"][:10], row["city_code"], row["node_id"], row["route_no"])
        groups.setdefault(key, {"name": row["node_name"], "rows": []})["rows"].append(row)

    passes, headways = [], []
    for (day, city, node, route), group in sorted(groups.items()):
        buses = [b for b in link_buses(group["rows"]) if b["n"] >= args.min_predictions]
        for bus in buses:
            passes.append({
                "date": day, "city_code": city, "node_id": node, "node_name": group["name"],
                "route_no": route, "pass_time": bus["expect"].strftime("%H:%M:%S"),
                "first_seen": bus["first_seen"].strftime("%H:%M:%S"),
                "last_seen": bus["last_seen"].strftime("%H:%M:%S"),
                "last_arr_time_sec": bus["last_arr"], "n_predictions": bus["n"],
            })
        gaps = [(b["expect"] - a["expect"]).total_seconds() / 60 for a, b in zip(buses, buses[1:])]
        headways.append({
            "date": day, "city_code": city, "node_id": node, "node_name": group["name"],
            "route_no": route, "n_buses": len(buses),
            "headway_mean_min": round(statistics.mean(gaps), 1) if gaps else "",
            "headway_sd_min": round(statistics.stdev(gaps), 1) if len(gaps) > 1 else "",
            "headway_min_min": round(min(gaps), 1) if gaps else "",
            "headway_max_min": round(max(gaps), 1) if gaps else "",
        })

    out = ROOT / args.out_dir
    out.mkdir(parents=True, exist_ok=True)
    for name, fields, data in (("bus_passes.csv", PASS_FIELDS, passes),
                               ("headways.csv", HEADWAY_FIELDS, headways)):
        with open(out / (args.prefix + name), "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fields)
            writer.writeheader()
            writer.writerows(data)
    print(f"{len(rows)} predictions -> {len(passes)} bus passes, {len(headways)} route/stop groups")
    for h in headways:
        print(f"  {h['date']} {h['node_id']} {h['route_no']:>6}: {h['n_buses']} buses, "
              f"mean headway {h['headway_mean_min']} min")


if __name__ == "__main__":
    main()
