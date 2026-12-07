"""Build the bus route and walking network data of the 2D commute game.

Writes web/public/data/routes.json with
  - the road path of buses 1001 and 1002 inside the map, and their stops
  - the walking network distance from each start point to each bus stop and to KENTECH

Inputs
  - web/public/data/game_data.json   (bus stops, from build_game_data.py)
  - web/public/data/background.json  (roads and paths, from build_background.py)
  - OpenStreetMap route relation 19780269 (route 좌석02 toward KENTECH), downloaded here

Why 좌석02: on 2026-10-31 route 좌석02 was split into the direct routes 1001 and 1002.
Their listed waypoints inside the innovation city (빛가람혁신도시, 한빛1교, 부영3단지,
한국에너지공과대학교입구, 한국에너지공과대학교) match the 좌석02 path in OpenStreetMap,
and OpenStreetMap has no relation for 1001 or 1002 yet.

Run from the repository root:  python scripts/build_routes.py
Map data (c) OpenStreetMap contributors, ODbL 1.0
"""
import heapq
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "web" / "public" / "data"
RELATION_ID = 19780269
VIEW_HALF_M = 3200  # same as CommuteGame.tsx
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]

# Start points: real stops named after housing complexes. The team will replace them.
HOMES = [
    ("lh5", "LH5단지"),
    ("buyoung1", "루멘하임아파트"),
    ("lh3", "LH3단지"),
    ("lh2", "LH2단지"),
    ("lh1", "LH1단지"),
]

# Timetable values. The first and last bus are assumptions until TAGO logs exist.
ROUTES = [
    {"ref": "1001", "headwayRange": "20-35", "headwayMin": 26, "first": "06:00", "last": "22:00",
     "from": "장등동", "note": "26 min is the average reported by Asia Economy on 2026-11-26"},
    {"ref": "1002", "headwayRange": "20-30", "headwayMin": 25, "first": "06:13", "last": "22:00",
     "from": "첨단", "note": "25 min is the middle of the 20-30 min range on Wikipedia"},
]

game = json.loads((DATA / "game_data.json").read_text(encoding="utf-8"))
bg = json.loads((DATA / "background.json").read_text(encoding="utf-8"))
k = game["kentech"]
M_LAT = 111_320
M_LON = M_LAT * math.cos(math.radians(k["lat"]))


def project(lat, lon):
    return ((lon - k["lon"]) * M_LON, (lat - k["lat"]) * M_LAT)


def closest_on_segment(p, a, b):
    """Closest point to p on segment ab, and the fraction along it."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    f = 0.0 if n == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n))
    return (a[0] + f * dx, a[1] + f * dy), f


def download_relation():
    query = f"[out:json][timeout:120];relation(id:{RELATION_ID});out geom;"
    body = urllib.parse.urlencode({"data": query}).encode()
    for url in SERVERS * 2:
        try:
            req = urllib.request.Request(url, body, {"User-Agent": "commute-game-background/1.0"})
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.load(r)["elements"][0]
        except Exception as e:
            print(f"{url}: {e}")
            time.sleep(5)
    raise SystemExit("Overpass download failed")


# ---------------------------------------------------------------------------
# Bus path: chain the ways of the relation, keep the part inside the map
# ---------------------------------------------------------------------------
rel = download_relation()
ways = [[project(p["lat"], p["lon"]) for p in m["geometry"]] for m in rel["members"] if m["type"] == "way"]
path = list(ways[0])
for i, w in enumerate(ways[1:]):
    if math.dist(path[-1], w[0]) < 1:
        path += w[1:]
    elif math.dist(path[-1], w[-1]) < 1:
        path += w[::-1][1:]
    elif i == 0 and math.dist(path[0], w[0]) < 1:
        path = path[::-1] + w[1:]
    elif i == 0 and math.dist(path[0], w[-1]) < 1:
        path = path[::-1] + w[::-1][1:]
    else:
        raise SystemExit(f"The ways of relation {RELATION_ID} do not join at {path[-1]}")

inside = [abs(x) < VIEW_HALF_M and abs(y) < VIEW_HALF_M for x, y in path]
first = len(inside) - inside[::-1].index(False)  # first point of the last stretch inside the map
# start exactly at the map edge
a, b = path[first - 1], path[first]
f = max((abs(c) - VIEW_HALF_M) / (abs(c) - abs(d)) for c, d in zip(a, b) if abs(c) > VIEW_HALF_M)
path = [(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)] + path[first:]
cum = [0.0]
for p, q in zip(path, path[1:]):
    cum.append(cum[-1] + math.dist(p, q))

# Stops: platforms of the relation inside the map, matched to the bus stop file
stops_file = [(project(s["lat"], s["lon"]), s) for s in game["stops"]]
stops = [{"name": "지도 밖에서 들어옴", "ids": [], "pos": path[0], "d": 0.0, "board": False}]
d_min = 0.0
for m in rel["members"]:
    if m["type"] != "node" or m["role"] != "platform":
        continue
    p = project(m["lat"], m["lon"])
    if abs(p[0]) > VIEW_HALF_M or abs(p[1]) > VIEW_HALF_M:
        continue
    pos, s = min(stops_file, key=lambda t: math.dist(t[0], p))
    if math.dist(pos, p) > 30:
        raise SystemExit(f"No bus stop record within 30 m of platform {m['ref']}")
    # position along the path, searching forward only (the path has a loop)
    best = None
    for i in range(len(path) - 1):
        q, f = closest_on_segment(pos, path[i], path[i + 1])
        d = cum[i] + f * (cum[i + 1] - cum[i])
        if d >= d_min and (best is None or math.dist(q, pos) < best[0]):
            best = (math.dist(q, pos), d)
    d_min = best[1]
    stops.append({"name": s["names"][0], "ids": s["ids"], "pos": pos, "d": best[1], "board": True})
stops[-1]["board"] = False  # the last stop is KENTECH, where everyone gets off
stops[-1]["d"] = cum[-1]

# ---------------------------------------------------------------------------
# Walking network: roads and paths of the background, joined where points meet
# ---------------------------------------------------------------------------
WALK_KINDS = ["path", "minor", "medium", "major"]
graph = {}
segments = []
for kind in WALK_KINDS:
    for line in bg["lines"].get(kind, []):
        pts = [(line[i], line[i + 1]) for i in range(0, len(line), 2)]
        for p, q in zip(pts, pts[1:]):
            w = math.dist(p, q)
            graph.setdefault(p, []).append((q, w))
            graph.setdefault(q, []).append((p, w))
            segments.append((p, q))


def attach(name, p):
    """Join point p to the nearest segment with a short link. Returns the link."""
    best = min(((closest_on_segment(p, a, b)[0], a, b) for a, b in segments), key=lambda t: math.dist(t[0], p))
    q, a, b = best
    node = ("snap", name)
    for end in (a, b):
        graph.setdefault(node, []).append((end, math.dist(q, end)))
        graph[end].append((node, math.dist(q, end)))
    graph[("at", name)] = [(node, math.dist(p, q))]
    graph[node].append((("at", name), math.dist(p, q)))
    return [round(p[0], 1), round(p[1], 1), round(q[0], 1), round(q[1], 1)]


def dijkstra(src):
    dist = {src: 0.0}
    heap = [(0.0, id(src), src)]
    while heap:
        d, _, u = heapq.heappop(heap)
        if d > dist[u]:
            continue
        for v, w in graph.get(u, []):
            if d + w < dist.get(v, math.inf):
                dist[v] = d + w
                heapq.heappush(heap, (d + w, id(v), v))
    return dist


def find_stop(name):
    for pos, s in stops_file:
        if any(n.startswith(name) for n in s["names"]):
            return pos, s
    raise SystemExit(f"Stop not found: {name}")


links = [attach("kentech", (0.0, 0.0))]
for i, s in enumerate(stops):
    if s["board"]:
        links.append(attach(f"stop{i}", s["pos"]))
homes = []
for key, name in HOMES:
    pos, s = find_stop(name)
    links.append(attach(key, pos))
    homes.append({"key": key, "names": s["names"], "ids": s["ids"], "pos": pos})

for h in homes:
    dist = dijkstra(("at", h["key"]))
    h["walkToKentech"] = round(dist.get(("at", "kentech"), math.inf), 1)
    h["walkToStops"] = [round(dist.get(("at", f"stop{i}"), math.inf), 1) if s["board"] else None
                        for i, s in enumerate(stops)]
    if math.isinf(h["walkToKentech"]):
        raise SystemExit(f"{h['key']} is not connected to KENTECH by the walking network")


def r2(p):
    return [round(p[0], 1), round(p[1], 1)]


out = {
    "source": {
        "path": f"OpenStreetMap relation {RELATION_ID} (route 좌석02 toward KENTECH), used for 1001 and 1002",
        "routes": "Wikipedia list of Gwangju city bus routes and Asia Economy, 2026-11-26",
        "walk": "OpenStreetMap roads and paths of background.json",
        "osm": "OpenStreetMap contributors, ODbL 1.0",
    },
    "routes": ROUTES,
    "path": [v for p in path for v in r2(p)],
    "stops": [{**s, "pos": r2(s["pos"]), "d": round(s["d"], 1)} for s in stops],
    "homes": [{**h, "pos": r2(h["pos"])} for h in homes],
    "walkLinks": links,
}
(DATA / "routes.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"path {cum[-1]:.0f} m in the map, {len(path)} points")
for s in stops:
    print(f"  {s['d']:7.0f} m  {s['name']}{'' if s['board'] else '  (no boarding)'}")
for h in homes:
    near = min((d, stops[i]["name"]) for i, d in enumerate(h["walkToStops"]) if d is not None)
    print(f"{h['key']:9s} walk to KENTECH {h['walkToKentech']:.0f} m (straight {math.dist(h['pos'], (0, 0)):.0f} m), "
          f"nearest bus stop {near[1]} {near[0]:.0f} m")
print(f"links {max(math.dist(l[:2], l[2:]) for l in links):.1f} m at most")
