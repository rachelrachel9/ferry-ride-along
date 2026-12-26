"""Builds ride/city.json and ride/harbor.json for the 3D page.
Usage: build_ride_data.py S out_dir   (S is the working directory described in CLAUDE.md)
Units: metres east (x) and south (z) of 74W 40.7N. Heights in metres."""
import csv,json,collections,math,sys,os,re
import shapefile
from shapely.geometry import shape,box,LineString,Point,Polygon,MultiPolygon
from shapely.ops import unary_union
from shapely import affinity
S,OUT=sys.argv[1:3]
MX,MZ=84394,111045
M=lambda g:affinity.affine_transform(g,[MX,0,0,-MZ,74*MX,40.7*MZ])
D=json.load(open(S+'/work/data.json'))
def polys(g):
  if g.is_empty: return []
  if g.geom_type=='Polygon': return [g]
  return [q for x in getattr(g,'geoms',[]) for q in polys(x)]
rnd=lambda c,k=1:[round(v,k) if k else round(v) for x,y in c for v in(x,y)]
# routes in metres
pats=[]
for r,f,pos,st in D['pats']:
  pats.append([r,[(f[i]*MX/1e4,-f[i+1]*MZ/1e4) for i in range(0,len(f),2)],pos,st])
lines=[LineString(p[1]) for p in pats]; R=unary_union(lines); near=R.buffer(1800).simplify(60)
# ---- land: fine beside the routes, coarse elsewhere
B=box(-74.27,40.49,-73.68,40.90); NY5={'061','047','081','085','005'}; other=[]
for s in shapefile.Reader(S+'/geo/cb.zip').iterShapeRecords():
  a=s.record.as_dict()
  if a['STATEFP'] in('34','36','09') and not(a['STATEFP']=='36' and a['COUNTYFP'] in NY5):
    q=shape(s.shape.__geo_interface__)
    if q.intersects(B): other.append(q.buffer(0).intersection(B))
nyc=[shape(f['geometry']).buffer(0) for f in json.load(open(S+'/geo/boro.json'))['features']]
CH=R.buffer(46) # clear channel, so boats never cut through a pier
raw=M(unary_union(nyc+other).buffer(.0002).buffer(-.0002).intersection(B))
fine=raw.simplify(4).buffer(0).intersection(near).difference(CH); far=raw.simplify(25).buffer(0).difference(near)
land=[p for p in polys(fine)+polys(far) if p.area>150]
lp=[[rnd(p.exterior.coords,0)]+[rnd(i.coords,0) for i in p.interiors if Polygon(i).area>300] for p in land]
print('land',len(lp),sum(len(r)//2 for p in lp for r in p))
landU=unary_union(land)
for p,l in zip(pats,lines): 
  x=l.intersection(landU.buffer(-3)).length
  if x>5: print('route over land',p[0],round(x),'m of',round(l.length))
# ---- parks
parks=[]
for x in json.load(open(S+'/ride3d/parks.json')):
  g=M(shape(x['multipolygon'])).buffer(0).simplify(12).intersection(landU)
  if g.distance(R)<4000: parks+=[p for p in polys(g) if p.area>4000]
print('parks',len(parks),sum(len(p.exterior.coords) for p in parks))
# ---- buildings
rows=[]
def add(g,h):
  g=M(g).buffer(0)
  for p in polys(g):
    d=p.distance(R)
    if d<48: continue
    if d>7000 and h<110: continue
    if d>2500 and h<45: continue
    if d>1200 and h<28: continue
    q=p.simplify(1.2 if d<700 else 3)
    if q.area<80 or q.geom_type!='Polygon': continue
    if q.length>0: rows.append((q,h,d))
for f in('near','tall'):
  for x in json.load(open(f'{S}/ride3d/{f}.json')): add(shape(x['the_geom']),float(x['height_roof'])*.3048)
n=len(rows)
num=lambda s:float(re.match(r'[\d.]+',s).group()) if re.match(r'[\d.]+',s or '') else 0
for e in json.load(open(S+'/ride3d/nj.json'))['elements']:
  t=e['tags'];h=num(t.get('height')) or num(t.get('building:levels'))*3.3
  g=[(p['lon'],p['lat']) for p in e.get('geometry',[])]
  if h>=12 and len(g)>3 and g[0]==g[-1] and sum(p[0] for p in g)/len(g)<-74.0217: add(Polygon(g),h)
print('buildings NYC',n,'NJ',len(rows)-n,'verts',sum(len(q.exterior.coords) for q,_,_ in rows))
print('tallest',[(round(h),round(q.area),round(q.centroid.x),round(q.centroid.y)) for q,h,d in sorted(rows,key=lambda r:-r[1])[:25]])
rows.sort(key=lambda r:(int(r[0].centroid.x//1500),int(r[0].centroid.y//1500)))
with open(OUT+'/city.json','w') as f:
  f.write('[\n'+',\n'.join(json.dumps([round(h)]+rnd(q.exterior.coords[:-1],0),separators=(',',':')) for q,h,_ in rows)+'\n]')
# ---- bridges: ends of the over-water part of the real centre line
g=collections.defaultdict(list)
for r in json.load(open(S+'/ride3d/bridges.json')):
  for l in r['the_geom']['coordinates']: g[r['full_street_name']].append(M(LineString(l)))
br={}
for k,ls in g.items():
  u=unary_union(ls);w=u.difference(landU)
  parts=[p for p in(w.geoms if hasattr(w,'geoms') else [w]) if p.length>60]
  pts=[c for p in parts for c in p.coords]
  under=[p for p in parts if p.distance(R)<1]
  if k.startswith('ROBERT'): pts=[c for p in under for c in p.coords]
  if len(pts)<2: print('bridge?',k,u.length);continue
  a,b=max(((a,b) for a in pts for b in pts),key=lambda q:math.dist(*q))
  br[k]=[rnd([a,b],0),round(math.dist(a,b))]; print(k,br[k],'routes under:',sorted({p[0] for p,l in zip(pats,lines) if l.distance(LineString([a,b]))<1}))
json.dump(dict(land=lp,parks=[rnd(p.exterior.coords,0) for p in parks],
  stops=[[s[0],round(s[1]*MX/1e4,1),round(-s[2]*MZ/1e4,1)] for s in D['stops']],
  pats=[[p[0],rnd(p[1]),p[2],p[3]] for p in pats],trips=D['trips'],bridges=br),open(OUT+'/harbor.json','w'),separators=(',',':'))
for f in('city','harbor'): print(f,os.path.getsize(f'{OUT}/{f}.json'))
