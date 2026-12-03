# PRD: Walk or Bus? Commute Simulator from Bitgaram-dong to KENTECH

Data Literacy Foundations, Final Project, Task 2

| Item | Value |
|---|---|
| Team | [TO FILL: team number] |
| Members | Kim Hyeonho (20260832), Kim Geonwoo (20260055), [TO FILL: other members] |
| Repository | https://github.com/hyeonho0316/Final-Project |
| Status | Draft v0.1 |
| Last updated | 2026-12-03 |

Items marked **[DECIDE]** are open decisions. Items marked **[MEASURE]** are values that must come from our own data in Task 2. No number in this document is a final service value until it is replaced by a measured one.

---

## 1. Summary

A user picks one of five housing complexes in Bitgaram-dong, Naju, and a departure time. The service calculates when the user would reach KENTECH Research Building 1 by walking, by taking the bus, and by taking the bus after missing the first one. The result is shown as a comparison table and as a short animated commute on a 2D map, where a character walks to the stop while a clock runs and the bus arrives on its measured schedule.

## 2. Problem

People choosing housing in Bitgaram-dong do not know how long the commute to KENTECH really takes. Map apps give one trip at a time and assume the bus is on time. They do not show how five homes compare, or how much one missed bus costs. Our Task 1 analysis found that only about 30 stop records lie within 1 km of the KENTECH stop and that the route file interval for Jwaseok 02 may be outdated, so the answer depends on real stop locations and real bus intervals.

## 3. Target users

| User | Need |
|---|---|
| Incoming graduate students and new staff choosing housing | Compare homes by commute time before signing a lease |
| Current residents | Decide when to leave and whether to wait for the bus or walk |

## 4. Goals and non-goals

**Goals**

1. Return arrival times for walk, bus and missed bus for any of the five homes and any departure time in the supported window.
2. Make every displayed number traceable to a source record and a documented calculation.
3. Change the result meaningfully when the user changes the home or the departure time.
4. Deploy a working public site on Vercel.

**Non-goals for this project**

1. Live real-time bus tracking. The service uses logged historical records, not live calls from the browser.
2. Routing for any origin other than the five homes.
3. Photorealistic 3D city models. Building shapes, if shown, are decorative and not used in any calculation.
4. Machine learning prediction.

## 5. Data sources

| ID | Dataset | Source | Use | Status |
|---|---|---|---|---|
| A | National bus stop location information | data.go.kr 15067528, file collected 2026-11-09 | Stop coordinates, stop numbers, managing BIS | In repo |
| B | TAGO bus arrival information API | data.go.kr Open API (TAGO) | Measured arrival times and intervals at the boarding stops and the KENTECH stop | To be logged in Task 2 |
| C | Gwangju city bus route information | data.go.kr 15038335 | Route list, first and last bus, published interval as a cross check | In repo |
| D | Walking route distances | [DECIDE] map API, for example V-World or another routing service | Walking distance from each home to its stop and from the KENTECH stop to Research Building 1 | To be collected |
| E | Coordinates of the five homes and Research Building 1 | [DECIDE] selected by the team | Origins and destination | To be chosen |

Rules for all data:

- The API service key is stored only in a local `.env` file and is never committed.
- Raw logs are kept unchanged in `data/raw/`. Cleaned outputs go to `data/processed/`.
- Each processed file records its source, collection period and the script that produced it.

## 6. Data processing pipeline (Python, Task 2)

| Step | Input | Operation | Output |
|---|---|---|---|
| P1 | Dataset A | Filter by managing BIS (Gwangju BIS and Naju BIS), not by city name | `stops_area.csv` |
| P2 | `stops_area.csv` | Merge records of the same physical stop: pairs from different BIS within 30 m become one stop. Keep both stop numbers and both names | `stops_merged.csv` |
| P3 | `stops_merged.csv`, homes (E) | For each home, find candidate stops served by a KENTECH route in the correct direction, then pick the one with the shortest walking time | `home_stop.csv` |
| P4 | Dataset C | Parse intervals written as `H:MM` into minutes | `routes_clean.csv` |
| P5 | Dataset B logs | Clean arrival logs, remove duplicate polls of the same arrival, compute headways and ride times by hour | `bus_schedule.json` |
| P6 | Dataset D | Walking distance per home and for the last leg to Research Building 1 | `walk.json` |
| P7 | All above | Export one compact file the website reads | `public/data/commute.json` |

The website never calls data.go.kr directly. It reads only `commute.json`, which keeps the site fast and the key private.

## 7. Service logic

All times are in minutes after midnight on a weekday.

**Inputs**

- `home`: one of five homes
- `t0`: departure time, in the supported window [DECIDE, proposed 07:00 to 10:00]
- `speed`: walking speed, default 4.8 km/h [DECIDE whether the user can change it]

**Walk only**

```
walk_total = (walk distance home to Research Building 1) / speed
arrive_walk = t0 + walk_total
```

**Bus**

```
reach_stop = t0 + walk(home to boarding stop)
bus_1     = first measured departure at the boarding stop at or after reach_stop
ride      = measured ride time from boarding stop to KENTECH stop for that hour
arrive_bus = bus_1 + ride + walk(KENTECH stop to Research Building 1)
```

**Missed bus**

The user reaches the stop just after `bus_1` leaves.

```
bus_2 = next measured departure after bus_1
arrive_missed = bus_2 + ride + walk(KENTECH stop to Research Building 1)
```

**Choice of headway data [DECIDE]**

- Option 1: use the median measured departure times for each minute of the day.
- Option 2: use the median and the worst measured headway per hour and show a range.

Option 2 is more honest about uncertainty and is the proposed default.

**Result shown**

- Three arrival times and their difference from walking
- Which option is fastest
- The extra time caused by missing the bus
- The data basis, for example "headway from N logged arrivals, date range"

## 8. Features and priority

| ID | Feature | Priority | Task |
|---|---|---|---|
| F1 | Home and departure time selectors | P0 | 3 |
| F2 | Arrival time comparison table for walk, bus and missed bus | P0 | 3 |
| F3 | 2D map with homes, the chosen stop, the KENTECH stop and the route lines | P1 | 3 |
| F4 | Animated simulation on the 2D map: character moves, clock runs, bus arrives on schedule, user can wait or walk if the bus is missed | P1 | 3 to 4 |
| F5 | Comparison of all five homes at one departure time | P1 | 4 |
| F6 | "Data and method" page with sources, dates and formulas | P1 | 4 |
| F7 | Evening commute mode from KENTECH to home | P2 | 4 if time allows |
| F8 | 3D or tilted view of the same simulation | P2 | 4 if time allows |

The simulation logic and the drawing code are separated. The logic module returns timestamps and positions. The 2D view, and later an optional 3D view, only draws them.

## 9. User flow

1. The user opens the site and sees a short description and two selectors.
2. The user selects a home and a departure time.
3. The table updates at once with three arrival times.
4. The user presses "Play" to watch the commute on the map.
5. If the character reaches the stop after the bus, the screen shows "Missed" and offers "Wait" or "Walk".
6. The user can open "Data and method" to see where each number came from.

## 10. Acceptance criteria

**Data**

- AC-D1. `stops_merged.csv` has no two stops from different BIS within 30 m of each other, and every merged stop keeps both original stop numbers.
- AC-D2. Every home in `home_stop.csv` maps to a stop that is served by a KENTECH route in the direction toward KENTECH.
- AC-D3. Intervals in `routes_clean.csv` are in minutes, and no route has an interval of 0.
- AC-D4. `bus_schedule.json` is built from at least five weekday mornings of TAGO logs [DECIDE exact minimum], and the collection dates are stored in the file.
- AC-D5. Running the notebook from a clean kernel reproduces every number in the report and in `commute.json`.

**Service logic**

- AC-L1. For a fixed home and departure time, `arrive_walk`, `arrive_bus` and `arrive_missed` equal the values computed by hand from the formulas in section 7, within 1 minute. At least three such cases are written as unit tests.
- AC-L2. `arrive_missed` is never earlier than `arrive_bus`.
- AC-L3. Changing the departure time across a measured bus departure changes `arrive_bus` by the measured headway.
- AC-L4. A departure time outside the supported window shows a clear message instead of a result.

**Interface**

- AC-U1. The table updates within 1 second after a selector changes.
- AC-U2. The map shows the selected home, its stop and the KENTECH stop at their dataset coordinates.
- AC-U3. The animation clock matches the table. The character reaches the stop at `reach_stop` and the bus leaves at `bus_1`.
- AC-U4. The site works on a phone screen width without horizontal scrolling.
- AC-U5. The "Data and method" page lists every source with its URL and collection date.

**Deployment**

- AC-P1. The site is deployed on Vercel from the main branch of the team repository.
- AC-P2. No API key appears in the repository or in the browser network requests.

## 11. Technical stack

| Part | Choice |
|---|---|
| Data analysis | Python, pandas, Jupyter |
| Web app | Next.js, TypeScript, Tailwind CSS |
| 2D map | [DECIDE] Leaflet with OpenStreetMap tiles or V-World 2D tiles |
| Optional 3D | [DECIDE] Three.js through react-three-fiber, or V-World WebGL 3D |
| Hosting | GitHub and Vercel |
| Database | None planned. Supabase only if saved user data becomes useful |

## 12. Milestones

| Task | Deliverables |
|---|---|
| Task 2 | Five homes chosen, P1 to P7 pipeline, TAGO logging finished, analysis of headways and ride times, this PRD finalized |
| Task 3 | Next.js app with F1, F2, F3 and the start of F4, deployed on Vercel |
| Task 4 | F4 to F6 finished, user tests with at least [DECIDE] users, results checked against the source data, final public site |

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| TAGO logging misses days or hits call limits | Start logging early, log only the needed routes and stops, store each raw response |
| Duplicate stop records give wrong stop numbers for the arrival API | Keep both stop numbers after merging and use the one from the BIS that runs the route |
| Route file interval is outdated | Use measured headways from Dataset B. Keep Dataset C only as a cross check |
| Straight line distance underestimates walking time | Use route distance from a map API for every walking leg |
| 3D work takes too long | 3D is P2. The 2D version must be finished first |

## 14. Open issues from Task 1

1. The Task 1 report and the current notebook give different values for the number of KENTECH stop records (8 vs 2), stops within 1 km (29 vs 31) and within 3 km (296 vs 297), and the route to KENTECH (Jwaseok 02 found vs 0 routes found). One source of truth must be fixed and the report updated.
2. The notebook in the repository was saved without outputs. It must be run from a clean kernel and saved with outputs.
3. `data/` contains two duplicate copies of each CSV file with the suffix `.csv.csv`. They should be removed.
4. The five homes and the exact location of Research Building 1 are not yet chosen.
