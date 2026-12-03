"""Build the map background of the 2D commute game from OpenStreetMap.

Downloads roads, buildings, water and land use around the KENTECH stop from the
Overpass API and writes web/public/data/background.json. The background is only
drawn. It is not used in any calculation. Uses only the Python standard library.
Run from the repository root:  python scripts/build_background.py

Data (c) OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright
"""
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GAME_FILE = ROOT / "web" / "public" / "data" / "game_data.json"
OUT_FILE = ROOT / "web" / "public" / "data" / "background.json"
SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
HALF_M = 3300  # a little more than VIEW_HALF_M (3200 m) in CommuteGame.tsx

# Same projection as project() in web/lib/sim.ts
k = json.loads(GAME_FILE.read_text(encoding="utf-8"))["kentech"]
M_LAT = 111_320
M_LON = M_LAT * math.cos(math.radians(k["lat"]))


def project(p):
    return ((p["lon"] - k["lon"]) * M_LON, (p["lat"] - k["lat"]) * M_LAT)


def download():
    box = (f'{k["lat"] - HALF_M / M_LAT:.6f},{k["lon"] - HALF_M / M_LON:.6f},'
           f'{k["lat"] + HALF_M / M_LAT:.6f},{k["lon"] + HALF_M / M_LON:.6f}')
    keys = ["highway", "building", "landuse", "natural", "leisure", "waterway", "amenity"]
    query = f"[out:json][timeout:120][bbox:{box}];(" + "".join(
        f'way["{x}"];relation["type"="multipolygon"]["{x}"];' for x in keys) + ");out geom;"
    body = urllib.parse.urlencode({"data": query}).encode()
    error = None
    for url in SERVERS * 2:
        try:
            req = urllib.request.Request(url, body, {"User-Agent": "commute-game-background/1.0"})
            with urllib.request.urlopen(req, timeout=180) as r:
                result = json.load(r)
            if result.get("remark"):  # Overpass reports timeouts here, with partial data
                raise RuntimeError(result["remark"])
            return result
        except Exception as e:  # try the next server
            print(f"{url}: {e}")
            error = e
            time.sleep(5)
    raise SystemExit(f"Overpass download failed: {error}")


def area_kind(t):
    if "building" in t:
        return "building"
    if t.get("natural") == "water" or t.get("landuse") in ("reservoir", "basin") or t.get("waterway") == "riverbank":
        return "water"
    if t.get("natural") in ("wood", "scrub") or t.get("landuse") == "forest":
        return "forest"
    if t.get("leisure") in ("pitch", "track"):
        return "pitch"
    if (t.get("leisure") in ("park", "garden", "golf_course", "playground", "nature_reserve")
            or t.get("landuse") in ("grass", "recreation_ground", "village_green", "meadow", "cemetery")
            or t.get("natural") in ("grassland", "heath")):
        return "park"
    if t.get("landuse") in ("farmland", "orchard", "farmyard", "greenhouse_horticulture", "paddy"):
        return "farm"
    if t.get("amenity") in ("school", "university", "college", "kindergarten"):
        return "school"
    if t.get("landuse") in ("residential", "commercial", "retail", "industrial", "construction"):
        return "urban"
    return None


def road_kind(t):
    h = t.get("highway", "").replace("_link", "")
    if h in ("motorway", "trunk", "primary"):
        return "major"
    if h in ("secondary", "tertiary"):
        return "medium"
    if h in ("residential", "unclassified", "living_street", "service", "road"):
        return "minor"
    if h in ("footway", "path", "pedestrian", "cycleway", "steps", "track"):
        return "path"
    if t.get("waterway") in ("river", "stream", "canal"):
        return t["waterway"] if t["waterway"] == "river" else "stream"
    return None


def clip_ring(ring):
    """Cut a closed ring to the square (Sutherland-Hodgman)."""
    for axis in (0, 1):
        for sign in (1, -1):
            out = []
            for i, b in enumerate(ring):
                a = ring[i - 1]
                da, db = HALF_M - sign * a[axis], HALF_M - sign * b[axis]
                if (da >= 0) != (db >= 0):
                    f = da / (da - db)
                    out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
                if db >= 0:
                    out.append(b)
            ring = out
    return ring


def clip_line(line):
    """Keep the runs of segments that touch the square."""
    runs, cur = [], []
    for a, b in zip(line, line[1:]):
        outside = any(min(s * a[i], s * b[i]) > HALF_M for i in (0, 1) for s in (1, -1))
        if outside:
            if cur:
                runs.append(cur)
            cur = []
        else:
            cur = (cur or [a]) + [b]
    return runs + ([cur] if cur else [])


def join_rings(ways):
    """Join the member ways of a multipolygon into closed rings."""
    ways = [w for w in ways if len(w) > 1]
    rings = []
    while ways:
        ring = ways.pop()
        while ring[0] != ring[-1]:
            for i, w in enumerate(ways):
                if w[0] == ring[-1]:
                    ring = ring + w[1:]
                elif w[-1] == ring[-1]:
                    ring = ring + w[-2::-1]
                else:
                    continue
                ways.pop(i)
                break
            else:
                break
        if ring[0] == ring[-1]:
            rings.append(ring)
    return rings


def flat(points):
    """[x1, y1, x2, y2, ...] in whole metres, without repeated points."""
    out = []
    for x, y in points:
        p = [round(x), round(y)]
        if out[-2:] != p:
            out += p
    return out


raw = download()
areas, lines = {}, {}
for el in raw["elements"]:
    tags = el.get("tags", {})
    if el["type"] == "way":
        pts = [project(p) for p in el.get("geometry", []) if p]
        closed = len(pts) > 3 and pts[0] == pts[-1]
        rings = [pts] if closed else []
    else:
        pts = []
        rings = join_rings([[project(p) for p in m["geometry"] if p]
                            for m in el.get("members", []) if m.get("geometry")])
    kind = area_kind(tags) if rings else None
    if kind:
        clipped = [flat(r) for r in map(clip_ring, rings) if len(r) > 2]
        clipped = [r for r in clipped if len(r) >= 6]
        if clipped:
            areas.setdefault(kind, []).append(clipped)
    line = road_kind(tags)
    if line and pts and tags.get("tunnel") not in ("yes", "culvert"):
        lines.setdefault(line, []).extend(flat(r) for r in clip_line(pts))

data = {
    "source": "OpenStreetMap contributors, ODbL 1.0, via Overpass API",
    "osmDate": raw["osm3s"]["timestamp_osm_base"],
    "halfM": HALF_M,
    "areas": areas,  # kind -> list of polygons -> list of rings -> flat coordinates
    "lines": lines,  # kind -> list of flat coordinates
}
OUT_FILE.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print({n: len(v) for n, v in areas.items()}, {n: len(v) for n, v in lines.items()})
print(f"OSM date {data['osmDate']}, {OUT_FILE.stat().st_size / 1024:.0f} KB -> {OUT_FILE.relative_to(ROOT)}")
