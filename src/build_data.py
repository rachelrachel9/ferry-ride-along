import re,csv,json,collections,math,sys,os
import shapefile
from shapely.geometry import shape,box,LineString,Point
from shapely.ops import unary_union
S=sys.argv[1]
# --- bridges
g=collections.defaultdict(list)
for r in json.load(open(S+'/geo/br.json')): 
  for l in r['the_geom']['coordinates']: g[r['full_street_name']]+= l
br={}
for k,p in g.items():
  a,b=max(((a,b) for a in p[::3] for b in p[::3]),key=lambda q:math.dist(*q)); br[k]=[a,b]; print(k,a,b)
br={k:v for k,v in br.items() if not re.search('PATH|HELL',k)}
a,b=br['GEORGE WASHINGTON BRG']; br['GEORGE WASHINGTON BRG']=[a,[2*b[0]-a[0],2*b[1]-a[1]]] # city data stops mid-river
# --- land
B=box(-74.42,40.44,-73.4,40.96)
r=shapefile.Reader(S+'/geo/cb.zip'); other=[]
NY5={'061','047','081','085','005'}
for s in r.iterShapeRecords():
  a=s.record.as_dict()
  if a['STATEFP'] in('34','36','09') and not(a['STATEFP']=='36' and a['COUNTYFP'] in NY5):
    q=shape(s.shape.__geo_interface__)
    if q.intersects(B): other.append(q.buffer(0).intersection(B))
nyc=[shape(f['geometry']).buffer(0) for f in json.load(open(S+'/geo/boro.json'))['features']]
m=unary_union(nyc+other).buffer(.0002).buffer(-.0002).intersection(B)
m=m.simplify(.00022)
polys=[p for p in m.geoms if p.area>2e-7]
rings=[]
for p in polys:
  rings.append(p.exterior); rings+=[i for i in p.interiors if __import__('shapely').geometry.Polygon(i).area>1e-6]
fl=lambda c:[v for x,y in c for v in(round((x+74)*1e4),round((y-40.7)*1e4))]
land=[fl(q.coords) for q in rings]; print('land pts',sum(len(x) for x in land)//2,len(land))
# --- timetable
R=lambda f:list(csv.DictReader(open(S+'/gtfs/x/'+f,encoding='utf-8-sig')))
def day(sv):
  t={x['trip_id']:x for x in R('trips.txt') if x['service_id'] in sv and x['route_id'] not in('RES','RWS')}
  st=collections.defaultdict(list)
  for x in R('stop_times.txt'):
    if x['trip_id'] in t: st[x['trip_id']].append(x)
  return t,st
T=lambda s:int(s[:2])*60+int(s[3:5])
for sv in(['1'],['3','4']):
  t,st=day(sv); bl=collections.defaultdict(list)
  for k,x in t.items(): bl[x['service_id'],x['block_id'],x['route_id']].append((T(st[k][0]['departure_time']),T(st[k][-1]['arrival_time'])))
  ov=[(k,a,b) for k,v in bl.items() for a,b in zip(sorted(v),sorted(v)[1:]) if b[0]<a[1]]
  print(sv,len(t),'blocks',len(bl),'overlaps',ov)
  for h in range(5,22):
    n=collections.Counter(t[k]['route_id']+t[k]['service_id'] for k in t if T(st[k][0]['departure_time'])<=h*60+30<T(st[k][-1]['arrival_time'])); print(h,dict(n))
t,st=day(['3','4'])
stops={s['stop_id']:s for s in R('stops.txt')}
sh=collections.defaultdict(list)
for x in R('shapes.txt'): sh[x['shape_id']].append((int(x['shape_pt_sequence']),float(x['shape_pt_lon']),float(x['shape_pt_lat'])))
used=sorted({s['stop_id'] for v in st.values() for s in v},key=int); si={s:i for i,s in enumerate(used)}
pats={};P=[];trips=[]
land_u=m.buffer(-.0006)
for k,x in t.items():
  ids=tuple(s['stop_id'] for s in st[k]); key=(x['route_id'],x['shape_id'],ids)
  if key not in pats:
    pts=[(a,b) for _,a,b in sorted(sh[x['shape_id']])]
    # snap each stop, in order, to nearest later shape vertex position
    pr=[(a*.758,b) for a,b in pts]; L=LineString(pr); cur=0;pos=[];err=0
    cum=[0]
    for a,b in zip(pr,pr[1:]):cum.append(cum[-1]+math.dist(a,b))
    for i in ids:
      s=(float(stops[i]['stop_lon'])*.758,float(stops[i]['stop_lat']))
      c=[(math.dist(s,p),j) for j,p in enumerate(pr) if j>=cur]; dm=min(c)[0]
      e,j=next(q for q in c if q[0]<=dm+.0004); cur=j;pos.append(j);err=max(err,e)
    if err>.002 or len(set(pos))<len(pos): print('SNAP',key,round(err*111000),pos)
    land_x=LineString(pts).intersection(land_u).length
    print(key[0],key[1],'pts',len(pts),'err m',round(err*111000),'over land deg',round(land_x,4))
    pats[key]=len(P);P.append([x['route_id'],fl(pts),pos,[si[i] for i in ids]])
  trips.append([pats[key],x['service_id']+'-'+x['block_id']+x['route_id'],[T(s['departure_time']) for s in st[k]]])
bk=sorted({q[1] for q in trips});
for q in trips:q[1]=bk.index(q[1])
trips.sort(key=lambda q:(q[1],q[2][0]))
out=dict(land=land,stops=[[stops[i]['stop_name'],*fl([(float(stops[i]['stop_lon']),float(stops[i]['stop_lat']))])] for i in used],pats=P,trips=trips,bridges=[fl(v) for v in br.values()])
json.dump(out,open(S+'/work/data.json','w'),separators=(',',':'));print(os.path.getsize(S+'/work/data.json'),len(trips),len(bk))
