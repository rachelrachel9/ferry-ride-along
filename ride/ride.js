// Timetable simulation, camera, light and controls for the 3D ride. Geometry lives in city.js.
{
const $ = i => document.getElementById(i), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, f) => a+(b-a)*f, TAU = Math.PI*2, RAD = Math.PI/180;
const esc = s => String(s).replace(/[&<>"']/g, c => '&#'+c.charCodeAt(0)+';');
const T0 = 285, T1 = 1310; // minutes after midnight
const ROUTES = { ER: ['East River', '#00839C'], AS: ['Astoria', '#FF6B00'], SB: ['South Brooklyn', '#FFD100'], SG: ['St. George', '#D0006F'], RS: ['Rockaway-Soundview', '#4E008E'] };
const fmt = m => { m = Math.floor(m+1e-6); const h = Math.floor(m/60); return [(h%12 || 12)+':'+String(m%60).padStart(2, '0'), h < 12 ? 'am' : 'pm']; }, clock = m => fmt(m).join(' ');
const main = document.querySelector('main'), view = $('view'), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let t = 446, rate = 10, playing = !reduced, ready = false, mode = 'ride', me = 0, narrow = false, W = 1, H = 1;

// ---- sun, for lower Manhattan on Jan 4
const LAT = 40.7*RAD, DEC = -22.7*RAD, NOON = 720;
const sinE = v => Math.sin(LAT)*Math.sin(DEC)+Math.cos(LAT)*Math.cos(DEC)*Math.cos((v-NOON)/4*RAD), elev = v => Math.asin(sinE(v))/RAD;
const HALF = Math.acos((Math.sin(-.83*RAD)-Math.sin(LAT)*Math.sin(DEC))/(Math.cos(LAT)*Math.cos(DEC)))/RAD*4, RISE = NOON-HALF, SET = NOON+HALF;
const sunDir = (v, minE = -90) => { const h = (v-NOON)/4*RAD, a = Math.atan2(Math.sin(h), Math.cos(h)*Math.sin(LAT)-Math.tan(DEC)*Math.cos(LAT)), e = Math.max(elev(v), minE)*RAD; return new THREE.Vector3(-Math.sin(a)*Math.cos(e), Math.sin(e), Math.cos(a)*Math.cos(e)); };
// rows: sun height, then water, land, park, sky top, sky low, sunlight, ambient
const PAL = [[-13, '#19242e', '#3c4146', '#303b34', '#0f162a', '#3e465b', '#b9c5e2', '#8390b2'], [-5, '#2b3645', '#49494d', '#3c4540', '#2f4062', '#b78880', '#b0adca', '#7d809f'], [0, '#515b61', '#a69a8d', '#878d76', '#627c9f', '#efba95', '#fdaf75', '#b1afbb'], [7, '#64777d', '#cbc7bd', '#aab19a', '#89a5bf', '#e7e8e5', '#fbe8cd', '#c1ccd7'], [20, '#677d82', '#d2cfc7', '#afb89f', '#84a4c2', '#e1e8eb', '#fdf6ea', '#cbd7e2']].map(r => [r[0], ...r.slice(1).map(c => new THREE.Color(c))]);
const palette = e => { let i = 0; while (i < PAL.length-2 && e > PAL[i+1][0]) i++; const a = PAL[i], b = PAL[i+1], f = clamp((e-a[0])/(b[0]-a[0]), 0, 1); return a.slice(1).map((c, k) => c.clone().lerp(b[k+1], f)); };

// ---- timetable
let D, pats, trips, blocks, load = [], PEAK = 1;
function smooth(p, keep) { // round the corners of a route, leaving docks where they are
  for (let pass = 0; pass < 3; pass++) {
    const o = [p[0]], k = [true];
    for (let i = 1; i < p.length-1; i++) {
      if (keep[i]) { o.push(p[i]); k.push(true); continue; }
      const cut = q => { const d = Math.hypot(q[0]-p[i][0], q[1]-p[i][1]), f = Math.min(.3, 170/(d*(pass+1))); return [mix(p[i][0], q[0], f), mix(p[i][1], q[1], f)]; };
      o.push(cut(p[i-1]), cut(p[i+1])); k.push(false, false);
    }
    o.push(p[p.length-1]); k.push(true); p = o; keep = k;
  }
  return [p, keep];
}
// The published route lines graze two bridge piers. Bend them into the main channel.
function clearPiers(p, keep) {
  for (const [tx, tz, ux, uz] of City.piers(D)) {
    const o = [p[0]], k = [keep[0]];
    for (let i = 1; i < p.length; i++) { const L = Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1]), n = Math.max(1, Math.ceil(L/15)); for (let j = 1; j <= n; j++) { const q = [mix(p[i-1][0], p[i][0], j/n), mix(p[i-1][1], p[i][1], j/n)]; if (j === n || Math.hypot(q[0]-tx, q[1]-tz) < 260) { o.push(q); k.push(j === n && keep[i]); } } }
    p = o.map((q, i) => { if (k[i]) return q; const a = (q[0]-tx)*ux+(q[1]-tz)*uz, v = (q[1]-tz)*ux-(q[0]-tx)*uz; if (a > 75 || a < -75) return q; const m = (75-a)*Math.exp(-((v/65)**2)); return [q[0]+ux*m, q[1]+uz*m]; }); keep = k;
  }
  return [p, keep];
}
function timetable() {
  pats = D.pats.map(([r, f, pos, stops]) => {
    const raw = []; for (let i = 0; i < f.length; i += 2) raw.push([f[i], f[i+1]]);
    const [p, keep] = clearPiers(...smooth(raw, raw.map((_, i) => pos.includes(i)))), c = [0];
    for (let i = 1; i < p.length; i++) c.push(c[i-1]+Math.hypot(p[i][0]-p[i-1][0], p[i][1]-p[i-1][1]));
    const at = keep.map((k, i) => k ? c[i] : -1).filter(v => v >= 0), ends = [0, ...pos.slice(1, -1), raw.length-1];
    return { r, p, c, at: at.length === stops.length ? at : ends.map((_, i) => at[i]), stops };
  });
  trips = D.trips.map(([p, b, s]) => ({ q: pats[p], b, s, a: s[0], z: s[s.length-1] }));
  blocks = []; for (const x of trips) (blocks[x.b] ??= []).push(x);
  for (let v = T0; v <= T1; v += 5) load.push(trips.filter(x => x.a <= v && v < x.z).length);
  PEAK = Math.max(...load);
}
const along = (q, d) => { const c = q.c; d = clamp(d, 0, c[c.length-1]); let a = 1, b = c.length-1; while (a < b) { const m = (a+b) >> 1; c[m] < d ? a = m+1 : b = m; } const f = (d-c[a-1])/(c[a]-c[a-1] || 1); return [mix(q.p[a-1][0], q.p[a][0], f), mix(q.p[a-1][1], q.p[a][1], f)]; };
const glide = f => { const r = .16, k = 1/(1-r); return f < r ? k*f*f/(2*r) : f > 1-r ? 1-k*(1-f)**2/(2*r) : k*(f-r/2); }; // speed up, cruise, slow down
const dist = (x, v) => { const s = x.s, at = x.q.at; if (v <= s[0]) return at[0]; for (let i = 1; i < s.length; i++) if (v < s[i]) return mix(at[i-1], at[i], glide(clamp((v-s[i-1]-.25)/Math.max(.5, s[i]-s[i-1]-.6), 0, 1))); return at[at.length-1]; };
// what boat b is doing at time v
function state(b, v) {
  const l = blocks[b]; let prev = null;
  for (const x of l) { if (v < x.a) return { x: prev && v-prev.z < x.a-v ? prev : x, moving: false, next: x, prev }; if (v < x.z) return { x, moving: true }; prev = x; }
  return { x: prev, moving: false, next: null, prev };
}
// ---- keeping boats apart. The timetable has no berths or lanes, so these are made up, for the whole day, before it starts
const spot = (x, v, b) => { // on the route at time v, keeping right in one of three lanes
  const d = dist(x, v), q = x.q, L = q.c[q.c.length-1], p = along(q, d), A = along(q, Math.max(0, d-28)), B = along(q, Math.min(L, d+28)), h = Math.atan2(B[1]-A[1], B[0]-A[0]), off = 14+(b%3)*9;
  return { d, h, x: p[0]-Math.sin(h)*off, z: p[1]+Math.cos(h)*off };
};
const ease = f => f*f*(3-2*f), turned = a => Math.atan2(Math.sin(a), Math.cos(a));
function base(s, v, b) { // the same, turning round halfway through a wait
  if (!s.moving && s.prev && s.next) {
    const m = (s.prev.z+s.next.a)/2, w = Math.min(1, (s.next.a-s.prev.z)*.45);
    if (w > 0 && Math.abs(v-m) < w) { const f = ease((v-m+w)/(2*w)), A = spot(s.prev, s.prev.z, b), B = spot(s.next, s.next.a, b); return { d: s.x === s.prev ? A.d : B.d, h: A.h+turned(B.h-A.h)*f, x: mix(A.x, B.x, f), z: mix(A.z, B.z, f) }; }
  }
  return spot(s.x, v, b);
}
const seen = (s, v) => s.moving || (s.prev && v-s.prev.z < 25) || (s.next && s.next.a-v < 8); // boats on a long break are not drawn
const STEP = .05, STEPS = Math.round((T1-T0)/STEP)+1; let drift = []; // drift: metres each boat gives way, east and south, at each step
const slip = (b, v) => { const o = drift[b]; if (!o) return [0, 0]; const f = clamp((v-T0)/STEP, 0, STEPS-1.001), i = Math.floor(f), r = f-i; return [mix(o[2*i], o[2*i+2], r), mix(o[2*i+1], o[2*i+3], r)]; };
function pose(s, v, b) { const p = base(s, v, b), [x, z] = slip(b, v); p.x += x; p.z += z; return p; }
let quay = []; // where each landing is drawn: x, z, angle
let slant = []; // the angle of each landing: in line with the boats that call there
function landings() {
  const seenAt = D.stops.map(() => []);
  for (const x of trips) x.q.stops.forEach((i, j) => { const q = x.q, d = q.at[j], A = along(q, d-28), B = along(q, d+28); seenAt[i].push(Math.atan2(B[1]-A[1], B[0]-A[0])); });
  slant = seenAt.map(l => { let best = 0, low = 1e9; for (let a = 0; a < Math.PI; a += Math.PI/36) { const c = l.reduce((n, h) => n+Math.abs(Math.sin(h-a)), 0); if (c < low) { low = c; best = a; } } return best; });
}
function berths() {
  landings();
  const n = blocks.length, F = () => Array.from({ length: n }, () => new Float32Array(STEPS)), X = F(), Z = F(), C = F(), N = F(), R = F(), on = Array.from({ length: n }, () => new Uint8Array(STEPS)); drift = Array.from({ length: n }, () => new Float32Array(STEPS*2));
  for (let b = 0; b < n; b++) for (let k = 0; k < STEPS; k++) { const v = T0+k*STEP, s = state(b, v), p = base(s, v, b); X[b][k] = p.x; Z[b][k] = p.z; C[b][k] = Math.cos(p.h); N[b][k] = Math.sin(p.h); on[b][k] = seen(s, v) ? 1 : 0; if (k) R[b][k] = R[b][k-1] = Math.min(24, Math.hypot(p.x-X[b][k-1], p.z-Z[b][k-1])/2); }
  const LONG = 14.5, WIDE = 6.2; // half a hull, with room to spare; R adds the distance covered in one step
  const hit = (a, ax, az, b, k) => {
    const dx = X[b][k]+drift[b][2*k]-ax, dz = Z[b][k]+drift[b][2*k+1]-az, la = LONG+R[a][k], lb = LONG+R[b][k]; if (dx*dx+dz*dz > (la+lb+13)**2) return false;
    const ca = C[a][k], na = N[a][k], cb = C[b][k], nb = N[b][k], c = Math.abs(ca*cb+na*nb), s = Math.abs(ca*nb-na*cb);
    return Math.abs(dx*ca+dz*na) < la+lb*c+WIDE*s && Math.abs(dz*ca-dx*na) < WIDE+lb*s+WIDE*c && Math.abs(dx*cb+dz*nb) < lb+la*c+WIDE*s && Math.abs(dz*cb-dx*nb) < WIDE+la*s+WIDE*c;
  };
  const ports = D.stops.map(([, x, z], i) => [x, z, Math.cos(slant[i]), Math.sin(slant[i])]);
  const touch = ([px, pz, cb, nb], x, z, ca, na) => { // boat against a landing, 30 by 12 m
    const dx = px-x, dz = pz-z; if (dx*dx+dz*dz > 2500) return false; const c = Math.abs(ca*cb+na*nb), s = Math.abs(ca*nb-na*cb);
    return Math.abs(dx*ca+dz*na) < LONG+15*c+6*s && Math.abs(dz*ca-dx*na) < WIDE+15*s+6*c && Math.abs(dx*cb+dz*nb) < 15+LONG*c+WIDE*s && Math.abs(dz*cb-dx*nb) < 6+LONG*s+WIDE*c; };
  const bumps = (b, k, x, z) => { for (const q of ports) if (touch(q, x, z, C[b][k], N[b][k])) return true; return false; };
  const cells = new Map(), dry = (x, z) => { const i = Math.round(x/6), j = Math.round(z/6), k = i*100003+j; let v = cells.get(k); if (v === undefined) cells.set(k, v = City.onLand(D, i*6, j*6)); return v; };
  const aground = (b, k, x, z) => { let c = 0; for (const e of [-13, 0, 13]) if (dry(x+C[b][k]*e, z+N[b][k]*e)) c++; return c; };
  const bump = (k, a, z, r) => k < a ? ease(clamp((k-a+r)/r, 0, 1)) : k > z ? ease(clamp((z+r-k)/r, 0, 1)) : 1;
  // move boat b aside from step a to step z, by the shortest way that is clear of boats and land
  const yieldTo = (b, a, z, all) => {
    const m = (a+z) >> 1, c = C[b][m], s = N[b][m]; let best = null;
    for (let far = 8; far <= 112 && !(best && !best.bad); far += 8) for (const [u, w] of [[0, 1], [0, -1], [-1, 0], [1, 0], [-.7, .7], [-.7, -.7], [.7, .7], [.7, -.7]]) {
      const dx = (c*u-s*w)*far, dz = (s*u+c*w)*far, r = Math.ceil(Math.max(.4, far/90)/STEP), lo = Math.max(0, a-r), hi = Math.min(STEPS-1, z+r), skip = Math.max(1, Math.floor((hi-lo)/400)); let bad = 0;
      for (let k = lo; k <= hi; k += skip) { if (!all && !on[b][k]) continue; const f = bump(k, a, z, r), x0 = X[b][k]+drift[b][2*k], z0 = Z[b][k]+drift[b][2*k+1], x = x0+dx*f, y = z0+dz*f; for (let q = 0; q < n; q++) if (q !== b && on[q][k] && hit(b, x, y, q, k)) bad += 1; if (bumps(b, k, x, y)) bad += 1; if ((k-lo)/skip%3 === 0) bad += 3*aground(b, k, x, y); if (best && bad >= best.bad) break; }
      if (!best || bad < best.bad) best = { bad, far, dx, dz, r }; if (!bad) break;
    }
    return best;
  };
  let tick = 0; const moved = new Int32Array(n).fill(1), clean = new Int32Array(n*n); // skip pairs that are clear and have not moved since
  const apply = (b, a, z, m) => { moved[b] = ++tick+1; for (let k = Math.max(0, a-m.r); k <= Math.min(STEPS-1, z+m.r); k++) { const f = bump(k, a, z, m.r); drift[b][2*k] += m.dx*f; drift[b][2*k+1] += m.dz*f; } };
  let left = 0;
  for (let pass = 0; pass < 8; pass++) {
    left = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (Math.max(moved[i], moved[j]) > clean[i*n+j]) { const at = tick+1; let ok = true; for (let k = 0; k < STEPS; k++) {
      if (!on[i][k] || !on[j][k] || !hit(i, X[i][k]+drift[i][2*k], Z[i][k]+drift[i][2*k+1], j, k)) continue;
      const a = k; while (k+1 < STEPS && on[i][k+1] && on[j][k+1] && hit(i, X[i][k+1]+drift[i][2*k+2], Z[i][k+1]+drift[i][2*k+3], j, k+1)) k++;
      const p = yieldTo(i, a, k), q = yieldTo(j, a, k); left++; ok = false; if (p.bad*200+p.far <= q.bad*200+q.far) apply(i, a, k, p); else apply(j, a, k, q);
    } if (ok) clean[i*n+j] = at; }
    const wrong = (b, k) => { const x = X[b][k]+drift[b][2*k], z = Z[b][k]+drift[b][2*k+1]; return on[b][k] && (bumps(b, k, x, z) || aground(b, k, x, z)); };
    if (pass < 5) for (let b = 0; b < n; b++) for (let k = 0; k < STEPS; k++) if (wrong(b, k)) { const a = k; while (k+1 < STEPS && wrong(b, k+1)) k++; const m = yieldTo(b, a, k); if (!m.bad || pass > 2 && m.bad < k-a+1) { apply(b, a, k, m); left++; } }
    if (!left) break;
  }
  // a landing that boats still brush against moves aside, up to 45 m, to the nearest spot they all clear
  ports.forEach((q, i) => {
    const near = new Map(); let hits = 0;
    for (let b = 0; b < n; b++) for (let k = 0; k < STEPS; k++) if (on[b][k]) { const x = X[b][k]+drift[b][2*k], z = Z[b][k]+drift[b][2*k+1]; if (Math.abs(x-q[0]) < 95 && Math.abs(z-q[1]) < 95) { const w = [Math.round(x), Math.round(z), Math.round(Math.atan2(N[b][k], C[b][k])*20)].join(), o = near.get(w); if (o) o[4]++; else near.set(w, [x, z, C[b][k], N[b][k], 1]); if (touch(q, x, z, C[b][k], N[b][k])) hits++; } }
    const all = [...near.values()]; let low = hits;
    for (let far = 0; far <= 45 && low; far += 5) for (let u = 0; u < (far ? 16 : 1) && low; u++) for (let a = 0; a < 12 && low; a++) {
      const h = slant[i]+a*Math.PI/12, c = [D.stops[i][1]+Math.cos(u*Math.PI/8)*far, D.stops[i][2]+Math.sin(u*Math.PI/8)*far, Math.cos(h), Math.sin(h)]; let bad = 0;
      for (const o of all) if (touch(c, ...o)) { bad += o[4]; if (bad >= low) break; } if (bad < low) { low = bad; ports[i] = c; }
    }
  });
  quay = ports.map(([x, z, c, s]) => [x, z, Math.atan2(s, c)]);
  // you can still be aboard a boat on a long break, so park it clear of everyone
  for (let b = 0; b < n; b++) for (let k = 0; k < STEPS; k++) if (!on[b][k]) { const a = k; while (k+1 < STEPS && !on[b][k+1]) k++; const e = Math.min(30, (k-a) >> 2), lo = a ? a+e : a, hi = k < STEPS-1 ? k-e : k, m = yieldTo(b, lo, hi, true); m.r = Math.min(m.r, e); if (m.r > 0) apply(b, lo, hi, m); }
  return left;
}

// ---- scene
let renderer, scene, cam, sun, hemi, sky, water, landMat, parkMat, marks = [], boats = [], shadowOn = true, quality = 1.5;
const wrap = a => { a %= TAU; return a > Math.PI ? a-TAU : a < -Math.PI ? a+TAU : a; };
function setup() {
  renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  scene = new THREE.Scene(); scene.fog = new THREE.Fog('#fff', 2500, 20000); cam = new THREE.PerspectiveCamera(52, 1, 3, 60000);
  hemi = new THREE.HemisphereLight('#fff', '#fff', 1.6); sun = new THREE.DirectionalLight('#fff', 3); sun.castShadow = true;
  const small = Math.min(innerWidth, innerHeight) < 500; sun.shadow.mapSize.setScalar(small ? 1024 : 2048); sun.shadow.normalBias = 1.2; sun.shadow.bias = -.0006;
  scene.add(hemi, sun, sun.target); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  sky = new THREE.Mesh(new THREE.SphereGeometry(40000, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, sd: { value: new THREE.Vector3() }, md: { value: new THREE.Vector3() }, sc: { value: new THREE.Color() }, night: { value: 0 }, stars: { value: 0 } },
    vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform vec3 top,low,sd,md,sc;uniform float night,stars;
      float h(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}
      float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(vec3(i,1.)),h(vec3(i+vec2(1,0),1.)),f.x),mix(h(vec3(i+vec2(0,1),1.)),h(vec3(i+vec2(1,1),1.)),f.x),f.y);}
      void main(){vec3 n=normalize(d);vec3 c=mix(low,top,pow(clamp(n.y*1.7,0.,1.),.6));float s=dot(n,sd);
        c+=sc*(pow(max(s,0.),18.)*.22+pow(max(s,0.),400.)*.5)*(1.-night);c=mix(c,sc*1.6,smoothstep(.99955,.9997,s)*step(-.01,n.y));
        float m=dot(n,md);c=mix(c,vec3(.93,.92,1.),smoothstep(.99965,.99975,m)*night);c+=vec3(.5,.55,.8)*pow(max(m,0.),120.)*.25*night;
        vec3 g=floor(n*170.);vec3 f=fract(n*170.)-.5;c+=step(.988,h(g))*smoothstep(.32,.0,length(f))*stars*smoothstep(.02,.3,n.y)*.9;
        vec2 q=n.xz/max(n.y+.09,.02)*1.1;float cl=0.,w=.5;for(int i=0;i<5;i++){cl+=w*vn(q);q=q*2.07+3.1;w*=.5;} // clouds
        cl=smoothstep(.47,.78,cl)*smoothstep(.0,.16,n.y);c=mix(c,mix(low*1.08,sc,.42)*(1.-night*.75),cl*.6);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
  const wm = new THREE.MeshPhongMaterial({ color: '#fff', shininess: 220, specular: '#ffffff' }); wm.userData = { time: { value: 0 }, skyc: { value: new THREE.Color() } };
  wm.onBeforeCompile = s => {
    s.uniforms.uTime = wm.userData.time; s.uniforms.uSky = wm.userData.skyc;
    s.vertexShader = 'varying vec3 vP;\n'+s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = `varying vec3 vP;uniform float uTime;uniform vec3 uSky;
      float wh(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
      float wn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(wh(i),wh(i+vec2(1,0)),f.x),mix(wh(i+vec2(0,1)),wh(i+vec2(1,1)),f.x),f.y);}
      float sea(vec2 p){return wn(p*.045+uTime*.12)*2.2+wn(p*.13-uTime*vec2(.25,.17))*1.+wn(p*.42+uTime*vec2(.5,-.4))*.36;}\n`+s.fragmentShader
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        float far=length(vP-cameraPosition),k=1./(1.+far*.0022),e=.6+far*.004;float s0=sea(vP.xz);
        vec3 wN=normalize(vec3((s0-sea(vP.xz+vec2(e,0.)))/e*k*.95,1.,(s0-sea(vP.xz+vec2(0.,e)))/e*k*.95));normal=normalize((viewMatrix*vec4(wN,0.)).xyz);`)
      .replace('#include <opaque_fragment>', `float fr=pow(1.-clamp(dot(normalize(cameraPosition-vP),wN),0.,1.),4.);outgoingLight=mix(outgoingLight,uSky,clamp(.06+fr*.75,0.,.8));
        #include <opaque_fragment>`);
  };
  water = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000), wm); water.rotation.x = -Math.PI/2; water.receiveShadow = true; scene.add(water);
  landMat = new THREE.MeshLambertMaterial(); parkMat = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }); City.fading(parkMat, 'mix(uLand,diffuseColor.rgb,.2)');
}

const WN = 26; // points along a wake
function makeWake() {
  const g = new THREE.BufferGeometry(), a = new Float32Array(WN*4), I = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(WN*2*3), 3)); 
  for (let i = 0; i < WN; i++) { a[i*4] = 0; a[i*4+1] = i/(WN-1); a[i*4+2] = 1; a[i*4+3] = i/(WN-1); if (i < WN-1) I.push(i*2, i*2+1, i*2+2, i*2+1, i*2+3, i*2+2); }
  g.setAttribute('uv', new THREE.BufferAttribute(a, 2)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -12, uniforms: { k: { value: 0 }, c: { value: new THREE.Color() }, time: { value: 0 } },
    vertexShader: 'varying vec2 q;varying vec3 w;void main(){q=uv;w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 q;varying vec3 w;uniform float k,time;uniform vec3 c;float h(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){float s=abs(q.x*2.-1.),edge=smoothstep(.55,.9,s)*smoothstep(1.,.93,s),core=smoothstep(.55-q.y*.25,.0,s)*(1.-q.y);
        float foam=(edge*.75+core)*(.45+.75*n(w.xz*.7))*pow(1.-q.y,1.3);gl_FragColor=vec4(c,clamp(foam*k,0.,.9));
        #include <colorspace_fragment>
      }` }));
  m.frustumCulled = false; return m;
}
function updateWake(b, s, p) { // follows the path the boat really took, sideways moves included
  const w = b.wake, a = w.geometry.attributes.position.array, q = s.x.q, reach = Math.min(300, p.d), off = 14+(b.id%3)*9, speed = Math.max(60, (dist(s.x, t+.02)-dist(s.x, t-.02))/.04);
  for (let i = 0; i < WN; i++) {
    const f = i/(WN-1), d = p.d-f*reach+4*(1-f), c = along(q, d), A = along(q, Math.max(0, d-28)), B = along(q, d+28), h = Math.atan2(B[1]-A[1], B[0]-A[0]), wd = 4.5+f*reach*.085, o = slip(b.id, t-f*reach/speed);
    const x = c[0]-Math.sin(h)*off+o[0], z = c[1]+Math.cos(h)*off+o[1]; a.set([x-Math.sin(h)*wd, .35, z+Math.cos(h)*wd, x+Math.sin(h)*wd, .35, z-Math.cos(h)*wd], i*6);
  }
  w.geometry.attributes.position.needsUpdate = true;
}

// ---- interface
const plate = '#f6d765', trip = $('trip'), tags = $('tags');
$('speed').innerHTML = '<span aria-hidden="true">Speed</span>' + [[1, '1×'], [10, '10×'], [40, '40×']].map(([v, n]) => `<button type="button" data-v="${v}" aria-pressed="${v === rate}">${n}</button>`).join('');
let shown = '', pins = [], labels = [];
const name = i => D.stops[i][0].replace('Midtown West 39th St-Pier 79', 'Midtown West').replace('Battery Park City/Vesey St.', 'Battery Park City');
let press = false; trip.addEventListener('pointerdown', () => press = true); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => setTimeout(() => press = false)); // a repaint mid-press would lose the click
const paint = h => { if (press) return; if (narrow) h += `<p class="foot">From the timetable, not live. Unofficial.</p>`; if (h !== shown) { const f = document.activeElement?.id, y = $('list')?.scrollTop; trip.innerHTML = shown = h; if (f && trip.querySelector('#'+CSS.escape(f))) $(f).focus(); if (y && $('list')) $('list').scrollTop = y; } };
const hull = r => `<i class="hull" style="background:${ROUTES[r][1]}"></i>`;
function panel() {
  if (mode === 'all') {
    const l = blocks.map((_, b) => [b, state(b, t)]).filter(([, s]) => s.moving);
    const first = trips.reduce((a, b) => b.a < a.a ? b : a);
    paint(l.length ? `<h2>${l.length} ${l.length === 1 ? 'boat' : 'boats'} running</h2><p>Pick one to ride.</p><ul id="list">${l.sort((a, b) => a[1].x.q.r < b[1].x.q.r ? -1 : 1).map(([b, s]) => { const i = s.x.s.findIndex(v => v > t); return `<li><button id="b${b}" data-b="${b}">${hull(s.x.q.r)}<span>${esc(name(s.x.q.stops.at(-1)))}<br><small>${ROUTES[s.x.q.r][0]}, next ${esc(name(s.x.q.stops[i]))}</small></span><small>${clock(s.x.s[i])}</small></button></li>`; }).join('')}</ul>`
      : t < first.a ? `<h2>No boats out yet</h2><p>The first leaves ${esc(name(first.q.stops[0]))} at ${clock(first.a)}.</p><button id="skip" data-t="${first.a-.5}" data-b="${first.b}">Go to first boat</button>`
      : '<h2>No boats out</h2><p>Service is over for the night. Drag the moon back to see boats.</p>');
    return;
  }
  const s = state(me, t), x = s.x, r = x.q.r;
  if (!s.moving) {
    const n = s.next, where = esc(name(n ? (s.prev && s.x === s.prev ? s.prev.q.stops.at(-1) : n.q.stops[0]) : x.q.stops.at(-1)));
    paint(`<p>${hull(r)}${ROUTES[r][0]}</p><h2>At ${where}</h2>` + (n ? `<p>Leaves for ${esc(name(n.q.stops.at(-1)))} at ${clock(n.a)}.</p>${n.a-t > 1 ? `<button id="skip" data-t="${n.a-.2}">Skip to departure</button>` : ''}` : '<p>This boat is done for the day.</p><button id="pick">Pick another boat</button>'));
    return;
  }
  const i = x.s.findIndex(v => v > t), m = Math.max(1, Math.ceil(x.s[i]-t)), L = x.q.at.at(-1), d = dist(x, t);
  paint(`<p>${hull(r)}${ROUTES[r][0]} to ${esc(name(x.q.stops.at(-1)))}</p><h2>${esc(name(x.q.stops[i]))}</h2><p>Next stop, ${clock(x.s[i])} (${m} min)</p><div id="line" aria-hidden="true">${x.q.at.map((a, k) => `<i class="${k < i ? 'done' : ''}" style="left:${(a/L*100).toFixed(1)}%"></i>`).join('')}<b style="left:${(d/L*100).toFixed(1)}%;background:${ROUTES[r][1]}"></b></div>`);
}
const look = { yaw: .32, pitch: .13, dist: 74 }, orbit = { yaw: -.12, pitch: .62, dist: 18500 };
const setMode = m => { mode = m; $('all').textContent = m === 'all' ? 'Back to my boat' : 'Boat map'; $('other').hidden = m === 'all'; tags.dataset.mode = m; snap = true; };
const board = b => { me = b; look.yaw = .32; look.pitch = .13; look.dist = 74; setMode('ride'); };
const setPlay = v => { playing = v; $('play').textContent = v ? 'Pause' : 'Play'; };
$('all').onclick = () => setMode(mode === 'all' ? 'ride' : 'all');
$('ahead').onclick = () => mode === 'ride' ? Object.assign(look, { yaw: .32, pitch: .13, dist: 74 }) : Object.assign(orbit, { yaw: -.12, pitch: .62, dist: 18500 });
$('other').onclick = () => { for (let k = 1; k <= blocks.length; k++) { const b = (me+k) % blocks.length; if (state(b, t).moving) return board(b); } setMode('all'); };
// home screen: explains the page, with the harbor moving at true speed behind it
let home = true;
const setHome = v => { home = v; main.classList.toggle('home', v); $('home').hidden = !v; for (const id of ['view', 'tags', 'head', 'tools', 'turn', 'trip', 'info', 'sky']) $(id).inert = v; if (ready) $(v ? 'start' : 'about').focus({ preventScroll: true }); };
setHome(true);
$('start').onclick = () => setHome(false); $('choose').onclick = () => { setMode('all'); setHome(false); }; $('about').onclick = () => setHome(true);
addEventListener('keydown', e => { if (e.key === 'Escape' && home && ready) setHome(false); });
$('play').onclick = () => { if (!playing && t >= T1) t = T0; setPlay(!playing); };
$('speed').onclick = e => { const v = +e.target.dataset.v; if (!v) return; rate = v; for (const b of $('speed').children) b.setAttribute('aria-pressed', +b.dataset.v === v); };
trip.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.t) { t = +b.dataset.t; if (b.dataset.b) board(+b.dataset.b); } else if (b.dataset.b) board(+b.dataset.b); else if (b.id === 'pick') setMode('all'); };
tags.onclick = e => { const b = e.target.closest('.pin'); if (b) board(+b.dataset.b); };

const ptr = new Map(); let pinch = 0;
view.addEventListener('pointerdown', e => { ptr.set(e.pointerId, [e.clientX, e.clientY]); view.setPointerCapture(e.pointerId); pinch = 0; });
view.addEventListener('pointermove', e => {
  const p = ptr.get(e.pointerId); if (!p) return; const o = mode === 'ride' ? look : orbit, dx = e.clientX-p[0], dy = e.clientY-p[1]; ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptr.size === 1) { o.yaw -= dx*.0055; o.pitch = clamp(o.pitch+dy*.004, mode === 'ride' ? .02 : .12, 1.45); }
  else { const [a, b] = [...ptr.values()], d = Math.hypot(a[0]-b[0], a[1]-b[1]); if (pinch) zoom(pinch/d); pinch = d; }
});
for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, e => { ptr.delete(e.pointerId); pinch = 0; });
const zoom = f => { if (mode === 'ride') look.dist = clamp(look.dist*f, 26, 900); else orbit.dist = clamp(orbit.dist*f, 1500, 30000); };
// view buttons: hold to keep moving, or press once with the keyboard for a step
const MOVES = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1], in: 1, out: -1 }; let held = null;
const nudge = (k, s) => { const m = MOVES[k], o = mode === 'ride' ? look : orbit; if (m.length) { o.yaw += m[0]*s*1.3; o.pitch = clamp(o.pitch+m[1]*s*.7, mode === 'ride' ? .02 : .12, 1.45); } else zoom(Math.exp(-m*s*1.3)); };
$('turn').addEventListener('pointerdown', e => { const b = e.target.closest('[data-k]'); if (b && e.button === 0) { held = b.dataset.k; nudge(held, .06); } });
for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, () => held = null);
$('turn').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b && e.detail === 0) nudge(b.dataset.k, .2); });
$('turn').addEventListener('contextmenu', e => e.preventDefault());
const info = v => { $('info').classList.toggle('open', v); $('info').classList.toggle('shut', !v && $('info').matches(':hover,:focus-within')); $('i').setAttribute('aria-expanded', v); };
$('i').onclick = () => info(!$('info').classList.contains('open')); $('info').addEventListener('pointerleave', () => $('info').classList.remove('shut')); $('i').addEventListener('blur', () => $('info').classList.remove('shut'));
addEventListener('pointerdown', e => { if (!e.target.closest('#info')) info(false); }); addEventListener('keydown', e => { if (e.key === 'Escape') info(false); });
view.addEventListener('keydown', e => {
  const o = mode === 'ride' ? look : orbit, d = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .06], ArrowDown: [0, -.06] }[e.key];
  if (d) { o.yaw += d[0]; o.pitch = clamp(o.pitch+d[1], mode === 'ride' ? .02 : .12, 1.45); } else if (e.key === '+' || e.key === '=') zoom(.85); else if (e.key === '-') zoom(1/.85); else return;
  e.preventDefault();
});
view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -80, 80)*.0025)); }, { passive: false });

// ---- sky strip
const strip = $('sky'), arc = $('arc'), s2 = arc.getContext('2d'), knob = $('sun'); let SW = 1, SH = 1, drag = false, used = false, dirty = true;
const PAD = () => narrow ? 26 : 44, X = v => PAD()+(v-T0)/(T1-T0)*(SW-2*PAD());
const orb = v => { const day = v > RISE && v < SET, hor = SH*.52; const f = day ? Math.sin((v-RISE)/(SET-RISE)*Math.PI) : .8*Math.sin(clamp((v < RISE ? RISE-v : v-SET)/330, 0, 1)*Math.PI*.8); return { day, x: X(v), y: mix(hor, 24, f) }; };
function drawStrip(c, e) {
  const [wa, , , top, low] = c, css = q => '#'+q.getHexString(), dark = e < -1.35, ink = dark ? '#fff' : '#0c1218', o = orb(t);
  const g = s2.createLinearGradient(0, 0, 0, SH*.8); g.addColorStop(0, css(top)); g.addColorStop(1, css(low)); s2.fillStyle = g; s2.fillRect(0, 0, SW, SH);
  s2.globalAlpha = .45; s2.strokeStyle = ink; s2.lineWidth = 1.5; s2.setLineDash([2, 6]); s2.beginPath(); for (let v = T0; v <= T1; v += 5) { const q = orb(v); v === T0 ? s2.moveTo(q.x, q.y) : s2.lineTo(q.x, q.y); } s2.stroke(); s2.setLineDash([]);
  s2.globalAlpha = .3; s2.fillStyle = o.day ? '#fff0aa' : '#fff'; s2.beginPath(); s2.arc(o.x, o.y, 23, 0, TAU); s2.fill(); s2.globalAlpha = 1;
  s2.fillStyle = o.day ? (e < 5 ? '#ff5a3c' : '#ffd21f') : '#f4f1ff'; s2.beginPath(); s2.arc(o.x, o.y, 15, 0, TAU); s2.fill();
  if (!o.day) { s2.fillStyle = 'rgba(120,115,170,.45)'; for (const [a, b, r] of [[-5, -4, 3.5], [5, 2, 4], [-2, 7, 2.2]]) { s2.beginPath(); s2.arc(o.x+a, o.y+b, r, 0, TAU); s2.fill(); } }
  const base = SH-22, h = SH*.24; s2.beginPath(); s2.moveTo(0, SH); s2.lineTo(0, base); load.forEach((v, i) => s2.lineTo(X(T0+i*5), base-v/PEAK*h)); s2.lineTo(SW, base); s2.lineTo(SW, SH); s2.fillStyle = dark ? css(wa.clone().lerp(new THREE.Color('#ffffff'), .14)) : css(wa.clone().lerp(new THREE.Color('#0c1218'), .45)); s2.fill();
  s2.fillStyle = '#fff'; s2.font = '600 13px "Hanken Grotesk",sans-serif'; s2.textAlign = 'center'; for (let q = 6; q <= 21; q += narrow ? 3 : 1) s2.fillText((q%12 || 12)+' '+(q < 12 ? 'am' : 'pm'), X(q*60), SH-7);
  if (!used) { const right = o.x < SW/2; s2.fillStyle = ink; s2.font = '600 15px "Hanken Grotesk",sans-serif'; s2.textAlign = right ? 'left' : 'right'; s2.fillText(o.day ? 'Drag the sun' : 'Drag the moon', o.x+(right ? 28 : -28), Math.max(16, o.y-18)); }
  knob.style.left = o.x+'px'; knob.style.top = o.y+'px'; knob.setAttribute('aria-valuenow', Math.round(t)); knob.setAttribute('aria-valuetext', clock(t));
}
const moveT = e => { t = clamp(T0+(e.clientX-strip.getBoundingClientRect().left-PAD())/(SW-2*PAD())*(T1-T0), T0, T1); };
strip.addEventListener('pointerdown', e => { drag = used = true; strip.setPointerCapture(e.pointerId); moveT(e); }); strip.addEventListener('pointermove', e => { if (drag) moveT(e); });
for (const n of ['pointerup', 'pointercancel']) strip.addEventListener(n, () => drag = false);
knob.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 60, PageDown: -60 }[e.key], v = e.key === 'Home' ? T0 : e.key === 'End' ? T1 : d ? t+d : null; if (v === null) return; e.preventDefault(); used = true; t = clamp(v, T0, T1); });

function resize() {
  W = main.clientWidth; H = main.clientHeight; narrow = W < 820; SW = W; SH = strip.clientHeight; const r = Math.min(devicePixelRatio || 1, 2); arc.width = SW*r; arc.height = SH*r; s2.setTransform(r, 0, 0, r, 0, 0);
  if (renderer) { renderer.setPixelRatio(Math.min(devicePixelRatio || 1, quality)); renderer.setSize(W, H, false); cam.aspect = W/H; cam.fov = narrow ? 64 : 52; cam.updateProjectionMatrix(); }
}

// ---- each frame
let snap = true, camH = 0, camLift = 0, last = 0, slow = 0, lastStrip = -1; const V = new THREE.Vector3(), tgt = new THREE.Vector3();
function place(dt) {
  const s = state(me, t), p = pose(s, t, me), b = boats[me]; let o, far;
  if (mode === 'ride') {
    if (snap) camH = p.h; camH += wrap(p.h-camH)*(1-Math.exp(-dt*1.6)); o = look; const a = camH+Math.PI+o.yaw, hd = Math.cos(o.pitch)*o.dist;
    tgt.set(p.x, 9, p.z); let y = 9+Math.sin(o.pitch)*o.dist; const x = p.x+Math.cos(a)*hd, z = p.z+Math.sin(a)*hd; let need = 0;
    for (let f = .35; f <= 1.001; f += .13) { const h = City.heightAt(mix(p.x, x, f), mix(p.z, z, f)); if (h) need = Math.max(need, 9+(h+8-9)/f-y); }
    need = clamp(need, 0, 260); camLift = snap ? need : mix(camLift, need, 1-Math.exp(-dt*(need > camLift ? 5 : 1.2)));
    cam.position.set(x, y+camLift, z); const ahead = 26*Math.max(0, Math.cos(o.yaw)); cam.lookAt(p.x+Math.cos(camH)*ahead, 13, p.z+Math.sin(camH)*ahead); cam.near = 3; far = 1;
  } else {
    o = orbit; const f = narrow ? 1.5 : 1; tgt.set(2900, 0, -900); const D2 = o.dist*f;
    cam.position.set(tgt.x+Math.sin(o.yaw)*Math.cos(o.pitch)*D2, Math.sin(o.pitch)*D2, tgt.z+Math.cos(o.yaw)*Math.cos(o.pitch)*D2); cam.lookAt(tgt); cam.near = o.dist/40; far = 6;
  }
  scene.fog.near = 1400*far; scene.fog.far = 12000*far; const left = narrow && W < H ? 0 : mode === 'ride' ? 90 : 190, low = strip.clientHeight+(narrow && W < H ? trip.offsetHeight : 0); // centre the view in the space the panels leave
  cam.setViewOffset(W, H, -left, low/2, W, H); snap = false;
}
function light(e, c) {
  const [wa, la, pa, top, low, sl, am] = c, night = clamp((1.5-e)/7, 0, 1), md = new THREE.Vector3(.55, .5, .67).normalize();
  water.material.color.copy(wa); water.material.userData.skyc.value.copy(low).lerp(top, .35); landMat.color.copy(la).multiplyScalar(mode === 'ride' ? 1 : .8); parkMat.color.copy(pa); scene.fog.color.copy(low);
  const cu = City.uniforms; cu.uTop.value.copy(top); cu.uLow.value.copy(low); cu.uLand.value.copy(landMat.color); cu.uEven.value = mode === 'ride' ? 0 : 1; // riding: brick nearby, paper far off. All boats: real everywhere, or it would all be white
  const u = sky.material.uniforms; u.top.value.copy(top); u.low.value.copy(low); u.sc.value.copy(sl); u.sd.value.copy(sunDir(t)); u.md.value.copy(md); u.night.value = night; u.stars.value = clamp((-4-e)/6, 0, 1); City.uniforms.uNight.value = clamp((4-e)/8, 0, 1);
  const day = e > -1.5, L = day ? sunDir(t, 4.5) : md; sun.color.copy(sl); sun.intensity = day ? clamp((e+1.5)/5, 0, 1)*3.1 : clamp((-1.5-e)/5, 0, 1)*.9; hemi.color.copy(am); hemi.groundColor.copy(la).lerp(am, .5); hemi.intensity = .8*(1.9+night*1.1+1.1*Math.exp(-(((e-1)/4.5)**2)));
  water.material.specular.copy(sl).multiplyScalar(day ? 1.3 : .35);
  const R = mode === 'ride' ? Math.max(700, look.dist*3) : 7500, S = sun.shadow.camera, c0 = mode === 'ride' ? V.set(tgt.x+Math.cos(camH+look.yaw)*R*.45, 0, tgt.z+Math.sin(camH+look.yaw)*R*.45) : V.set(1500, 0, -3500);
  const tx = 2*R/sun.shadow.mapSize.x*8; c0.x = Math.round(c0.x/tx)*tx; c0.z = Math.round(c0.z/tx)*tx; // snap, so shadows don't shimmer
  sun.target.position.copy(c0); sun.position.copy(c0).addScaledVector(L, 9000); if (S.right !== R) { S.left = S.bottom = -R; S.right = S.top = R; S.near = 100; S.far = 18000; S.updateProjectionMatrix(); }
  sun.castShadow = shadowOn;
}
function tagAt(el, x, y, z, dy = 0) { V.set(x, y, z).project(cam); const ok = V.z < 1 && Math.abs(V.x) < .97 && V.y < .95 && V.y > -.98; const sx = (V.x*.5+.5)*W, sy = (.5-V.y*.5)*H+dy; el.hidden = !ok; if (ok) el.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%)`; return ok && [sx, sy]; }
function tagsUpdate() {
  const used2 = [], bp = boats[me].group.position, s = state(me, t), next = s.moving ? s.x.q.stops[s.x.s.findIndex(v => v > t)] : -1, head = $('head').getBoundingClientRect(), tr = trip.getBoundingClientRect(), tl = $('tools').getBoundingClientRect(), vc = $('turn').getBoundingClientRect(), mr = main.getBoundingClientRect();
  const clear = (q, w) => q[1] > 20 && q[0]-w > 4 && q[0]+w < W-4 && !(q[0]-w < head.right-mr.left && q[1] < head.bottom-mr.top+18) && !(q[0]-w < tr.right-mr.left && q[1] > tr.top-mr.top-26) && !(q[0]+w > tl.left-mr.left && q[1] < tl.bottom-mr.top+18) && !(q[0]+w > vc.left-mr.left-4 && q[1] > vc.top-mr.top-24) && q[1] < H-SH-26 && !used2.some(o => Math.abs(o[0]-q[0]) < o[2]+w+6 && Math.abs(o[1]-q[1]) < 30);
  const cand = labels.map(l => { const d = Math.hypot(l.x-bp.x, l.z-bp.z), nx = l.stop === next; return { l, d: nx ? -1 : d, ok: mode === 'all' ? !!l.big : nx || (l.stop === undefined && d < l.r && d > 60) }; }).sort((a, b) => a.d-b.d);
  let n = 0; for (const { l, d, ok } of cand) { l.el.className = 'tag'+(l.stop === next && mode === 'ride' ? ' next' : ''); if (!ok || n > (narrow ? 3 : 6)) { l.el.hidden = true; continue; } const q = tagAt(l.el, l.x, l.y, l.z, -20); if (!q) continue; const w = l.name.length*4+10; if (!clear(q, w)) { l.el.hidden = true; continue; } used2.push([...q, w]); n++; }
  for (const b of boats) { const on = b.moving && (mode === 'all' || (b.id !== me && b.group.position.distanceTo(bp) < 1800 && b.group.position.distanceTo(bp) > 130)); if (!on) b.pin.hidden = true; else tagAt(b.pin, b.group.position.x, 10, b.group.position.z, mode === 'all' ? 0 : -22); }
}
function frame(now) {
  requestAnimationFrame(frame); const raw = (now-last)/1000, dt = Math.min(.1, raw); last = now; if (!ready) return;
  if (held && !home) nudge(held, dt);
  if (playing && !drag) { t += dt*(home ? 1 : rate)/60; if (t > T1) t = T0; }
  if (raw < .5) { slow = raw > .042 ? slow+raw : Math.max(0, slow-raw*2); if (slow > 1.6) { slow = 0; if (quality > 1) { quality = 1; resize(); } else if (shadowOn && sun.shadow.mapSize.x > 1024) { sun.shadow.mapSize.setScalar(1024); sun.shadow.map?.dispose(); sun.shadow.map = null; } else if (quality > .75) { quality = .75; resize(); } else if (shadowOn) shadowOn = false; } }
  const e = elev(t), c = palette(e), tm = now/1000; water.material.userData.time.value = reduced ? 0 : tm%2000;
  for (const b of boats) {
    const s = state(b.id, t), gap = s.next ? s.next.a-t : 999, since = s.prev ? t-s.prev.z : 999; b.moving = s.moving; b.group.visible = b.id === me || s.moving || since < 25 || gap < 8; b.wake.visible = false; if (!b.group.visible) continue;
    const p = pose(s, t, b.id), g = b.group, dh = wrap(pose(state(b.id, t+.03), t+.03, b.id).h-p.h); b.h = p.h;
    const v = s.moving ? clamp((dist(s.x, t+.02)-dist(s.x, t-.02))/28, 0, 1) : 0; g.position.set(p.x, reduced ? 0 : Math.sin(tm*1.1+b.id)*.14, p.z); g.rotation.set(reduced ? 0 : Math.sin(tm*.9+b.id)*.012, -b.h, v*.022, 'YXZ'); g.rotation.x += clamp(dh*.3, -.07, .07);
    if (v > .02 && mode === 'ride' && Math.hypot(p.x-boats[me].group.position.x, p.z-boats[me].group.position.z) < 3500) { b.wake.visible = true; updateWake(b, s, p); const u = b.wake.material.uniforms; u.k.value = v; u.c.value.set('#ffffff').lerp(c[6], .15+.5*City.uniforms.uNight.value); }
  }
  place(dt); light(e, c); sky.position.copy(cam.position); renderer.render(scene, cam); tagsUpdate(); panel();
  const [a, b] = fmt(t), ck = a+'<small>'+b+'</small>'; if ($('clock').dataset.v !== a+b) { $('clock').innerHTML = ck; $('clock').dataset.v = a+b; } drawStrip(c, e);
}

// ---- load
async function get(url, size, from, to) { // shows bytes received
  const r = await fetch(url); if (!r.ok) throw Error(url+' '+r.status); if (!r.body) return r.json();
  const rd = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; $('bar').value = mix(from, to, Math.min(1, n/size)); } return JSON.parse(await new Blob(parts).text());
}
async function start() {
  try {
    if (!window.THREE) throw Error('three.js did not load'); setup();
    const rows = get('city.json', 1467579, .1, .5); D = await get('harbor.json', 155035, 0, .1); timetable(); berths();
    const solid = City.solidMaterial(true), hull = City.solidMaterial(false), group = new THREE.Group(); scene.add(group, City.land(D, landMat, parkMat));
    $('msg').textContent = 'Raising 20,000 buildings'; await City.buildings(await rows, solid, group, f => $('bar').value = .5+f*.45);
    const br = City.bridges(D, solid); scene.add(br.mesh, City.docks(quay, solid));
    const cells = new Set(); for (const q of pats) for (const [x, z] of q.p) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) cells.add((Math.floor(x/400)+i)+','+(Math.floor(z/400)+j));
    scene.add(City.trees(D, (x, z) => cells.has(Math.floor(x/400)+','+Math.floor(z/400)), narrow ? 2500 : 6000));
    const tag = o => { const el = document.createElement('span'); el.className = 'tag'; el.textContent = o.name; el.hidden = true; tags.append(el); return { ...o, el }; };
    const reachOf = n => /One World|Empire|Chrysler/.test(n) ? 5200 : /Verraz|Statue/.test(n) ? 4500 : 1700;
    labels = [...br.marks.map(([n, x, y, z]) => tag({ name: n, x, y, z, r: reachOf(n), big: /Brooklyn B|Verraz|Statue|Empire|One World|Marine|RFK/.test(n) })), ...D.stops.map((_, i) => tag({ name: name(i), x: quay[i][0], y: 12, z: quay[i][1], stop: i }))];
    boats = blocks.map((l, id) => { const m = City.boat(ROUTES[l[0].q.r][1], hull), g = new THREE.Group(), wake = makeWake(), pin = document.createElement('button'); g.add(m); scene.add(g, wake); pin.className = 'pin'; pin.type = 'button'; pin.dataset.b = id; pin.hidden = true; pin.setAttribute('aria-label', `Ride ${ROUTES[l[0].q.r][0]} boat`); pin.innerHTML = `<i style="background:${ROUTES[l[0].q.r][1]}"></i>`; tags.append(pin); return { id, group: g, wake, pin, h: 0 }; });
    const at = x => x.q.stops.findIndex(i => name(i).startsWith('Dumbo')), off = x => Math.abs(x.s[at(x)]-1010), pick = trips.filter(x => x.q.r === 'ER' && name(x.q.stops.at(-1)).startsWith('Wall') && at(x) > 0).sort((a, b) => off(a)-off(b))[0]; // open at dusk, coming up to the Brooklyn Bridge
    if (pick) { me = pick.b; t = pick.s[at(pick)]-2.8; } else { const x = trips.find(q => q.a <= t && t < q.z); if (x) me = x.b; }
    $('credit').innerHTML = 'Data: <a href="https://www.ferry.nyc/">NYC Ferry</a>, <a href="https://opendata.cityofnewyork.us/">NYC Open Data</a>, US Census, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors (New Jersey).';
    resize(); setMode('ride'); setPlay(playing); ready = true; $('load').hidden = $('shade').hidden = true; $('go').hidden = false; setHome(home);
  } catch (e) { console.error(e); $('bar').hidden = true; $('load').querySelector('strong').textContent = 'The 3D harbor didn’t load'; $('msg').innerHTML = 'Your browser may have 3D graphics turned off, or the connection dropped. Reload to try again, or watch the <a href="'+$('flat').href+'">flat map</a>.'; }
}
const ro = new ResizeObserver(resize); ro.observe(main);
new ResizeObserver(() => main.style.setProperty('--trip', $('trip').offsetHeight+'px')).observe($('trip')); requestAnimationFrame(frame); start();
}
