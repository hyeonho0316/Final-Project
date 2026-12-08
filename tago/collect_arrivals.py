"""Log TAGO bus arrival predictions at the KENTECH stops.

Usage (run from the repository folder)
    python tago/collect_arrivals.py --check           test the key and the stop IDs once
    python tago/collect_arrivals.py --minutes 5       collect for 5 minutes from now
    python tago/collect_arrivals.py --start 07:00 --end 10:00

The API key is read from the TAGO_KEY environment variable or from a .env file
in the repository folder (TAGO_KEY=...). Never commit the key.
"""

import argparse
import csv
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import unquote, urlencode
from urllib.request import Request, urlopen

KST = timezone(timedelta(hours=9))
BASE_URL = "https://apis.data.go.kr/1613000/ArvlInfoInqireService"
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT_DIR = ROOT / "data" / "tago"
STOPS_FILE = HERE / "stops.csv"
CALLS = {"count": 0}

ARRIVAL_FIELDS = [
    "collected_at", "city_code", "node_id", "node_name", "route_id", "route_no",
    "route_type", "vehicle_type", "stops_away", "arr_time_sec", "expected_arrival",
]
POLL_FIELDS = ["collected_at", "city_code", "node_id", "status", "n_items", "message"]

# all eight KENTECH stop records from the national bus stop file, used by --check
CHECK_STOPS = [
    ("36040", "NJB5100", "Hanguk Energy Gonggwa Daehak"),
    ("36040", "NJB5138", "Hanguk Energy Gonggwa Daehak"),
    ("36040", "NJB1907", "Hanguk Energy Gonggwa Daehak Ipgu"),
    ("36040", "NJB1908", "Hanguk Energy Gonggwa Daehak Ipgu"),
    ("24", "KJB4487", "Hanguk Energy Gonggwa Daehakgyo"),
    ("24", "KJB4488", "Hanguk Energy Gonggwa Daehakgyo"),
    ("24", "KJB4485", "Hanguk Energy Gonggwa Daehak Ipgu"),
    ("24", "KJB4486", "Hanguk Energy Gonggwa Daehak Ipgu"),
]


def load_key():
    key = os.environ.get("TAGO_KEY", "").strip()
    env_file = ROOT / ".env"
    if key == "" and env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("TAGO_KEY="):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    # .env.example holds only a note in brackets, never a real key
    if key == "" or key.startswith("("):
        sys.exit("No API key found. Add a line TAGO_KEY=... to the .env file "
                 "(the key is not in the repository for security reasons).")
    # the portal also shows an already encoded key; decode it so it is not encoded twice
    return unquote(key)


def call_api(operation, key, params):
    CALLS["count"] += 1
    query = urlencode({"serviceKey": key, "_type": "json", **params})
    request = Request(f"{BASE_URL}/{operation}?{query}", headers={"User-Agent": "Mozilla/5.0"})
    with urlopen(request, timeout=20) as response:
        text = response.read().decode("utf-8", errors="replace")

    # key or quota errors come back as XML, not JSON
    if not text.lstrip().startswith("{"):
        raise RuntimeError(" ".join(text.split())[:300])

    data = json.loads(text)["response"]
    code = str(data["header"].get("resultCode", ""))
    if code not in ("00", "0"):
        raise RuntimeError(f"{code} {data['header'].get('resultMsg', '')}")

    items = data.get("body", {}).get("items")
    if not items:
        return []
    item = items.get("item", [])
    if isinstance(item, dict):
        return [item]
    return item


def get_arrivals(key, city_code, node_id, retries=1):
    params = {"cityCode": city_code, "nodeId": node_id, "numOfRows": 100, "pageNo": 1}
    try:
        return call_api("getSttnAcctoArvlPrearngeInfoList", key, params)
    except RuntimeError as error:
        # code 99 means the city server is busy (no free session), so wait and try once more
        if retries > 0 and str(error).startswith("99"):
            time.sleep(3)
            return get_arrivals(key, city_code, node_id, retries - 1)
        raise


def load_stops():
    with open(STOPS_FILE, encoding="utf-8") as f:
        return [(row["city_code"], row["node_id"], row["name"]) for row in csv.DictReader(f)]


def append_rows(path, fields, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    new_file = not path.exists()
    with open(path, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        if new_file:
            writer.writeheader()
        writer.writerows(rows)


def check(key):
    print("City codes that contain Gwangju or Naju")
    try:
        for city in call_api("getCtyCodeList", key, {}):
            name = str(city.get("cityname", ""))
            if "광주" in name or "나주" in name:
                print("  ", city.get("citycode"), name)
    except Exception as error:
        print("   city code list failed:", error)

    print("\nArrivals at the KENTECH stops right now")
    for city_code, node_id, name in CHECK_STOPS:
        try:
            items = get_arrivals(key, city_code, node_id)
        except Exception as error:
            print(f"  {node_id} ({city_code}) ERROR {error}")
            continue
        buses = [f"{it.get('routeno')}: {int(it.get('arrtime', 0)) // 60} min, "
                 f"{it.get('arrprevstationcnt')} stops" for it in items]
        print(f"  {node_id} ({city_code}) {name}: {len(items)} buses  " + " | ".join(buses))


def collect(key, stops, start, end, interval, max_calls):
    now = datetime.now(KST)
    if now < start:
        print(f"Waiting until {start:%H:%M} KST")
        time.sleep((start - now).total_seconds())

    print(f"Collecting {len(stops)} stops every {interval} s until {end:%H:%M} KST")
    while datetime.now(KST) < end and CALLS["count"] + 2 * len(stops) <= max_calls:
        round_start = time.time()
        stamp = datetime.now(KST)
        day = stamp.strftime("%Y-%m-%d")
        arrivals, polls = [], []

        for city_code, node_id, name in stops:
            poll = {"collected_at": stamp.isoformat(timespec="seconds"),
                    "city_code": city_code, "node_id": node_id}
            try:
                items = get_arrivals(key, city_code, node_id)
            except Exception as error:
                polls.append({**poll, "status": "error", "n_items": 0, "message": str(error)[:200]})
                continue
            polls.append({**poll, "status": "ok", "n_items": len(items), "message": ""})
            for it in items:
                seconds = int(it.get("arrtime", 0))
                arrivals.append({
                    "collected_at": stamp.isoformat(timespec="seconds"),
                    "city_code": city_code,
                    "node_id": node_id,
                    "node_name": it.get("nodenm", name),
                    "route_id": it.get("routeid", ""),
                    "route_no": it.get("routeno", ""),
                    "route_type": it.get("routetp", ""),
                    "vehicle_type": it.get("vehicletp", ""),
                    "stops_away": it.get("arrprevstationcnt", ""),
                    "arr_time_sec": seconds,
                    "expected_arrival": (stamp + timedelta(seconds=seconds)).strftime("%H:%M:%S"),
                })

        append_rows(OUT_DIR / f"arrivals_{day}.csv", ARRIVAL_FIELDS, arrivals)
        append_rows(OUT_DIR / f"polls_{day}.csv", POLL_FIELDS, polls)
        errors = sum(1 for p in polls if p["status"] == "error")
        print(f"{stamp:%H:%M:%S} rows {len(arrivals)} errors {errors} calls {CALLS['count']}", flush=True)

        time.sleep(max(0, interval - (time.time() - round_start)))
    print("Done. API calls used:", CALLS["count"])


def at_today(hhmm):
    hour, minute = hhmm.split(":")
    return datetime.now(KST).replace(hour=int(hour), minute=int(minute), second=0, microsecond=0)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--minutes", type=float)
    parser.add_argument("--start", default="07:00")
    parser.add_argument("--end", default="10:00")
    parser.add_argument("--interval", type=int, default=150)
    parser.add_argument("--max-calls", type=int, default=800)
    args = parser.parse_args()

    key = load_key()
    if args.check:
        check(key)
        return

    if args.minutes:
        start = datetime.now(KST)
        end = start + timedelta(minutes=args.minutes)
    else:
        start, end = at_today(args.start), at_today(args.end)
    collect(key, load_stops(), start, end, args.interval, args.max_calls)


if __name__ == "__main__":
    main()
