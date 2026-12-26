// Geometry for the harbor: land, buildings, bridges, landmarks, boats.
// Units are metres: x east, y up, z south, from 74W 40.7N. Exposes one global, City.
const City = (() => {
  const GROUND = 2.5;

  // Everything solid goes through this accumulator and shares one material.
  // uv = (metres along wall, metres up) on walls; v = -1 means plain surface, v = -2 means lit at night.
  class Solid {
    constructor() { this.p = []; this.n = []; this.c = []; this.u = []; this.i = []; this.across = new THREE.Vector3(0, 0, 1); }
    quad(a, b, c, d, col, uv) {
      const k = this.p.length / 3, ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2], vx = d[0]-a[0], vy = d[1]-a[1], vz = d[2]-a[2];
      let x = uy*vz-uz*vy, y = uz*vx-ux*vz, z = ux*vy-uy*vx; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      this.p.push(...a, ...b, ...c, ...d);
      for (let j = 0; j < 4; j++) { this.n.push(x, y, z); this.c.push(...col); }
      this.u.push(...(uv || [0, -1, 0, -1, 0, -1, 0, -1])); this.i.push(k, k+1, k+2, k, k+2, k+3);
    }
    cap(pts, y, col, flag = -1) { // flat top from [x,z,...], any winding
      const v = []; for (let j = 0; j < pts.length; j += 2) v.push(new THREE.Vector2(pts[j], pts[j+1]));
      const k = this.p.length / 3;
      for (const q of v) { this.p.push(q.x, y, q.y); this.n.push(0, 1, 0); this.c.push(...col); this.u.push(0, flag); }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v, [])) {
        const s = (v[b].x-v[a].x)*(v[c].y-v[a].y) - (v[b].y-v[a].y)*(v[c].x-v[a].x);
        s > 0 ? this.i.push(k+a, k+c, k+b) : this.i.push(k+a, k+b, k+c);
      }
    }
    prism(pts, y0, y1, col, seed = -1, roof) { // seed >= 0 gives the walls windows
      let s = 0; const n = pts.length;
      for (let j = 0; j < n; j += 2) s += pts[j]*pts[(j+3)%n] - pts[(j+2)%n]*pts[j+1];
      let w = seed * 97;
      for (let j = 0; j < n; j += 2) {
        let a = [pts[j], pts[j+1]], b = [pts[(j+2)%n], pts[(j+3)%n]]; if (s > 0) [a, b] = [b, a];
        const L = Math.hypot(b[0]-a[0], b[1]-a[1]);
        this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col, seed < 0 ? null : [w, y0, w+L, y0, w+L, y1, w, y1]);
        w += L;
      }
      this.cap(pts, y1, roof || col);
    }
    loft(A, y0, B, y1, col, flag = -1, top) { // walls leaning from outline A up to outline B, with a lid
      let s = 0; const n = A.length; for (let j = 0; j < n; j += 2) s += A[j]*A[(j+3)%n] - A[(j+2)%n]*A[j+1];
      for (let j = 0; j < n; j += 2) { let a = j, b = (j+2)%n; if (s > 0) [a, b] = [b, a]; this.quad([A[a], y0, A[a+1]], [A[b], y0, A[b+1]], [B[b], y1, B[b+1]], [B[a], y1, B[a+1]], col, Array(4).fill([0, flag]).flat()); }
      this.cap(B, y1, top || col);
    }
    beam(a, b, w, h, col, flag) { // box from a to b, w wide, h tall. Upright beams: w along the bridge, h across it
      const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A).normalize();
      const up = Math.abs(d.y) > .95 ? this.across : new THREE.Vector3(0, 1, 0);
      const r = new THREE.Vector3().crossVectors(d, up).normalize().multiplyScalar(w/2), t = new THREE.Vector3().crossVectors(r, d).normalize().multiplyScalar(h/2);
      const q = (o, i, j) => [o[0]+r.x*i+t.x*j, o[1]+r.y*i+t.y*j, o[2]+r.z*i+t.z*j], U = flag ? Array(4).fill([0, flag]).flat() : null;
      const f = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let k = 0; k < 4; k++) { const e = f[k], g = f[(k+1)%4]; this.quad(q(a, ...g), q(a, ...e), q(b, ...e), q(b, ...g), col, U); }
      this.quad(q(a, ...f[0]), q(a, ...f[1]), q(a, ...f[2]), q(a, ...f[3]), col, U);
      this.quad(q(b, ...f[0]), q(b, ...f[3]), q(b, ...f[2]), q(b, ...f[1]), col, U);
    }
    turn(x, z, prof, col, n = 10) { // lathe: prof = [[radius, y], ...]
      for (let j = 0; j < prof.length-1; j++) for (let k = 0; k < n; k++) {
        const a = k/n*Math.PI*2, b = (k+1)/n*Math.PI*2, [r0, y0] = prof[j], [r1, y1] = prof[j+1];
        this.quad([x+Math.cos(b)*r0, y0, z+Math.sin(b)*r0], [x+Math.cos(a)*r0, y0, z+Math.sin(a)*r0], [x+Math.cos(a)*r1, y1, z+Math.sin(a)*r1], [x+Math.cos(b)*r1, y1, z+Math.sin(b)*r1], col);
      }
    }
    mesh(mat) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setIndex(this.i);
      const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
    }
  }
  let muted = false; // bridges are drawn in softened versions of their own colors
  const soft = c => { const y = c.r*.3+c.g*.59+c.b*.11; return c.lerp(new THREE.Color(y, y, y), .45).lerp(new THREE.Color('#ffffff'), .08); };
  const rgb = h => { const c = new THREE.Color(h); if (muted) soft(c); return [c.r, c.g, c.b]; };

  // ---- shared material: windows by day, lit windows by night
  const uniforms = { uNight: { value: 0 }, uEven: { value: 0 }, uLand: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uTop: { value: new THREE.Color() } };
  const REAL = 'mix(1.-smoothstep(300.,1500.,length(vWP-cameraPosition)),1.,uEven)'; // 1 = own color nearby, 0 = paper far off
  function fading(m, paper) { // the same fade for trees and parks. paper: GLSL color to end on
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = 'varying vec3 vWP;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wq=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        wq=instanceMatrix*wq;
        #endif
        vWP=(modelMatrix*wq).xyz;`);
      s.fragmentShader = 'varying vec3 vWP;uniform float uNight,uEven;uniform vec3 uLand;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb=mix(${paper},diffuseColor.rgb,${REAL});`);
    };
    m.customProgramCacheKey = () => 'fade'+paper; return m;
  }
  function solidMaterial(fades) { // fades: turns to white paper with distance (the city, not the boats)
    const m = new THREE.MeshLambertMaterial({ vertexColors: true });
    m.customProgramCacheKey = () => 'solid'+fades;
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = 'varying vec2 vW;varying vec3 vWP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=uv;vWP=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = 'varying vec2 vW;varying vec3 vWP;uniform float uNight,uEven;uniform vec3 uLow,uTop;float h21(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}\n' + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float lit=0.,glassy=0.;
          if(vW.y>=0.){vec2 q=vW/vec2(3.4,3.7),f=fract(q),w=fwidth(q);float blur=clamp(max(w.x,w.y)*1.6-.25,0.,1.);
            float m=step(.18,f.x)*step(f.x,.8)*step(.28,f.y)*step(f.y,.82);m=mix(m,.33,blur);
            float on=mix(step(.6,h21(floor(q))),.36,clamp(blur*1.4-.3,0.,1.));
            glassy=m*(1.-blur*.4);diffuseColor.rgb*=mix(vec3(1.),vec3(.27,.33,.39),glassy)*(.94+.06*h21(floor(q)));lit=m*on;}
          else if(vW.y<-1.5)lit=1.;
          ${fades ? `float real=${REAL};
          vec3 paper=mix(vec3(.9,.9,.88),vec3(.2,.215,.25),uNight)*(1.-.12*glassy);diffuseColor.rgb=mix(paper,diffuseColor.rgb,real);glassy*=real;` : ''}`)
        .replace('#include <opaque_fragment>', `vec3 wv=normalize(vWP-cameraPosition),wn=normalize((vec4(normal,0.)*viewMatrix).xyz);float fz=.12+.6*pow(1.-clamp(dot(-wv,wn),0.,1.),3.);
          outgoingLight=mix(outgoingLight,mix(uLow,uTop,clamp(reflect(wv,wn).y*1.6,0.,1.))*.95,glassy*fz*(1.-uNight*.6)); // sky in the glass
          #include <opaque_fragment>`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.72,.34)*lit*uNight*.95;');
    };
    return m;
  }

  // ---- land and parks
  function land(H, mat, parkMat) {
    const g = new THREE.Group(), P = [], N = [], I = [];
    const flat = (rings, y) => {
      const v = rings.map(r => { const o = []; for (let j = 0; j < r.length-2; j += 2) o.push(new THREE.Vector2(r[j], r[j+1])); return o; });
      const all = v.flat(), k = P.length/3; for (const q of all) { P.push(q.x, y, q.y); N.push(0, 1, 0); }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v[0], v.slice(1))) {
        const s = (all[b].x-all[a].x)*(all[c].y-all[a].y) - (all[b].y-all[a].y)*(all[c].x-all[a].x);
        s > 0 ? I.push(k+a, k+c, k+b) : I.push(k+a, k+b, k+c);
      }
    };
    const done = m => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); b.setIndex([...I]); const o = new THREE.Mesh(b, m); o.receiveShadow = true; g.add(o); P.length = N.length = I.length = 0; };
    for (const r of H.land) flat(r, GROUND);
    for (const rs of H.land) for (const r of rs) for (let j = 0; j < r.length-2; j += 2) { // sea wall
      const [a, b, c, d] = [r[j], r[j+1], r[j+2], r[j+3]], L = Math.hypot(c-a, d-b) || 1, k = P.length/3;
      P.push(a, -2, b, c, -2, d, c, GROUND, d, a, GROUND, b); for (let q = 0; q < 4; q++) N.push((d-b)/L, 0, (a-c)/L); I.push(k, k+1, k+2, k, k+2, k+3);
    }
    mat.side = THREE.DoubleSide; done(mat);
    for (const r of H.parks) flat([r], GROUND+.5);
    done(parkMat); return g;
  }
  const inside = (r, x, z) => { let c = false; for (let i = 0, j = r.length-2; i < r.length; j = i, i += 2) if ((r[i+1] > z) !== (r[j+1] > z) && x < (r[j]-r[i])*(z-r[i+1])/(r[j+1]-r[i+1])+r[i]) c = !c; return c; };

  const bands = new WeakMap(), BAND = 100; // edges of each outline grouped by z, so a lookup reads only the few it needs
  const crossed = (r, x, z) => {
    let m = bands.get(r); if (!m) { bands.set(r, m = new Map()); for (let i = 0, j = r.length-2; i < r.length; j = i, i += 2) for (let q = Math.floor(Math.min(r[i+1], r[j+1])/BAND), e = Math.floor(Math.max(r[i+1], r[j+1])/BAND); q <= e; q++) { if (!m.has(q)) m.set(q, []); m.get(q).push(i, j); } }
    let c = false; const l = m.get(Math.floor(z/BAND)) || []; for (let k = 0; k < l.length; k += 2) { const i = l[k], j = l[k+1]; if ((r[i+1] > z) !== (r[j+1] > z) && x < (r[j]-r[i])*(z-r[i+1])/(r[j+1]-r[i+1])+r[i]) c = !c; } return c;
  };
  const onLand = (H, x, z) => H.land.some(rs => rs.reduce((c, r) => c !== crossed(r, x, z), false));

  function trees(H, near, max) {
    const geo = new THREE.IcosahedronGeometry(1, 0), m = new THREE.InstancedMesh(geo, fading(new THREE.MeshLambertMaterial({ color: '#6d7d5c', flatShading: true }), 'mix(vec3(.72,.73,.68),vec3(.17,.185,.21),uNight)'), max), o = new THREE.Object3D();
    let n = 0, seed = 7; const R = () => (seed = seed*16807 % 2147483647) / 2147483647;
    for (const r of H.parks) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let j = 0; j < r.length; j += 2) { x0 = Math.min(x0, r[j]); x1 = Math.max(x1, r[j]); z0 = Math.min(z0, r[j+1]); z1 = Math.max(z1, r[j+1]); }
      const want = Math.min(500, (x1-x0)*(z1-z0)/900);
      for (let k = 0; k < want && n < max; k++) { const x = x0+R()*(x1-x0), z = z0+R()*(z1-z0); if (!inside(r, x, z) || !near(x, z) || heightAt(x, z) > 0) continue; const s = 3.5+R()*3; o.position.set(x, GROUND+s*1.1, z); o.scale.set(s, s*1.35, s); o.rotation.y = R()*6; o.updateMatrix(); m.setMatrixAt(n++, o.matrix); }
    }
    m.count = n; m.castShadow = true; m.frustumCulled = false; return m;
  }

  // ---- buildings. A coarse height grid keeps the camera out of walls.
  const CELL = 20, grid = new Map(), key = (x, z) => Math.floor(x/CELL)*100003 + Math.floor(z/CELL);
  const heightAt = (x, z) => grid.get(key(x, z)) || 0;
  const mark = (x, z, h) => { const k = key(x, z); if ((grid.get(k) || 0) < h) grid.set(k, h); };
  const TINTS = ['#beb8ad', '#ada8a1', '#90736a', '#9a7d74', '#c7c2b9', '#a0a7ad', '#8d97a0', '#b2b0ac'].map(rgb);
  const shrink = (p, cx, cz, f) => p.map((v, i) => i % 2 ? cz+(v-cz)*f : cx+(v-cx)*f);
  const LANDMARKS = { wtc: [-1112, -1445], esb: [1207, -5381], chrysler: [2079, -5735] };

  function building(S, row, id) {
    const h = row[0], p = row.slice(1); let a = 0, cx = 0, cz = 0; const n = p.length;
    for (let j = 0; j < n; j += 2) { a += p[j]*p[(j+3)%n]-p[(j+2)%n]*p[j+1]; cx += p[j]; cz += p[j+1]; }
    a = Math.abs(a/2); cx /= n/2; cz /= n/2;
    if (Math.hypot(cx+3756, cz-1199) < 75) return; // the statue's own base is modelled in bridges()
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let j = 0; j < n; j += 2) { x0 = Math.min(x0, p[j]); x1 = Math.max(x1, p[j]); z0 = Math.min(z0, p[j+1]); z1 = Math.max(z1, p[j+1]); mark(p[j], p[j+1], h); }
    for (let x = x0; x <= x1; x += CELL*.6) for (let z = z0; z <= z1; z += CELL*.6) if (inside(p, x, z)) mark(x, z, h);
    const is = k => Math.hypot(cx-LANDMARKS[k][0], cz-LANDMARKS[k][1]) < 25 && h > 250;
    let col = TINTS[(id*7919) % TINTS.length]; if (h > 90 && id % 3) col = TINTS[5+id % 2]; const g = GROUND, seed = id % 400;
    const tiers = (l, c = col) => l.forEach(([f, y0, y1]) => S.prism(shrink(p, cx, cz, f), g+y0, g+y1, c, seed));
    if (is('wtc')) { // square base, turned square top, spire
      const sq = (r, t) => [0, 1, 2, 3].map(k => [cx+Math.cos(t+k*Math.PI/2)*r, cz+Math.sin(t+k*Math.PI/2)*r]), B = sq(44, .5), T = sq(31, .5+Math.PI/4), c = rgb('#9fb3bf');
      S.prism(B.flat(), g, 57, c, seed);
      for (let k = 0; k < 4; k++) { const b = B[k], b2 = B[(k+1)%4], t = T[k], t0 = T[(k+3)%4], P = (q, y) => [q[0], y, q[1]];
        S.quad(P(b2, 57), P(b, 57), P(t, 417), P(t, 417), c, [44, 57, 0, 57, 20, 417, 20, 417]); S.quad(P(b, 57), P(t0, 417), P(t, 417), P(t, 417), c, [22, 57, 0, 417, 44, 417, 44, 417]); }
      S.cap(T.flat(), 417, c); S.turn(cx, cz, [[4, 417], [3, 450], [.6, 541]], rgb('#e8eef2'), 6);
    } else if (is('esb')) { tiers([[1, 0, 24], [.74, 24, 100], [.56, 100, 290], [.44, 290, 330], [.3, 330, 372]], rgb('#bdb4a4')); S.turn(cx, cz, [[9, 374], [7, 388], [2, 396], [.6, 445]], rgb('#d5dde2'), 8); }
    else if (is('chrysler')) { tiers([[1, 0, 60], [.7, 60, 110], [.52, 110, 235]], rgb('#b9b6b0')); S.turn(cx, cz, [[17, 236], [15, 252], [10, 270], [4, 286], [.5, 321]], rgb('#cfd9df'), 8); }
    else if (h > 115 && a > 2500) { const f = Math.max(.3, Math.min(.86, Math.sqrt(1500/a))), m = (1+f)/2; tiers([[1, 0, h*.22], [m, h*.22, h*.55], [f, h*.55, h]]); }
    else S.prism(p, g, g+h, col, seed);
  }
  async function buildings(rows, mat, group, onStep) {
    let S = new Solid(), tile = '';
    const flush = () => { if (S.i.length) group.add(S.mesh(mat)); S = new Solid(); };
    for (let i = 0; i < rows.length; i++) {
      const k = Math.floor(rows[i][1]/1500)+','+Math.floor(rows[i][2]/1500); if (k !== tile && S.p.length > 60000) { flush(); } tile = k;
      building(S, rows[i], i); if (i % 1500 === 0) { onStep(i/rows.length); await new Promise(r => setTimeout(r)); }
    }
    flush();
  }

  // ---- bridges. Alignments come from city data; spans, tower heights and clearances are published figures.
  const SPECS = {
    'BROOKLYN BRG': { name: 'Brooklyn Bridge', span: 486, tower: 84, clear: 41, w: 26, col: '#cdb79a', steel: '#b9a88f', stone: 1 },
    'MANHATTAN BRG': { name: 'Manhattan Bridge', span: 448, tower: 98, clear: 41, w: 36, col: '#5d8fb5' },
    'WILLIAMSBURG BRG': { name: 'Williamsburg Bridge', span: 488, tower: 94, clear: 41, w: 36, col: '#8f98a8' },
    'ROBERT F KENNEDY BRG': { name: 'RFK Bridge', span: 421, tower: 96, clear: 44, w: 30, col: '#a3adb8' },
    'VERRAZZANO BRG': { name: 'Verrazzano-Narrows Bridge', span: 1298, tower: 211, clear: 69, w: 32, col: '#93a6b4' },
    'WHITESTONE BRG': { name: 'Whitestone Bridge', span: 701, tower: 115, clear: 41, w: 24, col: '#a3adb8' },
    'GEORGE WASHINGTON BRG': { name: 'George Washington Bridge', span: 1067, tower: 184, clear: 65, w: 36, col: '#a9b2ba', atEnd: 1 },
  };
  function bridges(H, mat) {
    muted = true; const S = new Solid(), marks = [];
    const frame = (q, atEnd) => { const [ax, az, bx, bz] = q, L = Math.hypot(bx-ax, bz-az), ux = (bx-ax)/L, uz = (bz-az)/L, mx = atEnd ? bx : (ax+bx)/2, mz = atEnd ? bz : (az+bz)/2; S.across.set(-uz, 0, ux); return { L, at: (s, y, o = 0) => [mx+ux*s-uz*o, y, mz+uz*s+ux*o], mx, mz }; };
    for (const [k, d] of Object.entries(SPECS)) {
      if (!H.bridges[k]) continue;
      const f = frame(H.bridges[k][0], d.atEnd), h = d.span/2, side = Math.min(d.span*.45, 420), end = h+side, far = end+Math.min(420, d.span*.6), c = rgb(d.col), st = rgb(d.steel || d.col), o = d.w/2;
      const deck = s => { s = Math.abs(s); return s < h ? d.clear+3*(1-(s/h)**2) : s < end ? d.clear-(s-h)/side*d.clear*.35 : d.clear*.65*(1-(s-end)/(far-end))+3; };
      const cable = s => { s = Math.abs(s); return s < h ? deck(0)+4+(d.tower-deck(0)-4)*(s/h)**2 : d.tower+(deck(end)-d.tower)*((s-h)/side)**.86; };
      const step = d.span/16;
      for (let s = -far; s < far-1; s += step) S.beam(f.at(s, deck(s)+1.5), f.at(Math.min(far, s+step), deck(Math.min(far, s+step))+1.5), d.w, 3.4, st);
      for (let s = end; s < far; s += 60) for (const g of [-1, 1]) S.beam(f.at(g*s, 0), f.at(g*s, deck(s)), 4, d.w*.7, c);
      for (const g of [-1, 1]) {
        for (let s = -end; s < end-1; s += step/2) S.beam(f.at(s, cable(s), g*o), f.at(s+step/2, cable(s+step/2), g*o), 1.3, 1.3, st);
        for (let s = -end+step/2; s < end; s += step/2) if (cable(s) > deck(s)+4) S.beam(f.at(s, deck(s)+2, g*o), f.at(s, cable(s), g*o), .45, .45, st);
        for (let s = -h; s <= h; s += step*1.5) S.beam(f.at(s, cable(s)+1.2, g*o), f.at(s, cable(s)+2.6, g*o), 1.6, 1.6, rgb('#fff3cf'), -2); // necklace lights
        if (d.stone) { // granite tower with two pointed arches, drawn as piers and stepped arch tops
          S.beam(f.at(g*h, 0), f.at(g*h, d.clear), 16, d.w+10, c);
          for (const p of [-1, 0, 1]) S.beam(f.at(g*h, d.clear, p*(o+1)), f.at(g*h, d.tower, p*(o+1)), 11, p ? 8 : 6, c);
          for (let y = 0; y < 5; y++) for (const q of [-1, 1]) for (const e of [-1, 1]) { const mid = q*(o+1)/2, w = 1.1+y*1.05; S.beam(f.at(g*h, 64+y*2.4, mid+e*(4.9-w/2)), f.at(g*h, 66.4+y*2.4, mid+e*(4.9-w/2)), 10, w, c); }
          S.beam(f.at(g*h, 76), f.at(g*h, d.tower+1), 13, d.w+12, c);
        } else {
          for (const e of [-1, 1]) S.beam(f.at(g*h, 0, e*o), f.at(g*h, d.tower, e*o), d.span > 1000 ? 12 : 7, d.span > 1000 ? 9 : 5, c);
          for (const y of [.62, .8, .98]) S.beam(f.at(g*h, d.tower*y, -o), f.at(g*h, d.tower*y, o), 5, 5, c);
          S.beam(f.at(g*h, 0), f.at(g*h, 7), 18, d.w+14, rgb('#d9cfbc'));
        }
      }
      marks.push([d.name, f.mx, d.tower*.62, f.mz]);
    }
    const Q = H.bridges['ED KOCH QUEENSBORO BRG']; if (Q) { // cantilever truss on four towers
      const f = frame(Q[0]), c = rgb('#b8a58c'), T = [-426, -126, 66, 426], top = s => 48+Math.max(...T.map(t => 58*Math.exp(-Math.abs(s-t)/62))), st = 18;
      for (let s = -640; s < 640; s += st) { const y = q => 40-Math.max(0, Math.abs(q)-430)*.12; S.beam(f.at(s, y(s)), f.at(s+st, y(s+st)), 28, 4, c);
        if (s >= -560 && s < 560) for (const o of [-14, 14]) { S.beam(f.at(s, top(s), o), f.at(s+st, top(s+st), o), 1.8, 1.8, c); S.beam(f.at(s, y(s), o), f.at(s, top(s), o), 1, 1, c); S.beam(f.at(s, y(s), o), f.at(s+st, top(s+st), o), .8, .8, c); } }
      for (const t of T) { for (const o of [-14, 14]) { S.beam(f.at(t, 0, o), f.at(t, 106, o), 6, 5, c); S.beam(f.at(t, 106, o), f.at(t, 118, o), 1.4, 1.4, c); } S.beam(f.at(t, 98, -14), f.at(t, 98, 14), 4, 4, c); S.beam(f.at(t, 0), f.at(t, 26), 14, 40, rgb('#d9cfbc')); }
      marks.push(['Queensboro Bridge', f.mx, 72, f.mz]);
    }
    const G = H.bridges['HELL GATE BRIDGE']; if (G) { // steel arch
      const f = frame(G[0]), c = rgb('#a8505a'), R = 149, N = 18, lo = s => 14+56*(1-(s/R)**2), hi = s => 42+51*(1-(s/R)**2);
      for (let s = -520; s < 520; s += 40) { S.beam(f.at(s, 44), f.at(s+40, 44), 20, 4, c); if (Math.abs(s) > 160 && s % 80 === 0) S.beam(f.at(s, 0), f.at(s, 43), 6, 14, rgb('#d9cfbc')); }
      for (let j = 0; j < N; j++) for (const o of [-10, 10]) { const a = -R+j*2*R/N, b = a+2*R/N; S.beam(f.at(a, lo(a), o), f.at(b, lo(b), o), 2.6, 2.6, c); S.beam(f.at(a, hi(a), o), f.at(b, hi(b), o), 2, 2, c); S.beam(f.at(a, lo(a), o), f.at(b, hi(b), o), 1.1, 1.1, c); S.beam(f.at(a, Math.min(44, lo(a)), o), f.at(a, hi(a), o), .9, .9, c); }
      for (const g of [-1, 1]) S.beam(f.at(g*(R+9), 0), f.at(g*(R+9), 68), 18, 32, rgb('#d9cfbc'));
      marks.push(['Hell Gate Bridge', f.mx, 95, f.mz]);
    }
    const M = H.bridges['MARINE PY-GIL HODGES MEMORIAL BRG']; if (M) { // vertical lift span, drawn a little higher than its closed position
      const f = frame(M[0]), c = rgb('#9aa3ae'), h = M[1]/2;
      for (let s = -h-80; s < h+80; s += 60) { S.beam(f.at(s, 24), f.at(s+60, 24), 16, 3, c); S.beam(f.at(s, 32), f.at(s+60, 32), 1.4, 1.4, c); if (Math.abs(s) > 90) S.beam(f.at(s, 0), f.at(s, 23), 4, 12, rgb('#d9cfbc')); }
      for (const g of [-1, 1]) for (const o of [-8, 8]) S.beam(f.at(g*82, 0, o), f.at(g*82, 65, o), 6, 4, c);
      for (const g of [-1, 1]) S.beam(f.at(g*82, 64, -8), f.at(g*82, 64, 8), 7, 5, c);
      marks.push(['Marine Parkway Bridge', f.mx, 66, f.mz]);
    }
    S.across.set(0, 0, 1);
    // Statue of Liberty: star fort, pedestal, robed figure, crown, raised torch (93 m overall)
    const sx = -3756, sz = 1199, cu = rgb('#8fbfa8'), sto = rgb('#dccfb4'), star = []; for (let k = 0; k < 22; k++) { const a = k/22*Math.PI*2, r = k % 2 ? 46 : 32; star.push(sx+Math.cos(a)*r, sz+Math.sin(a)*r); }
    S.prism(star, 0, 12, sto); S.turn(sx, sz, [[15, 12], [13, 20], [11, 38], [12, 47], [0, 47.1]], sto, 4);
    S.turn(sx, sz, [[6.4, 47], [6, 56], [4.9, 66], [4.4, 74], [4.6, 77], [1.6, 79.5], [2.2, 82], [2.1, 85], [0, 86.6]], cu, 9);
    for (let k = -3; k <= 3; k++) S.beam([sx+k*.5, 85, sz], [sx+k*1.6, 89-Math.abs(k)*.5, sz+1], .5, .5, cu);
    S.beam([sx-3.4, 75, sz], [sx-5.2, 89, sz], 1.8, 1.8, cu); S.turn(sx-5.2, sz, [[.6, 89], [1.8, 90.4], [0, 90.5]], cu, 7); S.beam([sx-5.2, 90.4, sz], [sx-5.2, 93.4, sz], 1.4, 1.4, rgb('#ffcf5a'), -2); S.beam([sx+3.6, 68, sz+3], [sx+3.6, 75, sz+3], 3.4, 1.2, cu);
    marks.push(['Statue of Liberty', sx, 95, sz], ['One World Trade Center', -1112, 420, -1445], ['Empire State Building', 1207, 380, -5381], ['Chrysler Building', 2079, 300, -5735], ['Governors Island', -1450, 25, 1150], ['Roosevelt Island', 4350, 45, -6900]);
    muted = false; return { mesh: S.mesh(mat), marks };
  }

  // piers that boats must steer around: position, and unit vector towards mid-channel
  function piers(H) {
    return [['BROOKLYN BRG', 243, [1]], ['MARINE PY-GIL HODGES MEMORIAL BRG', 82, [-1, 1]]].flatMap(([k, h, sides]) => { const [ax, az, bx, bz] = H.bridges[k][0], L = Math.hypot(bx-ax, bz-az), ux = (bx-ax)/L, uz = (bz-az)/L; return sides.map(g => [(ax+bx)/2+ux*h*g, (az+bz)/2+uz*h*g, -ux*g, -uz*g]); });
  }
  function docks(quay, mat) { // floating landing with a lit canopy, turned to line up with the boats
    const S = new Solid(), navy = rgb('#24406f'), w = rgb('#f4f4f2');
    quay.forEach(([x, z, h]) => {
      const c = Math.cos(h), s = Math.sin(h), at = (a, y, b) => [x+c*a-s*b, y, z+s*a+c*b];
      for (const a of [-14, 14]) for (const b of [-5.2, 5.2]) S.beam(at(a, -2, b), at(a, 7, b), 1.2, 1.2, navy);
      S.beam(at(-15, .6, 0), at(15, .6, 0), 12, 1.4, rgb('#8d95a3')); S.beam(at(-9, 4.8, 0), at(9, 4.8, 0), 7, .5, w); S.beam(at(-8, 4.45, 0), at(8, 4.45, 0), 1, .15, w, -2);
      for (const a of [-8, 8]) S.beam(at(a, 1, 0), at(a, 4.8, 0), .4, .4, navy);
    });
    return S.mesh(mat);
  }

  // ---- a 26 m catamaran pointing along +x, with the route colour along its side
  function boat(color, mat) {
    const S = new Solid(), w = rgb('#fbfbf8'), deck = rgb('#d9dad6'), navy = rgb('#18264a'), glass = rgb('#26344f'), c = rgb(color);
    const plan = (back, side, nose, half, tip) => [back, -half, side, -half, nose, -tip, nose, tip, side, half, back, half]; // outline with a blunt pointed bow
    const demi = (z, bow, side, half) => [-12.8, z-half, side, z-half, bow, z, side, z+half, -12.8, z+half];
    for (const z of [-3, 3]) S.loft(demi(z, 10.8, 6, .95), -.6, demi(z, 13, 8, 1.35), 2, navy); // twin hulls, raked bows
    S.loft(plan(-13, 7.6, 11.4, 4.35, 2.4), 1.6, plan(-13, 8.6, 13.4, 4.7, 2.2), 3.1, c, -1, deck);
    // cabin: one long window band with a windshield that leans back
    S.loft(plan(-10.8, 6.6, 9.8, 4.1, 2.4), 3.1, plan(-10.8, 6.4, 9.4, 4.1, 2.4), 3.8, w);
    S.loft(plan(-10.8, 6.4, 9.4, 4.05, 2.35), 3.8, plan(-10.8, 5.6, 7.9, 3.95, 2.2), 5.2, glass, -2);
    S.loft(plan(-11, 5.7, 8.1, 4.05, 2.3), 5.2, plan(-11.4, 5.4, 7.5, 4.2, 2.3), 5.8, w, -1, deck);
    for (const s of [-1, 1]) for (let x = -10.7; x < 6; x += 2.75) S.beam([x, 3.8, s*4.06], [x, 5.2, s*3.98], .16, .3, w);
    S.beam([-10.85, 4.4, -.9], [-10.85, 4.4, .9], .1, 1.5, navy); // stern door
    for (const s of [-1, 1]) { S.beam([-11.2, 6.1, s*4.1], [1.4, 6.1, s*4.1], .1, .6, w); S.beam([-11.2, 6.85, s*4.1], [1.4, 6.85, s*4.1], .1, .1, c); for (let x = -11.2; x < 1.5; x += 3.15) S.beam([x, 6.4, s*4.1], [x, 6.85, s*4.1], .1, .1, c); }
    S.beam([-11.2, 6.1, -4.1], [-11.2, 6.1, 4.1], .1, .6, w); S.beam([-11.2, 6.85, -4.1], [-11.2, 6.85, 4.1], .1, .1, c);
    for (let x = -9.6; x < 0; x += 1.9) for (const z of [-2.2, 2.2]) { S.beam([x, 6.2, z-1.2], [x, 6.2, z+1.2], .7, .25, c); S.beam([x-.3, 6.6, z-1.2], [x-.3, 6.6, z+1.2], .14, .7, c); }
    // wheelhouse, with a sun visor
    S.loft(plan(1.6, 4.9, 6.9, 2.8, 1.6), 5.8, plan(1.6, 4.8, 6.7, 2.8, 1.6), 6.7, w);
    S.loft(plan(1.6, 4.8, 6.7, 2.75, 1.55), 6.7, plan(1.6, 4.2, 5.7, 2.6, 1.45), 7.8, glass);
    S.loft(plan(1, 4.7, 6.5, 2.9, 1.7), 7.8, plan(1.2, 4.4, 6, 2.7, 1.6), 8.15, c);
    // low radar arch and dome. No upright mast: with a crossbar it looks like a cross
    for (const s of [-1, 1]) S.beam([2.6, 8.1, s*2.2], [1.3, 9.3, s*1.5], .5, .22, w);
    S.beam([1.3, 9.3, -1.62], [1.3, 9.3, 1.62], .6, .22, w);
    S.turn(1.3, 0, [[.62, 9.4], [.62, 9.7], [.4, 9.98], [.01, 10.08]], w, 12);
    for (const s of [-1, 1]) S.beam([1.3, 9.42, s*1.3], [1.3, 9.62, s*1.3], .2, .2, w, -2); // lights
    return S.mesh(mat);
  }
  return { land, trees, buildings, bridges, piers, docks, boat, solidMaterial, fading, uniforms, onLand, heightAt, GROUND };
})();
