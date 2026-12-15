/*
 * The Spire, by Forge Graphics Team: climb a stone tower that stands on an island in a mountain crater lake.
 * The tower is built from random sections, so every round is a new climb.
 * Uses the Test Engine graphics: sun shadows, sky with moving clouds, a lake that reflects the tower,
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
  // The island (a height for every 1.5 m square)
  // ===================================================================
  const WORLD = 480, N = 321, CELL = WORLD / (N - 1), HALF = WORLD / 2;
  // A ring of snowy mountains (an old volcano crater) around a lake, with a small island in the middle for the tower
  function islandHeight(x, z) {
    const wx = x + (fbm(x * 0.005 + 11, z * 0.005 + 3, 3) - 0.5) * 60;
    const wz = z + (fbm(x * 0.005 + 41, z * 0.005 + 17, 3) - 0.5) * 60;
    const r = Math.hypot(wx, wz), r0 = Math.hypot(x, z);
    let h = -6.5;
    h += smooth(82, 128, r) * 11 + smooth(110, 150, r) * (fbm(x * 0.015 + 7, z * 0.015 + 2, 4) - 0.4) * 9;   // shore and meadows
    const rim = Math.max(0, 1 - Math.abs(r - 182) / 62);
    h += Math.pow(rim, 1.6) * (46 + ridged(x * 0.011 + 4, z * 0.011 + 9, 5) * 52);                         // the crater rim
    h -= smooth(200, 238, r) * 34;                                                                            // outside: down to the sea
    const isl = 1 - smooth(19, 31, r0);                                                                       // the tower island
    h = lerp(h, 1.25 + (fbm(x * 0.06, z * 0.06, 2) - 0.5) * 0.5, isl);
    return h;
  }
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = islandHeight(-HALF + i * CELL, -HALF + j * CELL);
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
  let spawn = [-10, heightAt(-10, 16), 16];

  const pines = [], leafy = [], bushes = [], rocks = [];
  const colliders = new Map();   // 8 m grid of circles you can't walk through
  const addCollider = (x, z, r) => {
    const k = Math.floor(x / 8) + ',' + Math.floor(z / 8);
    if (!colliders.has(k)) colliders.set(k, []);
    colliders.get(k).push([x, z, r]);
  };
  const nearSpawn = (x, z, r) => Math.hypot(x, z) < 26 + r;   // nothing grows on the tower island
  for (let n = 0; n < 26000 && pines.length + leafy.length < 2600; n++) {
    const x = (rand() - 0.5) * (WORLD - 20), z = (rand() - 0.5) * (WORLD - 20);
    const h = heightAt(x, z), nn = normalAt(x, z);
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
    if (h < 2.6 || h > 40 || nn[1] < 0.82 || nearSpawn(x, z, 5)) continue;
    if (fbm(x * 0.02 + 1, z * 0.02 + 4, 2) < 0.45) continue;
    bushes.push([x, h - 0.15, z, 0.8 + rand() * 1.3, rand() * 6.283, 0.75 + rand() * 0.4, rand() * 6.283, 0]);
  }
  for (let n = 0; n < 9000 && rocks.length < 520; n++) {
    const x = (rand() - 0.5) * (WORLD - 30), z = (rand() - 0.5) * (WORLD - 30);
    const h = heightAt(x, z), nn = normalAt(x, z);
    if (h < -2 || nearSpawn(x, z, 6)) continue;
    const steep = nn[1] < 0.85, beach = h < 2.6 && h > -1.5;
    if (!steep && !beach && rand() > 0.12) continue;
    if (h > 24 || (steep && nn[1] < 0.6)) continue;   // no boulders stuck on the steep snowy peaks
    const s = (steep ? 1 + rand() * 3.5 : 0.5 + rand() * 2) * (rand() < 0.08 ? 2 : 1);
    rocks.push([x, h - s * 0.3, z, s, rand() * 6.283, 0.8 + rand() * 0.35, rand() * 6.283, 0]);
    if (s > 1.3) addCollider(x, z, s * 0.75);
  }

  const summit = [0, 0, 0];

  // ===================================================================
  // The Spire: a stone core with a path of random sections spiralling up around it.
  // Materials: 0 stone, 1 wood, 2 marble, 3 sandstone (crumbles), 4 jump pad, 5 checkpoint stone, 6 lava stone (hurts)
  // ===================================================================
  const course = [], checkpoints = [];
  const MAX_BLOCKS = 900;
  function piece(kind, mat, c, size, extra) {
    const b = Object.assign({ kind, mat, c: c.slice(), base: c.slice(), s: size, state: 0, t: 0, delta: [0, 0, 0] }, extra || {});
    course.push(b);
    return b;
  }
  const A = 10, CORE = 6.5, LOOPS = 4, RISE = 3, GROUND = 1.25;
  const CORNERS = [[-A, A], [A, A], [A, -A], [-A, -A]];
  const TOP = GROUND + 0.5 + LOOPS * 4 * RISE;         // the last corner
  const finishTop = [0, TOP + 1.0, 0];
  const SECTIONS = {
    stones:  { name: 'Stepping stones', easy: true },
    beams:   { name: 'Wobbly beams', easy: true },
    crumble: { name: 'Crumbling sandstone', easy: true },
    ledges:  { name: 'Wall ledges', easy: true },
    movers:  { name: 'Sliding marble' },
    lava:    { name: 'Lava floor' },
    sweeper: { name: 'Lava sweepers' },
    pads:    { name: 'Jump pads' },
  };
  let towerSeed = 1, towerPlan = [];
  function buildCourse(seed) {
    towerSeed = seed;
    course.length = 0; checkpoints.length = 0;
    const r = rng(seed);
    // the tower itself
    piece('solid', 0, [0, (TOP + 0.4 - 2) / 2, 0], [CORE * 2, TOP + 0.4 + 2, CORE * 2]);
    for (const [cx, cz] of CORNERS) piece('solid', 0, [Math.sign(cx) * (A + 3.9), (TOP + 6) / 2 - 1, Math.sign(cz) * (A + 3.9)], [1.3, TOP + 8, 1.3]);
    // pick the sections: easy ones first, never the same twice in a row
    const keys = Object.keys(SECTIONS);
    towerPlan = [];
    for (let i = 0; i < LOOPS * 4; i++) {
      let k;
      do { k = keys[Math.floor(r() * keys.length)]; }
      while (k === towerPlan[i - 1] || (i < 3 && !SECTIONS[k].easy) || (i >= 3 && towerPlan.slice(-3).includes(k)));
      towerPlan.push(k);
    }
    let y = GROUND + 0.5;
    const corner = (k, top, check) => {
      const [cx, cz] = CORNERS[k % 4];
      if (check) {
        const h = Math.min(top - GROUND + 1, 3);
        const b = piece('check', 5, [cx, top - h / 2, cz], [6, h, 6], { index: checkpoints.length, yaw: 0 });
        checkpoints.push(b);
      } else piece('solid', 0, [cx, top - 0.5, cz], [6, 1, 6]);
    };
    corner(0, y, true);
    towerPlan.forEach((kind, i) => {
      const side = i % 4, P0 = CORNERS[side], P1 = CORNERS[(side + 1) % 4];
      const d = [Math.sign(P1[0] - P0[0]), Math.sign(P1[1] - P0[1])];
      const out = [d[1], -d[0]];                                    // points away from the core
      const mid = [(P0[0] + P1[0]) / 2, (P0[1] + P1[1]) / 2];
      const at = (u, w) => [mid[0] + d[0] * u + out[0] * w, mid[1] + d[1] * u + out[1] * w];
      const dims = (along, across, h) => (d[0] ? [along, h, across] : [across, h, along]);
      const y0 = y;
      // a block whose top is at height `top`
      const blk = (kind2, mat, u, w, top, along, across, h, extra) => { const p = at(u, w); return piece(kind2, mat, [p[0], top - h / 2, p[1]], dims(along, across, h), extra); };
      const slide = (u0, w0, u1, w1, top, along, across, h, mat, period, phase, extra) => {
        const p0 = at(u0, w0), p1 = at(u1, w1);
        return blk('move', mat, u0, w0, top, along, across, h, Object.assign({ from: [p0[0], top - h / 2, p0[1]], to: [p1[0], top - h / 2, p1[1]], period, phase }, extra));
      };
      const sideW = () => (r() - 0.5) * 3.2;
      if (kind === 'stones') {
        [-4.8, -1.6, 1.6, 4.8].forEach((u, j) => blk('solid', 0, u, sideW(), y0 + (j + 1) * 0.6, 1.7, 1.7, 0.8));
      } else if (kind === 'beams') {
        const s0 = r() < 0.5 ? 1 : -1;
        [-4.4, 0, 4.4].forEach((u, j) => blk('solid', 1, u, (j % 2 ? -1 : 1) * s0 * 1.1, y0 + (j + 1) * 0.75, 3.6, 0.7, 0.3));
      } else if (kind === 'crumble') {
        [-5.2, -2.6, 0, 2.6, 5.2].forEach((u, j) => blk('crumble', 3, u, sideW() * 0.8, y0 + (j + 1) * 0.5, 1.7, 1.7, 0.9));
      } else if (kind === 'ledges') {
        [-4.8, -1.6, 1.6, 4.8].forEach((u, j) => blk('solid', 1, u, -2.45, y0 + (j + 1) * 0.6, 2.2, 1.0, 0.35));
      } else if (kind === 'movers') {
        [-4.6, 0, 4.6].forEach((u, j) => slide(u, -2, u, 2, y0 + (j + 1) * 0.75, 2.4, 2.4, 0.6, 2, 3.2 + j * 0.5, j * 2.1 + r() * 3));
      } else if (kind === 'lava') {
        blk('solid', 6, 0, 0, y0 - 1.6, 13.6, 6, 0.4, { kill: true });
        [-4.5, -1.5, 1.5, 4.5].forEach((u, j) => { const top = y0 + (j + 1) * 0.6; blk('solid', 0, u, (j % 2 ? -1 : 1) * 1.4, top, 1.3, 1.3, top - (y0 - 1.6)); });
      } else if (kind === 'sweeper') {
        blk('solid', 1, -0.75, 0, y0 + 0.9, 11.5, 3, 0.35);
        [-4.5, -0.75, 3].forEach((u, j) => slide(u - 1.5, 0, u + 1.5, 0, y0 + 0.9 + 0.5, 0.45, 2.9, 0.5, 6, 2.2 + j * 0.4, j * 1.7 + r() * 2, { kill: true }));
        blk('solid', 0, 5.9, 0, y0 + 2.0, 1.4, 2.2, 1.1);
      } else if (kind === 'pads') {
        blk('solid', 0, -5.1, 0, y0 + 0.2, 2.4, 2.4, 0.7);
        blk('pad', 4, -5.1, 0, y0 + 0.5, 2.0, 2.0, 0.3);
        blk('solid', 2, -0.8, 0.6, y0 + 5.2, 2.8, 2.8, 0.8);
        blk('solid', 2, 3.6, -0.6, y0 + 4.1, 2.4, 2.4, 0.7);
      }
      y = y0 + RISE;
      corner(side + 1, y, (i + 1) % 4 === 0);
    });
    piece('finish', 2, [0, finishTop[1] - 0.3, 0], [CORE * 2 - 0.2, 0.6, CORE * 2 - 0.2]);
    // each checkpoint faces along the next part of the climb
    checkpoints.forEach((c) => { c.yaw = -Math.PI / 2; });
    if (course.length > MAX_BLOCKS) console.warn('too many blocks', course.length);
    shadows.farDirty = true;
  }
  const crystals = [{ pos: [finishTop[0], finishTop[1] - 0.1, finishTop[2]], got: false }];
  spawn = [CORNERS[0][0], GROUND + 0.5, CORNERS[0][1]];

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
    const ids = pts.map((p, q) => b.vert(p, V.norm(nrm[q]), [0.17, 0.163, 0.152], 2, 0));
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
uniform vec4 uLights[8];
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
  float sandW = 1.0 - smoothstep(0.8, 1.9, h + (n2 - 0.5) * 1.2);
  float rockW = smoothstep(0.25, 0.38, slope + (n2 - 0.5) * 0.14);
  float snowW = smoothstep(37.0, 43.0, h + (n1 - 0.5) * 8.0) * (1.0 - smoothstep(0.5, 0.68, slope));
  vec3 grass = mix(vec3(0.055, 0.095, 0.022), vec3(0.13, 0.165, 0.045), n1) * mix(0.75, 1.15, n3) * mix(0.9, 1.08, n4);
  grass = mix(grass, vec3(0.16, 0.145, 0.075), smoothstep(0.62, 0.8, n2) * 0.55);
  vec3 sand = vec3(0.6, 0.52, 0.37) * mix(0.86, 1.06, n3) * mix(0.94, 1.04, n4);
  float wet = 1.0 - smoothstep(-0.3, 0.9, h);
  sand *= mix(1.0, 0.5, wet);
  vec3 rock = vec3(0.19, 0.18, 0.17) * mix(0.6, 1.25, n3) * (0.86 + 0.14 * sin(h * 1.9 + n2 * 7.0)) * mix(0.85, 1.1, n4);
  vec3 snow = vec3(0.86, 0.9, 0.96);
  vec3 alb = mix(grass, sand, sandW);
  alb = mix(alb, rock, rockW);
  alb = mix(alb, snow, snowW);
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
uniform vec3 uEmissive; uniform sampler2D uLeaf;
void main() {
  vec4 tx = texture(uLeaf, vUV);
  float lod = log2(max(max(fwidth(vUV.x) * 1024.0, fwidth(vUV.y) * 512.0), 1.0));
  if (uClip > 0.5 && vW.y < -0.05) discard;
  vec3 n = normalize(vN);
  vec3 alb = vCol;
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
uniform vec2 uOrigin; uniform float uSpacing; uniform int uGridN; uniform float uFar;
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
  float mask = smoothstep(1.4, 2.3, h + (n2 - 0.5) * 1.2) * (1.0 - smoothstep(0.22, 0.32, slope + (n2 - 0.5) * 0.14)) * (1.0 - smoothstep(32.0, 38.0, h));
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
  vec3 g = mix(vec3(0.055, 0.095, 0.022), vec3(0.13, 0.165, 0.045), n1) * mix(0.75, 1.15, n3);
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
  float str = 0.42 * mix(1.0, 0.25, smoothstep(8.0, 220.0, dist));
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

  // ---- Obby blocks: stone, wood, marble, sandstone, jump pads ----
  const boxVS = VHEAD + `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNor;
layout(location = 4) in vec4 aBox; layout(location = 5) in vec4 aSize;
out vec3 vW; out vec3 vN; out vec3 vL; out vec3 vSize; flat out float vMat; out float vState;
vec3 roughen(vec3 L, vec3 size, float mat, vec3 center) {
  float amp = mat < 0.5 ? 0.24 : mat > 4.5 ? 0.16 : (mat > 2.5 && mat < 3.5) ? 0.1 : mat > 1.5 && mat < 2.5 ? 0.015 : 0.0;
  if (amp == 0.0) return L;
  vec3 dir = normalize(L / max(size * 0.5, vec3(0.01)));
  vec3 wp = L + center;
  float nz = textureLod(uNoise, vec2(wp.x + wp.y * 0.71, wp.z - wp.y * 0.63) * 0.22, 0.0).b * 0.65
           + textureLod(uNoise, vec2(wp.x - wp.y * 0.52, wp.z + wp.y * 0.8) * 0.9, 0.0).a * 0.35;
  float keepTop = 1.0 - smoothstep(0.55, 0.95, dir.y) * 0.85;
  return L + dir * (nz - 0.55) * amp * 2.0 * keepTop * min(1.0, min(size.x, size.z) * 0.6);
}
void main() {
  vL = aPos * aSize.xyz; vec3 wp = roughen(vL, aSize.xyz, aBox.w, aBox.xyz) + aBox.xyz;
  vW = wp; vN = aNor; vSize = aSize.xyz; vMat = aBox.w; vState = aSize.w;
  gl_Position = uVP * vec4(wp, 1.0);
}`;
  const boxFS = FHEAD + `
in vec3 vW; in vec3 vN; in vec3 vL; in vec3 vSize; flat in float vMat; in float vState;
void main() {
  if (uClip > 0.5 && vW.y < -0.05) discard;
  vec3 n = normalize(vN), bl = abs(n);
  vec2 fp = bl.x > 0.5 ? vW.zy : bl.y > 0.5 ? vW.xz : vW.xy;
  float d1 = texture(uNoise, fp * 0.45).b, d2 = texture(uNoise, fp * 1.4).a, d3 = texture(uNoise, fp * 0.07).r;
  vec3 e = vSize * 0.5 - abs(vL);
  float edge = bl.x > 0.5 ? min(e.y, e.z) : bl.y > 0.5 ? min(e.x, e.z) : min(e.x, e.y);
  float wear = 1.0 - smoothstep(0.0, 0.1, edge);
  int m = int(vMat + 0.5);
  vec3 alb; float spec = 0.05, gloss = 16.0;
  float wet = 1.0 - smoothstep(-0.2, 1.6, vW.y + (d1 - 0.5));
  if (m == 0 || m == 5) {
    float d4 = texture(uNoise, fp * 3.1).a, d5 = texture(uNoise, fp * 0.6 + 7.3).g;
    alb = vec3(0.27, 0.255, 0.235) * mix(0.8, 1.12, d1) * mix(0.82, 1.1, d4) * mix(0.9, 1.06, d3);
    alb *= 0.92 + 0.08 * sin(vW.y * 3.1 + d5 * 5.0);                       // layers in the rock
    alb *= 1.0 - (1.0 - smoothstep(0.0, 0.03, abs(d5 - 0.5))) * 0.45;        // cracks
    alb = mix(alb, vec3(0.07, 0.095, 0.035), smoothstep(0.75, 0.95, n.y) * smoothstep(0.6, 0.78, d2) * 0.45);
    n = normalize(n + (vec3(d4, d2, d1) - 0.5) * 0.25 * (1.0 - bl));
    alb = mix(alb, vec3(0.04, 0.06, 0.03), wet * 0.6);
    alb *= mix(1.0, 1.3, wear);
    spec = mix(0.05, 0.7, wet); gloss = mix(14.0, 90.0, wet);
  } else if (m == 1) {
    bool alongX = vSize.x > vSize.z;
    float across = alongX ? vL.z : vL.x, along = alongX ? vW.x : vW.z;
    float k = across / 0.21 + 0.5, plank = fract(k);
    float seam = smoothstep(0.0, 0.07, plank) * smoothstep(1.0, 0.93, plank);
    float grain = texture(uNoise, vec2(along * 0.05, across * 2.4 + floor(k) * 0.37)).a;
    float rings = sin(along * 3.0 + grain * 14.0) * 0.5 + 0.5;
    alb = vec3(0.3, 0.19, 0.1) * mix(0.65, 1.15, grain) * mix(0.9, 1.05, rings) * mix(0.35, 1.0, seam) * (0.85 + 0.3 * hash12(vec2(floor(k), floor(along * 0.3))));
    alb *= mix(1.0, 1.2, wear);
    spec = 0.06; gloss = 20.0;
  } else if (m == 2) {
    float vein = pow(1.0 - abs(sin((vW.x * 0.7 + vW.z * 0.5 + vW.y * 0.4) + d1 * 7.0 + d2 * 2.5)), 14.0);
    alb = vec3(0.8, 0.79, 0.76) * mix(0.93, 1.02, d2) - vec3(0.32, 0.3, 0.26) * vein;
    alb *= mix(1.0, 0.85, wear);
    spec = 0.35; gloss = 110.0;
  } else if (m == 3) {
    alb = vec3(0.56, 0.43, 0.28) * mix(0.65, 1.15, d1) * (0.9 + 0.1 * sin(vW.y * 9.0 + d2 * 4.0));
    float crack = 1.0 - smoothstep(0.0, 0.025, abs(d2 - 0.5));
    alb *= 1.0 - crack * 0.75 * (0.4 + vState * 0.6);
    alb *= mix(1.0, 1.2, wear);
    spec = 0.04; gloss = 12.0;
  } else if (m == 6) {
    alb = vec3(0.05, 0.045, 0.045) * mix(0.7, 1.2, d1);
    spec = 0.2; gloss = 40.0;
  } else {
    alb = vec3(0.07, 0.07, 0.075) * mix(0.8, 1.1, d2);
    spec = 0.6; gloss = 70.0;
  }
  float sh = shadowAt(vW, n);
  float ao = mix(0.7, 1.0, smoothstep(-vSize.y * 0.5, -vSize.y * 0.5 + 1.5, vL.y));
  vec3 col = shade(alb, n, vW, ao, sh, spec, gloss, 0.0);
  if (m == 4 && n.y > 0.5) {
    float rr = length(vL.xz) / (min(vSize.x, vSize.z) * 0.5);
    float ring = smoothstep(0.55, 0.62, rr) * smoothstep(0.82, 0.75, rr);
    float arrow = smoothstep(0.35, 0.0, rr);
    col += vec3(1.0, 0.5, 0.12) * (ring * 7.0 + arrow * 3.0) * (0.75 + 0.25 * sin(uTime * 6.0));
  }
  if (m == 6) {
    float d6 = texture(uNoise, fp * 0.8 + vec2(uTime * 0.03, -uTime * 0.02)).b, d7 = texture(uNoise, fp * 2.3 - uTime * 0.05).a;
    float lava = smoothstep(0.42, 0.62, d6 * 0.7 + d7 * 0.45);
    float crack = 1.0 - smoothstep(0.0, 0.06, abs(d2 - 0.5));
    float glow = max(lava, crack * 0.8) * (0.8 + 0.2 * sin(uTime * 3.0 + d1 * 6.0));
    col = mix(col, vec3(1.0, 0.28, 0.04) * 5.5, glow * (n.y > 0.5 ? 1.0 : 0.75));
  }
  if (m == 5 && n.y < 0.5 && vL.y > vSize.y * 0.5 - 0.16 && vL.y < vSize.y * 0.5 - 0.06) {
    col += (vState > 0.5 ? vec3(0.15, 1.0, 0.45) : vec3(0.75, 0.85, 1.0)) * 5.0;
  }
  outColor = finish(col, vW);
}`;
  const depthBoxVS = `#version 300 es
precision highp float; precision highp sampler2D;
layout(location = 0) in vec3 aPos; layout(location = 4) in vec4 aBox; layout(location = 5) in vec4 aSize; uniform mat4 uVP; uniform sampler2D uNoise;
vec3 roughen(vec3 L, vec3 size, float mat, vec3 center) {
  float amp = mat < 0.5 ? 0.24 : mat > 4.5 ? 0.16 : (mat > 2.5 && mat < 3.5) ? 0.1 : mat > 1.5 && mat < 2.5 ? 0.015 : 0.0;
  if (amp == 0.0) return L;
  vec3 dir = normalize(L / max(size * 0.5, vec3(0.01)));
  vec3 wp = L + center;
  float nz = textureLod(uNoise, vec2(wp.x + wp.y * 0.71, wp.z - wp.y * 0.63) * 0.22, 0.0).b * 0.65
           + textureLod(uNoise, vec2(wp.x - wp.y * 0.52, wp.z + wp.y * 0.8) * 0.9, 0.0).a * 0.35;
  float keepTop = 1.0 - smoothstep(0.55, 0.95, dir.y) * 0.85;
  return L + dir * (nz - 0.55) * amp * 2.0 * keepTop * min(1.0, min(size.x, size.z) * 0.6);
}
void main() { gl_Position = uVP * vec4(roughen(aPos * aSize.xyz, aSize.xyz, aBox.w, aBox.xyz) + aBox.xyz, 1.0); }`;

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
    box: compile(boxVS, boxFS, 'blocks'),
    depthB: compile(depthBoxVS, depthFS, 'depth blocks'),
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
  // A cube for every obby block (drawn all at once)
  const blocks = (() => {
    const v = [], ix = [];
    const D = 12;   // each side is split into a 12 x 12 grid so the stone can be made bumpy
    for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const u = n[1] ? [1, 0, 0] : [0, 1, 0], w = V.cross(n, u), b0 = v.length / 6;
      for (let j = 0; j <= D; j++) for (let i = 0; i <= D; i++) {
        const a = i / D * 2 - 1, c = j / D * 2 - 1;
        v.push(...[0, 1, 2].map((k) => n[k] * 0.5 + u[k] * a * 0.5 + w[k] * c * 0.5), ...n);
      }
      for (let j = 0; j < D; j++) for (let i = 0; i < D; i++) {
        const q = b0 + j * (D + 1) + i;
        ix.push(q, q + 1, q + D + 2, q, q + D + 2, q + D + 1);
      }
    }
    const m = upload([[0, 3], [1, 3]], new Float32Array(v), new Uint16Array(ix));
    gl.bindVertexArray(m.vao);
    m.ib = gl.createBuffer();
    m.inst = new Float32Array(MAX_BLOCKS * 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.ib);
    gl.bufferData(gl.ARRAY_BUFFER, m.inst, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(5, 1);
    gl.bindVertexArray(null);
    return m;
  })();
  function uploadBlocks() {
    course.forEach((b, i) => blocks.inst.set([b.c[0], b.c[1], b.c[2], b.mat, b.s[0], b.s[1], b.s[2], b.state], i * 8));
    gl.bindBuffer(gl.ARRAY_BUFFER, blocks.ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, blocks.inst, 0, course.length * 8);
  }

  // ===================================================================
  // Graphics settings
  // ===================================================================
  const QUALITY = {
    low:    { name: 'Low',    res: 0.6,  maxDpr: 1,   msaa: 0, sh0: 0,    sh1: 1024, grassN: 90, grassSp: 0.34,  trees: 0.45, refl: 0,    shafts: 1 },
    medium: { name: 'Medium', res: 0.85, maxDpr: 1.25, msaa: 0, sh0: 1024, sh1: 1536, grassN: 140, grassSp: 0.28, trees: 0.7,  refl: 0.33, shafts: 1 },
    high:   { name: 'High',   res: 1,    maxDpr: 1.5, msaa: 4, sh0: 2048, sh1: 2048, grassN: 200, grassSp: 0.24, trees: 1,    refl: 0.5,  shafts: 1 },
    ultra:  { name: 'Ultra',  res: 1,    maxDpr: 2,   msaa: 4, sh0: 4096, sh1: 2048, grassN: 260, grassSp: 0.21, trees: 1,    refl: 0.75, shafts: 1 },
  };
  const TIMES = {
    sunrise: { name: 'Sunrise',     el: 4,  az: 35,  exposure: 1.15, fog: 0.0018 },
    morning: { name: 'Morning',     el: 28, az: 60,  exposure: 0.78,  fog: 0.0011 },
    noon:    { name: 'Noon',        el: 66, az: 110, exposure: 0.62, fog: 0.0009 },
    golden:  { name: 'Golden hour', el: 9,  az: 205, exposure: 1.0,  fog: 0.0013 },
    sunset:  { name: 'Sunset',      el: 1.6, az: 192, exposure: 1.3, fog: 0.0019 },
  };
  const touchDevice = matchMedia('(pointer: coarse)').matches;
  let qKey = store.get('to-quality') || (touchDevice ? 'medium' : 'high');
  let tKey = store.get('to-time') || 'golden';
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
    store.set('to-time', key);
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
  const player = { pos: [spawn[0], spawn[1], spawn[2]], vel: [0, 0, 0], yaw: 0, pitch: 0.02, ground: true, bob: 0, swim: false, on: null };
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
  const PR = 0.32;
  const topOf = (b) => b.c[1] + b.s[1] / 2;
  const solid = (b) => !(b.kind === 'crumble' && b.t > 0.8);
  function updatePlayer(dt) {
    const [mx, my] = input.consumeMouse();
    player.yaw -= mx * 0.0022;
    player.pitch = clamp(player.pitch - my * 0.0022, -1.45, 1.45);
    if (input.isDown('KeyQ')) player.yaw += dt * 1.8;
    if (input.isDown('KeyE')) player.yaw -= dt * 1.8;
    // ride along on moving platforms
    if (player.on && player.ground) { player.pos[0] += player.on.delta[0]; player.pos[1] += player.on.delta[1]; player.pos[2] += player.on.delta[2]; }
    const f = input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
    const s = input.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const run = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const speed = run ? 8 : 5;
    const fw = [-Math.sin(player.yaw), -Math.cos(player.yaw)], rt = [Math.cos(player.yaw), -Math.sin(player.yaw)];
    let wx = fw[0] * f + rt[0] * s, wz = fw[1] * f + rt[1] * s;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }
    const accel = player.ground ? 14 : 6;
    player.vel[0] += (wx * speed - player.vel[0]) * Math.min(1, accel * dt);
    player.vel[2] += (wz * speed - player.vel[2]) * Math.min(1, accel * dt);
    let nx = player.pos[0] + player.vel[0] * dt, nz = player.pos[2] + player.vel[2] * dt;
    const feet = player.pos[1];
    // bump into the sides of blocks
    for (const b of course) {
      if (!solid(b)) continue;
      const t = topOf(b), bot = b.c[1] - b.s[1] / 2;
      if (feet >= t - 0.32 || feet + 1.8 <= bot) continue;
      const hx = b.s[0] / 2 + PR, hz = b.s[2] / 2 + PR, dx = nx - b.c[0], dz = nz - b.c[2];
      if (Math.abs(dx) < hx && Math.abs(dz) < hz) {
        if (hx - Math.abs(dx) < hz - Math.abs(dz)) { nx = b.c[0] + Math.sign(dx || 1) * hx; player.vel[0] = 0; }
        else { nz = b.c[2] + Math.sign(dz || 1) * hz; player.vel[2] = 0; }
      }
    }
    // land: too steep to walk up, and trees
    const gh = heightAt(player.pos[0], player.pos[2]), nh = heightAt(nx, nz);
    if (player.ground && !player.on && nh - gh > 1.25 * Math.hypot(nx - player.pos[0], nz - player.pos[2]) + 0.02 && nh > feet) { nx = player.pos[0]; nz = player.pos[2]; }
    const hit = blocked(nx, nz);
    if (hit) { const [cx, cz, r, d] = hit; nx = cx + (nx - cx) / (d || 1) * r; nz = cz + (nz - cz) / (d || 1) * r; }
    player.pos[0] = nx; player.pos[2] = nz;
    // jump, fall and land
    if (input.wasPressed('Space') && player.ground) { player.vel[1] = 7; player.ground = false; player.on = null; Audio.tone({ freq: 300, to: 520, duration: 0.12, type: 'sine', volume: 0.12 }); }
    player.vel[1] -= 20 * dt;
    let ny = feet + player.vel[1] * dt;
    const land = heightAt(nx, nz);
    let floor = land > -0.4 ? land : -100, on = null;
    for (const b of course) {
      if (!solid(b)) continue;
      const t = topOf(b), bot = b.c[1] - b.s[1] / 2;
      const over = Math.abs(nx - b.c[0]) < b.s[0] / 2 + PR * 0.6 && Math.abs(nz - b.c[2]) < b.s[2] / 2 + PR * 0.6;
      if (!over) continue;
      if (feet >= t - 0.33 && t > floor) { floor = t; on = b; }
      if (player.vel[1] > 0 && feet + 1.8 <= bot + 0.01 && ny + 1.8 > bot) { ny = bot - 1.8; player.vel[1] = 0; }
    }
    if (ny <= floor) {
      const landed = !player.ground;
      ny = floor; player.vel[1] = 0; player.ground = true; player.on = on;
      if (on) touch(on, landed);
    } else if (ny > floor + 0.05) { player.ground = false; player.on = null; }
    player.pos[1] = ny;
    if (ny < -1.2) { fell('💦 Splash! Back to floor ' + reached); return; }
    if (player.ground && ny < topOf(lastCheck()) - 2.5) { fell('⬇️ You fell! Back to floor ' + reached); return; }
    for (const b of course) {
      if (!b.kill) continue;
      if (Math.abs(nx - b.c[0]) < b.s[0] / 2 + PR + 0.03 && Math.abs(nz - b.c[2]) < b.s[2] / 2 + PR + 0.03 && ny < b.c[1] + b.s[1] / 2 + 0.03 && ny + 1.8 > b.c[1] - b.s[1] / 2) { fell('🔥 Ouch, lava! Back to floor ' + reached, true); return; }
    }
    const moving = Math.hypot(player.vel[0], player.vel[2]);
    if (player.ground && moving > 0.5) player.bob += dt * moving * 1.9;
  }
  function camera() {
    const bobY = Math.sin(player.bob) * 0.045, bobX = Math.cos(player.bob * 0.5) * 0.03;
    const swimY = 0;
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
  const FOV = 68 * Math.PI / 180;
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
  let frameNo = 0;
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
    gl.useProgram(P.depthB);
    gl.uniformMatrix4fv(P.depthB.u('uVP'), false, vp);
    gl.uniform1i(P.depthB.u('uNoise'), 0);
    gl.bindVertexArray(blocks.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, blocks.count, blocks.type, 0, course.length);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
  function drawWorld(cam, vp, withGrass, withWater) {
    // Terrain
    common(P.terrain, cam.eye, vp);
    gl.bindVertexArray(terrain.vao);
    gl.drawElements(gl.TRIANGLES, terrain.count, terrain.type, 0);
    // Trees, bushes, rocks
    common(P.obj, cam.eye, vp);
    gl.uniform3f(P.obj.u('uEmissive'), 0, 0, 0);
    drawModels(P.obj);
    // Obby blocks
    common(P.box, cam.eye, vp);
    gl.bindVertexArray(blocks.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, blocks.count, blocks.type, 0, course.length);
    common(P.obj, cam.eye, vp);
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
    crystals.forEach((c, i) => { lightsArr.set([c.pos[0], c.pos[1] + 1.4, c.pos[2], c.got ? 0 : 1], i * 4); });

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    bindTex(0, noiseTex); bindTex(1, heightTex); bindTex(8, leafTex);
    bindTex(2, null); bindTex(3, null); bindTex(4, null);

    // 1. Shadows: far map covers the whole island (only redrawn when the sun moves), near map follows you
    if (shadows.farDirty || (frameNo++ % 6 === 0)) {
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
    drawWorld(cam, vp, true, true);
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
  let reached = 0, falls = 0, paused = true, started = false, playTime = 0, finished = false;
  const hud = { count: $('count'), falls: $('falls'), time: $('time'), fps: $('fps'), toast: $('toast'), overlay: $('overlay'), title: $('overlay-title'), text: $('overlay-text') };
  let toastTimer = 0;
  function toast(msg) {
    hud.toast.textContent = msg; hud.toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => hud.toast.classList.remove('show'), 2200);
  }
  const fmt = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const lastCheck = () => checkpoints[reached];
  function showCount() { hud.count.textContent = reached + ' / ' + (checkpoints.length - 1); hud.falls.textContent = falls; }
  // Moving and crumbling blocks
  function updateCourse(dt) {
    for (const b of course) {
      const prev = b.c.slice();
      if (b.kind === 'move') {
        const k = 0.5 - 0.5 * Math.cos(time * Math.PI * 2 / b.period + b.phase);
        b.c = [lerp(b.from[0], b.to[0], k), lerp(b.from[1], b.to[1], k), lerp(b.from[2], b.to[2], k)];
      } else if (b.kind === 'crumble') {
        if (b.t > 0 || (player.on === b && player.ground)) b.t += dt;
        b.state = clamp(b.t / 0.8, 0, 1);
        if (b.t > 0.25 && b.t <= 0.8) b.c = [b.base[0] + (Math.random() - 0.5) * 0.08, b.base[1] + (Math.random() - 0.5) * 0.04, b.base[2] + (Math.random() - 0.5) * 0.08];
        else if (b.t > 0.8) b.c = [b.base[0], b.base[1] - (b.t - 0.8) * (b.t - 0.8) * 9, b.base[2]];
        if (b.t > 4) { b.t = 0; b.state = 0; b.c = b.base.slice(); }
      }
      b.delta = [b.c[0] - prev[0], b.c[1] - prev[1], b.c[2] - prev[2]];
    }
    uploadBlocks();
  }
  function touch(b, landed) {
    if (b.kind === 'pad' && landed !== undefined) {
      player.vel[1] = 17; player.ground = false; player.on = null;
      Audio.tone({ freq: 220, to: 880, duration: 0.35, type: 'triangle', volume: 0.3 });
    } else if (b.kind === 'crumble' && landed && b.t === 0) {
      b.t = 0.001;
      Audio.tone({ freq: 120, to: 70, duration: 0.5, type: 'sawtooth', volume: 0.08 });
    } else if (b.kind === 'check' && b.index > reached) {
      reached = b.index; b.state = 1;
      Forge.Arcade.earn(3, 'checkpoint');
      [523, 659, 784].forEach((fq, k) => setTimeout(() => Audio.tone({ freq: fq, duration: 0.35, type: 'sine', volume: 0.3 }), k * 80));
      toast('🏁 Floor ' + reached + ' reached!');
      showCount();
    } else if (b.kind === 'finish' && !finished) {
      finished = true;
      crystals[0].got = true;
      Forge.Arcade.earn(30, 'finished obby');
      [784, 988, 1319, 1568, 2093].forEach((fq, k) => setTimeout(() => Audio.tone({ freq: fq, duration: 0.6, type: 'sine', volume: 0.35 }), k * 100));
      toast('🎉 You climbed The Spire in ' + fmt(playTime) + '!');
      setTimeout(() => { hud.title.textContent = 'You climbed The Spire!'; hud.text.textContent = 'Time: ' + fmt(playTime) + ' · Falls: ' + falls + '. Click to climb a brand new tower!'; pause(); }, 2800);
    }
  }
  function respawn() {
    const c = lastCheck();
    player.pos = [c.c[0], topOf(c), c.c[2]]; player.vel = [0, 0, 0]; player.yaw = c.yaw; player.pitch = -0.05; player.on = c; player.ground = true;
  }
  function fell(msg, burn) {
    falls++; showCount();
    if (burn) Audio.tone({ freq: 220, to: 60, duration: 0.4, type: 'sawtooth', volume: 0.25 });
    else Audio.tone({ freq: 400, to: 90, duration: 0.45, type: 'sine', volume: 0.25 });
    toast(msg);
    respawn();
  }
  function resetGame(newTower) {
    if (newTower || !course.length) { buildCourse(newTower ? (Math.random() * 1e9) | 0 : 20261214); uploadBlocks(); }
    reached = 0; falls = 0; playTime = 0; finished = false; crystals[0].got = false;
    checkpoints.forEach((c) => { c.state = 0; });
    course.forEach((b) => { if (b.kind === 'crumble') { b.t = 0; b.state = 0; b.c = b.base.slice(); } });
    respawn(); showCount();
  }

  // ---- Menus ----
  function markButtons() {
    document.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('on', b.dataset.q === qKey));
    document.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === tKey));
  }
  function setQuality(key) {
    qKey = key; Q = QUALITY[key];
    store.set('to-quality', key);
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
    if (finished) { resetGame(true); toast('🏗️ A brand new tower!'); }
    paused = false; started = true;
    hud.overlay.hidden = true;
    input.lockPointer();
    startAmbience();
  }
  function pause() {
    paused = true;
    hud.overlay.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
    $('go').textContent = finished ? '▶ Play again' : '▶ Keep climbing';
    if (!finished) { hud.title.textContent = 'Paused'; hud.text.textContent = 'Floor ' + reached + ' of ' + (checkpoints.length - 1) + ' · Falls: ' + falls; }
  }
  $('go').addEventListener('click', (e) => { e.stopPropagation(); play(); });
  hud.overlay.addEventListener('click', play);
  canvas.addEventListener('click', () => { if (!paused) input.lockPointer(); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (!paused) pause(); }
    if (paused) return;
    if (e.code === 'KeyT') { const keys = Object.keys(TIMES); setTime(keys[(keys.indexOf(tKey) + 1) % keys.length]); toast('☀️ ' + TIMES[tKey].name); }
    if (e.code === 'KeyH') document.body.classList.toggle('photo');
    if (e.code === 'KeyR') { resetGame(); toast('Back to the start!'); }
    if (e.code === 'KeyN') { resetGame(true); toast('🏗️ A brand new tower!'); }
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
  const autoQ = { t: 0, frames: 0, done: !!store.get('to-quality') };
  function checkSpeed(dt) {
    if (autoQ.done || paused) return;
    autoQ.t += dt; autoQ.frames++;
    if (autoQ.t < 4) return;
    const fps = autoQ.frames / autoQ.t;
    autoQ.t = 0; autoQ.frames = 0;
    const order = ['low', 'medium', 'high', 'ultra'], i = order.indexOf(qKey);
    if (fps < 34 && i > 0) { setQuality(order[i - 1]); store.remove('to-quality'); toast('Graphics: ' + Q.name + ' (smoother)'); }
    else autoQ.done = true;
  }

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
      updateCourse(dt);
      if (!window.__TE_FREEZE) updatePlayer(dt);
      hud.time.textContent = fmt(playTime);
    } else {
      time += dt * 0.25;   // the world keeps gently moving behind the menu
      updateCourse(0);
      input.consumeMouse();
    }
    input.endFrame();
    updateAmbience();
  }
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    step(dt);
    render();
    checkSpeed(dt);
    fpsT += dt; fpsN++;
    if (fpsT > 0.5) { hud.fps.textContent = Math.round(fpsN / fpsT) + ' fps · ' + Q.name; fpsT = 0; fpsN = 0; }
    requestAnimationFrame(frame);
  }

  resetGame();
  setTime(tKey);
  buildTargets();
  markButtons();
  if (!window.__TE_MANUAL) requestAnimationFrame(frame);

  // For testing
  window.__TE = {
    step, render, player, crystals, course, buildCourse, uploadBlocks, get plan() { return towerPlan; }, checkpoints, setTime, setSun, setQuality, play, pause, summit, spawn, resetGame,
    look(x, z, yaw, pitch, y) { player.pos = [x, y !== undefined ? y : Math.max(heightAt(x, z), -1.1), z]; player.yaw = yaw; player.pitch = pitch; },
    get time() { return time; }, set time(v) { time = v; },
    heightAt,
  };
})();
