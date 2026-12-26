"""Load a new NYC Ferry timetable into both pages. Needs only Python 3.9+.

  python3 src/update_schedule.py                        latest schedule from the link in src/feed.txt
  python3 src/update_schedule.py https://.../gtfs.zip   another link
  python3 src/update_schedule.py ~/Downloads/gtfs.zip   a downloaded file
  --date 2027-06-14          show this day, not the most typical upcoming weekday
  --keep-link                use this link from now on (saves it in src/feed.txt)
  --accept-map-changes       go ahead with new docks or route lines, after looking at them

Nothing is written unless every check passes. Exit code 2 means a person needs to look.
"""
import argparse, collections, csv, datetime as dt, io, json, math, pathlib, re, shutil, subprocess, sys, urllib.request, zipfile
from build_page import page

ROOT = pathlib.Path(__file__).resolve().parent.parent
FEED = ROOT/'src/feed.txt'                  # the link used when none is given
BUSES = {'RES', 'RWS'}                      # Rockaway shuttle buses
MX, MZ = 84394, 111045                      # metres per degree at 40.7N, as in build_ride_data.py
LIMIT = 50_000_000                          # bytes, for the zip and for each file in it
DAYS = 'monday tuesday wednesday thursday friday saturday sunday'.split()

def stop(msg):
    print('STOPPED, nothing changed: '+msg, file=sys.stderr); sys.exit(2)

def download(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'schedule-updater'}), timeout=60) as r: return r.read(LIMIT+1)
    except OSError as e: why = getattr(e, 'reason', e)
    # Python from python.org on a Mac has no certificates of its own; curl uses the system's and still checks them
    if 'CERTIFICATE' in str(why) and shutil.which('curl'):
        c = subprocess.run(['curl', '-fsSL', '--proto', '=http,https', '--max-time', '60', '--max-filesize', str(LIMIT), '--', url], capture_output=True)
        if c.returncode == 0: return c.stdout
        why = c.stderr.decode(errors='replace').strip()
    stop(f'could not download the schedule ({why}).')

def read_feed(src):
    if re.match(r'https?://', src): raw = download(src)
    else:
        try: raw = pathlib.Path(src).expanduser().read_bytes()
        except OSError as e: stop(f'could not open {src} ({e.strerror}).')
    if len(raw) > LIMIT: stop('that file is too large to be a ferry schedule.')
    try: z = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile: stop('that is not a GTFS .zip file.')
    names = {n.rsplit('/', 1)[-1]: n for n in z.namelist()}
    def table(f, need=True):
        if f not in names:
            if need: stop(f'the schedule has no {f}.')
            return []
        if z.getinfo(names[f]).file_size > LIMIT: stop(f'{f} is too large.')
        return list(csv.DictReader(io.StringIO(z.read(names[f]).decode('utf-8-sig'))))
    return table

def services(table):
    cal, exc = table('calendar.txt', False), table('calendar_dates.txt', False)
    def on(day):
        k = day.strftime('%Y%m%d'); s = {c['service_id'] for c in cal if c['start_date'] <= k <= c['end_date'] and c[DAYS[day.weekday()]] == '1'}
        for e in exc:
            if e['date'] == k: (s.add if e['exception_type'] == '1' else s.discard)(e['service_id'])
        return frozenset(s)
    return on, cal, exc

def pick_day(on, cal, exc, live, today):
    """First date of the weekday service that runs most often in the next 60 days."""
    days = [today+dt.timedelta(n) for n in range(60)]
    sets = collections.Counter(s for d in days if d.weekday() < 5 and (s := on(d) & live))
    if not sets: stop('no weekday service in the next 60 days. Is this an old schedule?')
    best = max(sets, key=lambda s: (sets[s], sorted(s)))
    first = min([c['start_date'] for c in cal]+[e['date'] for e in exc]); d = dt.datetime.strptime(first, '%Y%m%d').date()
    while d.weekday() > 4 or on(d) & live != best: d += dt.timedelta(1)
    return d

def sun(day):
    """Declination in degrees and solar noon in minutes after midnight, New York clock time (NOAA formulas)."""
    g = 2*math.pi/365*(day.timetuple().tm_yday-1+.5)
    dec = math.degrees(.006918-.399912*math.cos(g)+.070257*math.sin(g)-.006758*math.cos(2*g)+.000907*math.sin(2*g)-.002697*math.cos(3*g)+.00148*math.sin(3*g))
    eq = 229.18*(.000075+.001868*math.cos(g)-.032077*math.sin(g)-.014615*math.cos(2*g)-.040849*math.sin(2*g))
    sunday = lambda month, nth: (f := dt.date(day.year, month, 1))+dt.timedelta((6-f.weekday()) % 7+7*(nth-1))
    dst = sunday(3, 2) <= day < sunday(11, 1)
    return round(dec, 1), round(720+4*(74.0-75)-eq+60*dst)

def flat(pts): return [v for x, y in pts for v in (round((x+74)*1e4), round((y-40.7)*1e4))]
def minutes(s): h, m = s.strip().split(':')[:2]; return int(h)*60+int(m)

def build(table, active):
    trip = {x['trip_id']: x for x in table('trips.txt') if x['service_id'] in active and x['route_id'] not in BUSES}
    times = collections.defaultdict(list)
    for x in table('stop_times.txt'):
        if x['trip_id'] in trip: times[x['trip_id']].append(x)
    for v in times.values(): v.sort(key=lambda x: int(x['stop_sequence']))
    trip = {k: v for k, v in trip.items() if len(times[k]) > 1}
    stops = {s['stop_id']: s for s in table('stops.txt')}; shapes = collections.defaultdict(list)
    for x in table('shapes.txt'): shapes[x['shape_id']].append((int(x['shape_pt_sequence']), float(x['shape_pt_lon']), float(x['shape_pt_lat'])))
    num = lambda i: (0, int(i), '') if i.isdigit() else (1, 0, i)
    used = sorted({s['stop_id'] for k in trip for s in times[k]}, key=num); index = {s: i for i, s in enumerate(used)}
    seen, pats, trips, notes = {}, [], [], []
    for k, x in trip.items():
        ids = tuple(s['stop_id'] for s in times[k]); key = (x['route_id'], x['shape_id'], ids)
        if key not in seen:
            pts = [(a, b) for _, a, b in sorted(shapes[x['shape_id']])]
            if len(pts) < 2: stop(f"route {x['route_id']} has no line on the map.")
            pr = [(a*.758, b) for a, b in pts]; cur, pos = 0, []   # snap docks, in order, to the route line
            for i in ids:
                s = (float(stops[i]['stop_lon'])*.758, float(stops[i]['stop_lat']))
                c = [(math.dist(s, p), j) for j, p in enumerate(pr) if j >= cur]; near = min(c)[0]
                e, cur = next(q for q in c if q[0] <= near+.0004); pos.append(cur)
                if e > .002: notes.append(f"{stops[i]['stop_name']} is {e*111000:.0f} m from the {x['route_id']} line")
            if len(set(pos)) < len(pos): notes.append(f"two docks share one point on the {x['route_id']} line")
            seen[key] = len(pats); pats.append([x['route_id'], flat(pts), pos, [index[i] for i in ids]])
        trips.append([seen[key], x['service_id']+'-'+(x.get('block_id') or k)+x['route_id'], [minutes(s['departure_time'] or s['arrival_time']) for s in times[k]]])
    boats = {b: i for i, b in enumerate(sorted({q[1] for q in trips}))}
    for q in trips: q[1] = boats[q[1]]
    trips.sort(key=lambda q: (q[1], q[2][0]))
    for a, b in zip(trips, trips[1:]):
        if a[1] == b[1] and b[2][0] < a[2][-1]: notes.append(f'boat {a[1]} has overlapping trips'); break
    return [[stops[i]['stop_name'], *flat([(float(stops[i]['stop_lon']), float(stops[i]['stop_lat']))])] for i in used], pats, trips, notes

def sub(text, pattern, new, where):
    text, n = re.subn(pattern, lambda m: new, text)
    if n != 1: stop(f'expected one match for {pattern!r} in {where}, found {n}.')
    return text

def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument('source', nargs='?'); a.add_argument('--date', type=dt.date.fromisoformat); a.add_argument('--today', type=dt.date.fromisoformat, default=dt.date.today(), help=argparse.SUPPRESS)
    a.add_argument('--accept-map-changes', action='store_true'); a.add_argument('--keep-link', action='store_true'); o = a.parse_args()
    if o.keep_link and not re.match(r'https?://', o.source or ''): stop('--keep-link needs a link that starts with https://.')
    o.source = o.source or FEED.read_text().strip()
    table = read_feed(o.source); on, cal, exc = services(table)
    live = {t['service_id'] for t in table('trips.txt') if t['route_id'] not in BUSES}
    if o.date and o.date.weekday() > 4: stop(f'{o.date:%A}, {o.date} is a weekend. The pages show a weekday, so pick Monday to Friday.')
    day = o.date or pick_day(on, cal, exc, live, o.today); active = on(day) & live
    if not active: stop(f'no ferries run on {day}.')
    stops, pats, trips, notes = build(table, active)
    P = {k: ROOT/v for k, v in dict(data='src/data.json', harbor='ride/harbor.json', template='src/template.html', ride='ride/ride.js', page='ride/index.html').items()}
    T = {k: p.read_text() for k, p in P.items()}; data, harbor = json.loads(T['data']), json.loads(T['harbor'])

    known = set(re.findall(r"(\w+): \['", re.search(r'const ROUTES = \{.*', T['ride']).group())); new = {p[0] for p in pats}-known
    if new: stop(f"new route {', '.join(sorted(new))}. Add its name and color to ROUTES in src/template.html and ride/ride.js.")
    if len(trips) < 50: stop(f'only {len(trips)} trips on {day}. That looks incomplete.')
    lo, hi = min(q[2][0] for q in trips), max(q[2][-1] for q in trips)
    if lo < 285 or hi > 1310: stop(f'boats run from minute {lo} to {hi}, outside the 4:45 am to 9:50 pm the pages show. Widen T0 and T1 in both pages.')
    old = {(p[0], tuple(p[1])) for p in data['pats']}
    notes += [f'the {r} route has a new line on the map' for r in sorted({p[0] for p in pats if (p[0], tuple(p[1])) not in old})]
    notes += [f'new or moved dock: {s[0]}' for s in stops if s not in data['stops']]
    if notes and not o.accept_map_changes:
        stop('the map changed:\n  - '+'\n  - '.join(notes)+'\nRun again with --accept-map-changes, then check in both pages that boats stay on the water and labels fit.')

    before = len(data['trips']); data.update(stops=stops, pats=pats, trips=trips)
    metres = lambda f: [round(v, 1) for i in range(0, len(f), 2) for v in (f[i]*MX/1e4, -f[i+1]*MZ/1e4)]
    harbor.update(stops=[[s[0], *metres(s[1:])] for s in stops], pats=[[p[0], metres(p[1]), p[2], p[3]] for p in pats], trips=trips)
    dec, noon = sun(day); short, long = f'{day:%b} {day.day}', f'{day:%B} {day.day}, {day.year}'; clock = f'{(noon//60-1)%12+1}:{noon%60:02d} pm'
    T['data'], T['harbor'] = (json.dumps(x, separators=(',', ':')) for x in (data, harbor))
    t = sub(T['template'], r'timetable (?:starting|for) \w+ \d+, \d+', f"timetable {'for' if o.date else 'starting'} {short}, {day.year}", 'template.html')
    t = sub(t, r'on \w+ \d+ \(declination \S+ deg, solar noon [^)]+\)', f'on {short} (declination {dec} deg, solar noon {clock})', 'template.html')
    T['template'] = sub(t, r'DEC=[-\d.]+\*RAD,NOON=\d+', f'DEC={dec}*RAD,NOON={noon}', 'template.html')
    t = sub(T['ride'], r'lower Manhattan on \w+ \d+', f'lower Manhattan on {short}', 'ride.js')
    T['ride'] = sub(t, r'DEC = [-\d.]+\*RAD, NOON = \d+', f'DEC = {dec}*RAD, NOON = {noon}', 'ride.js')
    T['page'] = sub(T['page'], r'published schedule for (?:weekdays from )?\w+ \d+, \d+', f"published schedule for {'' if o.date else 'weekdays from '}{long}", 'ride/index.html')
    for k, p in P.items():
        if p.read_text() != T[k]: p.write_text(T[k])
    (ROOT/'index.html').write_text(page(T['template'], data))
    if o.keep_link: FEED.write_text(o.source+'\n')
    print(f'Loaded {day:%A}, {long}: {len(trips)} trips (was {before}) on {len({q[1] for q in trips})} boats.')
    for n in notes: print('Check on the map: '+n)

if __name__ == '__main__':
    try: main()
    except (KeyError, ValueError, UnicodeDecodeError, zipfile.BadZipFile) as e: stop(f'the schedule is damaged or missing something ({type(e).__name__}: {e}).')
