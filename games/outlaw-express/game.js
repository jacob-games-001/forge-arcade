/*
 * Outlaw Express, by Forge Graphics Team: a Wild West train robbery in 1873.
 * Built on the Test Engine graphics, by Forge Graphics Team.
 * A realistic island to explore, drawn with its own advanced graphics:
 * sun shadows, a sky with moving clouds, water that reflects the island,
 * waving grass and trees, glow (bloom), sun rays and film-style colour.
 * Forge Engine handles the controls (keyboard, mouse, touch, controllers) and the arcade.
 */
(function () {
  'use strict';
  const canvas = document.getElementById('view');
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
  const $ = (id) => document.getElementById(id);
  if (!gl) {
    $('overlay-text').textContent = 'This game needs a newer browser (WebGL 2). Try updating your device.';
    $('go').hidden = true;
    return;
  }
  const input = new Forge.Input(canvas);
  // Settings are remembered when allowed (games inside the arcade aren't allowed to save, so this quietly does nothing there)
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not allowed */ } },
    remove(k) { try { localStorage.removeItem(k); } catch (e) { /* not allowed */ } },
  };
  const Audio = Forge.Audio;

  // ===================================================================
  // Small maths helpers
  // ===================================================================
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  };
  const M = {
    persp(fovy, aspect, n, f) {
      const t = 1 / Math.tan(fovy / 2);
      return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
    },
    ortho(l, r, b, t, n, f) {
      return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
    },
    lookAt(eye, target, up) {
      const z = V.norm(V.sub(eye, target)), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1]);
    },
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
    apply(m, p) {
      const x = p[0], y = p[1], z = p[2];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w, w];
    },
  };

  // Random numbers that come out the same every time (so the island is always the same)
  function rng(seed) {
    let s = seed >>> 0;
    return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function hash2(x, y, period) {
    if (period) { x = ((x % period) + period) % period; y = ((y % period) + period) % period; }
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, y, period) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi, period), b = hash2(xi + 1, yi, period), c = hash2(xi, yi + 1, period), d = hash2(xi + 1, yi + 1, period);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }
  function fbm(x, y, oct) {
    let s = 0, a = 0.5, n = 0;
    for (let i = 0; i < oct; i++) { s += a * vnoise(x, y); n += a; const nx = x * 1.6 - y * 1.2 + 17.3, ny = x * 1.2 + y * 1.6 - 9.1; x = nx; y = ny; a *= 0.5; }
    return s / n;
  }
  function ridged(x, y, oct) {
    let s = 0, a = 0.5, n = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let r = 1 - Math.abs(vnoise(x, y) * 2 - 1); r *= r; r *= w; w = clamp(r * 1.6, 0, 1);
      s += a * r; n += a; const nx = x * 1.7 - y * 1.1 + 3.7, ny = x * 1.1 + y * 1.7 + 5.3; x = nx; y = ny; a *= 0.5;
    }
    return s / n;
  }

  // ===================================================================
  // The racetrack: a smooth loop through rolling hills, with mountains all around
  // ===================================================================
  const WORLD = 480, N = 321, CELL = WORLD / (N - 1), HALF = WORLD / 2;
  const TRACK_W = 5, HALF_W = TRACK_W / 2, RUNOFF = 15, WALL = HALF_W + RUNOFF;
  const CTRL = [[0, 172], [110, 162], [176, 92], [184, -18], [146, -122], [44, -174], [-80, -168], [-166, -104], [-184, 8], [-154, 112], [-82, 166]];
  function baseHeight(x, z) {
    let h = 5 + (fbm(x * 0.008 + 3, z * 0.008 + 8, 4) - 0.5) * 9;
    const m = fbm(x * 0.0065 + 20, z * 0.0065 + 40, 3);          // flat-topped mesas
    h += smooth(0.55, 0.585, m) * 22 + smooth(0.64, 0.665, m) * 14;
    const r = Math.hypot(x, z) + (fbm(x * 0.01, z * 0.01, 3) - 0.5) * 30;
    h += smooth(196, 236, r) * (34 + ridged(x * 0.012 + 4, z * 0.012 + 9, 5) * 30);
    return h;
  }
  const track = (() => {
    const P = CTRL, n = P.length, dense = [];
    for (let i = 0; i < n; i++) {
      const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
      const steps = Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.5);
      for (let k = 0; k < steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
    // even spacing every 1.5 m
    const cum = [0];
    for (let i = 1; i <= dense.length; i++) { const a = dense[i - 1], b = dense[i % dense.length]; cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const len = cum[cum.length - 1], STEP = 1.5, cnt = Math.round(len / STEP), step = len / cnt;
    const T = { n: cnt, len, step, x: new Float32Array(cnt), z: new Float32Array(cnt), y: new Float32Array(cnt), s: new Float32Array(cnt),
      tx: new Float32Array(cnt), tz: new Float32Array(cnt), rx: new Float32Array(cnt), rz: new Float32Array(cnt), k: new Float32Array(cnt), ks: new Float32Array(cnt) };
    let j = 0;
    for (let i = 0; i < cnt; i++) {
      const s = i * step;
      while (cum[j + 1] < s) j++;
      const a = dense[j], b = dense[(j + 1) % dense.length], u = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
      T.x[i] = lerp(a[0], b[0], u); T.z[i] = lerp(a[1], b[1], u); T.s[i] = s;
    }
    for (let i = 0; i < cnt; i++) {
      const a = (i - 1 + cnt) % cnt, b = (i + 1) % cnt;
      let tx = T.x[b] - T.x[a], tz = T.z[b] - T.z[a]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      T.tx[i] = tx; T.tz[i] = tz; T.rx[i] = tz; T.rz[i] = -tx;
    }
    const ang = (i) => Math.atan2(T.tx[i], T.tz[i]);
    for (let i = 0; i < cnt; i++) {
      let d = ang((i + 2) % cnt) - ang((i - 2 + cnt) % cnt);
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      T.k[i] = d / (4 * step);
    }
    for (let i = 0; i < cnt; i++) { let sum = 0; for (let o = -10; o <= 10; o++) sum += T.k[(i + o + cnt) % cnt]; T.ks[i] = sum / 21; }
    // heights: follow the hills, but smoothly
    let hh = Array.from(T.x, (x, i) => baseHeight(x, T.z[i]));
    for (let pass = 0; pass < 4; pass++) {
      const out = new Array(cnt);
      for (let i = 0; i < cnt; i++) { let sum = 0; for (let o = -30; o <= 30; o++) sum += hh[(i + o + cnt) % cnt]; out[i] = sum / 61; }
      hh = out;
    }
    hh.forEach((h, i) => { T.y[i] = h; });
    // a grid to find the nearest part of the track quickly
    T.grid = new Map();
    for (let i = 0; i < cnt; i++) {
      const key = Math.floor(T.x[i] / 20) + ',' + Math.floor(T.z[i] / 20);
      if (!T.grid.has(key)) T.grid.set(key, []);
      T.grid.get(key).push(i);
    }
    return T;
  })();
  const LAP = track.len;
  const wrapI = (i) => ((i % track.n) + track.n) % track.n;
  // nearest point on the track: index, sideways offset (+ = right), distance along the lap
  function trackNearest(x, z, hint) {
    let best = -1, bd = 1e18;
    if (hint !== undefined && hint >= 0) {
      for (let o = -40; o <= 40; o++) { const i = wrapI(hint + o), dx = x - track.x[i], dz = z - track.z[i], d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
    } else {
      const cx = Math.floor(x / 20), cz = Math.floor(z / 20);
      for (let r = 1; r <= 4 && best < 0; r++) {
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
          const list = track.grid.get((cx + a) + ',' + (cz + b));
          if (list) for (const i of list) { const dx = x - track.x[i], dz = z - track.z[i], d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
        }
        if (best >= 0 && Math.sqrt(bd) > r * 20) best = best;   // good enough
      }
      if (best < 0) return { i: 0, lat: 1e4, dist: 1e4, s: 0, y: track.y[0] };
    }
    const dx = x - track.x[best], dz = z - track.z[best];
    const lat = dx * track.rx[best] + dz * track.rz[best], along = dx * track.tx[best] + dz * track.tz[best];
    let s = track.s[best] + along; if (s < 0) s += LAP; if (s >= LAP) s -= LAP;
    const nxt = wrapI(best + (along >= 0 ? 1 : -1)), f = Math.min(1, Math.abs(along) / track.step);
    return { i: best, lat, dist: Math.abs(lat), s, y: lerp(track.y[best], track.y[nxt], f) };
  }
  const trackDist = (x, z) => trackNearest(x, z).dist;
  function islandHeight(x, z) {
    const b = baseHeight(x, z), t = trackNearest(x, z);
    if (t.dist > WALL + 48) return b;
    if (t.dist < WALL + 2) return t.y - 0.08;
    return lerp(t.y - 0.08, b, smooth(WALL + 2, WALL + 48, t.dist));
  }
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = islandHeight(-HALF + i * CELL, -HALF + j * CELL);
  // where the track and its grass run-off are (so grass doesn't grow through the tarmac)
  const MASK = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const d = trackDist(-HALF + i * CELL, -HALF + j * CELL); MASK[j * N + i] = d < HALF_W + 0.5 ? 255 : d < WALL + 0.8 ? 120 : 0; }
  const hIdx = (i, j) => H[clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1)];
  function heightAt(x, z) {
    const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
    if (fx < 0 || fz < 0 || fx > N - 1 || fz > N - 1) return -20;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    return lerp(lerp(hIdx(i, j), hIdx(i + 1, j), u), lerp(hIdx(i, j + 1), hIdx(i + 1, j + 1), u), v);
  }
  function normalAt(x, z) {
    return V.norm([heightAt(x - 1, z) - heightAt(x + 1, z), 2, heightAt(x, z - 1) - heightAt(x, z + 1)]);
  }

  // ===================================================================
  // Trees, bushes and rocks
  // ===================================================================
  const rand = rng(20261213);
  let spawn = [0, 0, 200];
  for (let z = 235; z > 0; z -= 0.5) { if (heightAt(0, z) > 1.8) { spawn = [0, 0, z - 10]; break; } }
  spawn[1] = heightAt(spawn[0], spawn[2]);

  const pines = [], leafy = [], bushes = [], rocks = [];
  const colliders = new Map();   // 8 m grid of circles you can't walk through
  const addCollider = (x, z, r) => {
    const k = Math.floor(x / 8) + ',' + Math.floor(z / 8);
    if (!colliders.has(k)) colliders.set(k, []);
    colliders.get(k).push([x, z, r]);
  };
  const nearSpawn = (x, z, r) => Math.hypot(x - spawn[0], z - spawn[2]) < r;
  for (let n = 0; n < 26000 && pines.length + leafy.length < 2600; n++) {
    const x = (rand() - 0.5) * (WORLD - 20), z = (rand() - 0.5) * (WORLD - 20);
    const h = heightAt(x, z), nn = normalAt(x, z);
    if (trackDist(x, z) < WALL + 9) continue;
    if (h < 3.2 || h > 37 || nn[1] < 0.8 || nearSpawn(x, z, 12)) continue;
    const forest = fbm(x * 0.012 + 5, z * 0.012 + 9, 3);
    if (forest < 0.5 - (h > 12 ? 0.05 : 0) && rand() > 0.04) continue;
    const pine = h > 14 ? rand() < 0.9 : rand() < 0.35;
    const s = pine ? 9 + rand() * 9 : 6 + rand() * 5;
    (pine ? pines : leafy).push([x, h - 0.3, z, s, rand() * 6.283, 0.8 + rand() * 0.35, rand() * 6.283, 0]);
    addCollider(x, z, pine ? 0.45 : 0.5);
  }
  for (let n = 0; n < 9000 && bushes.length < 900; n++) {
    const x = (rand() - 0.5) * (WORLD - 20), z = (rand() - 0.5) * (WORLD - 20);
    const h = heightAt(x, z), nn = normalAt(x, z);
    if (trackDist(x, z) < WALL + 9) continue;
    if (h < 2.6 || h > 40 || nn[1] < 0.82 || nearSpawn(x, z, 5)) continue;
    if (fbm(x * 0.02 + 1, z * 0.02 + 4, 2) < 0.45) continue;
    bushes.push([x, h - 0.15, z, 0.8 + rand() * 1.3, rand() * 6.283, 0.75 + rand() * 0.4, rand() * 6.283, 0]);
  }
  for (let n = 0; n < 9000 && rocks.length < 520; n++) {
    const x = (rand() - 0.5) * (WORLD - 30), z = (rand() - 0.5) * (WORLD - 30);
    const h = heightAt(x, z), nn = normalAt(x, z);
    if (trackDist(x, z) < WALL + 9) continue;
    if (h < -2 || nearSpawn(x, z, 6)) continue;
    const steep = nn[1] < 0.85, beach = h < 2.6 && h > -1.5;
    if (!steep && !beach && rand() > 0.12) continue;
    const s = (steep ? 1 + rand() * 3.5 : 0.5 + rand() * 2) * (rand() < 0.08 ? 2 : 1);
    rocks.push([x, h - s * 0.3, z, s, rand() * 6.283, 0.8 + rand() * 0.35, rand() * 6.283, 0]);
    if (s > 1.3) addCollider(x, z, s * 0.75);
  }

  // Light crystals to find: one on the summit, the rest spread out
  let summit = [0, -1e9, 0];
  for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) if (H[j * N + i] > summit[1]) summit = [-HALF + i * CELL, H[j * N + i], -HALF + j * CELL];
  const crystals = [{ pos: [summit[0], summit[1], summit[2]], got: false }];
  for (let n = 0; n < 5000 && crystals.length < 8; n++) {
    const x = (rand() - 0.5) * 380, z = (rand() - 0.5) * 380, h = heightAt(x, z);
    if (h < 2.2 || normalAt(x, z)[1] < 0.75 || nearSpawn(x, z, 40)) continue;
    if (crystals.some((c) => Math.hypot(c.pos[0] - x, c.pos[2] - z) < 62)) continue;
    crystals.push({ pos: [x, h, z], got: false });
  }
  crystals.forEach((c) => { c.pos[1] = heightAt(c.pos[0], c.pos[2]) - 0.2; });
  crystals.length = 0;
  pines.length = 0; leafy.length = 0; bushes.length = 0;   // a desert: cactuses instead of trees

  // ===================================================================
  // Terrain mesh, with soft shadows in hollows (ambient occlusion)
  // ===================================================================
  const AO = new Float32Array(N * N);
  {
    const dirs = [];
    for (let k = 0; k < 8; k++) dirs.push([Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const h0 = H[j * N + i];
      let sum = 0;
      for (const d of dirs) {
        let occ = 0;
        for (const s of [1, 2, 4, 8, 16]) occ = Math.max(occ, (hIdx(Math.round(i + d[0] * s), Math.round(j + d[1] * s)) - h0) / (s * CELL));
        sum += 1 - occ / Math.sqrt(1 + occ * occ);
      }
      AO[j * N + i] = Math.pow(sum / 8, 1.4);
    }
    // darker on the ground under trees
    for (const t of pines.concat(leafy)) {
      const ci = Math.round((t[0] + HALF) / CELL), cj = Math.round((t[2] + HALF) / CELL);
      for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const d = Math.hypot(di, dj) * CELL;
        AO[j * N + i] *= 1 - 0.45 * Math.max(0, 1 - d / 4.2);
      }
    }
  }
  function buildTerrain() {
    const v = new Float32Array(N * N * 7);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = (j * N + i) * 7;
      v[o] = -HALF + i * CELL; v[o + 1] = H[j * N + i]; v[o + 2] = -HALF + j * CELL;
      const n = V.norm([hIdx(i - 1, j) - hIdx(i + 1, j), 2 * CELL, hIdx(i, j - 1) - hIdx(i, j + 1)]);
      v[o + 3] = n[0]; v[o + 4] = n[1]; v[o + 5] = n[2]; v[o + 6] = AO[j * N + i];
    }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    let k = 0;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    return { v, idx };
  }

  // ===================================================================
  // Models made from code: pine tree, leafy tree, bush, rock, crystal
  // ===================================================================
  // Vertex: position(3) normal(3) colour+material(4) wind(1) picture position(2)
  // Materials: 0 bark, 1 leaves (solid), 2 rock, 3 crystal, 4 leaf/needle card (picture with see-through parts)
  function Builder() { this.d = []; this.i = []; }
  Builder.prototype.vert = function (p, n, c, mat, wind, uv) { this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], mat, wind, uv ? uv[0] : 0, uv ? uv[1] : 0); return this.d.length / 13 - 1; };
  // A flat picture card: c = middle, ax/ay = half the width/height, uv = [u0, v0, u1, v1] in the leaf picture
  function card(b, c, ax, ay, uv, n, col, windAt) {
    const pts = [V.sub(V.sub(c, ax), ay), V.sub(V.add(c, ax), ay), V.add(V.add(c, ax), ay), V.add(V.sub(c, ax), ay)];
    const uvs = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    const ids = pts.map((p, k) => b.vert(p, n, col, 4, windAt(p), uvs[k]));
    b.tri(ids[0], ids[1], ids[2]); b.tri(ids[0], ids[2], ids[3]);
  }
  const LEAF_UV = [0, 0, 0.5, 1], PINE_UV = [0.5, 0, 1, 1];
  Builder.prototype.tri = function (a, b, c) { this.i.push(a, b, c); };

  function icosphere(sub) {
    const t = (1 + Math.sqrt(5)) / 2;
    let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < sub; s++) {
      const cache = new Map(), next = [];
      const mid = (a, b) => {
        const k = a < b ? a + '_' + b : b + '_' + a;
        if (!cache.has(k)) { verts.push(V.norm(V.scale(V.add(verts[a], verts[b]), 0.5))); cache.set(k, verts.length - 1); }
        return cache.get(k);
      };
      for (const [a, b, c] of faces) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
      faces = next;
    }
    return { verts, faces };
  }
  function noise3(p, f) { return vnoise(p[0] * f + p[2] * 0.7 * f, p[1] * f - p[2] * 0.4 * f + 3.1) * 0.6 + vnoise(p[0] * f * 2.1 + 9, p[1] * f * 2.1 + p[2] * f * 1.3) * 0.4; }

  function blob(b, center, radius, color, mat, windAt, seed, squash) {
    const ico = icosphere(2), r = rng(seed);
    const off = [r() * 10, r() * 10, r() * 10];
    const ids = ico.verts.map((v) => {
      const k = 0.78 + noise3(V.add(V.scale(v, 1.7), off), 1) * 0.45;
      const p = [center[0] + v[0] * radius * k, center[1] + v[1] * radius * k * (squash || 1), center[2] + v[2] * radius * k];
      const shade = 0.82 + r() * 0.3;
      return b.vert(p, v, [color[0] * shade, color[1] * shade, color[2] * shade], mat, windAt(p));
    });
    for (const [a, c, d] of ico.faces) b.tri(ids[a], ids[c], ids[d]);
  }
  function trunk(b, h, r0, r1, color, windAt, bend) {
    const seg = 8, rings = 5, base = b.d.length / 13;
    for (let k = 0; k <= rings; k++) {
      const t = k / rings, y = t * h, rad = lerp(r0, r1, t), bx = (bend || 0) * t * t;
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2, n = [Math.cos(a), 0.15, Math.sin(a)];
        b.vert([bx + n[0] * rad, y, n[2] * rad], V.norm(n), color, 0, windAt([0, y, 0]));
      }
    }
    for (let k = 0; k < rings; k++) for (let s = 0; s < seg; s++) {
      const a = base + k * (seg + 1) + s, c = a + seg + 1;
      b.tri(a, c, a + 1); b.tri(a + 1, c, c + 1);
    }
  }
  function makePine() {
    const b = new Builder(), r = rng(7), wind = (p) => Math.pow(clamp(p[1], 0, 1), 1.5);
    trunk(b, 0.97, 0.03, 0.004, [0.16, 0.115, 0.08], wind);
    const layers = 14;
    for (let L = 0; L < layers; L++) {
      const t = L / (layers - 1);
      const y = 0.12 + t * 0.82, len = lerp(0.32, 0.06, Math.pow(t, 0.85));
      const count = Math.round(lerp(9, 4, t));
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + r() * 0.6 + L * 1.3;
        const d = [Math.cos(ang), 0, Math.sin(ang)];
        const l = len * (0.85 + r() * 0.3);
        const dir = V.norm([d[0], -0.42 - r() * 0.25 + t * 0.2, d[2]]);
        const c = V.add([0, y, 0], V.scale(dir, l * 0.5));
        const side = V.norm(V.cross(dir, [0, 1, 0])), up2 = V.norm(V.cross(side, dir));
        const n = V.norm([d[0] * 0.75, 0.65, d[2] * 0.75]);
        const tint = lerp(0.62, 1.05, t) * (0.85 + r() * 0.25);
        const col = [tint, tint, tint];
        card(b, c, V.scale(dir, l * 0.5), V.scale(side, l * 0.4), PINE_UV, n, col, wind);
        card(b, c, V.scale(dir, l * 0.5), V.scale(V.add(V.scale(up2, 0.8), V.scale(side, 0.3)), l * 0.28), PINE_UV, n, col, wind);
      }
    }
    for (let k = 0; k < 3; k++) {   // the pointy top
      const a = k * Math.PI / 3, sd = [Math.cos(a), 0, Math.sin(a)];
      card(b, [0, 0.97, 0], [0, 0.07, 0], V.scale(sd, 0.03), [0.5, 0.35, 1, 0.65], [sd[0] * 0.3, 0.9, sd[2] * 0.3], [1.05, 1.05, 1.05], wind);
    }
    return b;
  }
  function crown(b, center, radii, cards, size, seed, wind) {
    const r = rng(seed);
    for (let i = 0; i < cards; i++) {
      const u = V.norm([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]);
      const rr = Math.pow(r(), 0.45);
      const p = [center[0] + u[0] * radii[0] * rr, center[1] + u[1] * radii[1] * rr, center[2] + u[2] * radii[2] * rr];
      const a1 = V.norm([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]), a2 = V.norm(V.cross(a1, u));
      const s = size * (0.75 + r() * 0.5);
      const n = V.norm([u[0], u[1] + 0.35, u[2]]);
      const tint = lerp(0.5, 1.08, rr) * (0.85 + r() * 0.3);
      card(b, p, V.scale(a1, s), V.scale(a2, s), LEAF_UV, n, [tint, tint * (0.95 + r() * 0.1), tint], wind);
    }
  }
  function makeLeafy() {
    const b = new Builder(), wind = (p) => Math.pow(clamp(p[1] / 1.0, 0, 1), 1.4) * 0.8;
    trunk(b, 0.6, 0.045, 0.018, [0.19, 0.16, 0.13], wind, 0.03);
    crown(b, [0.02, 0.66, 0], [0.32, 0.25, 0.32], 95, 0.13, 11, wind);
    crown(b, [0.16, 0.52, 0.08], [0.16, 0.13, 0.16], 22, 0.1, 12, wind);
    crown(b, [-0.15, 0.55, -0.1], [0.16, 0.14, 0.16], 22, 0.1, 13, wind);
    return b;
  }
  function makeBush() {
    const b = new Builder(), wind = (p) => clamp(p[1], 0, 1) * 0.5;
    crown(b, [0, 0.3, 0], [0.55, 0.32, 0.55], 34, 0.24, 5, wind);
    return b;
  }
  function makeRock() {
    const b = new Builder(), ico = icosphere(3), off = [3.3, 1.7, 8.2];
    const pts = ico.verts.map((v) => {
      let k = 0.7 + noise3(V.add(V.scale(v, 1.3), off), 1) * 0.55;
      k += noise3(V.add(V.scale(v, 4), off), 1) * 0.12;
      return [v[0] * k, v[1] * k * 0.62, v[2] * k * 0.9];
    });
    // flat-ish faces with soft normals: compute normals from the bumpy shape
    const nrm = pts.map(() => [0, 0, 0]);
    for (const [a, c, d] of ico.faces) {
      const fn = V.cross(V.sub(pts[c], pts[a]), V.sub(pts[d], pts[a]));
      for (const q of [a, c, d]) nrm[q] = V.add(nrm[q], fn);
    }
    const ids = pts.map((p, q) => b.vert(p, V.norm(nrm[q]), [0.36, 0.19, 0.11], 2, 0));
    for (const [a, c, d] of ico.faces) b.tri(ids[a], ids[c], ids[d]);
    return b;
  }
  function makeCrystal() {
    const b = new Builder();
    const spike = (base, dir, len, rad, roll) => {
      const up = V.norm(dir), side = V.norm(V.cross(up, Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), side2 = V.cross(up, side);
      const ring = [];
      for (let s = 0; s < 6; s++) {
        const a = s / 6 * Math.PI * 2 + roll;
        ring.push(V.add(base, V.add(V.add(V.scale(side, Math.cos(a) * rad), V.scale(side2, Math.sin(a) * rad)), V.scale(up, len * 0.25))));
      }
      const top = V.add(base, V.scale(up, len)), bot = V.sub(base, V.scale(up, len * 0.1));
      for (let s = 0; s < 6; s++) {
        const p0 = ring[s], p1 = ring[(s + 1) % 6];
        for (const [x, y, z] of [[top, p1, p0], [bot, p0, p1]]) {
          const n = V.norm(V.cross(V.sub(y, x), V.sub(z, x)));
          b.tri(b.vert(x, n, [0.6, 0.9, 1], 3, 0), b.vert(y, n, [0.6, 0.9, 1], 3, 0), b.vert(z, n, [0.6, 0.9, 1], 3, 0));
        }
      }
    };
    spike([0, 0, 0], [0, 1, 0], 2.6, 0.42, 0);
    spike([0.35, 0, 0.1], [0.5, 1, 0.2], 1.4, 0.24, 0.5);
    spike([-0.3, 0, -0.2], [-0.45, 1, -0.3], 1.6, 0.26, 1);
    spike([0.05, 0, -0.4], [0.1, 1, -0.6], 1.1, 0.2, 0.3);
    return b;
  }

  // ===================================================================
  // GPU helpers
  // ===================================================================
  const floatOK = !!gl.getExtension('EXT_color_buffer_float');
  const HDR = floatOK ? { internal: gl.RGBA16F, type: gl.HALF_FLOAT } : { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE };
  const ENCODE = floatOK ? 1 : 0.25;   // without float colour, squeeze bright light into normal colours
  const maxSamples = gl.getParameter(gl.MAX_SAMPLES) || 0;

  function compile(vs, fs, name) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(name + ' shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ' link: ' + gl.getProgramInfoLog(p));
    const locs = {};
    p.u = (n) => (n in locs ? locs[n] : (locs[n] = gl.getUniformLocation(p, n)));
    return p;
  }
  function tex(w, h, internal, format, type, filter, data, wrap) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data || null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.LINEAR_MIPMAP_LINEAR ? gl.LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE);
    t.w = w; t.h = h;
    return t;
  }
  function colorTarget(w, h, withDepth) {
    const t = tex(w, h, HDR.internal, gl.RGBA, HDR.type, gl.LINEAR);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let rb = null;
    if (withDepth) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    return { fb, tex: t, rb, w, h };
  }
  function freeTarget(t) { if (!t) return; gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); if (t.rb) gl.deleteRenderbuffer(t.rb); if (t.ms) { gl.deleteFramebuffer(t.ms.fb); gl.deleteRenderbuffer(t.ms.c); gl.deleteRenderbuffer(t.ms.d); } }
  function shadowTarget(size) {
    const t = tex(size, size, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    return { fb, tex: t, size };
  }

  // Noise picture used by every shader (4 kinds of soft noise, one per colour channel, tiles seamlessly)
  const noiseTex = (() => {
    const S = 256, data = new Uint8Array(S * S * 4);
    const periods = [8, 16, 32, 64];
    for (let c = 0; c < 4; c++) {
      const P = periods[c];
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let s = 0, a = 0.5, n = 0, f = P / S, per = P;
        for (let o = 0; o < 4; o++) { s += a * vnoise(x * f + c * 31, y * f + c * 17, per); n += a; a *= 0.5; f *= 2; per *= 2; }
        data[(y * S + x) * 4 + c] = Math.round(clamp((s / n - 0.5) * 1.6 + 0.5, 0, 1) * 255);
      }
    }
    // the offsets must be multiples of the period to keep tiling: shift is done by whole cells
    const t = tex(S, S, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR_MIPMAP_LINEAR, data, gl.REPEAT);
    gl.generateMipmap(gl.TEXTURE_2D);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  })();
  const heightTex = tex(N, N, gl.R16F, gl.RED, gl.FLOAT, gl.LINEAR, H);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const maskTex = tex(N, N, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR, MASK);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  const leafTex = (() => {
    const W = 1024, Hh = 512, cv = document.createElement('canvas');
    cv.width = W; cv.height = Hh;
    const ctx = cv.getContext('2d'), r = rng(42);
    const hsl = (h, s, l, a) => `hsla(${h},${s}%,${l}%,${a === undefined ? 1 : a})`;
    // Left: a cluster of leaves on twigs
    ctx.lineCap = 'round';
    for (let tw = 0; tw < 16; tw++) {
      const a = r() * Math.PI * 2, len = 120 + r() * 110;
      const ex = 256 + Math.cos(a) * len, ey = 256 + Math.sin(a) * len;
      ctx.strokeStyle = 'rgb(70,52,35)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(256, 256); ctx.lineTo(ex, ey); ctx.stroke();
      for (let k = 0; k < 22; k++) {
        const t = 0.25 + r() * 0.75, x = lerp(256, ex, t), y = lerp(256, ey, t);
        const la = a + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.9), L = 26 + r() * 22, Wd = L * (0.3 + r() * 0.12);
        ctx.save(); ctx.translate(x, y); ctx.rotate(la);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(L * 0.45, -Wd, L, 0); ctx.quadraticCurveTo(L * 0.45, Wd, 0, 0);
        const light = 18 + r() * 16;
        const g = ctx.createLinearGradient(0, -Wd, 0, Wd);
        g.addColorStop(0, hsl(72 + r() * 30, 30 + r() * 16, light + 4)); g.addColorStop(1, hsl(80 + r() * 25, 34, light - 6));
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(230,255,180,0.18)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(L * 0.9, 0); ctx.stroke();
        ctx.restore();
      }
    }
    // Right: a fir branch with needles
    const sx = 520, sy = 256, ex = 1012;
    for (let x = sx; x < ex; x += 2.2) {
      const t = (x - sx) / (ex - sx), yb = sy + Math.sin(t * 3) * 6;
      const reach = (1 - t) * 175 + 30;
      for (const side of [-1, 1]) {
        // little side twigs covered in needles
        if (Math.floor(x) % 14 < 2.2) {
          const tl = reach * (0.7 + r() * 0.3), ta = side * (0.55 + r() * 0.2);
          const tx = x + Math.cos(ta) * tl * 0.55, ty = yb + Math.sin(ta) * tl;
          ctx.strokeStyle = 'rgb(60,45,30)'; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(x, yb); ctx.lineTo(tx, ty); ctx.stroke();
          for (let k = 0; k < 26; k++) {
            const u = r(), px = lerp(x, tx, u), py = lerp(yb, ty, u), nl = 9 + r() * 9, na = ta + (r() - 0.5) * 2.4;
            ctx.strokeStyle = hsl(95 + r() * 40, 18 + r() * 18, 10 + r() * 13); ctx.lineWidth = 1.7;
            ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl); ctx.stroke();
          }
        }
      }
      for (let k = 0; k < 2; k++) {
        const na = (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.9), nl = 10 + r() * 12;
        ctx.strokeStyle = hsl(95 + r() * 40, 18 + r() * 18, 11 + r() * 13); ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(x, yb); ctx.lineTo(x + Math.cos(na) * nl, yb + Math.sin(na) * nl); ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgb(66,48,32)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(sx, sy);
    for (let x = sx; x <= ex; x += 8) ctx.lineTo(x, sy + Math.sin((x - sx) / (ex - sx) * 3) * 6);
    ctx.stroke();
    // see-through pixels get a leafy colour, so edges don't turn black when the picture is shrunk
    const img = ctx.getImageData(0, 0, W, Hh), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) { const left = (i / 4) % W < 512; d[i] = left ? 52 : 30; d[i + 1] = left ? 68 : 52; d[i + 2] = left ? 22 : 26; }
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const t = tex(W, Hh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR_MIPMAP_LINEAR, new Uint8Array(d.buffer), gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  })();

  // ===================================================================
  // Shaders
  // ===================================================================
  const VHEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 uVP; uniform float uTime; uniform vec3 uCam; uniform sampler2D uNoise; uniform sampler2D uHeight; uniform vec3 uHMap;
float hAt(vec2 p) { return textureLod(uHeight, ((p + uHMap.x) * uHMap.y + 0.5) / uHMap.z, 0.0).r; }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
`;
  const FHEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
uniform vec3 uSunDir, uSunCol, uCam, uAmbSky, uAmbGround;
uniform float uTime, uFogDen, uEncode, uSh0On, uClip, uGeoAlpha;
uniform sampler2D uNoise; uniform sampler2D uHeight; uniform vec3 uHMap;
uniform sampler2DShadow uSh0, uSh1; uniform mat4 uShM0, uShM1; uniform vec2 uShT;
uniform vec4 uLights[8]; uniform sampler2D uTrackMask;
layout(location = 0) out vec4 outColor;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hAt(vec2 p) { vec2 t = ((p + uHMap.x) * uHMap.y + 0.5) / uHMap.z; if (t.x < 0.0 || t.y < 0.0 || t.x > 1.0 || t.y > 1.0) return -30.0; return texture(uHeight, t).r; }

vec3 skyBase(vec3 rd) {
  float e = uSunDir.y;
  float day = smoothstep(-0.1, 0.16, e);
  vec3 zen = mix(vec3(0.02, 0.03, 0.07), vec3(0.06, 0.18, 0.55), day);
  vec3 hor = mix(vec3(0.12, 0.1, 0.14), vec3(0.55, 0.68, 0.85), day);
  float mu = dot(rd, uSunDir);
  float warm = (1.0 - smoothstep(0.0, 0.42, e)) * smoothstep(-0.15, 0.02, e);
  vec3 dusk = vec3(1.0, 0.42, 0.16) * (0.35 + 0.9 * pow(max(mu * 0.5 + 0.5, 0.0), 4.0));
  hor = mix(hor, dusk, warm * (0.08 + 0.8 * pow(max(mu * 0.5 + 0.5, 0.0), 3.0)));
  zen = mix(zen, vec3(0.06, 0.1, 0.25), warm * 0.4);
  float y = max(rd.y, 0.0);
  vec3 col = mix(hor, zen, pow(y, 0.42));
  col = mix(col, hor * 0.45 + vec3(0.015, 0.02, 0.03), clamp(-rd.y * 3.0, 0.0, 1.0));
  float m = max(mu, 0.0);
  col += uSunCol * (0.035 * pow(m, 5.0) + 0.16 * pow(m, 48.0)) * (1.0 + warm);
  return col * 1.35;
}
vec4 clouds(vec3 rd) {
  if (rd.y <= 0.004) return vec4(0.0);
  vec2 p = rd.xz / (rd.y + 0.08) * 0.22 + uTime * vec2(0.0025, 0.0012);
  float n = texture(uNoise, p * 0.11).r * 0.55 + texture(uNoise, p * 0.37).g * 0.3 + texture(uNoise, p * 1.3).b * 0.15;
  float d = smoothstep(0.47, 0.75, n) * smoothstep(0.005, 0.12, rd.y);
  vec2 q = p + uSunDir.xz * 0.06;
  float n2 = texture(uNoise, q * 0.11).r * 0.55 + texture(uNoise, q * 0.37).g * 0.3 + texture(uNoise, q * 1.3).b * 0.15;
  float lit = clamp(0.55 + (n - n2) * 5.0, 0.0, 1.0);
  vec3 dark = uAmbSky * 1.6 + uSunCol * 0.05;
  vec3 c = mix(dark, uSunCol * 0.95 + uAmbSky, lit);
  c += uSunCol * pow(max(dot(rd, uSunDir), 0.0), 10.0) * (1.0 - d) * 2.5;
  return vec4(c, d * 0.92);
}
vec3 skyFull(vec3 rd) {
  vec3 c = skyBase(rd);
  float mu = dot(rd, uSunDir);
  c += uSunCol * smoothstep(0.99955, 0.9998, mu) * 30.0 * smoothstep(-0.015, 0.01, rd.y);
  vec4 cl = clouds(rd);
  return mix(c, cl.rgb, cl.a);
}
vec3 applyFog(vec3 col, vec3 wp) {
  vec3 d = wp - uCam; float dist = length(d); vec3 rd = d / max(dist, 0.001);
  float f = 1.0 - exp(-dist * uFogDen * (1.0 + 0.6 * exp(-max(wp.y, 0.0) * 0.08)));
  vec3 fc = skyBase(normalize(vec3(rd.x, max(rd.y, 0.025), rd.z)));
  return mix(col, fc, clamp(f, 0.0, 1.0));
}
float shadow1(vec3 p) {
  vec3 c = (uShM1 * vec4(p, 1.0)).xyz;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float t = uShT.y, z = c.z - 0.0009, s = 0.0;
  s += texture(uSh1, vec3(c.xy + vec2(-0.5, -0.5) * t, z));
  s += texture(uSh1, vec3(c.xy + vec2(0.5, -0.5) * t, z));
  s += texture(uSh1, vec3(c.xy + vec2(-0.5, 0.5) * t, z));
  s += texture(uSh1, vec3(c.xy + vec2(0.5, 0.5) * t, z));
  return s * 0.25;
}
float shadowAt(vec3 wp, vec3 n) {
  vec3 p = wp + n * 0.12;
  float far = shadow1(p + n * 0.25);
  if (uSh0On < 0.5) return far;
  vec3 c = (uShM0 * vec4(p, 1.0)).xyz;
  vec2 e = abs(c.xy - 0.5);
  float edge = smoothstep(0.4, 0.48, max(e.x, e.y));
  if (edge >= 1.0 || c.z > 1.0) return far;
  float t = uShT.x, z = c.z - 0.00025, s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture(uSh0, vec3(c.xy + vec2(i, j) * t * 1.25, z));
  return mix(s / 9.0, far, edge);
}
vec3 pointLights(vec3 wp, vec3 n) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec4 L = uLights[i];
    if (L.w < 0.5) continue;
    vec3 d = L.xyz - wp; float dd = dot(d, d);
    acc += vec3(0.25, 0.85, 1.0) * 22.0 * max(dot(n, d * inversesqrt(dd)) * 0.8 + 0.2, 0.0) / (1.0 + dd);
  }
  return acc;
}
vec3 shade(vec3 alb, vec3 n, vec3 wp, float ao, float sh, float spec, float gloss, float wrap) {
  float ndl = dot(n, uSunDir);
  float dif = clamp((ndl + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 col = alb * uSunCol * dif * sh;
  col += alb * (uAmbSky * (0.6 + 0.4 * n.y) + uAmbGround * (0.5 - 0.5 * n.y)) * ao;
  vec3 v = normalize(uCam - wp), h = normalize(v + uSunDir);
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  col += uSunCol * spec * pow(max(dot(n, h), 0.0), gloss) * (gloss + 8.0) / 25.0 * max(ndl, 0.0) * sh * (0.7 + fres * 3.0);
  col += alb * pointLights(wp, n);
  return col;
}
vec4 finish(vec3 col, vec3 wp) { return vec4(applyFog(col, wp) * uEncode, uGeoAlpha); }
`;

  // ---- Terrain ----
  const terrainVS = VHEAD + `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNor; layout(location = 2) in float aAO;
out vec3 vW; out vec3 vN; out float vAO;
void main() { vW = aPos; vN = aNor; vAO = aAO; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const terrainFS = FHEAD + `
in vec3 vW; in vec3 vN; in float vAO;
float dh(vec2 p) { return texture(uNoise, p * 0.23).b * 0.6 + texture(uNoise, p * 0.97).a * 0.4; }
void main() {
  if (uClip > 0.5 && vW.y < -0.05) discard;
  vec2 uv = vW.xz;
  vec3 gn = normalize(vN);
  float n1 = texture(uNoise, uv * 0.0125).r, n2 = texture(uNoise, uv * 0.06).g, n3 = texture(uNoise, uv * 0.3).b, n4 = texture(uNoise, uv * 1.7).a;
  float slope = 1.0 - gn.y, h = vW.y;
  float sandW = 0.0;
  float rockW = smoothstep(0.16, 0.3, slope + (n2 - 0.5) * 0.14);
  float snowW = 0.0 * smoothstep(37.0, 43.0, h + (n1 - 0.5) * 8.0) * (1.0 - smoothstep(0.5, 0.68, slope));
  vec3 grass = mix(vec3(0.4, 0.25, 0.15), vec3(0.56, 0.38, 0.24), n1) * mix(0.75, 1.15, n3) * mix(0.9, 1.08, n4);
  grass = mix(grass, vec3(0.22, 0.17, 0.1), smoothstep(0.66, 0.82, n2) * 0.5);
  vec3 sand = vec3(0.6, 0.52, 0.37) * mix(0.86, 1.06, n3) * mix(0.94, 1.04, n4);
  float wet = 1.0 - smoothstep(-0.3, 0.9, h);
  sand *= mix(1.0, 0.5, wet);
  vec3 rock = vec3(0.44, 0.19, 0.095) * (0.72 + 0.28 * sin(h * 2.4 + n2 * 3.0)) * mix(0.6, 1.25, n3) * (0.86 + 0.14 * sin(h * 1.9 + n2 * 7.0)) * mix(0.85, 1.1, n4);
  vec3 snow = vec3(0.86, 0.9, 0.96);
  vec3 alb = mix(grass, sand, sandW);
  alb = mix(alb, rock, rockW);
  alb = mix(alb, snow, snowW);
  float tm = texture(uTrackMask, ((uv + uHMap.x) * uHMap.y + 0.5) / uHMap.z).r;
  if (tm > 0.15) {   // neatly mowed grass beside the track
    alb = mix(vec3(0.38, 0.25, 0.16), vec3(0.48, 0.33, 0.21), n3) * mix(0.9, 1.08, n4);
    rockW = 0.0; snowW = 0.0; sandW = 0.0;
  }
  float bump = mix(0.25, 1.0, rockW) * mix(1.0, 0.35, snowW) * mix(1.0, 0.6, sandW);
  float e = 0.06, c0 = dh(uv), cx = dh(uv + vec2(e, 0.0)), cz = dh(uv + vec2(0.0, e));
  vec3 n = normalize(gn + vec3(-(cx - c0) / e, 0.0, -(cz - c0) / e) * bump * 0.12);
  float sh = shadowAt(vW, gn);
  float spec = mix(mix(0.04, 0.6, wet * sandW), 0.25, snowW), gloss = mix(mix(12.0, 90.0, wet * sandW), 30.0, snowW);
  float ao = vAO * mix(0.85, 1.0, n4);
  vec3 col = shade(alb, n, vW, ao, sh, spec, gloss, 0.0);
  outColor = finish(col, vW);
}`;

  // ---- Trees, bushes, rocks, crystals (instanced) ----
  const objVS = VHEAD + `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNor; layout(location = 2) in vec4 aCol; layout(location = 3) in float aWind;
layout(location = 4) in vec4 aInst; layout(location = 5) in vec4 aInst2; layout(location = 6) in vec2 aUV;
uniform float uWindAmt, uSpin;
out vec3 vW; out vec3 vN; out vec3 vCol; out float vMat; out float vY; out vec2 vUV;
void main() {
  float a = aInst2.x + uSpin * uTime * 0.6;
  float c = cos(a), s = sin(a);
  vec3 p = aPos * aInst.w;
  p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  vec3 n = vec3(c * aNor.x + s * aNor.z, aNor.y, -s * aNor.x + c * aNor.z);
  vec3 wp = p + aInst.xyz;
  wp.y += uSpin * (0.35 + sin(uTime * 1.6 + aInst2.z) * 0.25);
  float gust = textureLod(uNoise, aInst.xz * 0.004 + uTime * vec2(0.012, 0.008), 0.0).r;
  float sway = (gust - 0.4) * 0.9 + sin(uTime * 1.2 + aInst2.z) * 0.15;
  float w = aWind * uWindAmt * aInst.w * 0.05;
  wp.xz += vec2(0.8, 0.5) * sway * w;
  wp += vec3(sin(uTime * 3.7 + wp.y * 2.0 + aInst2.z), 0.0, cos(uTime * 3.1 + wp.x)) * 0.03 * aWind * uWindAmt;
  vW = wp; vN = n; vCol = aCol.rgb * aInst2.y; vMat = aCol.a; vY = aPos.y; vUV = aUV;
  gl_Position = uVP * vec4(wp, 1.0);
}`;
  const objFS = FHEAD + `
in vec3 vW; in vec3 vN; in vec3 vCol; in float vMat; in float vY; in vec2 vUV;
uniform vec3 uEmissive; uniform sampler2D uLeaf; uniform vec3 uPaint;
void main() {
  vec4 tx = texture(uLeaf, vUV);
  float lod = log2(max(max(fwidth(vUV.x) * 1024.0, fwidth(vUV.y) * 512.0), 1.0));
  if (uClip > 0.5 && vW.y < -0.05) discard;
  vec3 n = normalize(vN);
  vec3 alb = vCol;
  if (vMat > 4.5) {   // cars and buildings
    float sh = shadowAt(vW, n);
    vec3 v = normalize(uCam - vW);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 env = skyFull(reflect(-v, n)) * mix(0.35, 1.0, sh);
    vec3 col;
    if (vMat < 5.5) col = shade(uPaint * vCol, n, vW, 1.0, sh, 0.7, 160.0, 0.0) + env * mix(0.04, 0.6, fres) * 0.4;
    else if (vMat < 6.5) col = shade(vec3(0.015), n, vW, 1.0, sh, 1.0, 220.0, 0.0) + env * mix(0.12, 0.95, fres) * 0.7;
    else if (vMat < 7.5) col = shade(vec3(0.025), n, vW, 0.7, sh, 0.06, 8.0, 0.0);
    else if (vMat < 8.5) col = shade(vCol * 0.45, n, vW, 1.0, sh, 0.9, 60.0, 0.0) + env * vCol * 0.45;
    else col = shade(vCol, n, vW, 1.0, sh, 0.05, 10.0, 0.0);
    outColor = finish(col, vW);
    return;
  }
  if (vMat > 3.5) {   // leaf / needle card
    if (tx.a * (1.0 + lod * 0.4) < 0.5) discard;
    alb = pow(tx.rgb, vec3(2.2)) * vCol;
    vec3 v = normalize(uCam - vW);
    float sh = shadowAt(vW, n);
    float ao = mix(0.3, 1.0, clamp(vY * 1.15, 0.0, 1.0)) * mix(0.55, 1.0, clamp(length(vCol) / 1.6, 0.0, 1.0));
    vec3 col = shade(alb, n, vW, ao, sh, 0.06, 18.0, 0.55);
    col += alb * uSunCol * 1.3 * pow(max(dot(-v, uSunDir), 0.0), 3.0) * sh;
    outColor = finish(col, vW);
    return;
  }
  vec3 v = normalize(uCam - vW);
  if (vMat > 2.5) {   // crystal: glows
    float fres = pow(1.0 - abs(dot(n, v)), 2.0);
    vec3 col = uEmissive * (0.55 + fres * 1.4) + uSunCol * pow(max(dot(reflect(-v, n), uSunDir), 0.0), 60.0) * 2.0;
    outColor = finish(col, vW);
    return;
  }
  float sh = shadowAt(vW, n);
  vec3 col;
  if (vMat > 1.5) {    // rock
    vec3 bl = abs(n); bl /= bl.x + bl.y + bl.z;
    float d = texture(uNoise, vW.zy * 0.35).b * bl.x + texture(uNoise, vW.xz * 0.35).b * bl.y + texture(uNoise, vW.xy * 0.35).b * bl.z;
    float d2 = texture(uNoise, vW.zy * 1.6).a * bl.x + texture(uNoise, vW.xz * 1.6).a * bl.y + texture(uNoise, vW.xy * 1.6).a * bl.z;
    alb *= mix(0.6, 1.3, d) * mix(0.85, 1.1, d2);
    alb = mix(alb, vec3(0.08, 0.1, 0.04), smoothstep(0.7, 0.95, n.y) * smoothstep(0.55, 0.75, d) * 0.45);
    float ao = mix(0.5, 1.0, smoothstep(-0.4, 0.5, vY));
    col = shade(alb, n, vW, ao, sh, 0.12, 20.0, 0.0);
  } else {
    float ao = mix(0.35, 1.0, clamp(vY * 1.1, 0.0, 1.0));
    float wrap = vMat > 0.5 ? 0.45 : 0.0;
    if (vMat < 0.5) {   // bark: long cracks running up the trunk
      float ang = atan(n.z, n.x);
      float bk = texture(uNoise, vec2(ang * 0.6, vW.y * 0.09)).a * 0.6 + texture(uNoise, vec2(ang * 1.9, vW.y * 0.3)).b * 0.4;
      alb *= mix(0.45, 1.35, bk);
      n = normalize(n + vec3(0.0, (bk - 0.5) * 0.3, 0.0));
    }
    col = shade(alb, n, vW, ao, sh, vMat > 0.5 ? 0.08 : 0.02, 14.0, wrap);
    if (vMat > 0.5) col += alb * uSunCol * 0.9 * pow(max(dot(-v, uSunDir), 0.0), 4.0) * sh;   // sunlight through leaves
  }
  outColor = finish(col, vW);
}`;

  // ---- Grass: tens of thousands of blades placed by the graphics card around you ----
  const grassVS = VHEAD + `
layout(location = 0) in vec3 aBlade;   // x: side, y: height 0..1, z: which blade in the clump
uniform vec2 uOrigin; uniform float uSpacing; uniform int uGridN; uniform float uFar; uniform sampler2D uTrackMask;
out vec3 vW; out vec3 vN; out float vT; out vec3 vCol;
void main() {
  int gx = gl_InstanceID % uGridN, gz = gl_InstanceID / uGridN;
  vec2 cell = uOrigin + vec2(float(gx), float(gz)) * uSpacing;
  vec2 r = hash22(cell * 1.37 + aBlade.z * 13.7);
  vec2 p = cell + (r - 0.5) * uSpacing * 1.8;
  float h = hAt(p);
  float ex = 1.5;
  vec3 tn = normalize(vec3(hAt(p - vec2(ex, 0.0)) - hAt(p + vec2(ex, 0.0)), 2.0 * ex, hAt(p - vec2(0.0, ex)) - hAt(p + vec2(0.0, ex))));
  float slope = 1.0 - tn.y;
  float n1 = textureLod(uNoise, p * 0.0125, 0.0).r, n2 = textureLod(uNoise, p * 0.06, 0.0).g, n3 = textureLod(uNoise, p * 0.3, 0.0).b;
  float mask = smoothstep(-100.0, -99.0, h) * (1.0 - smoothstep(0.22, 0.32, slope + (n2 - 0.5) * 0.14)) * (1.0 - smoothstep(32.0, 38.0, h));
  float tmk = textureLod(uTrackMask, ((p + uHMap.x) * uHMap.y + 0.5) / uHMap.z, 0.0).r;
  mask *= 0.22 * (1.0 - smoothstep(0.1, 0.2, slope));
  if (tmk > 0.6) mask = 0.0; else if (tmk > 0.15) mask *= 0.5;
  float dist = length(p - uCam.xz);
  float fade = 1.0 - smoothstep(uFar * 0.55, uFar, dist);
  float height = (0.2 + 0.34 * r.x) * mix(0.6, 1.2, n2) * mask * fade;
  if (height < 0.03) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float ang = r.y * 6.2832;
  vec2 dir = vec2(cos(ang), sin(ang));
  float t = aBlade.y;
  float w = textureLod(uNoise, p * 0.025 - uTime * vec2(0.05, 0.03), 0.0).r;
  vec2 wind = vec2(0.8, 0.5) * ((w - 0.35) * 0.9 + 0.12 * sin(uTime * 2.3 + p.x * 0.7 + p.y * 0.4));
  vec2 lean = (vec2(r.y, r.x) - 0.5) * 0.5 + wind;
  vec3 pos = vec3(p.x, h, p.y) + vec3(dir.x, 0.0, dir.y) * aBlade.x * 0.05 * mix(1.0, 1.8, 1.0 - fade);
  pos.y += t * height * (1.0 - 0.25 * dot(lean, lean));
  pos.xz += lean * t * t * height;
  vec3 side = vec3(dir.x, 0.0, dir.y);
  vec3 fwd = normalize(vec3(lean.x * t, 1.0, lean.y * t));
  vN = normalize(mix(normalize(cross(side, fwd)), tn, 0.8));
  vec3 g = mix(vec3(0.3, 0.24, 0.12), vec3(0.46, 0.37, 0.19), n1) * mix(0.75, 1.15, n3);
  g = mix(g, vec3(0.16, 0.145, 0.075), smoothstep(0.62, 0.8, n2) * 0.55);
  vCol = g * mix(0.9, 1.15, r.x);
  vW = pos; vT = t;
  gl_Position = uVP * vec4(pos, 1.0);
}`;
  const grassFS = FHEAD + `
in vec3 vW; in vec3 vN; in float vT; in vec3 vCol;
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(uCam - vW);
  float sh = shadowAt(vW, vec3(0.0, 1.0, 0.0));
  vec3 alb = vCol * mix(0.6, 1.1, vT);
  vec3 col = shade(alb, n, vW, mix(0.45, 1.0, vT), sh, 0.03, 24.0, 0.35);
  col += alb * uSunCol * 0.8 * pow(max(dot(-v, uSunDir), 0.0), 3.0) * sh * vT;
  outColor = finish(col, vW);
}`;

  // ---- Water ----
  const waterVS = VHEAD + `
layout(location = 0) in vec3 aPos;
out vec3 vW; out vec4 vClip;
void main() { vW = aPos; vClip = uVP * vec4(aPos, 1.0); gl_Position = vClip; }`;
  const waterFS = FHEAD + `
in vec3 vW; in vec4 vClip;
uniform sampler2D uRefl; uniform float uReflOn;
float wh(vec2 p) {
  return texture(uNoise, p * 0.043 + uTime * vec2(0.011, 0.006)).g * 0.55
       + texture(uNoise, p * 0.11 - uTime * vec2(0.008, 0.013)).b * 0.3
       + texture(uNoise, p * 0.47 + uTime * vec2(0.031, -0.022)).a * 0.3 * (1.0 - smoothstep(6.0, 60.0, length(uCam.xz - p)));
}
void main() {
  vec2 p = vW.xz;
  float dist = length(uCam - vW);
  float e = 0.12;
  float h0 = wh(p), hx = wh(p + vec2(e, 0.0)), hz = wh(p + vec2(0.0, e));
  float str = 0.55 * mix(1.0, 0.2, smoothstep(8.0, 220.0, dist));
  vec3 n = normalize(vec3(-(hx - h0) / e * str, 1.0, -(hz - h0) / e * str));
  vec3 v = normalize(uCam - vW);
  float ndv = max(dot(n, v), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 r = reflect(-v, n); r.y = abs(r.y);
  vec3 refl = skyFull(r);
  if (uReflOn > 0.5) {
    vec2 suv = vClip.xy / vClip.w * 0.5 + 0.5;
    suv.y = 1.0 - suv.y;
    suv += n.xz * 0.035;
    vec4 rc = texture(uRefl, suv);
    refl = mix(refl, rc.rgb / uEncode, clamp(rc.a, 0.0, 1.0));
  }
  float ground = hAt(p);
  float depth = max(-ground, 0.0);
  float path = depth / max(v.y, 0.12);
  float sunUp = max(uSunDir.y, 0.0);
  vec3 bed = vec3(0.55, 0.48, 0.34) * (uSunCol * sunUp * 0.9 + uAmbSky);
  float caust = pow(texture(uNoise, p * 0.35 + uTime * 0.04).b * texture(uNoise, p * 0.29 - uTime * 0.03).a * 2.0, 3.0);
  bed *= 1.0 + caust * 2.5 * sunUp * exp(-depth * 0.3);
  vec3 absorb = exp(-vec3(0.45, 0.12, 0.085) * (depth + path));
  vec3 scatter = vec3(0.01, 0.065, 0.075) * (uSunCol * 0.45 + uAmbSky * 2.2);
  vec3 water = bed * absorb + scatter * (1.0 - exp(-path * 0.22));
  float sh = shadowAt(vW, vec3(0.0, 1.0, 0.0));
  vec3 hv = normalize(v + uSunDir);
  float spec = pow(max(dot(n, hv), 0.0), 900.0) * 28.0 + pow(max(dot(n, hv), 0.0), 120.0) * 0.8;
  vec3 col = mix(water, refl, fres) + uSunCol * spec * sh;
  float fn = texture(uNoise, p * 0.21 + uTime * 0.015).b;
  float band = sin(depth * 8.0 - uTime * 1.5 + fn * 9.0) * 0.5 + 0.5;
  float foam = (1.0 - smoothstep(0.0, 0.8, depth)) * smoothstep(0.5, 0.9, band * fn * 1.9) + (1.0 - smoothstep(0.0, 0.15, depth)) * 0.7;
  foam *= smoothstep(0.3, 0.6, texture(uNoise, p * 0.9 - uTime * 0.05).a + 0.2);
  col = mix(col, vec3(0.85) * (uSunCol * max(sunUp, 0.1) * sh + uAmbSky * 1.4), clamp(foam, 0.0, 1.0) * 0.8);
  outColor = finish(col, vW);
}`;

  // ---- Light beams above the crystals ----
  const beamVS = VHEAD + `
layout(location = 0) in vec3 aPos;
uniform vec4 uBeam;
out float vY; out vec3 vW; out vec3 vN;
void main() {
  vec3 wp = uBeam.xyz + vec3(aPos.x * 0.7, aPos.y * 140.0, aPos.z * 0.7);
  vY = aPos.y; vW = wp; vN = normalize(vec3(aPos.x, 0.0, aPos.z));
  gl_Position = uVP * vec4(wp, 1.0);
}`;
  const beamFS = FHEAD + `
in float vY; in vec3 vW; in vec3 vN;
void main() {
  vec3 v = normalize(uCam - vW);
  float edge = pow(abs(dot(normalize(vec3(v.x, 0.0, v.z)), vN)), 1.5);
  float near = smoothstep(6.0, 30.0, length(uCam.xz - vW.xz));
  float a = pow(1.0 - vY, 2.2) * edge * near * (0.8 + 0.2 * sin(uTime * 3.0 - vY * 40.0));
  outColor = vec4(vec3(0.25, 0.8, 1.0) * a * 2.2 * uEncode, 0.0);
}`;

  // ---- Sky ----
  const fullVS = `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 1.0, 1.0); }`;
  const skyFS = FHEAD + `
in vec2 vUV;
uniform vec3 uCamF, uCamR, uCamU; uniform vec2 uTan;
void main() {
  vec2 q = vUV * 2.0 - 1.0;
  vec3 rd = normalize(uCamF + q.x * uTan.x * uCamR + q.y * uTan.y * uCamU);
  vec3 c = skyBase(rd);
  float mu = dot(rd, uSunDir);
  c += uSunCol * smoothstep(0.99955, 0.9998, mu) * 30.0 * smoothstep(-0.015, 0.01, rd.y);
  vec4 cl = clouds(rd);
  c = mix(c, cl.rgb, cl.a);
  outColor = vec4(c * uEncode, (1.0 - cl.a) * step(0.0, rd.y));
}`;

  // ---- Shadow depth ----
  const depthTerrainVS = `#version 300 es
layout(location = 0) in vec3 aPos; uniform mat4 uVP;
void main() { gl_Position = uVP * vec4(aPos, 1.0); }`;
  const depthObjVS = VHEAD + `
layout(location = 0) in vec3 aPos; layout(location = 2) in vec4 aCol; layout(location = 3) in float aWind;
layout(location = 4) in vec4 aInst; layout(location = 5) in vec4 aInst2; layout(location = 6) in vec2 aUV;
uniform float uWindAmt;
out vec2 vUV; out float vMat;
void main() {
  vUV = aUV; vMat = aCol.a;
  float c = cos(aInst2.x), s = sin(aInst2.x);
  vec3 p = aPos * aInst.w;
  p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  vec3 wp = p + aInst.xyz;
  float gust = textureLod(uNoise, aInst.xz * 0.004 + uTime * vec2(0.012, 0.008), 0.0).r;
  wp.xz += vec2(0.8, 0.5) * ((gust - 0.4) * 0.9 + sin(uTime * 1.2 + aInst2.z) * 0.15) * aWind * uWindAmt * aInst.w * 0.05;
  gl_Position = uVP * vec4(wp, 1.0);
}`;
  const depthFS = `#version 300 es
precision mediump float;
void main() {}`;
  const depthLeafFS = `#version 300 es
precision mediump float; precision mediump sampler2D;
uniform sampler2D uLeaf; in vec2 vUV; in float vMat;
void main() { if (vMat > 3.5 && texture(uLeaf, vUV).a < 0.5) discard; }`;

  // ---- Post effects: glow, sun rays, colour ----
  const POST = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 vUV; layout(location = 0) out vec4 outColor;
uniform sampler2D uSrc; uniform vec2 uTexel;
`;
  const prefilterFS = POST + `
uniform float uInvEnc;
void main() {
  vec3 c = (texture(uSrc, vUV + uTexel * vec2(-0.5, -0.5)).rgb + texture(uSrc, vUV + uTexel * vec2(0.5, -0.5)).rgb
          + texture(uSrc, vUV + uTexel * vec2(-0.5, 0.5)).rgb + texture(uSrc, vUV + uTexel * vec2(0.5, 0.5)).rgb) * 0.25 * uInvEnc;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(0.9, 2.6, l);
  outColor = vec4(min(c * k, vec3(60.0)) / uInvEnc, 1.0);
}`;
  const downFS = POST + `
void main() {
  vec2 h = uTexel;
  vec4 s = texture(uSrc, vUV) * 4.0;
  s += texture(uSrc, vUV - h) + texture(uSrc, vUV + h) + texture(uSrc, vUV + vec2(h.x, -h.y)) + texture(uSrc, vUV - vec2(h.x, -h.y));
  outColor = s / 8.0;
}`;
  const upFS = POST + `
void main() {
  vec2 h = uTexel;
  vec4 s = texture(uSrc, vUV + vec2(-h.x * 2.0, 0.0)) + texture(uSrc, vUV + vec2(h.x * 2.0, 0.0))
         + texture(uSrc, vUV + vec2(0.0, -h.y * 2.0)) + texture(uSrc, vUV + vec2(0.0, h.y * 2.0));
  s += (texture(uSrc, vUV + vec2(-h.x, h.y)) + texture(uSrc, vUV + vec2(h.x, h.y)) + texture(uSrc, vUV + vec2(-h.x, -h.y)) + texture(uSrc, vUV + vec2(h.x, -h.y))) * 2.0;
  outColor = s / 12.0;
}`;
  const shaftFS = POST + `
uniform vec3 uCamF, uCamR, uCamU, uSunDir, uSunCol; uniform vec2 uTan; uniform float uEncode;
void main() {
  vec4 s = texture(uSrc, vUV);
  vec2 q = vUV * 2.0 - 1.0;
  vec3 rd = normalize(uCamF + q.x * uTan.x * uCamR + q.y * uTan.y * uCamU);
  float m = clamp(s.a, 0.0, 1.0) * (pow(max(dot(rd, uSunDir), 0.0), 18.0) * 0.8 + pow(max(dot(rd, uSunDir), 0.0), 300.0) * 3.0);
  outColor = vec4(uSunCol * m * uEncode, 1.0);
}`;
  const compositeFS = POST + `
uniform sampler2D uBloom, uShaft;
uniform float uInvEnc, uExposure, uBloomAmt, uShaftAmt, uSeed, uSunVis, uSat;
uniform vec2 uSunUV;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 c = texture(uSrc, vUV).rgb * uInvEnc;
  c += texture(uBloom, vUV).rgb * uInvEnc * uBloomAmt;
  if (uSunVis > 0.001) {
    vec2 d = (uSunUV - vUV) / 40.0;
    vec2 p = vUV + d * hash12(vUV * 731.0 + uSeed);
    float w = 1.0; vec3 acc = vec3(0.0);
    for (int i = 0; i < 40; i++) { acc += texture(uShaft, p).rgb * w; p += d; w *= 0.955; }
    c += acc / 40.0 * uInvEnc * uShaftAmt * uSunVis;
  }
  c *= uExposure;
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c = pow(c, vec3(1.0 / 2.2));
  c = c * c * (3.0 - 2.0 * c) * 0.18 + c * 0.82;   // a little contrast
  vec2 v = vUV - 0.5;
  c *= 1.0 - dot(v, v) * 0.62;
  c += (hash12(vUV * 1000.0 + uSeed) - 0.5) * 0.018;
  outColor = vec4(c, 1.0);
}`;

  const P = {
    terrain: compile(terrainVS, terrainFS, 'terrain'),
    obj: compile(objVS, objFS, 'objects'),
    grass: compile(grassVS, grassFS, 'grass'),
    water: compile(waterVS, waterFS, 'water'),
    beam: compile(beamVS, beamFS, 'beam'),
    sky: compile(fullVS, skyFS, 'sky'),
    depthT: compile(depthTerrainVS, depthFS, 'depth'),
    depthO: compile(depthObjVS, depthLeafFS, 'depth objects'),
    pre: compile(fullVS, prefilterFS, 'bloom'),
    down: compile(fullVS, downFS, 'down'),
    up: compile(fullVS, upFS, 'up'),
    shaft: compile(fullVS, shaftFS, 'rays'),
    comp: compile(fullVS, compositeFS, 'composite'),
  };

  // ===================================================================
  // Put the models on the graphics card
  // ===================================================================
  function upload(attrs, data, index) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = attrs.reduce((s, a) => s + a[1], 0) * 4;
    let off = 0;
    for (const [loc, size] of attrs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
      off += size * 4;
    }
    let count = data.length / (stride / 4), type = null;
    if (index) {
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      count = index.length; type = index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    }
    gl.bindVertexArray(null);
    return { vao, count, type };
  }
  function model(builder, instances) {
    const m = upload([[0, 3], [1, 3], [2, 4], [3, 1], [6, 2]], new Float32Array(builder.d), new Uint32Array(builder.i));
    gl.bindVertexArray(m.vao);
    m.ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, m.ib);
    m.inst = new Float32Array(instances.flat());
    gl.bufferData(gl.ARRAY_BUFFER, m.inst, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(5, 1);
    gl.bindVertexArray(null);
    m.n = instances.length;
    return m;
  }
  const terrainData = buildTerrain();
  const terrain = upload([[0, 3], [1, 3], [2, 1]], terrainData.v, terrainData.idx);
  const shuffle = (a) => { const r = rng(99); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const models = {
    pine: model(makePine(), shuffle(pines)),
    leafy: model(makeLeafy(), shuffle(leafy)),
    bush: model(makeBush(), shuffle(bushes)),
    rock: model(makeRock(), rocks),
    crystal: model(makeCrystal(), crystals.map((c, i) => [c.pos[0], c.pos[1], c.pos[2], 1, i, 1, i * 1.7, 0])),
  };
  const water = upload([[0, 3]], new Float32Array([-3000, 0, -3000, 3000, 0, -3000, -3000, 0, 3000, 3000, 0, 3000]), new Uint16Array([0, 2, 1, 1, 2, 3]));
  const grassBlade = (() => {
    const v = [], ix = [], segs = 4;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, w = (1 - t) * (1 - t * 0.3);
      if (s < segs) v.push(-w, t, 0, w, t, 0); else v.push(0, 1, 0);
    }
    for (let s = 0; s < segs - 1; s++) { const a = s * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const a = (segs - 1) * 2; ix.push(a, a + 1, a + 2);
    // three blades in each clump
    const per = v.length / 3, allV = [], allI = [];
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < v.length; i += 3) allV.push(v[i], v[i + 1], k);
      for (const i of ix) allI.push(i + k * per);
    }
    return upload([[0, 3]], new Float32Array(allV), new Uint16Array(allI));
  })();
  const beamMesh = (() => {
    const v = [], ix = [], seg = 16;
    for (let s = 0; s <= seg; s++) { const a = s / seg * Math.PI * 2; v.push(Math.cos(a), 0, Math.sin(a), Math.cos(a), 1, Math.sin(a)); }
    for (let s = 0; s < seg; s++) { const a = s * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    return upload([[0, 3]], new Float32Array(v), new Uint16Array(ix));
  })();
  const emptyVAO = gl.createVertexArray();

  // ===================================================================
  // Graphics settings
  // ===================================================================
  const QUALITY = {
    low:    { name: 'Low',    res: 0.6,  maxDpr: 1,   msaa: 0, sh0: 0,    sh1: 1024, grassN: 90, grassSp: 0.34,  trees: 0.45, refl: 0,    shafts: 1 },
    medium: { name: 'Medium', res: 0.85, maxDpr: 1.25, msaa: 0, sh0: 1024, sh1: 1536, grassN: 140, grassSp: 0.28, trees: 0.7,  refl: 0, shafts: 1 },
    high:   { name: 'High',   res: 1,    maxDpr: 1.5, msaa: 4, sh0: 2048, sh1: 2048, grassN: 200, grassSp: 0.24, trees: 1,    refl: 0,  shafts: 1 },
    ultra:  { name: 'Ultra',  res: 1,    maxDpr: 2,   msaa: 4, sh0: 4096, sh1: 2048, grassN: 260, grassSp: 0.21, trees: 1,    refl: 0, shafts: 1 },
  };
  const TIMES = {
    sunrise: { name: 'Sunrise',     el: 4,  az: 35,  exposure: 1.15, fog: 0.0018 },
    morning: { name: 'Morning',     el: 28, az: 60,  exposure: 0.78,  fog: 0.0011 },
    noon:    { name: 'Noon',        el: 66, az: 110, exposure: 0.62, fog: 0.0009 },
    golden:  { name: 'Golden hour', el: 9,  az: 205, exposure: 1.0,  fog: 0.0013 },
    sunset:  { name: 'Sunset',      el: 1.6, az: 192, exposure: 1.3, fog: 0.0019 },
  };
  const touchDevice = matchMedia('(pointer: coarse)').matches;
  let qKey = store.get('oe-quality') || (touchDevice ? 'medium' : 'high');
  let tKey = store.get('oe-time') || 'golden';
  if (!QUALITY[qKey]) qKey = 'high';
  if (!TIMES[tKey]) tKey = 'golden';
  if (maxSamples < 4) for (const q of Object.values(QUALITY)) q.msaa = Math.min(q.msaa, maxSamples);
  let Q = QUALITY[qKey];

  // ---- Light from the sun ----
  const light = {};
  function setTime(key) {
    tKey = key;
    const t = TIMES[key];
    setSun(t.el, t.az, t.exposure, t.fog);
    store.set('oe-time', key);
    markButtons();
  }
  // Put the sun anywhere: elevation and direction in degrees (used for time-lapses)
  function setSun(elDeg, azDeg, exposure, fog) {
    const el = elDeg * Math.PI / 180, az = azDeg * Math.PI / 180;
    light.dir = V.norm([Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)]);
    const e = light.dir[1];
    const k = smooth(-0.03, 0.08, e), hi = clamp(e / 0.55, 0, 1);
    const warm = [1.0, 0.36, 0.11], white = [1.0, 0.95, 0.88];
    const s = Math.sqrt(hi), inten = 3.4 * k * (0.5 + 0.5 * hi);
    light.col = [lerp(warm[0], white[0], s) * inten, lerp(warm[1], white[1], s) * inten, lerp(warm[2], white[2], s) * inten];
    const day = smooth(-0.1, 0.3, e), dusk = (1 - smooth(0, 0.42, e)) * smooth(-0.15, 0.02, e);
    light.ambSky = [lerp(0.04, 0.3, day) + dusk * 0.08, lerp(0.05, 0.4, day) + dusk * 0.03, lerp(0.1, 0.58, day) - dusk * 0.06];
    light.ambGround = [0.13 * day + dusk * 0.06, 0.11 * day + dusk * 0.03, 0.07 * day];
    light.exposure = exposure; light.fog = fog;
    shadows.farDirty = true;
  }

  // ===================================================================
  // Render targets (remade when the window or graphics setting changes)
  // ===================================================================
  const shadows = { near: null, far: null, nearM: null, farM: null, farDirty: true };
  let T = {}, viewW = 0, viewH = 0;
  function buildTargets() {
    for (const k in T) { if (Array.isArray(T[k])) T[k].forEach(freeTarget); else freeTarget(T[k]); }
    T = {};
    const dpr = Math.min(devicePixelRatio || 1, Q.maxDpr);
    viewW = Math.max(16, Math.round(innerWidth * dpr * Q.res));
    viewH = Math.max(16, Math.round(innerHeight * dpr * Q.res));
    canvas.width = viewW; canvas.height = viewH;
    T.scene = colorTarget(viewW, viewH, !Q.msaa);
    if (Q.msaa) {
      const fb = gl.createFramebuffer(), c = gl.createRenderbuffer(), d = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.bindRenderbuffer(gl.RENDERBUFFER, c);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Q.msaa, HDR.internal, viewW, viewH);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
      gl.bindRenderbuffer(gl.RENDERBUFFER, d);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Q.msaa, gl.DEPTH_COMPONENT24, viewW, viewH);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) T.scene.ms = { fb, c, d };
      else { gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(c); gl.deleteRenderbuffer(d); freeTarget(T.scene); T.scene = colorTarget(viewW, viewH, true); }
    }
    if (Q.refl) T.refl = colorTarget(Math.round(viewW * Q.refl), Math.round(viewH * Q.refl), true);
    T.shaft = colorTarget(Math.max(8, viewW >> 2), Math.max(8, viewH >> 2), false);
    T.bloom = [];
    let w = viewW >> 1, h = viewH >> 1;
    for (let i = 0; i < 6 && w > 4 && h > 4; i++) { T.bloom.push(colorTarget(w, h, false)); w >>= 1; h >>= 1; }
    if (!shadows.far || shadows.far.size !== Q.sh1) { if (shadows.far) { gl.deleteTexture(shadows.far.tex); gl.deleteFramebuffer(shadows.far.fb); } shadows.far = shadowTarget(Q.sh1); shadows.farDirty = true; }
    if (shadows.near && shadows.near.size !== Q.sh0) { gl.deleteTexture(shadows.near.tex); gl.deleteFramebuffer(shadows.near.fb); shadows.near = null; }
    if (Q.sh0 && !shadows.near) shadows.near = shadowTarget(Q.sh0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ===================================================================
  // The player
  // ===================================================================
  const player = { pos: [spawn[0], spawn[1], spawn[2]], vel: [0, 0, 0], yaw: 0, pitch: 0.02, ground: true, bob: 0, swim: false };
  const EYE = 1.7;
  function blocked(x, z) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = colliders.get((Math.floor(x / 8) + dx) + ',' + (Math.floor(z / 8) + dz));
      if (!list) continue;
      for (const [cx, cz, r] of list) {
        const d = Math.hypot(x - cx, z - cz);
        if (d < r + 0.35) return [cx, cz, r + 0.35, d];
      }
    }
    return null;
  }
  function updatePlayer(dt) {
    const [mx, my] = input.consumeMouse();
    player.yaw -= mx * 0.0022;
    player.pitch = clamp(player.pitch - my * 0.0022, -1.45, 1.45);
    if (input.isDown('KeyQ')) player.yaw += dt * 1.8;
    if (input.isDown('KeyE')) player.yaw -= dt * 1.8;
    const f = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const s = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const run = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const groundH = heightAt(player.pos[0], player.pos[2]);
    player.swim = groundH < -1.15 && player.pos[1] <= -1.05;
    const speed = player.swim ? 2.6 : run ? 8.5 : 4.6;
    const fw = [-Math.sin(player.yaw), -Math.cos(player.yaw)], rt = [Math.cos(player.yaw), -Math.sin(player.yaw)];
    let wx = fw[0] * f + rt[0] * s, wz = fw[1] * f + rt[1] * s;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }
    const accel = player.ground || player.swim ? 14 : 3;
    player.vel[0] += (wx * speed - player.vel[0]) * Math.min(1, accel * dt);
    player.vel[2] += (wz * speed - player.vel[2]) * Math.min(1, accel * dt);
    let nx = player.pos[0] + player.vel[0] * dt, nz = player.pos[2] + player.vel[2] * dt;
    // too steep to walk up?
    const nh = heightAt(nx, nz);
    if (player.ground && nh - groundH > 1.25 * Math.hypot(nx - player.pos[0], nz - player.pos[2]) + 0.02 && nh > player.pos[1]) {
      nx = player.pos[0]; nz = player.pos[2]; player.vel[0] *= 0.3; player.vel[2] *= 0.3;
    }
    const hit = blocked(nx, nz);
    if (hit) { const [cx, cz, r, d] = hit; nx = cx + (nx - cx) / (d || 1) * r; nz = cz + (nz - cz) / (d || 1) * r; }
    const rr = Math.hypot(nx, nz);
    if (rr > 232) { nx *= 232 / rr; nz *= 232 / rr; }
    player.pos[0] = nx; player.pos[2] = nz;
    // up and down
    const floor = Math.max(heightAt(nx, nz), -1.1);
    if ((input.wasPressed('Space')) && (player.ground || player.swim)) { player.vel[1] = player.swim ? 3.5 : 6.5; player.ground = false; }
    player.vel[1] -= (player.swim ? 6 : 20) * dt;
    player.pos[1] += player.vel[1] * dt;
    if (player.pos[1] <= floor) { player.pos[1] = floor; player.vel[1] = Math.max(0, player.vel[1]); player.ground = true; }
    else if (player.pos[1] > floor + 0.25) player.ground = false;
    else if (player.vel[1] <= 0) { player.pos[1] = floor; player.ground = true; }
    const moving = Math.hypot(player.vel[0], player.vel[2]);
    if (player.ground && moving > 0.5) player.bob += dt * moving * 1.9;
  }
  function cameraWalk() {
    const bobY = Math.sin(player.bob) * 0.045, bobX = Math.cos(player.bob * 0.5) * 0.03;
    const swimY = player.swim ? Math.sin(time * 1.6) * 0.06 : 0;
    const cp = Math.cos(player.pitch);
    const fwd = [-Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp];
    const right = [Math.cos(player.yaw), 0, -Math.sin(player.yaw)];
    const eye = [player.pos[0] + right[0] * bobX, player.pos[1] + EYE + bobY + swimY, player.pos[2] + right[2] * bobX];
    eye[1] = Math.max(eye[1], 0.35);
    return { eye, fwd, right, up: V.cross(right, fwd) };
  }

  // ===================================================================
  // Drawing a frame
  // ===================================================================
  let time = 0;
  let FOV = 68 * Math.PI / 180, frameDt = 1 / 60;
  function common(p, cam, vp) {
    gl.useProgram(p);
    gl.uniformMatrix4fv(p.u('uVP'), false, vp);
    gl.uniform1f(p.u('uTime'), time);
    gl.uniform3fv(p.u('uCam'), cam);
    gl.uniform3fv(p.u('uSunDir'), light.dir);
    gl.uniform3fv(p.u('uSunCol'), light.col);
    gl.uniform3fv(p.u('uAmbSky'), light.ambSky);
    gl.uniform3fv(p.u('uAmbGround'), light.ambGround);
    gl.uniform1f(p.u('uFogDen'), light.fog);
    gl.uniform1f(p.u('uEncode'), ENCODE);
    gl.uniform3f(p.u('uHMap'), HALF, 1 / CELL, N);
    gl.uniform1i(p.u('uNoise'), 0);
    gl.uniform1i(p.u('uHeight'), 1);
    gl.uniform1i(p.u('uSh0'), 2);
    gl.uniform1i(p.u('uSh1'), 3);
    gl.uniform1i(p.u('uRefl'), 4);
    gl.uniform1i(p.u('uLeaf'), 8);
    gl.uniform1i(p.u('uTrackMask'), 9);
    if (shadows.nearM) gl.uniformMatrix4fv(p.u('uShM0'), false, shadows.nearM);
    if (shadows.farM) gl.uniformMatrix4fv(p.u('uShM1'), false, shadows.farM);
    gl.uniform2f(p.u('uShT'), shadows.near ? 1 / shadows.near.size : 0, 1 / shadows.far.size);
    gl.uniform1f(p.u('uSh0On'), shadows.near && Q.sh0 ? 1 : 0);
    gl.uniform4fv(p.u('uLights'), lightsArr);
    gl.uniform1f(p.u('uClip'), pass.clip);
    gl.uniform1f(p.u('uGeoAlpha'), pass.geoAlpha);
  }
  const lightsArr = new Float32Array(32);
  const pass = { clip: 0, geoAlpha: 0 };
  const BIAS = new Float32Array([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1]);

  function lightMatrix(center, radius, size) {
    const d = light.dir, up = Math.abs(d[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0];
    const view = M.lookAt(V.scale(d, 420), [0, 0, 0], up);
    const c = M.apply(view, center);
    const texel = (radius * 2) / size;
    const cx = Math.round(c[0] / texel) * texel, cy = Math.round(c[1] / texel) * texel;
    const proj = M.ortho(cx - radius, cx + radius, cy - radius, cy + radius, 40, 820);
    return M.mul(proj, view);
  }
  function drawModels(p, vpFilter) {
    for (const key of ['pine', 'leafy', 'bush', 'rock']) {
      const m = models[key];
      const n = key === 'rock' ? m.n : Math.round(m.n * Q.trees);
      if (vpFilter && key === 'bush' && p === P.depthO) continue;
      gl.uniform1f(p.u('uWindAmt'), key === 'rock' ? 0 : 1);
      gl.uniform1f(p.u('uSpin'), 0);
      gl.bindVertexArray(m.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, n);
    }
  }
  function renderShadow(target, vp) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.viewport(0, 0, target.size, target.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    gl.useProgram(P.depthT);
    gl.uniformMatrix4fv(P.depthT.u('uVP'), false, vp);
    gl.bindVertexArray(terrain.vao);
    gl.drawElements(gl.TRIANGLES, terrain.count, terrain.type, 0);
    gl.useProgram(P.depthO);
    gl.uniformMatrix4fv(P.depthO.u('uVP'), false, vp);
    gl.uniform1f(P.depthO.u('uTime'), time);
    gl.uniform1i(P.depthO.u('uNoise'), 0);
    gl.uniform1i(P.depthO.u('uLeaf'), 8);
    drawModels(P.depthO, true);
    drawRace(P.depthO, true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
  function drawWorld(cam, vp, withGrass, withWater) {
    // Terrain
    common(P.terrain, cam.eye, vp);
    gl.bindVertexArray(terrain.vao);
    gl.drawElements(gl.TRIANGLES, terrain.count, terrain.type, 0);
    drawTrack(cam, vp);
    // Trees, bushes, rocks
    common(P.obj, cam.eye, vp);
    gl.uniform3f(P.obj.u('uEmissive'), 0, 0, 0);
    drawModels(P.obj);
    drawRace(P.obj, false);
    // Crystals
    const left = crystals.filter((c) => !c.got).length;
    if (left) {
      gl.uniform1f(P.obj.u('uWindAmt'), 0);
      gl.uniform1f(P.obj.u('uSpin'), 1);
      const pulse = 1 + Math.sin(time * 2.5) * 0.15;
      gl.uniform3f(P.obj.u('uEmissive'), 0.35 * 6 * pulse, 1.4 * 6 * pulse, 1.9 * 6 * pulse);
      gl.bindVertexArray(models.crystal.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, models.crystal.count, models.crystal.type, 0, left);
    }
    if (withWater) {
      common(P.water, cam.eye, vp);
      gl.uniform1f(P.water.u('uReflOn'), T.refl ? 1 : 0);
      gl.bindVertexArray(water.vao);
      gl.drawElements(gl.TRIANGLES, water.count, water.type, 0);
    }
    if (withGrass) {
      common(P.grass, cam.eye, vp);
      const sp = Q.grassSp, G = Q.grassN;
      gl.uniform2f(P.grass.u('uOrigin'), Math.floor(cam.eye[0] / sp) * sp - (G / 2) * sp, Math.floor(cam.eye[2] / sp) * sp - (G / 2) * sp);
      gl.uniform1f(P.grass.u('uSpacing'), sp);
      gl.uniform1i(P.grass.u('uGridN'), G);
      gl.uniform1f(P.grass.u('uFar'), G * sp * 0.5);
      gl.bindVertexArray(grassBlade.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, grassBlade.count, grassBlade.type, 0, G * G);
    }
  }
  function fullscreen(p, target) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    gl.viewport(0, 0, target ? target.w : viewW, target ? target.h : viewH);
    gl.useProgram(p);
    gl.bindVertexArray(emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function bindTex(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }

  function render() {
    const cam = camera();
    const aspect = viewW / viewH;
    const proj = M.persp(FOV, aspect, 0.1, 2500);
    const vp = M.mul(proj, M.lookAt(cam.eye, V.add(cam.eye, cam.fwd), [0, 1, 0]));
    const tanY = Math.tan(FOV / 2), tanX = tanY * aspect;


    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    bindTex(0, noiseTex); bindTex(1, heightTex); bindTex(8, leafTex); bindTex(9, maskTex);
    bindTex(2, null); bindTex(3, null); bindTex(4, null);

    // 1. Shadows: far map covers the whole island (only redrawn when the sun moves), near map follows you
    if (shadows.farDirty) {
      shadows.farM = lightMatrix([0, 10, 0], 250, shadows.far.size);
      renderShadow(shadows.far, shadows.farM);
      shadows.farM = M.mul(BIAS, shadows.farM);
      shadows.farDirty = false;
    }
    if (shadows.near) {
      const c = [cam.eye[0] + cam.fwd[0] * 22, cam.eye[1], cam.eye[2] + cam.fwd[2] * 22];
      const m = lightMatrix(c, 40, shadows.near.size);
      renderShadow(shadows.near, m);
      shadows.nearM = M.mul(BIAS, m);
    }
    bindTex(2, shadows.near ? shadows.near.tex : shadows.far.tex); bindTex(3, shadows.far.tex);

    // 2. Reflection of the island in the water (seen from under the water)
    if (T.refl) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.refl.fb);
      gl.viewport(0, 0, T.refl.w, T.refl.h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const mEye = [cam.eye[0], -cam.eye[1], cam.eye[2]], mF = [cam.fwd[0], -cam.fwd[1], cam.fwd[2]];
      const mvp = M.mul(proj, M.lookAt(mEye, V.add(mEye, mF), [0, 1, 0]));
      pass.clip = 1; pass.geoAlpha = 1;
      drawWorld({ eye: mEye }, mvp, false, false);
      pass.clip = 0; pass.geoAlpha = 0;
    }
    bindTex(4, T.refl ? T.refl.tex : null);

    // 3. The main picture
    const target = T.scene.ms || T.scene;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.viewport(0, 0, viewW, viewH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawWorld(cam, vp, true, false);
    // sky fills in everything that's left
    common(P.sky, cam.eye, vp);
    gl.uniform3fv(P.sky.u('uCamF'), cam.fwd); gl.uniform3fv(P.sky.u('uCamR'), cam.right); gl.uniform3fv(P.sky.u('uCamU'), cam.up);
    gl.uniform2f(P.sky.u('uTan'), tanX, tanY);
    gl.bindVertexArray(emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // light beams (added on top, see-through)
    if (crystals.some((c) => !c.got)) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      common(P.beam, cam.eye, vp);
      gl.bindVertexArray(beamMesh.vao);
      for (const c of crystals) {
        if (c.got) continue;
        gl.uniform4f(P.beam.u('uBeam'), c.pos[0], c.pos[1] + 1, c.pos[2], 1);
        gl.drawElements(gl.TRIANGLES, beamMesh.count, beamMesh.type, 0);
      }
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    drawFX(cam, vp);
    if (T.scene.ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.scene.ms.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.scene.fb);
      gl.blitFramebuffer(0, 0, viewW, viewH, 0, 0, viewW, viewH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.disable(gl.DEPTH_TEST);

    // 4. Glow around bright things (bloom)
    bindTex(2, null); bindTex(3, null); bindTex(4, null);
    gl.activeTexture(gl.TEXTURE5);
    const src = (t) => { gl.bindTexture(gl.TEXTURE_2D, t.tex); };
    gl.useProgram(P.pre); gl.uniform1i(P.pre.u('uSrc'), 5); gl.uniform2f(P.pre.u('uTexel'), 1 / viewW, 1 / viewH); gl.uniform1f(P.pre.u('uInvEnc'), 1 / ENCODE);
    src(T.scene); fullscreen(P.pre, T.bloom[0]);
    gl.useProgram(P.down); gl.uniform1i(P.down.u('uSrc'), 5);
    for (let i = 1; i < T.bloom.length; i++) { src(T.bloom[i - 1]); gl.useProgram(P.down); gl.uniform2f(P.down.u('uTexel'), 1 / T.bloom[i - 1].w, 1 / T.bloom[i - 1].h); fullscreen(P.down, T.bloom[i]); }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(P.up); gl.uniform1i(P.up.u('uSrc'), 5);
    for (let i = T.bloom.length - 1; i > 0; i--) { src(T.bloom[i]); gl.useProgram(P.up); gl.uniform2f(P.up.u('uTexel'), 1 / T.bloom[i].w, 1 / T.bloom[i].h); fullscreen(P.up, T.bloom[i - 1]); }
    gl.disable(gl.BLEND);

    // 5. Sun rays
    const sunClip = M.apply(vp, V.add(cam.eye, V.scale(light.dir, 1000)));
    const sunUV = [sunClip[0] * 0.5 + 0.5, sunClip[1] * 0.5 + 0.5];
    const facing = V.dot(cam.fwd, light.dir);
    const sunVis = sunClip[3] > 0 ? smooth(0.1, 0.55, facing) * (1 - smooth(0.6, 1.6, Math.max(Math.abs(sunUV[0] - 0.5), Math.abs(sunUV[1] - 0.5)))) : 0;
    if (sunVis > 0.001) {
      gl.useProgram(P.shaft);
      gl.uniform1i(P.shaft.u('uSrc'), 5);
      gl.uniform3fv(P.shaft.u('uCamF'), cam.fwd); gl.uniform3fv(P.shaft.u('uCamR'), cam.right); gl.uniform3fv(P.shaft.u('uCamU'), cam.up);
      gl.uniform2f(P.shaft.u('uTan'), tanX, tanY);
      gl.uniform3fv(P.shaft.u('uSunDir'), light.dir); gl.uniform3fv(P.shaft.u('uSunCol'), light.col);
      gl.uniform1f(P.shaft.u('uEncode'), ENCODE);
      src(T.scene); fullscreen(P.shaft, T.shaft);
    }

    // 6. Put it all together on the screen
    gl.useProgram(P.comp);
    bindTex(5, T.scene.tex); bindTex(6, T.bloom[0].tex); bindTex(7, T.shaft.tex);
    gl.uniform1i(P.comp.u('uSrc'), 5); gl.uniform1i(P.comp.u('uBloom'), 6); gl.uniform1i(P.comp.u('uShaft'), 7);
    gl.uniform1f(P.comp.u('uInvEnc'), 1 / ENCODE);
    gl.uniform1f(P.comp.u('uExposure'), light.exposure);
    gl.uniform1f(P.comp.u('uBloomAmt'), 0.09);
    gl.uniform1f(P.comp.u('uShaftAmt'), 0.38);
    gl.uniform1f(P.comp.u('uSat'), 1.08);
    gl.uniform1f(P.comp.u('uSeed'), (time * 60) % 97);
    gl.uniform1f(P.comp.u('uSunVis'), sunVis);
    gl.uniform2f(P.comp.u('uSunUV'), sunUV[0], sunUV[1]);
    fullscreen(P.comp, null);
    bindTex(5, null); bindTex(6, null); bindTex(7, null);
  }

  // ===================================================================
  // Sounds: wind and waves (made from noise), and a chime for crystals
  // ===================================================================
  const ambience = { started: false };
  function startAmbience() {
    Audio.unlock();
    const ctx = Audio.ctx;
    if (!ctx || ambience.started) return;
    ambience.started = true;
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const make = (freq, q) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(ctx.destination); src.start();
      return g;
    };
    ambience.waves = make(420, 0.4);
    ambience.wind = make(900, 1.2);
  }
  function updateAmbience() {
    if (!ambience.started) return;
    const ctx = Audio.ctx, t = ctx.currentTime;
    let shore = 99;
    for (let a = 0; a < 6.28; a += 0.5) for (const r of [4, 12, 30]) {
      if (heightAt(player.pos[0] + Math.cos(a) * r, player.pos[2] + Math.sin(a) * r) < 0) shore = Math.min(shore, r);
    }
    const waves = (paused ? 0 : 1) * clamp(1 - shore / 40, 0.05, 1) * (0.55 + 0.45 * Math.sin(time * 0.6) ** 2) * 0.5;
    const wind = (paused ? 0 : 1) * (0.05 + clamp(player.pos[1] / 60, 0, 1) * 0.2) * (0.7 + 0.3 * Math.sin(time * 0.31));
    ambience.waves.gain.setTargetAtTime(waves, t, 0.3);
    ambience.wind.gain.setTargetAtTime(wind, t, 0.5);
  }

  // ===================================================================
  // The game: find the crystals
  // ===================================================================
  let found = 0, paused = true, started = false, playTime = 0, finished = false;
  const hud = { count: $('count'), time: $('time'), fps: $('fps'), toast: $('toast'), overlay: $('overlay'), title: $('overlay-title'), text: $('overlay-text') };
  let toastTimer = 0;
  function toast(msg) {
    hud.toast.textContent = msg; hud.toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => hud.toast.classList.remove('show'), 2200);
  }
  const fmt = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  function updateCrystals() {
    for (let i = 0; i < crystals.length; i++) {
      const c = crystals[i];
      if (c.got) continue;
      const dx = player.pos[0] - c.pos[0], dz = player.pos[2] - c.pos[2], dy = player.pos[1] - c.pos[1];
      if (Math.hypot(dx, dz) < 2.6 && Math.abs(dy) < 4) {
        c.got = true; found++;
        // move the remaining crystals to the front of the list so the GPU draws only those
        const left = crystals.filter((k) => !k.got);
        models.crystal.inst = new Float32Array(left.map((k) => [k.pos[0], k.pos[1], k.pos[2], 1, crystals.indexOf(k), 1, crystals.indexOf(k) * 1.7, 0]).flat());
        gl.bindBuffer(gl.ARRAY_BUFFER, models.crystal.ib);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, models.crystal.inst);
        Forge.Arcade.earn(3, 'crystal');
        [784, 988, 1319, 1568].forEach((f, k) => setTimeout(() => Audio.tone({ freq: f, duration: 0.5, type: 'sine', volume: 0.35 }), k * 90));
        hud.count.textContent = found + ' / ' + crystals.length;
        if (found === crystals.length) {
          finished = true;
          Forge.Arcade.earn(25, 'all crystals');
          toast('🎉 All crystals found in ' + fmt(playTime) + '!');
          setTimeout(() => { hud.title.textContent = 'All crystals found!'; hud.text.textContent = 'Time: ' + fmt(playTime) + '. Keep exploring, or press R to play again.'; pause(); }, 2500);
        } else toast('💎 Crystal ' + found + ' of ' + crystals.length);
      }
    }
  }
  function resetGame() {
    crystals.forEach((c) => { c.got = false; });
    models.crystal.inst = new Float32Array(crystals.map((c, i) => [c.pos[0], c.pos[1], c.pos[2], 1, i, 1, i * 1.7, 0]).flat());
    gl.bindBuffer(gl.ARRAY_BUFFER, models.crystal.ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, models.crystal.inst);
    found = 0; playTime = 0; finished = false;
    player.pos = spawn.slice(); player.vel = [0, 0, 0]; player.yaw = 0; player.pitch = 0.02;
    hud.count.textContent = '0 / ' + crystals.length;
  }

  // ---- Menus ----
  function markButtons() {
    document.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('on', b.dataset.q === qKey));
    document.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === tKey));
  }
  function setQuality(key) {
    qKey = key; Q = QUALITY[key];
    store.set('oe-quality', key);
    buildTargets();
    markButtons();
  }
  for (const [k, q] of Object.entries(QUALITY)) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.q = k; b.textContent = q.name;
    b.addEventListener('click', (e) => { e.stopPropagation(); setQuality(k); autoQ.done = true; });
    $('q-row').appendChild(b);
  }
  for (const [k, t] of Object.entries(TIMES)) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.t = k; b.textContent = t.name;
    b.addEventListener('click', (e) => { e.stopPropagation(); setTime(k); });
    $('t-row').appendChild(b);
  }
  $('opts').addEventListener('click', (e) => e.stopPropagation());
  function play() {
    if (!started) startRace();
    startSound();
    paused = false; started = true;
    hud.overlay.hidden = true;
    input.lockPointer();
    startAmbience();
  }
  function pause() {
    paused = true;
    hud.overlay.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
    $('go').textContent = '▶ Keep riding';
    hud.title.textContent = 'Paused'; hud.text.textContent = 'Click or press F to shoot. Space to jump, C to duck, E to jump onto the train.';
  }
  $('go').addEventListener('click', (e) => { e.stopPropagation(); play(); });
  hud.overlay.addEventListener('click', play);
  canvas.addEventListener('click', () => { if (!paused) input.lockPointer(); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (!paused) pause(); }
    if (paused) return;
    if (e.code === 'KeyT') { const keys = Object.keys(TIMES); setTime(keys[(keys.indexOf(tKey) + 1) % keys.length]); toast('☀️ ' + TIMES[tKey].name); }
    if (e.code === 'KeyH') document.body.classList.toggle('photo');
  });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !paused && !touchDevice && started && input.locked === false && lockWanted) pause(); });
  let lockWanted = false;
  document.addEventListener('pointerlockchange', () => { lockWanted = !!document.pointerLockElement; });
  addEventListener('resize', () => buildTargets());
  if (input.touch) {
    // touch: a button for time of day as well
    const pad = input.touch.root.querySelector('.pad.r');
    if (pad) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tb'; b.textContent = '☀️';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); const keys = Object.keys(TIMES); setTime(keys[(keys.indexOf(tKey) + 1) % keys.length]); toast('☀️ ' + TIMES[tKey].name); });
      pad.appendChild(b);
    }
  }

  // ---- Lower the graphics automatically if the device is struggling ----
  const autoQ = { t: 0, frames: 0, done: !!store.get('oe-quality') };
  function checkSpeed(dt) {
    if (autoQ.done || paused) return;
    autoQ.t += dt; autoQ.frames++;
    if (autoQ.t < 4) return;
    const fps = autoQ.frames / autoQ.t;
    autoQ.t = 0; autoQ.frames = 0;
    const order = ['low', 'medium', 'high', 'ultra'], i = order.indexOf(qKey);
    if (fps < 34 && i > 0) { setQuality(order[i - 1]); store.remove('oe-quality'); toast('Graphics: ' + Q.name + ' (smoother)'); }
    else autoQ.done = true;
  }

  // ---- Shape helpers ----
  function cyl(b, p0, p1, r0, r1, colorAt, mat, seg) {
    seg = seg || 8;
    const ax = V.sub(p1, p0), len = Math.hypot(ax[0], ax[1], ax[2]), d = V.norm(ax);
    const u = V.norm(V.cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), w = V.cross(d, u);
    const rings = Math.max(1, Math.round(len / 0.5)), base = b.d.length / 13;
    for (let k = 0; k <= rings; k++) {
      const t = k / rings, c = V.add(p0, V.scale(ax, t)), r = lerp(r0, r1, t), col = typeof colorAt === 'function' ? colorAt(t) : colorAt;
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2, n = V.add(V.scale(u, Math.cos(a)), V.scale(w, Math.sin(a)));
        b.vert(V.add(c, V.scale(n, r)), n, col, mat, 0);
      }
    }
    for (let k = 0; k < rings; k++) for (let s = 0; s < seg; s++) { const a = base + k * (seg + 1) + s, c = a + seg + 1; b.tri(a, c, a + 1); b.tri(a + 1, c, c + 1); }
    for (const [pc, r, sign, t] of [[p0, r0, -1, 0], [p1, r1, 1, 1]]) {   // caps
      const col = typeof colorAt === 'function' ? colorAt(t) : colorAt, n = V.scale(d, sign);
      const mid = b.vert(pc, n, col, mat, 0), ring = [];
      for (let s = 0; s <= seg; s++) { const a = (s / seg) * Math.PI * 2; ring.push(b.vert(V.add(pc, V.scale(V.add(V.scale(u, Math.cos(a)), V.scale(w, Math.sin(a))), r)), n, col, mat, 0)); }
      for (let s = 0; s < seg; s++) b.tri(mid, ring[s], ring[s + 1]);
    }
  }
  function obox(b, c, ax, ay, az, col, mat) {
    for (const [n, u, v] of [[ax, ay, az], [V.scale(ax, -1), az, ay], [ay, az, ax], [V.scale(ay, -1), ax, az], [az, ax, ay], [V.scale(az, -1), ay, ax]]) {
      const nn = V.norm(n), p = (su, sv) => V.add(V.add(V.add(c, n), V.scale(u, su)), V.scale(v, sv));
      const ids = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)].map((q) => b.vert(q, nn, col, mat, 0));
      b.tri(ids[0], ids[1], ids[2]); b.tri(ids[0], ids[2], ids[3]);
    }
  }
  // ===================================================================
  // OUTLAW EXPRESS: the railway, the steam train, the Black Hat Gang
  // ===================================================================
  const TRAIN_SPEED = 13, RAIL_TOP = 0.38, GAP = 1.6;
  // ---- Rails: gravel, steel ----
  const railVS = VHEAD + `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNor; layout(location = 2) in vec3 aUV;
out vec3 vW; out vec3 vN; out vec3 vUV;
void main() { vW = aPos; vN = aNor; vUV = aUV; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const railFS = FHEAD + `
in vec3 vW; in vec3 vN; in vec3 vUV;
void main() {
  vec3 n = normalize(vN);
  float sh = shadowAt(vW, n);
  vec3 col;
  if (vUV.z < 0.5) {
    float g1 = texture(uNoise, vW.xz * 2.3).a, g2 = texture(uNoise, vW.xz * 0.6).b;
    vec3 alb = vec3(0.3, 0.27, 0.24) * mix(0.55, 1.3, g1) * mix(0.85, 1.1, g2);
    alb = mix(alb, vec3(0.42, 0.3, 0.2), smoothstep(0.75, 1.0, abs(vUV.x)));
    vec3 nb = normalize(n + vec3(g1 - 0.5, 0.0, g2 - 0.5) * 0.5);
    col = shade(alb, nb, vW, 1.0, sh, 0.05, 10.0, 0.0);
  } else {
    float top = smoothstep(0.6, 0.9, n.y);
    vec3 alb = mix(vec3(0.16, 0.1, 0.07), vec3(0.5, 0.5, 0.52), top);
    col = shade(alb, n, vW, 1.0, sh, mix(0.1, 1.0, top), 90.0, 0.0);
  }
  outColor = finish(col, vW);
}`;
  P.track = compile(railVS, railFS, 'rails');
  const railMesh = (() => {
    const v = [], ix = [];
    const vert = (p, n, u, s, kind) => { v.push(p[0], p[1], p[2], n[0], n[1], n[2], u, s, kind); return v.length / 9 - 1; };
    const ring = (i, last) => { const j = wrapI(i); return { c: [track.x[j], track.y[j], track.z[j]], r: [track.rx[j], 0, track.rz[j]], s: last ? LAP : track.s[j] }; };
    const strip = (pts, kind) => {    // pts: [[lateral, height, nx, ny]...] across; repeated along the whole loop
      const W = pts.length, base = v.length / 9;
      for (let i = 0; i <= track.n; i++) {
        const R = ring(i, i === track.n);
        for (const [w, y, nx, ny] of pts) vert([R.c[0] + R.r[0] * w, R.c[1] + y, R.c[2] + R.r[2] * w], V.norm([R.r[0] * nx, ny, R.r[2] * nx]), w / 2.6, R.s, kind);
      }
      for (let i = 0; i < track.n; i++) for (let a = 0; a < W - 1; a++) { const q = base + i * W + a; ix.push(q, q + 1, q + W + 1, q, q + W + 1, q + W); }
    };
    strip([[-2.6, -0.1, -0.6, 1], [-1.7, 0.16, -0.1, 1], [1.7, 0.16, 0.1, 1], [2.6, -0.1, 0.6, 1]], 0);   // gravel
    for (const c of [-0.72, 0.72]) strip([[c - 0.04, 0.26, -1, 0.2], [c - 0.04, RAIL_TOP, -0.3, 1], [c + 0.04, RAIL_TOP, 0.3, 1], [c + 0.04, 0.26, 1, 0.2]], 1);
    return upload([[0, 3], [1, 3], [2, 3]], new Float32Array(v), new Uint32Array(ix));
  })();
  function railAt(s) {
    s = ((s % LAP) + LAP) % LAP;
    const f = s / track.step, i = Math.floor(f) % track.n, j = (i + 1) % track.n, u = f - Math.floor(f);
    const tx = lerp(track.tx[i], track.tx[j], u), tz = lerp(track.tz[i], track.tz[j], u), l = Math.hypot(tx, tz) || 1;
    return { x: lerp(track.x[i], track.x[j], u), y: lerp(track.y[i], track.y[j], u) + RAIL_TOP, z: lerp(track.z[i], track.z[j], u), tx: tx / l, tz: tz / l, rx: tz / l, rz: -tx / l };
  }

  // ---- Models ----
  const WOODR = [0.32, 0.09, 0.05], WOODB = [0.27, 0.17, 0.1], IRON = [0.07, 0.07, 0.075], BRASS = [0.6, 0.45, 0.15], SAND = [0.5, 0.33, 0.21];
  function wheelsUnder(b, len, r, n) {
    for (let k = 0; k < n; k++) {
      const z = -len / 2 + 1.2 + k * (len - 2.4) / Math.max(1, n - 1);
      for (const s of [-1, 1]) cyl(b, [s * 0.66, r, z], [s * 0.82, r, z], r, r, IRON, 8, 14);
    }
    obox(b, [0, 0.75, 0], [1.1, 0, 0], [0, 0.12, 0], [0, 0, len / 2 - 0.2], IRON, 7);
  }
  function makeLoco() {
    const b = new Builder();
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { const z = -1.6 + k * 1.75; cyl(b, [s * 0.68, 0.85, z], [s * 0.86, 0.85, z], 0.85, 0.85, [0.45, 0.05, 0.04], 9, 18); cyl(b, [s * 0.86, 0.85, z], [s * 0.9, 0.85, z], 0.18, 0.18, IRON, 8, 8); }
    for (const z of [3.6, 4.6]) for (const s of [-1, 1]) cyl(b, [s * 0.66, 0.45, z], [s * 0.82, 0.45, z], 0.45, 0.45, IRON, 8, 12);
    for (const s of [-1, 1]) obox(b, [s * 0.95, 0.85, -0.1], [0.04, 0, 0], [0, 0.07, 0], [0, 0, 1.9], [0.55, 0.55, 0.57], 8);   // rods
    obox(b, [0, 1.25, 1.2], [1.05, 0, 0], [0, 0.15, 0], [0, 0, 4.2], IRON, 7);
    cyl(b, [0, 2.3, -0.8], [0, 2.3, 4.9], 0.95, 0.95, [0.08, 0.08, 0.09], 8, 20);                       // boiler
    for (const z of [0.3, 2.0, 3.7]) cyl(b, [0, 2.3, z], [0, 2.3, z + 0.12], 0.98, 0.98, BRASS, 8, 20);
    cyl(b, [0, 2.3, 4.9], [0, 2.3, 5.05], 0.8, 0.8, IRON, 8, 16);
    cyl(b, [0, 3.1, 4.2], [0, 4.7, 4.2], 0.32, 0.62, [0.08, 0.08, 0.09], 8, 14);                          // smokestack
    cyl(b, [0, 3.1, 2.4], [0, 3.65, 2.4], 0.4, 0.32, BRASS, 8, 14);                                       // steam dome
    obox(b, [0, 2.9, -2.6], [1.25, 0, 0], [0, 1.45, 0], [0, 0, 1.3], WOODR, 9);                           // cab
    obox(b, [0, 4.4, -2.6], [1.4, 0, 0], [0, 0.07, 0], [0, 0, 1.55], [0.12, 0.08, 0.05], 9);
    for (const s of [-1, 1]) obox(b, [s * 1.26, 3.4, -2.6], [0.02, 0, 0], [0, 0.45, 0], [0, 0, 0.6], [0.05, 0.05, 0.06], 6);   // windows
    obox(b, [0, 2.9, 5.15], [0.28, 0, 0], [0, 0.26, 0], [0, 0, 0.22], BRASS, 8);                           // lamp
    obox(b, [0, 2.9, 5.38], [0.2, 0, 0], [0, 0.18, 0], [0, 0, 0.02], [3, 2.6, 1.6], 9);
    obox(b, [0, 0.55, 5.9], [1.15, 0, 0], [0, 0.4, -0.35], [0, 0.2, 0.55], [0.5, 0.06, 0.04], 9);          // cow-catcher
    return b;
  }
  function makeTender() {
    const b = new Builder();
    wheelsUnder(b, 6, 0.45, 2);
    obox(b, [0, 1.9, 0], [1.3, 0, 0], [0, 1.05, 0], [0, 0, 2.9], [0.1, 0.1, 0.11], 7);
    for (let k = 0; k < 40; k++) { const r = rng(k + 5); blob(b, [(r() - 0.5) * 2, 3.0, (r() - 0.5) * 5], 0.35 + r() * 0.2, [0.03, 0.03, 0.035], 9, () => 0, 300 + k, 0.6); }
    return b;
  }
  function makeCarBody(len, color, opts) {
    const b = new Builder();
    wheelsUnder(b, len, 0.45, 4);
    obox(b, [0, 2.3, 0], [1.35, 0, 0], [0, 1.45, 0], [0, 0, len / 2], color, 9);
    for (let k = 0; k < len * 2.2; k++) { const z = -len / 2 + 0.22 + k * 0.45; for (const s of [-1, 1]) obox(b, [s * 1.36, 2.3, z], [0.01, 0, 0], [0, 1.45, 0], [0, 0, 0.012], [color[0] * 0.6, color[1] * 0.6, color[2] * 0.6], 9); }   // plank lines
    obox(b, [0, 3.8, 0], [1.45, 0, 0], [0, 0.07, 0], [0, 0, len / 2 + 0.1], [0.16, 0.1, 0.07], 9);       // roof
    obox(b, [0, 3.9, 0], [0.35, 0, 0], [0, 0.04, 0], [0, 0, len / 2], [0.3, 0.2, 0.12], 9);              // catwalk
    if (opts && opts.windows) for (let k = 0; k < 6; k++) for (const s of [-1, 1]) obox(b, [s * 1.37, 2.8, -len / 2 + 1.4 + k * (len - 2.8) / 5], [0.02, 0, 0], [0, 0.42, 0], [0, 0, 0.45], [0.06, 0.06, 0.07], 6);
    if (opts && opts.door) for (const s of [-1, 1]) obox(b, [s * 1.37, 2.2, 0], [0.03, 0, 0], [0, 1.15, 0], [0, 0, 1.2], [color[0] * 0.8, color[1] * 0.8, color[2] * 0.8], 9);
    if (opts && opts.gold) { for (const s of [-1, 1]) obox(b, [s * 1.38, 2.3, 0], [0.02, 0, 0], [0, 0.18, 0], [0, 0, len / 2 - 0.3], BRASS, 8); }
    if (opts && opts.cupola) { obox(b, [0, 4.35, -1], [0.95, 0, 0], [0, 0.5, 0], [0, 0, 1.3], color, 9); obox(b, [0, 4.9, -1], [1.05, 0, 0], [0, 0.06, 0], [0, 0, 1.45], [0.16, 0.1, 0.07], 9); }
    return b;
  }
  function makeCowboy(boss, coatCol) {
    const b = new Builder(), coat = coatCol || (boss ? [0.05, 0.05, 0.06] : [0.28, 0.18, 0.1]), skin = [0.55, 0.36, 0.25], hat = [0.04, 0.035, 0.03];
    for (const s of [-1, 1]) { cyl(b, [s * 0.12, 0, 0], [s * 0.12, 0.25, 0], 0.08, 0.08, [0.15, 0.08, 0.04], 9, 8); cyl(b, [s * 0.12, 0.25, 0], [s * 0.11, 0.85, 0], 0.085, 0.1, [0.18, 0.2, 0.3], 9, 8); }
    obox(b, [0, 1.17, 0], [0.24, 0, 0], [0, 0.34, 0], [0, 0, 0.14], coat, 9);
    if (boss) obox(b, [0, 0.9, -0.02], [0.26, 0, 0], [0, 0.35, 0], [0, 0, 0.15], coat, 9);
    obox(b, [0, 1.38, 0.12], [0.08, 0, 0], [0, 0.11, 0], [0, 0, 0.03], [0.6, 0.05, 0.04], 9);       // bandana / scarf
    cyl(b, [-0.28, 1.45, 0], [-0.3, 0.95, 0.05], 0.06, 0.055, coat, 9, 8);
    cyl(b, [0.28, 1.42, 0], [0.32, 1.35, 0.45], 0.06, 0.055, coat, 9, 8);                           // gun arm
    obox(b, [0.33, 1.38, 0.58], [0.03, 0, 0], [0, 0.04, 0], [0, 0, 0.12], [0.2, 0.2, 0.22], 8);      // revolver
    blob(b, [0, 1.65, 0], 0.15, skin, 9, () => 0, 9, 1.15);
    obox(b, [0, 1.58, 0.13], [0.13, 0, 0], [0, 0.06, 0], [0, 0, 0.03], [0.6, 0.05, 0.04], 9);        // mask
    cyl(b, [0, 1.76, 0], [0, 1.79, 0], boss ? 0.42 : 0.33, boss ? 0.42 : 0.33, hat, 9, 14);           // hat brim
    cyl(b, [0, 1.79, 0], [0, boss ? 2.05 : 1.98, 0], 0.17, 0.15, hat, 9, 12);
    if (boss) for (let k = 0; k < 4; k++) obox(b, [0, 1.0 + k * 0.12, 0.155], [0.02, 0, 0], [0, 0.02, 0], [0, 0, 0.01], BRASS, 8);
    return b;
  }
  function makeHorse(color) {
    const b = new Builder(), c = color || [0.25, 0.13, 0.06], dark = [0.05, 0.04, 0.03];
    blob(b, [0, 1.35, 0], 0.55, c, 9, () => 0, 21, 0.75);
    blob(b, [0, 1.4, 0.55], 0.45, c, 9, () => 0, 22, 0.8);
    blob(b, [0, 1.35, -0.5], 0.45, c, 9, () => 0, 23, 0.8);
    cyl(b, [0, 1.6, 0.85], [0, 2.25, 1.2], 0.22, 0.15, c, 9, 10);                       // neck
    blob(b, [0, 2.2, 1.45], 0.2, c, 9, () => 0, 24, 1.4);
    obox(b, [0, 2.12, 1.66], [0.1, 0, 0], [0, 0.1, 0], [0, 0, 0.12], c, 9);
    obox(b, [0, 2.0, 0.95], [0.03, 0, 0], [0, 0.3, 0.1], [0, -0.08, 0.26], [0.12, 0.07, 0.04], 9);   // mane
    for (const [x, z, k] of [[-0.25, 0.6, 0], [0.25, 0.6, 1], [-0.25, -0.55, 2], [0.25, -0.55, 3]]) cyl(b, [x, 1.15, z], [x, 0.05, z + (k % 2 ? 0.1 : -0.1)], 0.1, 0.06, c, 9, 8);
    cyl(b, [0, 1.5, -0.85], [0, 0.85, -1.15], 0.09, 0.05, dark, 9, 6);                  // tail
    obox(b, [0, 1.85, 0], [0.32, 0, 0], [0, 0.07, 0], [0, 0, 0.35], [0.3, 0.16, 0.08], 9);   // saddle
    return b;
  }
  // a sack of gold coins, and a water canteen (gives you a heart back)
  function makeBag() {
    const b = new Builder();
    blob(b, [0, 0.26, 0], 0.27, [0.46, 0.34, 0.2], 9, () => 0, 31, 0.95);
    cyl(b, [0, 0.46, 0], [0, 0.56, 0], 0.09, 0.12, [0.46, 0.34, 0.2], 9, 10);
    cyl(b, [0, 0.47, 0], [0, 0.51, 0], 0.11, 0.11, [0.25, 0.14, 0.07], 9, 10);
    for (const [x, z] of [[0.1, 0.12], [-0.08, 0.15], [0.02, 0.19]]) cyl(b, [x, 0.56, z], [x, 0.585, z], 0.07, 0.07, [0.95, 0.68, 0.18], 8, 12);
    return b;
  }
  function makeCanteen() {
    const b = new Builder();
    cyl(b, [0, 0.3, -0.07], [0, 0.3, 0.07], 0.24, 0.24, [0.5, 0.5, 0.52], 8, 18);
    cyl(b, [0, 0.3, -0.08], [0, 0.3, 0.08], 0.2, 0.2, [0.36, 0.22, 0.12], 9, 18);
    cyl(b, [0, 0.53, 0], [0, 0.62, 0], 0.05, 0.05, [0.5, 0.5, 0.52], 8, 10);
    obox(b, [0, 0.3, 0.085], [0.06, 0, 0], [0, 0.06, 0], [0, 0, 0.01], [0.9, 0.08, 0.08], 9);
    obox(b, [0, 0.3, 0.09], [0.018, 0, 0], [0, 0.11, 0], [0, 0, 0.01], [0.9, 0.08, 0.08], 9);
    obox(b, [0, 0.3, 0.09], [0.11, 0, 0], [0, 0.018, 0], [0, 0, 0.01], [0.9, 0.08, 0.08], 9);
    return b;
  }
  function makeHat() { const b = new Builder(); cyl(b, [0, 0, 0], [0, 0.03, 0], 0.33, 0.33, [0.04, 0.035, 0.03], 9, 14); cyl(b, [0, 0.03, 0], [0, 0.22, 0], 0.17, 0.15, [0.04, 0.035, 0.03], 9, 12); return b; }
  function makeRevolver() {
    const b = new Builder();
    cyl(b, [0, 0, 0], [0, 0, 0.26], 0.018, 0.018, [0.06, 0.06, 0.065], 9, 8);
    cyl(b, [0, -0.01, -0.02], [0, -0.01, 0.07], 0.038, 0.038, [0.05, 0.05, 0.055], 9, 6);
    obox(b, [0, -0.03, -0.06], [0.017, 0, 0], [0, 0.03, 0], [0, 0, 0.05], [0.05, 0.05, 0.055], 9);
    obox(b, [0, -0.1, -0.09], [0.019, 0, 0], [0, 0.075, 0.025], [0, -0.01, 0.03], [0.3, 0.16, 0.08], 9);
    return b;
  }
  function makeDynamite() { const b = new Builder(); for (const x of [-0.05, 0.05]) cyl(b, [x, 0, -0.14], [x, 0, 0.14], 0.045, 0.045, [0.7, 0.07, 0.05], 9, 8); cyl(b, [0, 0, 0.14], [0, 0.05, 0.22], 0.008, 0.008, [0.8, 0.8, 0.7], 9, 4); return b; }
  function makeCactus(seed) {
    const b = new Builder(), r = rng(seed), g = [0.1, 0.19, 0.08];
    const h = 3.2 + r() * 2.5;
    cyl(b, [0, -0.3, 0], [0, h, 0], 0.34, 0.3, g, 9, 10);
    blob(b, [0, h, 0], 0.3, g, 9, () => 0, seed, 1);
    for (let k = 0; k < 2; k++) {
      const s = k ? 1 : -1, y = h * (0.35 + r() * 0.2), out = 0.7 + r() * 0.3, up = y + 0.8 + r() * 1.2;
      cyl(b, [0, y, 0], [s * out, y + 0.15, 0], 0.2, 0.2, g, 9, 8);
      cyl(b, [s * out, y + 0.1, 0], [s * out, up, 0], 0.2, 0.18, g, 9, 8);
      blob(b, [s * out, up, 0], 0.18, g, 9, () => 0, seed + k + 1, 1);
    }
    return b;
  }
  // arches, telegraph poles and a water tower, fixed in the world
  const ARCHES = [0.22, 0.52, 0.81].map((f) => f * LAP);
  function makeScenery() {
    const b = new Builder(), stone = [0.48, 0.25, 0.14];
    for (const s of ARCHES) {
      const p = railAt(s), r = [p.rx, 0, p.rz], t = [p.tx, 0, p.tz];
      for (const side of [-1, 1]) {
        for (let k = 0; k < 9; k++) { const c = V.add([p.x, p.y - 0.5 + k * 0.85, p.z], V.scale(r, side * (16.5 + Math.sin(k * 1.3) * 0.5 - k * 0.15))); blob(b, c, 3.0 - k * 0.12, [stone[0] * (0.88 + (k % 3) * 0.05), stone[1], stone[2]], 9, () => 0, 400 + k, 0.8); }
      }
      for (let k = -16; k <= 16; k++) {
        const x = k / 16, y = p.y + 6.9 + (1 - x * x) * 1.2;
        for (const dy of [0, 1.1]) { const c = V.add(V.add([p.x, y + dy, p.z], V.scale(r, x * 16.5)), V.scale(t, (k % 2) * 0.4 - 0.2)); blob(b, c, 1.75, [stone[0] * (dy ? 0.95 : 0.85), stone[1] * (dy ? 1 : 0.92), stone[2]], 9, () => 0, 500 + k * 2 + dy * 7, 0.85); }
      }
    }
    for (let s = 20; s < LAP; s += 42) {      // telegraph poles
      const p = railAt(s), r = [p.rx, 0, p.rz], c = V.add([p.x, p.y - RAIL_TOP, p.z], V.scale(r, -5.5));
      if (ARCHES.some((a) => Math.abs(a - s) < 12)) continue;
      cyl(b, c, V.add(c, [0, 6.5, 0]), 0.11, 0.09, [0.25, 0.17, 0.11], 9, 6);
      obox(b, V.add(c, [0, 6.1, 0]), V.scale([p.tx, 0, p.tz], 0.04), [0, 0.05, 0], V.scale(r, 0.55), [0.25, 0.17, 0.11], 9);
    }
    const wt = railAt(LAP * 0.05), wr = [wt.rx, 0, wt.rz], wc = V.add([wt.x, wt.y - RAIL_TOP, wt.z], V.scale(wr, -8.5));   // water tower
    for (const [a, c] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) cyl(b, V.add(wc, [a * 1.4, 0, c * 1.4]), V.add(wc, [a * 1.1, 5, c * 1.1]), 0.12, 0.1, [0.25, 0.17, 0.11], 9, 6);
    cyl(b, V.add(wc, [0, 5, 0]), V.add(wc, [0, 8, 0]), 1.9, 1.9, [0.33, 0.2, 0.12], 9, 16);
    cyl(b, V.add(wc, [0, 8, 0]), V.add(wc, [0, 9.2, 0]), 2.1, 0.1, [0.2, 0.12, 0.08], 9, 16);
    return b;
  }
  const one = (p, sc, rot) => [[p[0], p[1], p[2], sc || 1, rot || 0, 1, 0, 0]];
  const W = {
    loco: model(makeLoco(), one([0, 0, 0])), tender: model(makeTender(), one([0, 0, 0])),
    gold: model(makeCarBody(11, [0.12, 0.2, 0.14], { gold: true }), one([0, 0, 0])), box: model(makeCarBody(11, WOODR, { door: true }), one([0, 0, 0])),
    coach: model(makeCarBody(12, [0.1, 0.22, 0.13], { windows: true }), one([0, 0, 0])), caboose: model(makeCarBody(9, [0.5, 0.08, 0.05], { cupola: true, windows: true }), one([0, 0, 0])),
    bandit: model(makeCowboy(false), new Array(24).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0])),
    boss: model(makeCowboy(true), one([0, -500, 0])),
    boss2: model(makeCowboy(true, [0.42, 0.05, 0.05]), one([0, -500, 0])),
    boss3: model(makeCowboy(true, [0.36, 0.27, 0.15]), one([0, -500, 0])),
    bag: model(makeBag(), new Array(12).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0])),
    canteen: model(makeCanteen(), new Array(6).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0])),
    horse: model(makeHorse(), new Array(6).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0])),
    hat: model(makeHat(), new Array(12).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0])),
    gun: model(makeRevolver(), one([0, -500, 0])),
    dyn: model(makeDynamite(), new Array(8).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0])),
    scenery: model(makeScenery(), one([0, 0, 0])),
  };
  // ties under the rails, one big model
  W.ties = model((() => { const b = new Builder(); for (let s = 0; s < LAP; s += 0.85) { const p = railAt(s); obox(b, [p.x, p.y - RAIL_TOP + 0.2, p.z], [p.rx * 1.3, 0, p.rz * 1.3], [0, 0.07, 0], [p.tx * 0.13, 0, p.tz * 0.13], [0.2, 0.13, 0.08], 9); } return b; })(), one([0, 0, 0]));
  // cactuses scattered over the desert (not on the railway)
  const cactusSpots = [];
  { const r = rng(777); for (let n = 0; n < 4000 && cactusSpots.length < 260; n++) { const x = (r() - 0.5) * 440, z = (r() - 0.5) * 440; if (trackDist(x, z) < 9 || normalAt(x, z)[1] < 0.9 || Math.hypot(x, z) > 215) continue; cactusSpots.push([x, heightAt(x, z), z, 0.8 + r() * 0.5, r() * 6.28, 0.85 + r() * 0.3, 0, 0]); } }
  W.cactus = [model(makeCactus(3), cactusSpots.filter((c, i) => i % 3 === 0)), model(makeCactus(8), cactusSpots.filter((c, i) => i % 3 === 1)), model(makeCactus(13), cactusSpots.filter((c, i) => i % 3 === 2))];

  // obstacles in the horse's lane, drawn as cactuses and rocks (lanes are set up below, so these fill in later)
  W.laneCactus = model(makeCactus(21), new Array(60).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0]));
  W.laneRock = model(makeRock(), new Array(60).fill(0).map(() => [0, -500, 0, 1, 0, 1, 0, 0]));
  // ---- The train ----
  const CARS = [{ kind: 'loco', len: 11 }, { kind: 'tender', len: 6, roof: 3.15 }, { kind: 'gold', len: 11, roof: 3.95 }, { kind: 'box', len: 11, roof: 3.95 }, { kind: 'coach', len: 12, roof: 3.95 }, { kind: 'caboose', len: 9, roof: 3.95 }];
  { let u = 0; for (const c of CARS) { c.u0 = u; c.u1 = u + c.len; c.uc = u + c.len / 2; u += c.len + GAP; } }
  const TRAIN_LEN = CARS[CARS.length - 1].u1;
  const train = { s: 0, speed: TRAIN_SPEED };
  function carAtU(u) { return CARS.find((c) => u >= c.u0 && u <= c.u1); }
  function roofAt(u, v) {
    if (Math.abs(v) > 1.45) return null;
    const c = carAtU(u); if (!c) return null;
    if (c.kind === 'loco') return u > c.u1 - 3 ? 4.45 : null;
    if (c.kind === 'caboose' && u > c.uc - 2.3 && u < c.uc + 0.3) return 4.95;
    return c.roof;
  }
  const trainToWorld = (u, v, h) => { const p = railAt(train.s - u); return [p.x + p.rx * v, p.y + h, p.z + p.rz * v]; };
  const trainYawAt = (u) => { const p = railAt(train.s - u); return Math.atan2(p.tx, p.tz); };

  // ---- Particles (smoke, steam, dust, flashes, explosions) ----
  const partVS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aP; layout(location = 1) in vec4 aC;
uniform mat4 uVP; uniform vec3 uR, uU;
out vec2 vQ; out vec4 vC;
void main() { vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0; vQ = q; vC = aC; gl_Position = uVP * vec4(aP.xyz + (uR * q.x + uU * q.y) * aP.w, 1.0); }`;
  const partFS = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vC; uniform float uEncode, uAdd; layout(location = 0) out vec4 outColor;
void main() { float r = dot(vQ, vQ); if (r > 1.0) discard; float a = pow(1.0 - r, 1.5) * vC.a; outColor = uAdd > 0.5 ? vec4(vC.rgb * a * uEncode, 0.0) : vec4(vC.rgb * uEncode, a); }`;
  P.part = compile(partVS, partFS, 'particles');
  const MAXP = 1400, pbAdd = new Float32Array(MAXP * 8), pbMix = new Float32Array(MAXP * 8);
  const pVAO = gl.createVertexArray(), pVB = gl.createBuffer();
  gl.bindVertexArray(pVAO); gl.bindBuffer(gl.ARRAY_BUFFER, pVB); gl.bufferData(gl.ARRAY_BUFFER, MAXP * 32, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);
  const parts = [], R = Math.random;
  const emit = (p) => { if (parts.length < MAXP - 20) parts.push(Object.assign({ life: 0, vx: 0, vy: 0, vz: 0, drag: 0, grav: 0 }, p)); };
  function burst(pos, kind, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = R() * 6.283, e = (R() - 0.3) * 1.6, sp = speed * (0.4 + R() * 0.6);
      emit({ kind, x: pos[0], y: pos[1], z: pos[2], vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp + (kind === 'smoke' ? 1 : 0), vz: Math.sin(a) * Math.cos(e) * sp,
        max: kind === 'fire' ? 0.5 + R() * 0.4 : kind === 'spark' ? 0.4 + R() * 0.4 : 1.4 + R() * 1.2, s0: kind === 'fire' ? 0.9 : kind === 'spark' ? 0.05 : 0.6, s1: kind === 'fire' ? 0.2 : kind === 'spark' ? 0.02 : 2.2, drag: 1.5, grav: kind === 'spark' ? -9 : 0 });
    }
  }
  function updateParticles(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k + p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
  }
  function drawFX(cam, vp) {
    let na = 0, nm = 0;
    const put = (add, x, y, z, s, r, g, b, a) => { if (add) { if (na < MAXP) pbAdd.set([x, y, z, s, r, g, b, a], na++ * 8); } else if (nm < MAXP) pbMix.set([x, y, z, s, r, g, b, a], nm++ * 8); };
    const sun = light.col, amb = light.ambSky;
    for (const p of parts) {
      const u = p.life / p.max, s = lerp(p.s0, p.s1, u);
      if (p.kind === 'steam') { const l = lerp(0.75, 0.5, u); put(0, p.x, p.y, p.z, s, l * (sun[0] * 0.25 + amb[0]), l * (sun[1] * 0.25 + amb[1]), l * (sun[2] * 0.25 + amb[2]), 0.42 * (1 - u)); }
      else if (p.kind === 'smoke') put(0, p.x, p.y, p.z, s, 0.05, 0.045, 0.045, 0.55 * (1 - u));
      else if (p.kind === 'dust') put(0, p.x, p.y, p.z, s, 0.5 * (sun[0] * 0.2 + amb[0]), 0.38 * (sun[1] * 0.2 + amb[1]), 0.28 * (sun[2] * 0.2 + amb[2]), 0.38 * (1 - u));
      else if (p.kind === 'poof') put(0, p.x, p.y, p.z, s, 0.6 * (sun[0] * 0.3 + amb[0]), 0.47 * (sun[1] * 0.3 + amb[1]), 0.35 * (sun[2] * 0.3 + amb[2]), 0.65 * (1 - u));
      else if (p.kind === 'fire') { const h = 1 - u; put(1, p.x, p.y, p.z, s, 6 * h + 1, 3 * h * h + 0.4, 0.8 * h * h * h, 1 - u); }
      else if (p.kind === 'flash') put(1, p.x, p.y, p.z, s, 9, 6, 2.5, 1 - u);
      else if (p.kind === 'spark') put(1, p.x, p.y, p.z, s, 8, 4, 1, 1 - u);
      else if (p.kind === 'fw') { const h = 1 - u; put(1, p.x, p.y, p.z, s, p.col[0] * 16 * h + 1 * h, p.col[1] * 16 * h + 0.6 * h, p.col[2] * 16 * h, Math.min(1, h * 1.5)); }
      else if (p.kind === 'star') put(1, p.x, p.y, p.z, s, 5, 4.5, 1.5, Math.sin(u * Math.PI));
    }
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.useProgram(P.part);
    gl.uniformMatrix4fv(P.part.u('uVP'), false, vp);
    gl.uniform3fv(P.part.u('uR'), cam.right); gl.uniform3fv(P.part.u('uU'), cam.up);
    gl.uniform1f(P.part.u('uEncode'), ENCODE);
    gl.bindVertexArray(pVAO); gl.bindBuffer(gl.ARRAY_BUFFER, pVB);
    if (nm) { gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.uniform1f(P.part.u('uAdd'), 0); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pbMix, 0, nm * 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nm); }
    if (na) { gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); gl.uniform1f(P.part.u('uAdd'), 1); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pbAdd, 0, na * 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, na); }
    gl.depthMask(true); gl.disable(gl.BLEND);
  }

  // ---- Missions ----
  const MISSIONS = [
    { name: 'The Gold Express', story: 'Stop the Black Hat Gang!', time: 'golden', boss: 'Black Hat Jack', model: 'boss', hp: 14, burst: 3, toss: 4.2, helpAt: [0.5], acc: 0.33,
      bandits: [[5, -2, 0.5], [5, 3, -0.6, 1], [4, -3.5, 0.4], [4, 1, -0.7], [4, 4.5, 0.6, 1], [3, -3, -0.5, 1], [3, 2.5, 0.6], [2, 2, 0]],
      riders: [[22, 14.5], [-18, 13], [45, 15]], bags: [[5, 1, -0.8], [4, -1.2, 0.9], [4, 3.5, -0.9], [3, 0, 0.9], [3, 4, -0.8], [2, -2.5, 0.8]], canteens: [[4, -4.8, -0.6], [3, -4.5, 0.7]] },
    { name: 'Sunset Raid', story: 'Rattlesnake Rosa wants the payroll!', time: 'sunset', boss: 'Rattlesnake Rosa', model: 'boss2', hp: 18, burst: 4, toss: 3.6, helpAt: [0.66, 0.33], acc: 0.34,
      bandits: [[5, -3, 0.5], [5, 0.5, -0.7, 1], [5, 3.5, 0.6], [4, -4, 0.5], [4, -1, -0.6, 1], [4, 2, 0.7], [4, 5, -0.4], [3, -4, -0.5, 1], [3, -0.5, 0.7], [3, 3.5, -0.6, 1], [2, 2, 0], [2, -2, 0.6]],
      riders: [[22, 14.5], [-18, 13], [45, 15], [70, 12.5]], bags: [[5, -1, 0.9], [5, 3.6, -0.8], [4, -2.5, -0.9], [4, 3.5, 0.9], [3, -2, 0.9], [3, 1.5, -0.9], [2, -3.5, -0.7], [2, 4, 0.8]], canteens: [[5, -4, -0.7], [4, 0.5, 0.2], [3, -4.6, 0]] },
    { name: 'Dynamite Canyon', story: 'Dynamite Dan is blowing up the line!', time: 'noon', boss: 'Dynamite Dan', model: 'boss3', hp: 22, burst: 4, toss: 2.6, helpAt: [0.75, 0.5, 0.25], acc: 0.36,
      bandits: [[5, -3, 0.5, 1], [5, 0.5, -0.7], [5, 3.5, 0.6, 1], [4, -4.5, 0.5, 1], [4, -1.5, -0.6], [4, 1.5, 0.7, 1], [4, 4.5, -0.4], [3, -4, -0.5, 1], [3, -1, 0.7], [3, 2, -0.6, 1], [3, 4.5, 0.4], [2, 2, 0, 1], [2, -2, 0.6], [2, 4, -0.6]],
      riders: [[22, 14.5], [-18, 13], [45, 15], [70, 12.5], [-40, 14]], bags: [[5, -1.5, 0.9], [5, 2, -0.9], [4, -3, -0.9], [4, 0, 0.9], [4, 3, -0.9], [3, -2.5, 0.9], [3, 1, -0.9], [3, 3.8, 0.9], [2, -3.5, -0.8], [2, 4.2, 0.8]], canteens: [[5, -4.2, 0], [4, -5, 0.7], [3, -4.8, -0.7], [2, 0, -0.9]] },
  ];
  const Save = {
    inArcade: window.parent && window.parent !== window,
    write(data) {
      if (this.inArcade) window.parent.postMessage({ type: 'forgesave:set', data }, '*');
      else store.set('outlaw-express-save', JSON.stringify(data));
    },
    read() {
      return new Promise((resolve) => {
        if (!this.inArcade) { let d = null; try { d = JSON.parse(store.get('outlaw-express-save')); } catch (e) { /* none */ } resolve(d); return; }
        const on = (e) => { if (e.source === window.parent && e.data && e.data.type === 'forgesave:data') { removeEventListener('message', on); resolve(e.data.data); } };
        addEventListener('message', on);
        window.parent.postMessage({ type: 'forgesave:get' }, '*');
        setTimeout(() => { removeEventListener('message', on); resolve(null); }, 1500);
      });
    },
  };
  const progress = { unlocked: 1, stars: [0, 0, 0] };
  let mission = 0, startOnTrain = false, bags = [], bagsGot = 0, canteens = [], fireworksT = 0;
  const MI = () => MISSIONS[mission];

  // ---- Game state ----
  const pl = { mode: 'horse', s: 0, lat: 9, speed: 0, hy: 0, hv: 0, u: 0, v: 0, h: 0, vy: 0, ground: true, relYaw: 0, yaw: 0, pitch: 0.02, crouch: false,
    hearts: 5, inv: 0, ammo: 6, reload: 0, cp: 5, recoil: 0, bob: 0 };
  const me = { speed: 0 };
  let racing = false, phase = 'intro', bandits = [], riders = [], dyns = [], hats = [], boss = null, won = false, msgT = 0, flashT = 0, introT = 0, defeated = 0;
  const ui = { hearts: $('hearts'), ammo: $('ammo'), obj: $('obj'), warn: $('warn'), boss: $('bossbar'), bossFill: $('bossfill'), prompt: $('prompt'), hurt: $('hurt'), card: $('card'), cross: $('crosshair') };
  const lanes = [];     // rocks and cactuses in the horse's path
  { const r = rng(55); for (let s = 0; s < LAP; s += 40 + r() * 30) { if (ARCHES.some((a) => Math.abs(a - s) < 8) || Math.abs(s - LAP * 0.05) < 10) continue; lanes.push({ s, lat: 5.5 + r() * 9, kind: r() < 0.5 ? 'cactus' : 'rock' }); } }
  {
    const at = (o) => { const p = railAt(o.s), x = p.x + p.rx * o.lat, z = p.z + p.rz * o.lat; return [x, heightAt(x, z), z]; };
    const cs = lanes.filter((o) => o.kind === 'cactus').map((o, i) => { const w = at(o); return [w[0], w[1], w[2], 0.3, i * 1.7, 0.95, 0, 0]; });
    const rs = lanes.filter((o) => o.kind === 'rock').map((o, i) => { const w = at(o); return [w[0], w[1] - 0.2, w[2], 1.1, i * 2.3, 0.9, 0, 0]; });
    W.laneCactus.n = Math.min(60, cs.length); gl.bindBuffer(gl.ARRAY_BUFFER, W.laneCactus.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(cs.slice(0, 60).flat()));
    W.laneRock.n = Math.min(60, rs.length); gl.bindBuffer(gl.ARRAY_BUFFER, W.laneRock.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(rs.slice(0, 60).flat()));
  }
  function resetLevel(keepTrain) {
    if (!keepTrain) train.s = 40;
    train.speed = TRAIN_SPEED;
    Object.assign(pl, { mode: 'horse', s: train.s - TRAIN_LEN - 55, lat: 9, speed: TRAIN_SPEED + 4, hy: 0, hv: 0, hearts: 5, inv: 2, ammo: 6, reload: 0, cp: 5, relYaw: 0, pitch: 0.02, crouch: false });
    pl.yaw = Math.atan2(railAt(pl.s).tx, railAt(pl.s).tz);
    const m = MI();
    bandits = m.bandits.map(([c, du, v, th]) => ({ u: CARS[c].uc + du, v, hp: 1, thrower: !!th }))
      .map((b) => Object.assign(b, { alive: true, fire: 1.5 + R() * 2, toss: 3 + R() * 3, phase: R() * 6, h: roofAt(b.u, 0) }));
    boss = { u: CARS[1].uc, v: 0, hp: m.hp, max: m.hp, alive: true, fire: 2.5, burst: 0, toss: 4, active: false, calls: 0 };
    riders = m.riders.map(([ds, lat], i) => ({ ds, lat, alive: true, fire: 2 + (i % 3) * 0.5 }))
      .map((r) => Object.assign(r, { s: pl.s + r.ds, speed: TRAIN_SPEED + 4, gal: R() * 6 }));
    bags = m.bags.map(([c, du, v]) => ({ u: CARS[c].uc + du, v, got: false }));
    canteens = m.canteens.map(([c, du, v]) => ({ u: CARS[c].uc + du, v, got: false }));
    bagsGot = 0; fireworksT = 0;
    $('bossname').textContent = m.boss.toUpperCase();
    dyns = []; hats = []; won = false; defeated = 0;
    ui.boss.hidden = true; ui.card.classList.remove('show');
    setObj('Ride up to the train! Shoot the bandits chasing you.');
  }
  function setObj(t) { ui.obj.textContent = t; }
  function drawHUD() {
    ui.hearts.textContent = '❤️'.repeat(Math.max(0, pl.hearts)) + '🖤'.repeat(Math.max(0, 5 - pl.hearts));
    $('bags').textContent = '💰 ' + bagsGot + ' / ' + bags.length + '   🤠 ' + defeated;
    ui.ammo.innerHTML = pl.reload > 0 ? '<span style="opacity:.7">reloading…</span>' : '🟡'.repeat(pl.ammo) + '⚫'.repeat(6 - pl.ammo);
    if (boss && boss.active && boss.alive) { ui.boss.hidden = false; ui.bossFill.style.width = (boss.hp / boss.max * 100) + '%'; } else ui.boss.hidden = true;
    ui.hurt.style.opacity = flashT > 0 ? Math.min(0.6, flashT * 1.5) : 0;
  }
  function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2000); }

  // ---- Sounds ----
  const snd = { on: false };
  function startSound() {
    Audio.unlock();
    const ctx = Audio.ctx;
    if (!ctx || snd.on) return;
    snd.on = true;
    const out = ctx.createGain(); out.gain.value = 0.6; out.connect(ctx.destination); snd.out = out;
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    snd.buf = buf;
    const loop = (type, f, q) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(out); s.start(); return g; };
    snd.wind = loop('bandpass', 600, 0.6); snd.rumble = loop('lowpass', 140, 1);
  }
  function noiseHit(freq, dur, vol, type) {
    if (!snd.on) return;
    const ctx = Audio.ctx, t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = snd.buf; f.type = type || 'lowpass'; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(snd.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  const bang = (vol) => { noiseHit(2400, 0.25, vol || 0.5); Audio.tone({ freq: 120, to: 50, duration: 0.18, type: 'square', volume: (vol || 0.5) * 0.4 }); };
  const boom = () => { noiseHit(400, 1.2, 0.9); Audio.tone({ freq: 70, to: 30, duration: 0.8, type: 'sawtooth', volume: 0.35 }); };
  const whistle = () => { [523, 659, 784].forEach((f) => Audio.tone({ freq: f, to: f * 0.97, duration: 1.4, type: 'triangle', volume: 0.12 })); };
  let chugT = 0, hoofT = 0;
  function updateSound(dt) {
    if (!snd.on) return;
    const ctx = Audio.ctx, t = ctx.currentTime, q = paused ? 0 : 1;
    const dTrain = pl.mode === 'train' ? 0 : Math.abs(((pl.s - (train.s - TRAIN_LEN / 2)) % LAP + LAP) % LAP - 0);
    const near = pl.mode === 'train' ? 1 : clamp(1 - Math.min(dTrain, LAP - dTrain) / 120, 0.1, 1);
    snd.wind.gain.setTargetAtTime(q * (pl.mode === 'train' ? 0.22 : 0.12), t, 0.3);
    snd.rumble.gain.setTargetAtTime(q * 0.5 * near * (train.speed / TRAIN_SPEED), t, 0.3);
    chugT -= dt * train.speed / 3.2;
    if (chugT <= 0 && !paused && train.speed > 0.5) { chugT = 1; noiseHit(900, 0.16, 0.18 * near, 'bandpass'); }
    if (pl.mode === 'horse' && !paused) { hoofT -= dt * 3.2; if (hoofT <= 0) { hoofT = 1; [0, 70, 160].forEach((ms) => setTimeout(() => Audio.tone({ freq: 160 + Math.random() * 40, to: 90, duration: 0.05, type: 'square', volume: 0.05 }), ms)); } }
  }

  // ---- Shooting ----
  function rayHit(eye, dir, c, r) { const oc = V.sub(c, eye), t = V.dot(oc, dir); if (t < 0) return -1; const d2 = V.dot(oc, oc) - t * t; return d2 < r * r ? t : -1; }
  function targets() {
    const list = [];
    const big = touchDevice ? 1.5 : 1;
    for (const b of bandits) if (b.alive && b.on) { const p = trainToWorld(b.u, b.v, b.h); list.push({ obj: b, c: [p[0], p[1] + 1.15, p[2]], r: 0.5 * big }, { obj: b, c: [p[0], p[1] + 1.66, p[2]], r: 0.24 * big }); }
    if (boss && boss.alive && boss.active) { const p = trainToWorld(boss.u, boss.v, roofAt(boss.u, 0)); list.push({ obj: boss, c: [p[0], p[1] + 1.2, p[2]], r: 0.6 * big }, { obj: boss, c: [p[0], p[1] + 1.7, p[2]], r: 0.28 * big }); }
    for (const r of riders) if (r.alive) { const p = riderPos(r); list.push({ obj: r, c: [p[0], p[1] + 2.9, p[2]], r: 0.55 * big }); }
    for (const d of dyns) if (d.air) list.push({ obj: d, c: dynWorld(d), r: 0.45 * big });
    return list;
  }
  function shoot() {
    if (pl.reload > 0 || !racing) return;
    if (pl.ammo <= 0) { pl.reload = 1.3; return; }
    pl.ammo--; pl.recoil = 1;
    bang(0.55);
    const cam = camera();
    const tip = V.add(V.add(V.add(cam.eye, V.scale(cam.fwd, 0.85)), V.scale(cam.right, 0.27)), V.scale(cam.up, -0.2));
    emit({ kind: 'flash', x: tip[0], y: tip[1], z: tip[2], max: 0.07, s0: 0.18, s1: 0.05 });
    let best = null, bt = 1e9;
    const all = targets();
    for (const t of all) { const d = rayHit(cam.eye, cam.fwd, t.c, t.r); if (d > 0 && d < bt && d < 120) { bt = d; best = t; } }
    if (!best) {     // aim help: pick the target closest to where you aimed, if it's near enough
      let ba = touchDevice ? 0.14 : 0.07;
      for (const t of all) { const d = V.sub(t.c, cam.eye), l = Math.hypot(d[0], d[1], d[2]); if (l > 90) continue; const a = Math.acos(clamp(V.dot(d, cam.fwd) / l, -1, 1)); if (a < ba) { ba = a; best = t; } }
    }
    if (best) {
      const o = best.obj;
      if (dyns.includes(o)) { explode(o); return; }
      o.hp = (o.hp || 1) - 1;
      burst(best.c, 'spark', 6, 3);
      if (o.hp <= 0) knockOut(o, best.c);
      else Audio.tone({ freq: 300, to: 180, duration: 0.15, type: 'square', volume: 0.12 });
    } else {
      const far = V.add(cam.eye, V.scale(cam.fwd, 40));
      setTimeout(() => Audio.tone({ freq: 2200, to: 900, duration: 0.25, type: 'sine', volume: 0.05 }), 60);   // ricochet
      void far;
    }
    if (pl.ammo <= 0) pl.reload = 1.3;
  }
  function knockOut(o, at) {
    o.alive = false; defeated++;
    burst(at, 'poof', 18, 2.5);
    for (let i = 0; i < 6; i++) emit({ kind: 'star', x: at[0], y: at[1] + 0.3, z: at[2], vx: (R() - 0.5) * 2, vy: 1 + R(), vz: (R() - 0.5) * 2, max: 0.9, s0: 0.12, s1: 0.04 });
    hats.push({ p: [at[0], at[1] + 0.5, at[2]], v: [(R() - 0.5) * 3, 5 + R() * 2, (R() - 0.5) * 3], rot: 0, spin: (R() - 0.5) * 12, t: 0 });
    Audio.tone({ freq: 500, to: 200, duration: 0.35, type: 'triangle', volume: 0.18 });
    if (o === boss) bossDefeated();
  }
  // ---- Dynamite ----
  function dynWorld(d) { return trainToWorld(d.u, d.v, d.h); }
  function throwDyn(fromU, fromV, fromH) {
    const tu = pl.u + (R() - 0.5) * 2, tv = pl.v + (R() - 0.5) * 1.2, T = 1.1;
    dyns.push({ u: fromU, v: fromV, h: fromH + 1.6, vu: (tu - fromU) / T, vv: (tv - fromV) / T, vh: 5.2, fuse: 2.3, air: true });
    Audio.tone({ freq: 700, to: 900, duration: 0.2, type: 'sine', volume: 0.06 });
  }
  function updateDyn(dt) {
    for (let i = dyns.length - 1; i >= 0; i--) {
      const d = dyns[i];
      d.fuse -= dt;
      const w = dynWorld(d);
      if (R() < 30 * dt) emit({ kind: 'spark', x: w[0], y: w[1] + 0.1, z: w[2], vx: (R() - 0.5), vy: 1, vz: (R() - 0.5), max: 0.25, s0: 0.04, s1: 0.01, grav: -4 });
      if (d.air) {
        d.u += d.vu * dt; d.v += d.vv * dt; d.vh -= 9.8 * dt; d.h += d.vh * dt;
        const roof = roofAt(d.u, d.v);
        if (roof !== null && d.h <= roof && d.vh < 0) { d.h = roof; d.air = false; d.vu *= 0.3; d.vv *= 0.3; }
        if (d.h < -2) { dyns.splice(i, 1); continue; }
      } else { d.u += d.vu * dt; d.v += d.vv * dt; d.vu *= 0.9; d.vv *= 0.9; if (roofAt(d.u, d.v) === null) { d.air = true; d.vh = 0; } }
      if (d.fuse <= 0) explode(d);
    }
  }
  function explode(d) {
    const i = dyns.indexOf(d); if (i >= 0) dyns.splice(i, 1);
    const w = dynWorld(d);
    burst(w, 'fire', 30, 6); burst(w, 'smoke', 16, 3); burst(w, 'spark', 20, 9);
    boom();
    if (pl.mode === 'train') {
      const du = pl.u - d.u, dv = pl.v - d.v, dh = pl.h - d.h, dist = Math.hypot(du, dv, dh);
      if (dist < 3.4) { hurt(dist < 1.6 ? 2 : 1); pl.v += Math.sign(dv || 1) * 0.6; pl.vy = 4; pl.ground = false; }
    }
    for (const b of bandits) if (b.alive && b.on && Math.hypot(b.u - d.u, b.v - d.v) < 3.2) knockOut(b, V.add(trainToWorld(b.u, b.v, b.h), [0, 1.2, 0]));
  }
  // ---- Getting hurt ----
  function hurt(n) {
    if (pl.inv > 0 || won) return;
    pl.hearts -= n; pl.inv = pl.mode === 'horse' ? 2.2 : 1.1; flashT = 0.45; pl.heal = 0;
    Audio.tone({ freq: 200, to: 90, duration: 0.3, type: 'sawtooth', volume: 0.2 });
    if (pl.hearts <= 0) knockedOut();
  }
  function knockedOut() {
    racing = false;
    $('fade').style.transition = 'opacity .6s'; $('fade').style.opacity = 1;
    setTimeout(() => {
      if (pl.mode === 'train') { respawnOnTrain(true); pl.hearts = 5; }
      else resetLevel(true);
      $('fade').style.transition = 'opacity 1s'; $('fade').style.opacity = 0;
      racing = true; toast('Back on your feet, Sheriff! 🤠');
    }, 1200);
  }
  function respawnOnTrain(full) {
    const c = CARS[pl.cp];
    Object.assign(pl, { mode: 'train', u: c.u1 - 1.2, v: 0, h: roofAt(c.u1 - 1.2, 0), vy: 0, ground: true, relYaw: 0, inv: 1.5, crouch: false });
    if (full) pl.ammo = 6;
  }
  // ---- Bandits ----
  function riderPos(r) { const p = railAt(r.s); return [p.x + p.rx * r.lat, heightAt(p.x + p.rx * r.lat, p.z + p.rz * r.lat) + Math.abs(Math.sin(time * 9 + r.gal)) * 0.15, p.z + p.rz * r.lat]; }
  function banditFire(fromWorld, accuracy) {
    const cam = camera(), d = Math.hypot(cam.eye[0] - fromWorld[0], cam.eye[1] - fromWorld[1], cam.eye[2] - fromWorld[2]);
    emit({ kind: 'flash', x: fromWorld[0], y: fromWorld[1], z: fromWorld[2], max: 0.08, s0: 0.35, s1: 0.1 });
    bang(clamp(0.35 - d / 120, 0.08, 0.35));
    const moving = pl.mode === 'horse' || Math.abs(pl.moveSpeed || 0) > 1;
    let p = accuracy * clamp(1 - d / 55, 0.15, 1) * (pl.crouch ? 0.6 : 1) * (moving ? 0.65 : 1);
    if (R() < p) hurt(1); else setTimeout(() => Audio.tone({ freq: 2500, to: 700, duration: 0.2, type: 'sine', volume: 0.05 }), 80);
  }
  function updateEnemies(dt) {
    // on the train
    for (const b of bandits) {
      if (!b.alive) continue;
      b.on = pl.mode === 'train' ? Math.abs(b.u - pl.u) < 34 : Math.abs(((train.s - b.u) - pl.s)) < 40;
      b.v = clamp(b.v + Math.sin(time * 1.3 + b.phase) * 0.4 * dt, -1.1, 1.1);
      b.h = roofAt(b.u, b.v) || b.h;
      if (!b.on || pl.mode !== 'train') continue;
      b.fire -= dt;
      if (b.fire <= 0) { b.fire = 1.7 + R() * 1.8; const p = trainToWorld(b.u, b.v, b.h); banditFire([p[0], p[1] + 1.4, p[2]], MI().acc); }
      if (b.thrower && pl.mode === 'train') { b.toss -= dt; if (b.toss <= 0 && Math.abs(b.u - pl.u) < 16) { b.toss = 4 + R() * 3; throwDyn(b.u, b.v, b.h); } }
    }
    // riders
    for (const r of riders) {
      if (!r.alive) continue;
      const want = pl.mode === 'horse' ? pl.s + r.ds : train.s - TRAIN_LEN - 30 + r.ds * 0.3;
      r.speed += (clamp((want - r.s) * 0.8 + (pl.mode === 'horse' ? pl.speed : TRAIN_SPEED), 0, 25) - r.speed) * Math.min(1, dt * 2);
      r.s += r.speed * dt;
      r.fire -= dt;
      if (r.fire <= 0 && pl.mode === 'horse') { r.fire = 3.2 + R() * 2.5; const p = riderPos(r); banditFire([p[0], p[1] + 2.8, p[2]], 0.11); }
      if (R() < 10 * dt) { const p = riderPos(r); emit({ kind: 'dust', x: p[0], y: p[1] + 0.3, z: p[2], vx: (R() - 0.5), vy: 0.6, vz: (R() - 0.5), max: 1.5, s0: 0.5, s1: 1.8, drag: 1 }); }
    }
    // the boss
    if (boss && boss.alive && pl.mode === 'train') {
      if (!boss.active && pl.u < CARS[2].u1 - 1) { boss.active = true; setObj('Defeat ' + MI().boss + '!'); toast('😈 ' + MI().boss + '!'); whistle(); }
      if (boss.active) {
        boss.v = Math.sin(time * 0.9) * 1.0;
        boss.fire -= dt;
        if (boss.fire <= 0) {
          if (boss.burst < MI().burst) { boss.burst++; boss.fire = 0.28; const p = trainToWorld(boss.u, boss.v, roofAt(boss.u, 0)); banditFire([p[0], p[1] + 1.4, p[2]], 0.28); }
          else { boss.burst = 0; boss.fire = 2.4 + R(); }
        }
        boss.toss -= dt;
        if (boss.toss <= 0) { boss.toss = MI().toss + R() * 2; throwDyn(boss.u, boss.v, roofAt(boss.u, 0)); }
        const at = MI().helpAt[boss.calls];
        if (at !== undefined && boss.hp <= boss.max * at) {
          boss.calls++; toast(MI().boss.split(' ').pop() + ' calls for help!');
          for (const v of [-0.8, 0.8]) bandits.push({ u: CARS[2].u0 + 1.5, v, hp: 1, alive: true, fire: 2 + R(), toss: 9, phase: R() * 6, h: roofAt(CARS[2].u0 + 1.5, v) });
        }
      }
    }
  }
  function bossDefeated() {
    won = true; fireworksT = 6;
    setObj('You saved the train! 🎉');
    whistle();
    const stars = 1 + (pl.hearts >= 3 ? 1 : 0) + (bagsGot === bags.length ? 1 : 0);
    const isNew = stars > progress.stars[mission];
    progress.stars[mission] = Math.max(progress.stars[mission], stars);
    const unlockedNew = mission + 2 > progress.unlocked && mission + 1 < MISSIONS.length;
    progress.unlocked = Math.max(progress.unlocked, Math.min(MISSIONS.length, mission + 2));
    Save.write(progress);
    buildMissionRow();
    setTimeout(() => {
      const next = mission + 1 < MISSIONS.length;
      const starTxt = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
      ui.card.innerHTML = '<small>🤠 Mission ' + (mission + 1) + ' complete!</small>' + MI().name + '<div class="stars">' + starTxt + '</div>'
        + '<em>' + (pl.hearts >= 3 ? '✅' : '❌') + ' 3 or more hearts left &nbsp; ' + (bagsGot === bags.length ? '✅' : '❌') + ' all ' + bags.length + ' money bags (' + bagsGot + ')<br>Bandits defeated: ' + defeated + (isNew && stars > 1 ? ' · New best!' : '') + (unlockedNew ? '<br>🔓 Mission ' + (mission + 2) + ' unlocked!' : '') + '</em>'
        + '<button type="button" id="again">🔁 Play again</button>' + (next ? ' <button type="button" id="next">▶ Next mission</button>' : '<em>🏆 You beat every mission, Sheriff!</em>');
      ui.card.classList.add('show');
      $('again').addEventListener('click', (e) => { e.stopPropagation(); startRace(); });
      if (next) $('next').addEventListener('click', (e) => { e.stopPropagation(); mission++; startRace(); });
      Forge.Arcade.earn(30 + mission * 15 + pl.hearts * 4 + bagsGot * 2, 'saved the train');
      if (document.pointerLockElement) document.exitPointerLock();
    }, 2500);
  }
  function updateFireworks(dt) {
    if (fireworksT <= 0) return;
    fireworksT -= dt;
    if (R() < 2.2 * dt) {
      const at = trainToWorld(CARS[2].uc + (R() - 0.5) * 40, (R() - 0.5) * 30, 22 + R() * 14);
      const cols = [[1, 0.25, 0.2], [0.3, 0.6, 1], [1, 0.85, 0.3], [0.4, 1, 0.45], [1, 0.4, 0.9]], col = cols[Math.floor(R() * cols.length)];
      for (let i = 0; i < 46; i++) {
        const a = R() * 6.283, e = Math.acos(R() * 2 - 1), sp = 9 + R() * 3;
        emit({ kind: 'fw', col, x: at[0], y: at[1], z: at[2], vx: Math.cos(a) * Math.sin(e) * sp, vy: Math.cos(e) * sp, vz: Math.sin(a) * Math.sin(e) * sp, max: 1.3 + R() * 0.5, s0: 0.5, s1: 0.15, drag: 1.6, grav: -4 });
      }
      setTimeout(() => noiseHit(180, 0.5, 0.25, 'lowpass'), 300);
    }
  }
  // money bags and canteens on the roofs
  function updatePickups() {
    if (pl.mode !== 'train') return;
    for (const b of bags) if (!b.got && Math.abs(b.u - pl.u) < 0.95 && Math.abs(b.v - pl.v) < 0.85 && pl.h < (roofAt(b.u, 0) || 4) + 1.2) {
      b.got = true; bagsGot++;
      const w = trainToWorld(b.u, b.v, roofAt(b.u, 0) || 4);
      for (let i = 0; i < 10; i++) emit({ kind: 'star', x: w[0], y: w[1] + 0.5, z: w[2], vx: (R() - 0.5) * 2, vy: 1 + R() * 2, vz: (R() - 0.5) * 2, max: 0.8, s0: 0.12, s1: 0.03 });
      [988, 1319].forEach((f, k) => setTimeout(() => Audio.tone({ freq: f, duration: 0.15, type: 'square', volume: 0.12 }), k * 70));
      toast(bagsGot === bags.length ? '💰 All the gold! ⭐' : '💰 Money bag ' + bagsGot + ' / ' + bags.length);
    }
    for (const c of canteens) if (!c.got && Math.abs(c.u - pl.u) < 0.95 && Math.abs(c.v - pl.v) < 0.85 && pl.h < (roofAt(c.u, 0) || 4) + 1.2) {
      if (pl.hearts >= 5) continue;
      c.got = true; pl.hearts = Math.min(5, pl.hearts + 1);
      Audio.tone({ freq: 520, to: 780, duration: 0.25, type: 'sine', volume: 0.2 });
      toast('💧 Canteen: +1 ❤️');
    }
  }

  // ---- The player ----
  function playerUpdate(dt) {
    const [mx, my] = input.consumeMouse();
    pl.pitch = clamp(pl.pitch - my * 0.0022, -1.2, 1.2);
    pl.inv = Math.max(0, pl.inv - dt); flashT = Math.max(0, flashT - dt);
    pl.recoil = Math.max(0, pl.recoil - dt * 6);
    if (pl.reload > 0) { pl.reload -= dt; if (pl.reload <= 0) { pl.ammo = 6; Audio.tone({ freq: 900, duration: 0.05, type: 'square', volume: 0.08 }); } }
    if (input.wasPressed('KeyR') && pl.ammo < 6 && pl.reload <= 0) pl.reload = 1.3;
    if (input.wasClicked(0) && (input.locked || input.touch)) shoot();
    if (input.wasPressed('KeyF')) shoot();
    const f = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']), sd = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    if (pl.mode === 'horse') {
      pl.yaw -= mx * 0.0022;
      pl.speed += ((TRAIN_SPEED + 3 + f * 5) - pl.speed) * Math.min(1, dt * 1.5);
      pl.s += pl.speed * dt;
      pl.lat = clamp(pl.lat + sd * 6 * dt, 4.6, 15.5);
      if (input.wasPressed('Space') && pl.hy <= 0) pl.hv = 5.5;
      pl.hv -= 14 * dt; pl.hy = Math.max(0, pl.hy + pl.hv * dt);
      pl.bob += dt * 9;
      pl.heal = (pl.heal || 0) + dt;
      if (pl.heal > 7 && pl.hearts < 5) { pl.heal = 0; pl.hearts++; }
      for (const o of lanes) {
        let ds = ((o.s - pl.s) % LAP + LAP) % LAP; if (ds > LAP / 2) ds -= LAP;
        if (Math.abs(ds) < 1.1 && Math.abs(o.lat - pl.lat) < 1.3 && pl.hy < 0.9 && !o.hit) { o.hit = true; pl.speed *= 0.45; Audio.tone({ freq: 160, to: 80, duration: 0.2, type: 'square', volume: 0.15 }); toast(input.touch ? 'Bump! Tap Jump to leap over them!' : 'Bump! Press Space to jump over them!'); setTimeout(() => { o.hit = false; }, 3000); }
      }
      if (R() < 14 * dt) { const p = playerWorld(); emit({ kind: 'dust', x: p[0], y: p[1] + 0.2, z: p[2], vx: (R() - 0.5), vy: 0.6, vz: (R() - 0.5), max: 1.4, s0: 0.5, s1: 1.8, drag: 1 }); }
      // close enough to jump onto the train?
      const u = train.s - pl.s, canJump = u > 2 && u < TRAIN_LEN - 0.5 && pl.lat < 6.6;
      ui.prompt.textContent = canJump ? (input.touch ? 'Tap Use to jump onto the train!' : 'Press E to jump onto the train!') : '';
      ui.prompt.classList.toggle('show', canJump);
      if (canJump && (input.wasPressed('KeyE'))) {
        let uu = clamp(u, CARS[1].u0 + 0.5, TRAIN_LEN - 0.6);
        if (roofAt(uu, 0) === null) uu = CARS[2].u0 + 0.5;
        Object.assign(pl, { mode: 'train', u: uu, v: 0.9, h: roofAt(uu, 0.9) || 3.95, vy: 2, ground: false, relYaw: pl.yaw - trainYawAt(uu) });
        pl.cp = CARS.indexOf(carAtU(uu));
        ui.prompt.classList.remove('show');
        setObj('Fight your way to the front of the train!');
        toast('You\'re on the train! 🚂');
        Audio.tone({ freq: 300, to: 500, duration: 0.25, type: 'triangle', volume: 0.2 });
      }
      return;
    }
    // on the train: everything is measured from the front of the engine
    pl.relYaw -= mx * 0.0022;
    pl.crouch = input.isDown('KeyC') || input.isDown('ControlLeft');
    const ty = trainYawAt(pl.u), yaw = ty + pl.relYaw;
    const fw = [Math.sin(yaw), Math.cos(yaw)], rt = [Math.cos(yaw), -Math.sin(yaw)];
    const p = railAt(train.s - pl.u), tf = [p.tx, p.tz], tr = [p.rx, p.rz];
    let wx = fw[0] * f + rt[0] * sd, wz = fw[1] * f + rt[1] * sd; const len = Math.hypot(wx, wz); if (len > 1) { wx /= len; wz /= len; }
    const sp = pl.crouch ? 2.6 : (input.isDown('ShiftLeft') ? 7 : 5);
    pl.moveSpeed = len * sp;
    pl.u -= (wx * tf[0] + wz * tf[1]) * sp * dt;
    pl.v += (wx * tr[0] + wz * tr[1]) * sp * dt;
    pl.u = clamp(pl.u, CARS[1].u0 + 0.3, TRAIN_LEN + 3);
    if (boss && boss.alive && pl.u < CARS[2].u0 + 0.6) pl.u = CARS[2].u0 + 0.6;    // Jack's coal tender is in the way until he's beaten
    if (input.wasPressed('Space') && pl.ground) { pl.vy = 6.2; pl.ground = false; }
    pl.vy -= 18 * dt;
    pl.h += pl.vy * dt;
    const roof = roofAt(pl.u, pl.v);
    if (roof !== null && pl.h <= roof && pl.h > roof - 0.6) { pl.h = roof; pl.vy = 0; pl.ground = true; }
    else if (roof === null || pl.h > roof + 0.05) pl.ground = false;
    if (pl.ground && f !== 0) pl.bob += dt * 8;
    updatePickups();
    // checkpoints
    const car = carAtU(pl.u), ci = car ? CARS.indexOf(car) : -1;
    if (ci >= 0 && ci < pl.cp && pl.ground) { pl.cp = ci; pl.hearts = Math.min(5, pl.hearts + 2); toast('🚩 Checkpoint! +2 ❤️'); }
    // fell off?
    if (pl.h < 0.5) { toast('You fell off the train!'); hurt(1); if (pl.hearts > 0) respawnOnTrain(false); }
    // rock arches: duck!
    let warn = false;
    for (const a of ARCHES) {
      const ps = train.s - pl.u;
      let ds = ((a - ps) % LAP + LAP) % LAP; if (ds > LAP / 2) ds -= LAP;
      if (ds > 0 && ds < 45) warn = true;
      if (Math.abs(ds) < 0.9 && pl.h > 3.0 && !pl.crouch && !won) { toast('BONK! Duck under the arches!'); burst(playerWorld(), 'poof', 10, 2); hurt(1); if (pl.hearts > 0) respawnOnTrain(false); }
    }
    ui.warn.classList.toggle('show', warn && !won);
  }
  const playerWorld = () => {
    if (pl.mode === 'horse') { const p = railAt(pl.s), x = p.x + p.rx * pl.lat, z = p.z + p.rz * pl.lat; return [x, heightAt(x, z), z]; }
    return trainToWorld(pl.u, pl.v, pl.h);
  };
  function camera() {
    let eye, yaw;
    const w = playerWorld();
    if (pl.mode === 'horse') { eye = [w[0], w[1] + 2.75 + pl.hy + Math.abs(Math.sin(pl.bob)) * 0.12, w[2]]; yaw = pl.yaw; }
    else { eye = [w[0], w[1] + (pl.crouch ? 1.0 : 1.65) + (pl.ground ? Math.sin(pl.bob) * 0.04 : 0), w[2]]; yaw = trainYawAt(pl.u) + pl.relYaw; }
    const cp = Math.cos(pl.pitch), fwd = [Math.sin(yaw) * cp, Math.sin(pl.pitch), Math.cos(yaw) * cp];
    const right = V.norm(V.cross(fwd, [0, 1, 0]));
    return { eye, fwd, right, up: V.cross(right, fwd), yaw };
  }

  // ---- Every frame ----
  function raceUpdate(dt) {
    if (phase === 'intro') {
      introT += dt;
      if (introT > 3.2) { phase = 'play'; racing = true; ui.card.classList.remove('show'); whistle(); }
    }
    if (won) train.speed = Math.max(0, train.speed - dt * 2.2);
    if (racing || won) train.s += train.speed * dt;
    me.speed = pl.mode === 'horse' ? pl.speed * 0.4 : 0;
    // steam and smoke from the engine
    const loco = trainToWorld(CARS[0].uc, 0, 0), p0 = railAt(train.s - CARS[0].uc);
    const st = [loco[0] + p0.tx * 4.2, loco[1] + 4.8, loco[2] + p0.tz * 4.2];
    if (train.speed > 0.3 && R() < 22 * dt) emit({ kind: 'steam', x: st[0], y: st[1], z: st[2], vx: -p0.tx * train.speed * 0.25 + (R() - 0.5), vy: 3 + R(), vz: -p0.tz * train.speed * 0.25 + (R() - 0.5), max: 4 + R() * 2, s0: 0.6, s1: 4.5, drag: 0.6 });
    if (racing && !won) playerUpdate(dt); else input.consumeMouse();
    if (racing) updateEnemies(dt);
    updateDyn(dt);
    for (let i = hats.length - 1; i >= 0; i--) { const h = hats[i]; h.t += dt; h.v[1] -= 9.8 * dt; for (let k = 0; k < 3; k++) h.p[k] += h.v[k] * dt; h.rot += h.spin * dt; if (h.t > 3) hats.splice(i, 1); }
    updateFireworks(dt);
    updateParticles(dt);
    updateSound(dt);
    drawHUD();
  }
  // ---- Drawing ----
  const tmp8 = new Float32Array(8);
  function putOne(m, p, yaw, sc) { tmp8.set([p[0], p[1], p[2], sc || 1, yaw, 1, 0, 0]); gl.bindBuffer(gl.ARRAY_BUFFER, m.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, tmp8); m.n = 1; }
  function putMany(m, list) { m.n = Math.min(list.length, m.inst.length / 8); if (!m.n) return; gl.bindBuffer(gl.ARRAY_BUFFER, m.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(list.slice(0, m.n).flat())); }
  function drawModel(m) { if (!m.n) return; gl.bindVertexArray(m.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, m.n); }
  function drawRace(p, shadow) {
    gl.uniform1f(p.u('uWindAmt'), 0); gl.uniform1f(p.u('uSpin'), 0);
    if (!shadow) gl.uniform3f(p.u('uPaint'), 1, 1, 1);
    drawModel(W.scenery); drawModel(W.ties);
    W.cactus.forEach(drawModel); drawModel(W.laneCactus); drawModel(W.laneRock);
    for (const c of CARS) { const m = W[c.kind], s = train.s - c.uc, q = railAt(s); putOne(m, [q.x, q.y, q.z], Math.atan2(q.tx, q.tz)); drawModel(m); }
    const bl = [];
    for (const b of bandits) if (b.alive) { const w = trainToWorld(b.u, b.v, b.h), me2 = playerWorld(); bl.push([w[0], w[1], w[2], 1, Math.atan2(me2[0] - w[0], me2[2] - w[2]), 1, 0, 0]); }
    for (const r of riders) if (r.alive) { const w = riderPos(r), me2 = playerWorld(); bl.push([w[0], w[1] + 1.55, w[2], 1, Math.atan2(me2[0] - w[0], me2[2] - w[2]), 1, 0, 0]); }
    putMany(W.bandit, bl); drawModel(W.bandit);
    if (boss && boss.alive) { const bm = W[MI().model], w = trainToWorld(boss.u, boss.v, roofAt(boss.u, 0)), me2 = playerWorld(); putOne(bm, w, Math.atan2(me2[0] - w[0], me2[2] - w[2]), 1.15); drawModel(bm); }
    putMany(W.bag, bags.filter((b) => !b.got).map((b, i) => { const w = trainToWorld(b.u, b.v, roofAt(b.u, 0) || 4); return [w[0], w[1] + Math.sin(time * 3 + i) * 0.06, w[2], 1, time * 1.2 + i, 1, 0, 0]; })); drawModel(W.bag);
    putMany(W.canteen, canteens.filter((c) => !c.got).map((c, i) => { const w = trainToWorld(c.u, c.v, roofAt(c.u, 0) || 4); return [w[0], w[1] + Math.sin(time * 3 + i) * 0.06, w[2], 1, time * 1.5 + i, 1, 0, 0]; })); drawModel(W.canteen);
    const hl = [];
    for (const r of riders) if (r.alive) { const w = riderPos(r), q = railAt(r.s); hl.push([w[0], w[1], w[2], 1, Math.atan2(q.tx, q.tz), 1, 0, 0]); }
    if (pl.mode === 'horse') { const w = playerWorld(), q = railAt(pl.s); hl.push([w[0], w[1] + pl.hy + Math.abs(Math.sin(pl.bob)) * 0.1, w[2], 1, Math.atan2(q.tx, q.tz), 1, 0, 0]); }
    putMany(W.horse, hl); drawModel(W.horse);
    putMany(W.hat, hats.map((h) => [h.p[0], h.p[1], h.p[2], 1, h.rot, 1, 0, 0])); drawModel(W.hat);
    putMany(W.dyn, dyns.map((d) => { const w = dynWorld(d); return [w[0], w[1], w[2], 1, time * 5, 1, 0, 0]; })); drawModel(W.dyn);
    if (!shadow && racing) {        // your revolver
      const c = camera(), k = pl.recoil;
      const gp = V.add(V.add(V.add(c.eye, V.scale(c.fwd, 0.5 - k * 0.06)), V.scale(c.right, 0.22)), V.scale(c.up, -0.2 + k * 0.04));
      putOne(W.gun, gp, c.yaw); drawModel(W.gun);
    }
  }
  function drawTrack(cam, vp) {
    common(P.track, cam.eye, vp);
    gl.bindVertexArray(railMesh.vao);
    gl.drawElements(gl.TRIANGLES, railMesh.count, railMesh.type, 0);
  }
  function startRace() {
    resetLevel(false);
    setTime(MI().time);
    phase = 'intro'; introT = 0; racing = false;
    if (startOnTrain) {
      for (const r of riders) r.alive = false;
      pl.cp = 5; respawnOnTrain(true);
      setObj('Fight your way to the front of the train!');
    }
    ui.card.innerHTML = '<small>1873 · Mission ' + (mission + 1) + ' · ' + MI().name + '</small>' + MI().story;
    ui.card.classList.add('show');
    parts.length = 0;
  }
  if (input.touch || touchDevice) {
    input.setTouchControls({ stick: 'move', look: true, buttons: [{ label: 'Fire', key: 'KeyF' }, { label: 'Jump', key: 'Space' }, { label: 'Duck', key: 'KeyC' }, { label: 'Use', key: 'KeyE' }] });
  }
  resetLevel(false);
  // ---- Mission and start choices on the menu ----
  function buildMissionRow() {
    const row = $('m-row');
    row.querySelectorAll('button').forEach((b) => b.remove());
    MISSIONS.forEach((m, i) => {
      const b = document.createElement('button'); b.type = 'button';
      const locked = i + 1 > progress.unlocked;
      b.textContent = (locked ? '🔒 ' : '') + (i + 1) + '. ' + m.name + (progress.stars[i] ? ' ' + '⭐'.repeat(progress.stars[i]) : '');
      b.disabled = locked; b.classList.toggle('on', i === mission);
      b.addEventListener('click', (e) => { e.stopPropagation(); if (locked) return; mission = i; started = false; buildMissionRow(); $('go').textContent = '🤠 Saddle up!'; hud.title.textContent = 'Outlaw Express'; hud.text.textContent = 'Mission ' + (i + 1) + ': ' + m.story; });
      row.appendChild(b);
    });
  }
  function buildStartRow() {
    const row = $('s-row');
    row.querySelectorAll('button').forEach((b) => b.remove());
    [[false, '🐎 Horse chase first'], [true, '🚂 Start on the train']].forEach(([v, label]) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.classList.toggle('on', startOnTrain === v);
      b.addEventListener('click', (e) => { e.stopPropagation(); startOnTrain = v; store.set('oe-start', v ? 'train' : 'horse'); started = false; $('go').textContent = '🤠 Saddle up!'; buildStartRow(); });
      row.appendChild(b);
    });
  }
  startOnTrain = store.get('oe-start') === 'train';
  buildMissionRow(); buildStartRow();
  Save.read().then((d) => {
    if (d && typeof d === 'object') {
      progress.unlocked = clamp(d.unlocked | 0, 1, MISSIONS.length);
      if (Array.isArray(d.stars)) progress.stars = MISSIONS.map((m, i) => clamp(d.stars[i] | 0, 0, 3));
    }
    buildMissionRow();
  });

  // ===================================================================
  // Main loop
  // ===================================================================
  let last = performance.now(), fpsT = 0, fpsN = 0;
  function step(dt) {
    input.pollGamepad(dt);
    input.updateTouch();
    if (!paused) {
      time += dt;
      playTime += finished ? 0 : dt;
      if (!window.__TE_FREEZE) raceUpdate(dt);
    } else {
      time += dt * 0.25;   // the world keeps gently moving behind the menu
      input.consumeMouse();
    }
    input.endFrame();
    updateAmbience();
  }
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now; frameDt = dt;
    if (window.__TE_HOLD) { render(); requestAnimationFrame(frame); return; }   // (used for recording videos)
    FOV = (66 + clamp(Math.abs(me.speed || 0) / 62, 0, 1) * 14) * Math.PI / 180;
    step(dt);
    render();
    checkSpeed(dt);
    fpsT += dt; fpsN++;
    if (fpsT > 0.5) { hud.fps.textContent = Math.round(fpsN / fpsT) + ' fps · ' + Q.name; fpsT = 0; fpsN = 0; }
    requestAnimationFrame(frame);
  }

  setTime(tKey);
  buildTargets();
  markButtons();
  if (!window.__TE_MANUAL) requestAnimationFrame(frame);

  // For testing
  window.__TE = {
    step, render, pl, train, CARS, startRace, MISSIONS, progress, get bags() { return bags; }, setMission(i) { mission = i; }, setStartOnTrain(v) { startOnTrain = v; }, bossDefeated, updatePickups, setTime, setSun, setQuality, play, pause, shoot, get bandits() { return bandits; }, trainToWorld, trainYawAt, camera, ARCHES, LAP, throwDyn, get riders() { return riders; }, get boss() { return boss; }, get racing() { return racing; },
    look(x, z, yaw, pitch, y) { player.pos = [x, y !== undefined ? y : Math.max(heightAt(x, z), -1.1), z]; player.yaw = yaw; player.pitch = pitch; },
    get time() { return time; }, set time(v) { time = v; },
    heightAt,
  };
})();
