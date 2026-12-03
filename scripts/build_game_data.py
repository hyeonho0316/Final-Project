"""Build the small data file used by the 2D commute game.

Reads the two CSV files in data/ and writes web/public/data/game_data.json.
Run from the repository root:  python scripts/build_game_data.py
"""
import json
import math
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
STOPS_FILE = ROOT / "data" / "bus_stops.csv"
ROUTES_FILE = ROOT / "data" / "gwangju_routes.csv"
OUT_FILE = ROOT / "web" / "public" / "data" / "game_data.json"

RADIUS_KM = 3.0      # stops shown in the game
MERGE_M = 30.0       # records from different BIS closer than this are one stop


def read_korean_csv(path):
    for enc in ["utf-8-sig", "cp949"]:
        try:
            return pd.read_csv(path, encoding=enc, dtype=str)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"Could not read {path}")


def dist_m(lat1, lon1, lat2, lon2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def interval_to_min(text):
    h, m = text.split(":")
    return int(h) * 60 + int(m)


stops = read_korean_csv(STOPS_FILE)
stops = stops[stops["관리도시명"].isin(["광주BIS", "나주BIS"])].copy()
stops["lat"] = stops["위도"].astype(float)
stops["lon"] = stops["경도"].astype(float)

# KENTECH stop: mean position of the four main records (both sides, both BIS)
main = stops[stops["정류장명"].isin(["한국에너지공과대학교", "한국에너지공과대학"])]
k_lat, k_lon = main["lat"].mean(), main["lon"].mean()

stops["dist_m"] = [dist_m(k_lat, k_lon, a, b) for a, b in zip(stops["lat"], stops["lon"])]
near = stops[stops["dist_m"] <= RADIUS_KM * 1000].sort_values("dist_m").reset_index(drop=True)

# Merge one physical stop recorded by both BIS
used = set()
merged = []
for i, row in near.iterrows():
    if i in used:
        continue
    group = [i]
    for j in range(i + 1, len(near)):
        if j in used:
            continue
        other = near.loc[j]
        if other["관리도시명"] != row["관리도시명"] and \
                dist_m(row["lat"], row["lon"], other["lat"], other["lon"]) < MERGE_M:
            group.append(j)
            used.add(j)
            break
    used.add(i)
    g = near.loc[group]
    merged.append({
        "ids": g["정류장번호"].tolist(),
        "names": sorted(set(g["정류장명"].tolist())),
        "lat": round(g["lat"].mean(), 6),
        "lon": round(g["lon"].mean(), 6),
        "distKm": round(g["dist_m"].min() / 1000, 3),
    })

routes = read_korean_csv(ROUTES_FILE)
jw = routes[routes["노선이름"] == "좌석02"].iloc[0]

data = {
    "source": {
        "stops": "data.go.kr 15067528, National bus stop location information, file collected 2026-11-09",
        "routes": "data.go.kr 15038335, Gwangju city bus route information",
    },
    "kentech": {"lat": round(k_lat, 6), "lon": round(k_lon, 6)},
    "radiusKm": RADIUS_KM,
    "recordsWithinRadius": int(len(near)),
    "stops": merged,
    "route": {
        "name": "좌석02",
        "first": jw["첫차시간"],
        "last": jw["막차시간"],
        "intervalMin": interval_to_min(jw["배차간격"]),
        "note": "Interval from the route file. It may be outdated and must be checked with TAGO logs in Task 2.",
    },
}

OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
OUT_FILE.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"KENTECH stop: {k_lat:.6f}, {k_lon:.6f}")
print(f"records within {RADIUS_KM} km: {len(near)}, after merge: {len(merged)}")
print(f"route 좌석02 interval: {data['route']['intervalMin']} min")
print(f"wrote {OUT_FILE.relative_to(ROOT)}")
