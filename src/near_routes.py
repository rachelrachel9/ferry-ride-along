import json,sys
from shapely.geometry import LineString,Point
from shapely.ops import unary_union
from shapely import affinity
d=json.load(open(sys.argv[1]))
ls=[]
for r,f,p,s in d['pats']: ls.append(LineString([(f[i]*.758,f[i+1]) for i in range(0,len(f),2)]))
u=unary_union(ls).buffer(float(sys.argv[2])/11.1).simplify(6)
u=affinity.scale(u,1/.758,1,origin=(0,0))
ps=u.geoms if u.geom_type=='MultiPolygon' else [u]
r=lambda c:'('+','.join(f'{x/1e4-74:.5f} {y/1e4+40.7:.5f}' for x,y in c)+')'
print('MULTIPOLYGON('+','.join('('+','.join([r(p.exterior.coords)]+[r(i.coords) for i in p.interiors])+')' for p in ps)+')',end='')
