# Ferry Ride-Along

A 3D New York harbor that runs on the ferry's real weekday timetable. Hop on any boat, pass under the East River bridges, and drag the sun to change the time of day.

![A ferry on the East River, heading for the Brooklyn Bridge and Lower Manhattan](assets/ride.jpg)

There are two pages:

- **The 3D ride**: a chase-camera view from any boat, through about 20,000 buildings.
- **The flat map** (`/map/`): every route at once, with a sun you drag through the day.

This is an unofficial project, not affiliated with NYC Ferry, and it is not live tracking.

## What is real, and what isn't

| Real | Estimated or simplified |
|---|---|
| Departure times and route lines | Where a boat is between docks |
| Dock locations, except four in the 3D ride moved up to 45 m to give boats room | How boats line up at docks and steer around each other |
| Building outlines and heights, shoreline, parks | Building details, and setbacks on some towers |
| Bridge positions | Bridge shapes, and landmarks modelled by hand |
| The sun's height through the day | Which trips share a boat, inferred from the schedule |

Small buildings away from the water are left out. Two route lines are nudged around bridge towers they would otherwise run through.

## How it works

Everything on screen follows from one number: minutes after midnight. Playing, dragging the sun and skipping ahead only change that number, and the boats, light, shadows and windows are worked out from it.

There is no framework, server, tracking or build tool for the pages: plain JavaScript, with [three.js](https://threejs.org) for the 3D. Close to your boat the city is muted brick and glass, and it fades to white paper with distance, which keeps the eye on the ride.

## Run it

```bash
python3 src/build_site.py
python3 -m http.server 8000 --directory _site
```

Then open http://localhost:8000.

## Load a new timetable

You need Python 3.9 or later, and nothing else.

```bash
python3 src/update_schedule.py
```

That fetches NYC Ferry's current schedule. To use a file you downloaded, or another link, add it to the end:

```bash
python3 src/update_schedule.py ~/Downloads/gtfs.zip
```

Add `--keep-link` after a link to use it from then on.

It picks the most typical upcoming weekday, or the day you give with `--date 2027-06-14`, and updates both pages. If docks or route lines have changed it stops and says which, because someone should check that boats stay on the water. A new route also needs a name and color in both pages.

On GitHub this runs every Monday. To run it yourself, open **Actions**, choose **Site**, then **Run workflow**, and paste a link if you have one. A pasted link is saved in `src/feed.txt` and used every Monday from then on, unless you untick that option.

## Data and credits

- Timetable, docks and routes: [NYC Ferry developer tools](https://www.ferry.nyc/developer-tools/), used under their developer terms. NYC Ferry keeps all rights to it.
- Buildings, parks, bridges and borough boundaries: [NYC Open Data](https://opendata.cityofnewyork.us/)
- Shoreline outside the city: US Census Bureau
- New Jersey buildings: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Those outlines in `ride/city.json` are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

Built with [Claude Code](https://claude.com/claude-code).

## License

The code is under the [MIT License](LICENSE). The data is not: each source above keeps its own terms.
