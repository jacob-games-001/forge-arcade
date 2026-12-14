/*
 * The Lost Light, by Forge Graphics Team. A story adventure on the island from Test Engine.
 * Built on Test Engine, by Forge Graphics Team.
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
  // The island (a height for every 1.5 m square)
  // ===================================================================
  const WORLD = 480, N = 321, CELL = WORLD / (N - 1), HALF = WORLD / 2;
  function islandHeight(x, z) {
    const wx = x + (fbm(x * 0.004 + 11, z * 0.004 + 3, 3) - 0.5) * 130;
    const wz = z + (fbm(x * 0.004 + 41, z * 0.004 + 17, 3) - 0.5) * 130;
    const r = Math.hypot(wx, wz * 1.12) / 190;
    const island = 1 - smooth(0.42, 1.05, r);
    let h = -18 + island * 20.8;
    h += island * (fbm(x * 0.011 + 7, z * 0.011 + 2, 5) - 0.45) * 15;
    const md = Math.hypot(x - 25, z + 85) / 125;
    const m = Math.max(0, 1 - md);
    h += Math.pow(m, 1.7) * (34 + ridged(x * 0.012 + 4, z * 0.012 + 9, 5) * 34) * island;
    // a gentle valley with a little lake to the east
    const lk = Math.hypot(x - 85, z - 20) / 32;
    h -= Math.max(0, 1 - lk) ** 2 * 7 * island;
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
  crystals.length = 0;   // (The Lost Light has Light Stones instead, in later chapters)
  // Chapter 2: a clearing deep in the forest for the old shrine
  const shrinePos = (() => {
    let best = null, bs = -1;
    for (let dz = 34; dz <= 90; dz += 4) for (let dx = -50; dx <= 50; dx += 4) {
      const x = spawn[0] + dx, z = spawn[2] - dz, h = heightAt(x, z);
      if (h < 4 || h > 30 || normalAt(x, z)[1] < 0.94) continue;
      let n = 0;
      for (const t of pines.concat(leafy)) if (Math.hypot(t[0] - x, t[2] - z) < 18) n++;
      if (n > bs) { bs = n; best = [x, h, z]; }
    }
    return best || [spawn[0], heightAt(spawn[0], spawn[2] - 50), spawn[2] - 50];
  })();
  {
    const keep = (t) => Math.hypot(t[0] - shrinePos[0], t[2] - shrinePos[2]) > 9.5;
    for (const arr of [pines, leafy, bushes, rocks]) { const k = arr.filter(keep); arr.length = 0; arr.push(...k); }
    for (const [key, list] of colliders) colliders.set(key, list.filter((c) => Math.hypot(c[0] - shrinePos[0], c[1] - shrinePos[2]) > 9.5));
  }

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
uniform vec4 uLights[8]; uniform vec3 uLightCol[8]; uniform float uNight;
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
  if (uNight > 0.001) {
    vec3 nightCol = mix(vec3(0.012, 0.018, 0.04), vec3(0.003, 0.005, 0.014), pow(y, 0.5));
    col = mix(col, nightCol + uSunCol * 0.04 * pow(m, 8.0), uNight);
  }
  return col * 1.35;
}
vec3 stars(vec3 rd) {
  if (uNight < 0.01 || rd.y < 0.0) return vec3(0.0);
  vec3 q = floor(rd * 340.0);
  float h = hash12(q.xy * 1.731 + q.z * 9.137);
  float s = step(0.9968, h) * (0.55 + 0.45 * sin(uTime * 2.7 + h * 500.0));
  return vec3(0.95, 0.97, 1.0) * s * 3.0 * uNight * smoothstep(0.0, 0.15, rd.y);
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
  vec3 c = skyBase(rd) + stars(rd);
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
    acc += uLightCol[i] * max(dot(n, d * inversesqrt(dd)) * 0.8 + 0.2, 0.0) / (1.0 + dd);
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
  vec3 c = skyBase(rd) + stars(rd);
  float mu = dot(rd, uSunDir);
  c += uSunCol * smoothstep(0.99955, 0.9998, mu) * mix(30.0, 18.0, uNight) * smoothstep(-0.015, 0.01, rd.y);
  vec4 cl = clouds(rd);
  c = mix(c, cl.rgb, cl.a * mix(1.0, 0.6, uNight));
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
  let qKey = store.get('ll-quality') || (touchDevice ? 'medium' : 'high');
  let tKey = store.get('te-time') || 'golden';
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
    store.set('te-time', key);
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
    const night = smooth(1, -9, elDeg);
    light.night = night;
    if (night > 0) {
      const mEl = 34 * Math.PI / 180, mAz = (azDeg + 150) * Math.PI / 180, moon = smooth(0.5, 1, night);
      if (night > 0.5) light.dir = V.norm([Math.cos(mEl) * Math.cos(mAz), Math.sin(mEl), Math.cos(mEl) * Math.sin(mAz)]);
      light.col = light.col.map((c, i) => c * (1 - night) + [0.13, 0.17, 0.3][i] * moon);
      light.ambSky = light.ambSky.map((c, i) => lerp(c, [0.022, 0.03, 0.06][i], night));
      light.ambGround = light.ambGround.map((c, i) => lerp(c, [0.006, 0.006, 0.01][i], night));
    }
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
  function camera() {
    const bobY = Math.sin(player.bob) * 0.045, bobX = Math.cos(player.bob * 0.5) * 0.03;
    const swimY = player.swim ? Math.sin(time * 1.6) * 0.06 : 0;
    const cp = Math.cos(player.pitch);
    const fwd = [-Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp];
    const right = [Math.cos(player.yaw), 0, -Math.sin(player.yaw)];
    const eye = [player.pos[0] + right[0] * bobX, player.pos[1] + EYE + bobY + swimY - (story ? story.eyeDrop : 0), player.pos[2] + right[2] * bobX];
    eye[1] = Math.max(eye[1], 0.35);
    return { eye, fwd, right, up: V.cross(right, fwd) };
  }

  // ===================================================================
  // Drawing a frame
  // ===================================================================
  let time = 0;
  let story = null;   // set up further down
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
    gl.uniform3fv(p.u('uLightCol'), lightCols);
    gl.uniform1f(p.u('uNight'), light.night || 0);
    gl.uniform1f(p.u('uClip'), pass.clip);
    gl.uniform1f(p.u('uGeoAlpha'), pass.geoAlpha);
  }
  const lightsArr = new Float32Array(32), lightCols = new Float32Array(24);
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
    drawStory(P.depthO, true);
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
    drawStory(P.obj, false);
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
    lightsArr.fill(0); lightCols.fill(0);
    storyLights().slice(0, 8).forEach((L, i) => { lightsArr.set([L[0], L[1], L[2], 1], i * 4); lightCols.set([L[3], L[4], L[5]], i * 3); });
    story.lastVP = vp;

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    bindTex(0, noiseTex); bindTex(1, heightTex); bindTex(8, leafTex);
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
    drawParticles(cam, vp);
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
    store.set('ll-quality', key);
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
    story.begin();
    paused = false; started = true;
    hud.overlay.hidden = true;
    input.lockPointer();
    startAmbience();
  }
  function pause() {
    paused = true;
    hud.overlay.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
    $('go').textContent = '▶ Keep playing';
    hud.title.textContent = 'Paused'; hud.text.textContent = $('obj-text').textContent ? '📜 ' + $('obj-text').textContent : 'The Lost Light';
  }
  $('go').addEventListener('click', (e) => { e.stopPropagation(); play(); });
  hud.overlay.addEventListener('click', play);
  canvas.addEventListener('click', () => { if (!paused) input.lockPointer(); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (!paused) pause(); }
    if (paused) return;
    if (e.code === 'KeyH') document.body.classList.toggle('photo');
  });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !paused && !touchDevice && started && input.locked === false && lockWanted) pause(); });
  let lockWanted = false;
  document.addEventListener('pointerlockchange', () => { lockWanted = !!document.pointerLockElement; });
  addEventListener('resize', () => buildTargets());

  // ---- Lower the graphics automatically if the device is struggling ----
  const autoQ = { t: 0, frames: 0, done: !!store.get('ll-quality') };
  function checkSpeed(dt) {
    if (autoQ.done || paused) return;
    autoQ.t += dt; autoQ.frames++;
    if (autoQ.t < 4) return;
    const fps = autoQ.frames / autoQ.t;
    autoQ.t = 0; autoQ.frames = 0;
    const order = ['low', 'medium', 'high', 'ultra'], i = order.indexOf(qKey);
    if (fps < 34 && i > 0) { setQuality(order[i - 1]); store.remove('ll-quality'); toast('Graphics: ' + Q.name + ' (smoother)'); }
    else autoQ.done = true;
  }

  // ===================================================================
  // THE LOST LIGHT · Chapter 1: Washed Ashore
  // ===================================================================
  // ---- Saving (the arcade keeps the save; on its own the game uses this device) ----
  const Save = {
    inArcade: window.parent && window.parent !== window,
    write(data) {
      if (this.inArcade) window.parent.postMessage({ type: 'forgesave:set', data }, '*');
      else store.set('lost-light-save', JSON.stringify(data));
    },
    read() {
      return new Promise((resolve) => {
        if (!this.inArcade) { let d = null; try { d = JSON.parse(store.get('lost-light-save')); } catch (e) { /* none */ } resolve(d); return; }
        const on = (e) => { if (e.source === window.parent && e.data && e.data.type === 'forgesave:data') { removeEventListener('message', on); resolve(e.data.data); } };
        addEventListener('message', on);
        window.parent.postMessage({ type: 'forgesave:get' }, '*');
        setTimeout(() => { removeEventListener('message', on); resolve(null); }, 1500);
      });
    },
  };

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
  // rotate part of a model (from vertex `from`) around the x axis, then move it
  function turnX(b, from, ang, move) {
    const c = Math.cos(ang), s = Math.sin(ang);
    for (let i = from * 13; i < b.d.length; i += 13) {
      for (const o of [0, 3]) { const y = b.d[i + o + 1], z = b.d[i + o + 2]; b.d[i + o + 1] = c * y - s * z; b.d[i + o + 2] = s * y + c * z; }
      if (move) { b.d[i] += move[0]; b.d[i + 1] += move[1]; b.d[i + 2] += move[2]; }
    }
  }
  const WOOD = [0.2, 0.14, 0.09], WET = [0.13, 0.095, 0.065], DRIFT = [0.42, 0.38, 0.32];
  function makeDriftwood() {
    const b = new Builder();
    cyl(b, [-0.75, 0.11, 0], [0.75, 0.1, 0.05], 0.12, 0.08, DRIFT, 0);
    cyl(b, [0.2, 0.12, 0.02], [0.5, 0.18, 0.35], 0.05, 0.02, DRIFT, 0, 6);
    return b;
  }
  function makeBranch() {
    const b = new Builder();
    cyl(b, [-0.8, 0.06, 0], [0.8, 0.05, 0.1], 0.055, 0.035, WOOD, 0, 6);
    cyl(b, [0.1, 0.06, 0.03], [0.4, 0.08, -0.3], 0.025, 0.01, WOOD, 0, 5);
    return b;
  }
  function makeCampfire() {
    const b = new Builder();
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; blob(b, [Math.cos(a) * 0.75, 0.08, Math.sin(a) * 0.75], 0.16, [0.2, 0.19, 0.18], 2, () => 0, 50 + i, 0.75); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.3; cyl(b, [Math.cos(a) * 0.55, 0.05, Math.sin(a) * 0.55], [Math.cos(a) * 0.08, 0.55, Math.sin(a) * 0.08], 0.06, 0.04, (t) => [lerp(0.2, 0.04, t), lerp(0.13, 0.03, t), lerp(0.08, 0.02, t)], 0, 6); }
    cyl(b, [0, 0.0, 0], [0, 0.03, 0], 0.6, 0.6, [0.05, 0.045, 0.04], 2, 10);
    return b;
  }
  function makeWreck() {
    const b = new Builder();
    // keel, ribs and broken planks of an old wooden ship, leaning on its side and half sunk in the sand
    cyl(b, [-6, 0.2, 0], [6.5, 0.6, 0], 0.22, 0.16, WET, 0, 6);
    const shape = (x) => 1 - Math.pow(Math.abs(x) / 6.6, 2.2);
    for (let i = 0; i < 9; i++) {
      const x = -5 + i * 1.3, wdt = 2.1 * shape(x) + 0.3, pts = [];
      for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI; pts.push([x, 0.3 + Math.sin(a) * 0 + (1 - Math.cos(a)) * 0 + 2.4 * Math.sin(a / 2) * (k / 6), -Math.cos(a) * wdt]); }
      const broken = i === 3 || i === 6 ? 4 : 6;
      for (let k = 0; k < broken; k++) cyl(b, pts[k], pts[k + 1], 0.09, 0.09, WET, 0, 5);
    }
    for (let row = 0; row < 5; row++) {      // hull planks on one side, with holes
      const h = 0.5 + row * 0.42;
      for (let i = 0; i < 7; i++) {
        if ((row === 3 && i === 2) || (row === 4 && i > 3) || (row === 2 && i === 5)) continue;
        const x = -4.6 + i * 1.5, wdt = 2.1 * shape(x) + 0.3, z = -wdt * Math.cos(Math.asin(Math.min(1, (h - 0.3) / 2.6))) - 0.05;
        obox(b, [x, h, z], [0.78, 0, 0], [0, 0.19, 0], [0, 0, 0.04], [WET[0] * (0.85 + (i % 3) * 0.1), WET[1], WET[2]], 0);
      }
    }
    turnX(b, 0, 0.55, [0, -0.4, 0]);
    const m0 = b.d.length / 13;    // the broken mast lying on the sand
    cyl(b, [2, 0.25, 2.5], [9, 0.35, 6.5], 0.17, 0.11, WET, 0, 7);
    turnX(b, m0, 0, [0, 0, 0]);
    // crates
    obox(b, [-3.5, 0.35, 4.2], [0.4, 0, 0.1], [0, 0.4, 0], [-0.1, 0, 0.4], [0.3, 0.21, 0.12], 0);
    obox(b, [-2.6, 0.3, 4.9], [0.32, 0, -0.08], [0, 0.32, 0], [0.08, 0, 0.32], [0.27, 0.19, 0.11], 0);
    obox(b, [-3.2, 0.95, 4.4], [0.3, 0, 0.05], [0, 0.26, 0], [-0.05, 0, 0.3], [0.32, 0.22, 0.13], 0);
    return b;
  }
  function makeLighthouse() {
    const b = new Builder();
    const stone = [0.3, 0.29, 0.27];
    cyl(b, [0, -1.5, 0], [0, 1, 0], 3.4, 3.2, stone, 2, 14);
    cyl(b, [0, 1, 0], [0, 17, 0], 2.4, 1.75, (t) => (Math.floor(t * 5) % 2 ? [0.5, 0.08, 0.06] : [0.72, 0.7, 0.66]), 0, 16);
    cyl(b, [0, 17, 0], [0, 17.35, 0], 2.5, 2.5, [0.15, 0.15, 0.16], 2, 16);
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; cyl(b, [Math.cos(a) * 2.35, 17.35, Math.sin(a) * 2.35], [Math.cos(a) * 2.35, 18.3, Math.sin(a) * 2.35], 0.05, 0.05, [0.12, 0.12, 0.13], 2, 4); }
    cyl(b, [0, 17.35, 0], [0, 19.8, 0], 1.35, 1.35, [0.03, 0.035, 0.04], 2, 14);
    cyl(b, [0, 19.8, 0], [0, 21.6, 0], 1.65, 0.08, [0.4, 0.07, 0.05], 2, 14);
    obox(b, [0, 2.2, 2.0], [0.55, 0, 0], [0, 1.1, 0], [0, 0, 0.25], [0.08, 0.06, 0.05], 0);
    return b;
  }
  function makePip() {
    const b = new Builder(), metal = [0.55, 0.57, 0.6];
    blob(b, [0, 0, 0], 0.2, metal, 2, () => 0, 71, 1.15);
    blob(b, [0, 0.24, 0.02], 0.16, metal, 2, () => 0, 72, 0.95);
    for (const s of [-1, 1]) {
      blob(b, [s * 0.2, 0.02, -0.02], 0.13, [0.42, 0.44, 0.48], 2, () => 0, 73, 0.35);    // wings
      cyl(b, [s * 0.08, 0.36, 0], [s * 0.13, 0.48, -0.02], 0.04, 0.008, [0.4, 0.42, 0.46], 2, 5);   // ear tufts
    }
    cyl(b, [0, 0.21, 0.15], [0, 0.17, 0.22], 0.03, 0.003, [0.7, 0.4, 0.1], 2, 5);   // beak
    for (const s of [-1, 1]) cyl(b, [s * 0.06, -0.2, 0], [s * 0.06, -0.27, 0.03], 0.015, 0.012, [0.3, 0.3, 0.32], 2, 4);
    return b;
  }
  function makePipEyes() {
    const b = new Builder();
    for (const s of [-1, 1]) blob(b, [s * 0.065, 0.27, 0.15], 0.045, [0.6, 0.9, 1], 3, () => 0, 80, 1);
    return b;
  }
  function makeTorch() {
    const b = new Builder();
    cyl(b, [0, -0.45, 0], [0, 0.12, 0], 0.025, 0.03, WOOD, 0, 6);
    cyl(b, [0, 0.05, 0], [0, 0.2, 0], 0.045, 0.04, [0.12, 0.09, 0.06], 0, 6);
    turnX(b, 0, -0.35);
    return b;
  }

  // ---- Where everything is ----
  const nearTree = (x, z) => { let best = null, bd = 1e9; for (const t of pines.concat(leafy)) { const d = Math.hypot(t[0] - x, t[2] - z); if (d < bd) { bd = d; best = t; } } return best; };
  const shoreZ = (x, minH) => { for (let z = 150; z > 40; z -= 0.25) if (heightAt(x, z) > minH) return z; return 100; };
  const camp = (() => {
    for (const [dx, dz] of [[3, -2], [5, 0], [0, -4], [-4, -2], [6, -5]]) {
      const x = spawn[0] + dx, z = spawn[2] + dz, h = heightAt(x, z);
      if (h > 1.5 && normalAt(x, z)[1] > 0.9 && !blocked(x, z)) return [x, h, z];
    }
    return [spawn[0], heightAt(spawn[0], spawn[2]), spawn[2]];
  })();
  const startPos = (() => { const x = spawn[0] - 3, z = shoreZ(x, 0.55) - 1.5; return [x, heightAt(x, z), z]; })();
  const wreckPos = (() => { const x = spawn[0] + 13, z = shoreZ(x, 0.15) + 1; return [x, heightAt(x, z), z]; })();
  const woodSpots = [-34, -19, -8, 26, 38].map((dx, i) => { const x = spawn[0] + dx, z = shoreZ(x, 0.4) - 0.8 - (i % 2) * 1.5; return { id: i, pos: [x, heightAt(x, z), z], got: false, rot: i * 1.3 }; });
  const flintSpots = (() => {
    const cand = rocks.filter((r) => r[1] > -1.5 && Math.hypot(r[0] - camp[0], r[2] - camp[2]) < 70 && Math.hypot(r[0] - camp[0], r[2] - camp[2]) > 12)
      .sort((a, c) => Math.hypot(a[0] - camp[0], a[2] - camp[2]) - Math.hypot(c[0] - camp[0], c[2] - camp[2]));
    const out = [];
    for (const r of cand) {
      if (out.some((o) => Math.hypot(o.pos[0] - r[0], o.pos[2] - r[2]) < 15)) continue;
      const d = V.norm([camp[0] - r[0], 0, camp[2] - r[2]]), x = r[0] + d[0] * (r[3] * 0.8 + 0.9), z = r[2] + d[2] * (r[3] * 0.8 + 0.9);
      out.push({ id: out.length, pos: [x, heightAt(x, z), z], got: false, rot: out.length * 2 });
      if (out.length === 2) break;
    }
    while (out.length < 2) { const x = camp[0] + 18 * (out.length ? 1 : -1), z = camp[2] + 6; out.push({ id: out.length, pos: [x, heightAt(x, z), z], got: false, rot: 0 }); }
    return out;
  })();
  const branchSpot = (() => {
    const t = nearTree(camp[0], camp[2] - 15), d = V.norm([camp[0] - t[0], 0, camp[2] - t[2]]), x = t[0] + d[0] * 2.4, z = t[2] + d[2] * 2.4;
    return { pos: [x, heightAt(x, z), z], got: false };
  })();
  const forestEdge = (() => { const t = nearTree(camp[0], camp[2] - 30); return [t[0], heightAt(t[0], t[2]), t[2]]; })();
  const lighthousePos = [summit[0], summit[1] - 0.5, summit[2]];
  addCollider(camp[0], camp[2], 0.9);
  addCollider(lighthousePos[0], lighthousePos[2], 3.3);
  for (let i = -5; i <= 6; i += 1.6) addCollider(wreckPos[0] + i, wreckPos[2], 1.3);

  const inst = (p, s, rot, tint) => [p[0], p[1], p[2], s, rot || 0, tint || 1, 0, 0];
  const SM = {
    wreck: model(makeWreck(), [inst(wreckPos, 1, 0.35)]),
    lighthouse: model(makeLighthouse(), [inst(lighthousePos, 1, 0.6)]),
    campfire: model(makeCampfire(), [inst(camp, 1, 0)]),
    wood: model(makeDriftwood(), woodSpots.map((w) => inst(w.pos, 1, w.rot))),
    flint: model(makeRock(), flintSpots.map((f) => inst([f.pos[0], f.pos[1] + 0.05, f.pos[2]], 0.28, f.rot, 0.55))),
    branch: model(makeBranch(), [inst(branchSpot.pos, 1, 0.8)]),
    pip: model(makePip(), [inst([0, 0, 0], 1, 0)]),
    pipEyes: model(makePipEyes(), [inst([0, 0, 0], 1, 0)]),
    torch: model(makeTorch(), [inst([0, 0, 0], 1, 0)]),
  };
  function setInstances(m, list) {
    m.n = list.length;
    if (!list.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(list.flat()));
  }

  // ---- Particles: fire, sparks, smoke, sparkles, fireflies and the Shadow ----
  const partVS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aP; layout(location = 1) in vec4 aC;
uniform mat4 uVP; uniform vec3 uR, uU;
out vec2 vQ; out vec4 vC;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
  vQ = q; vC = aC;
  gl_Position = uVP * vec4(aP.xyz + (uR * q.x + uU * q.y) * aP.w, 1.0);
}`;
  const partFS = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vC; uniform float uEncode, uAdd; layout(location = 0) out vec4 outColor;
void main() {
  float r = dot(vQ, vQ);
  if (r > 1.0) discard;
  float a = pow(1.0 - r, 1.7) * vC.a;
  outColor = uAdd > 0.5 ? vec4(vC.rgb * a * uEncode, 0.0) : vec4(vC.rgb * uEncode, a);
}`;
  P.part = compile(partVS, partFS, 'particles');
  const MAXP = 900;
  const partBuf = { add: new Float32Array(MAXP * 8), mix: new Float32Array(MAXP * 8) };
  const partVAO = gl.createVertexArray(), partVB = gl.createBuffer();
  gl.bindVertexArray(partVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, partVB);
  gl.bufferData(gl.ARRAY_BUFFER, MAXP * 32, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);
  const parts = [];
  const R = Math.random;
  function emit(p) { if (parts.length < MAXP - 60) parts.push(p); }
  function fireAt(pos, dt, big) {
    const n = (big ? 70 : 22) * dt;
    for (let i = 0; i < n + (R() < n % 1 ? 1 : 0); i++) {
      const a = R() * 6.283, r = R() * (big ? 0.28 : 0.05);
      emit({ add: 1, x: pos[0] + Math.cos(a) * r, y: pos[1], z: pos[2] + Math.sin(a) * r, vx: (R() - 0.5) * 0.2, vy: (big ? 1.1 : 0.45) + R() * (big ? 0.7 : 0.3), vz: (R() - 0.5) * 0.2,
        life: 0, max: (big ? 0.55 : 0.28) + R() * (big ? 0.35 : 0.15), s0: big ? 0.32 : 0.055, s1: 0.015, kind: 'flame', dim: big ? 1 : 0.45 });
    }
    if (R() < (big ? 9 : 2) * dt) emit({ add: 1, x: pos[0], y: pos[1] + 0.2, z: pos[2], vx: (R() - 0.5) * 0.8, vy: 1.4 + R() * 1.5, vz: (R() - 0.5) * 0.8, life: 0, max: 1.2 + R() * 1.4, s0: 0.025, s1: 0.01, kind: 'ember' });
    if (big && R() < 7 * dt) emit({ add: 0, x: pos[0], y: pos[1] + 0.7, z: pos[2], vx: (R() - 0.5) * 0.15 + 0.25, vy: 0.6 + R() * 0.3, vz: (R() - 0.5) * 0.15, life: 0, max: 3.5 + R() * 1.5, s0: 0.3, s1: 1.6, kind: 'smoke' });
  }
  function updateParticles(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      if (p.kind === 'ember') { p.vx += (R() - 0.5) * 3 * dt; p.vz += (R() - 0.5) * 3 * dt; }
      if (p.kind === 'shadow') { const d = Math.hypot(p.x - camp[0], p.z - camp[2]); if (d < 9) { p.vx *= -0.3; p.vz *= -0.3; } }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
  }
  function packParticles(extra) {
    const out = { add: 0, mix: 0 };
    const put = (add, x, y, z, s, r, g, b, a) => {
      const arr = add ? partBuf.add : partBuf.mix, k = add ? out.add++ : out.mix++;
      if (k >= MAXP) return;
      arr.set([x, y, z, s, r, g, b, a], k * 8);
    };
    for (const p of parts) {
      const u = p.life / p.max, s = lerp(p.s0, p.s1, u);
      if (p.kind === 'flame') { const h = 1 - u, d = p.dim; put(1, p.x, p.y, p.z, s, (3.2 * h + 1.2) * d, (1.6 * h * h + 0.25) * d, (0.35 * h * h * h + 0.03) * d, Math.min(1, (1 - u) * 1.6)); }
      else if (p.kind === 'ember') put(1, p.x, p.y, p.z, s, 4, 1.3, 0.25, 1 - u);
      else if (p.kind === 'smoke') put(0, p.x, p.y, p.z, s, 0.08, 0.075, 0.07, 0.32 * Math.sin(u * Math.PI));
      else if (p.kind === 'sparkle') put(1, p.x, p.y, p.z, s, 3, 2.4, 1, Math.sin(u * Math.PI));
      else if (p.kind === 'shadow') put(0, p.x, p.y, p.z, s, 0.006, 0.006, 0.012, 0.75 * Math.sin(u * Math.PI));
    }
    extra.forEach((e) => put(...e));
    return out;
  }
  function drawParticles(cam, vp) {
    const fl = [];
    if (story.night > 0.3) {     // fireflies at the edge of the forest: they'll lead the way in Chapter 2
      for (let i = 0; i < 46; i++) {
        const a = i * 2.399, r = 2 + (i % 7) * 1.1, t = time * (0.25 + (i % 5) * 0.05);
        const x = forestEdge[0] + Math.cos(a + t) * r + Math.sin(t * 1.7 + i) * 0.8, z = forestEdge[2] + Math.sin(a + t * 0.8) * r + 6;
        const blink = Math.max(0, Math.sin(time * 2.1 + i * 1.7)) ** 2;
        fl.push([1, x, heightAt(x, z) + 0.6 + Math.sin(t * 2 + i) * 0.5 + (i % 3) * 0.4, z, 0.045, 1.5, 3.5, 0.6, blink * story.night]);
      }
    }
    ch2Particles(fl);
    const n = packParticles(fl);
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.useProgram(P.part);
    gl.uniformMatrix4fv(P.part.u('uVP'), false, vp);
    gl.uniform3fv(P.part.u('uR'), cam.right); gl.uniform3fv(P.part.u('uU'), cam.up);
    gl.uniform1f(P.part.u('uEncode'), ENCODE);
    gl.bindVertexArray(partVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, partVB);
    if (n.mix) {
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.uniform1f(P.part.u('uAdd'), 0);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, partBuf.mix, 0, Math.min(n.mix, MAXP) * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(n.mix, MAXP));
    }
    if (n.add) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.uniform1f(P.part.u('uAdd'), 1);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, partBuf.add, 0, Math.min(n.add, MAXP) * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(n.add, MAXP));
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
  }

  // ---- Story state ----
  story = {
    step: 0, lock: false, eyeDrop: 0, look: null, night: 0, sunEl: 9, sunTarget: 9, sunAz: 205, sunRate: 0.6,
    fire: false, torch: false, hasBranch: false, ended: false, t: 0, pip: { pos: [0, 0, 0], yaw: 0, from: null }, lastVP: null, shadowOn: false,
  };
  const ui = { obj: $('obj'), objText: $('obj-text'), inv: $('inv'), sub: $('sub'), subName: $('sub-name'), subText: $('sub-text'), marker: $('marker'), prompt: $('prompt'), card: $('card'), fade: $('fade'), saved: $('saved') };

  // ---- Subtitles ----
  const talk = { queue: [], cur: null, t: 0, skip: false };
  function say(lines, then) {
    lines.forEach((l) => talk.queue.push(typeof l === 'string' ? { who: 'Pip', text: l } : l));
    if (then) talk.queue.push({ fn: then });
  }
  const talking = () => !!talk.cur || talk.queue.length > 0;
  function updateTalk(dt) {
    if (!talk.cur) {
      const n = talk.queue.shift();
      if (!n) { ui.sub.classList.remove('show'); return; }
      if (n.fn) { n.fn(); return; }
      if (n.wait) { talk.cur = n; talk.t = 0; ui.sub.classList.remove('show'); return; }
      talk.cur = n; talk.t = 0;
      ui.subName.textContent = n.who; ui.subName.className = n.who === 'Pip' ? 'pip' : 'other';
      ui.sub.classList.add('show');
      if (n.who === 'Pip') { const f = 900 + R() * 500; Audio.tone({ freq: f, to: f * 1.35, duration: 0.07, type: 'sine', volume: 0.12 }); setTimeout(() => Audio.tone({ freq: f * 1.2, to: f * 0.9, duration: 0.06, type: 'sine', volume: 0.1 }), 90); }
    }
    const n = talk.cur;
    talk.t += dt;
    if (n.wait) { if (talk.t >= n.wait) talk.cur = null; return; }
    const shown = Math.min(n.text.length, Math.floor(talk.t * 40));
    ui.subText.textContent = n.text.slice(0, shown);
    const hold = n.text.length / 40 + 1.4 + n.text.length * 0.025;
    if (talk.skip) { talk.skip = false; if (shown < n.text.length) talk.t = n.text.length / 40; else talk.cur = null; }
    else if (talk.t > hold) talk.cur = null;
  }
  const pause_ = (s) => ({ wait: s });

  // ---- Quest steps ----
  const OBJ = [
    '', 'Collect driftwood from the beach', 'Find flint stones by the big rocks', 'Build a campfire', 'Find a strong branch at the edge of the forest',
    'Light your torch in the campfire', 'Watch the night fall', 'Rest at the campfire to begin Chapter 2. Beware the Shadow!',
  ];
  Object.assign(OBJ, { 10: '', 11: 'Follow the fireflies into the forest', 12: 'Follow the fireflies deeper into the forest', 13: 'Keep following the fireflies',
    14: 'Find the old shrine', 15: 'Light the fire bowls in the right order', 16: 'Take the Light Stone', 17: 'RUN back to the campfire!', 18: '',
    19: 'Chapter 3 is coming soon. Beware the Shadow at night!' });
  function setObjective() {
    let t = OBJ[story.step] || '';
    if (story.step === 1) t += ` (${woodSpots.filter((w) => w.got).length}/5)`;
    if (story.step === 2) t += ` (${flintSpots.filter((f) => f.got).length}/2)`;
    ui.objText.textContent = t;
    ui.obj.hidden = !t;
    const inv = [];
    const w = woodSpots.filter((x) => x.got).length, f = flintSpots.filter((x) => x.got).length;
    if (story.step <= 3 && w) inv.push(`🪵 ${w}`);
    if (story.step <= 3 && f) inv.push(`🪨 ${f}`);
    if (story.hasBranch && !story.torch) inv.push('🦯 branch');
    if (story.torch) inv.push('🔥 torch');
    if (story.step >= 10) inv.push(`💎 ${story.stones || 0}/5`);
    if (story.step >= 10 && story.pages && story.pages.some(Boolean)) inv.push(`📓 ${story.pages.filter(Boolean).length}/3`);
    if (story.step === 15) t += input.touch ? ' (📓 = clue)' : ' (J = clue)';
    if (story.step === 17) t += input.touch ? ' (Flare scares it away)' : ' (Shift = run, F = flare)';
    ui.objText.textContent = t; ui.obj.hidden = !t;
    if (story.journalBtn) story.journalBtn.style.display = story.step >= 11 ? 'block' : 'none';
    ui.inv.textContent = inv.join('   ');
  }
  function target() {
    const t2 = ch2Target();
    if (t2 !== undefined) return t2;
    if (story.step === 1) { const w = woodSpots.filter((x) => !x.got).sort((a, b) => dist(a.pos) - dist(b.pos))[0]; return w && w.pos; }
    if (story.step === 2) { const f = flintSpots.filter((x) => !x.got).sort((a, b) => dist(a.pos) - dist(b.pos))[0]; return f && f.pos; }
    if (story.step === 3 || story.step === 5) return camp;
    if (story.step === 4) return branchSpot.pos;
    return null;
  }
  const dist = (p) => Math.hypot(p[0] - player.pos[0], p[2] - player.pos[2]);
  function saveGame(showIt) {
    Save.write({ v: 1, chapter: story.step >= 10 ? 2 : 1, step: story.step, pages: story.pages, stones: story.stones || 0, wood: woodSpots.filter((w) => w.got).map((w) => w.id), flint: flintSpots.filter((f) => f.got).map((f) => f.id),
      fire: story.fire, branch: story.hasBranch, torch: story.torch, pos: player.pos.map((v) => Math.round(v * 10) / 10), yaw: Math.round(player.yaw * 100) / 100 });
    if (showIt) { ui.saved.classList.add('show'); setTimeout(() => ui.saved.classList.remove('show'), 2200); }
  }
  function refreshPickups() {
    setInstances(SM.wood, woodSpots.filter((w) => !w.got).map((w) => inst(w.pos, 1, w.rot)));
    setInstances(SM.flint, flintSpots.filter((f) => !f.got).map((f) => inst([f.pos[0], f.pos[1] + 0.05, f.pos[2]], 0.28, f.rot, 0.55)));
    SM.branch.n = branchSpot.got ? 0 : 1;
    SM.campfire.n = story.fire ? 1 : 0;
  }
  function goStep(n) {
    story.step = n;
    setObjective();
    saveGame(n > 1);
    if (n === 1) say(['We need a fire before dark. Driftwood burns well. Look for the sparkles on the sand!']);
    if (n === 2) say(['Good haul! Now we need flint to make a spark.', 'Flint is a dark, shiny stone. Search near the big rocks on the beach.']);
    if (n === 3) say(['That\'s everything. Let\'s build the fire up by the grass. I marked the spot for you.']);
    if (n === 4) say(['The sun is going down fast...', 'A fire can\'t come with us, but a torch can. Find a strong branch where the forest begins.']);
    if (n === 5) say(['That branch is perfect! Hold it in the fire to light it.']);
    if (n === 6) nightScene();
  }

  // ---- Cut-scenes ----
  function intro() {
    story.lock = true; story.eyeDrop = 1.35; player.pitch = 1.15; player.yaw = Math.PI * 0.85;
    ui.fade.style.opacity = 1;
    ui.card.innerHTML = '<small>Chapter 1</small>Washed Ashore';
    ui.card.classList.add('show');
    story.pip.pos = [startPos[0] + 25, startPos[1] + 7, startPos[2] + 30];
    say([
      pause_(2.6),
      { fn: () => { ui.card.classList.remove('show'); ui.fade.style.transition = 'opacity 3s'; ui.fade.style.opacity = 0; } },
      { who: '???', text: 'The storm came out of nowhere. Then... darkness.' },
      pause_(0.6),
      'Beep! Beep-beep! You\'re awake!',
      'I thought the waves had taken you. You\'ve been asleep on this beach since sunrise.',
      { fn: () => { story.getUp = true; } },
      'I\'m Pip! I look after this island... well, what\'s left of it.',
      'Your boat is gone, I\'m afraid. Only that old wreck is here, and it\'s been here a lot longer than you.',
      'You\'re shivering. The sun will set soon, and the nights here are... dangerous.',
    ], () => { story.lock = false; story.eyeDrop = 0; story.getUp = false; goStep(1); });
  }
  function nightScene() {
    story.lock = true;
    story.sunTarget = -14; story.sunRate = 2.2;
    say([
      'Here it comes. Night.',
      pause_(3.5),
      { fn: () => { story.look = [lighthousePos[0], lighthousePos[1] + 18, lighthousePos[2]]; } },
      'Look. Up there, on top of the mountain.',
      'That\'s the old lighthouse. It has been dark for one hundred years.',
      'Long ago, five Light Stones made it shine all night, so ships could find their way home.',
      'Then the Shadow came. It stole the stones and hid them all over the island.',
      { fn: () => { story.look = [forestEdge[0], forestEdge[1] + 1, forestEdge[2]]; story.shadowOn = true; Audio.tone({ freq: 70, to: 45, duration: 2.5, type: 'sawtooth', volume: 0.12 }); } },
      pause_(2),
      'There! At the trees! That\'s the Shadow!',
      'Don\'t worry. It can\'t come near the fire. Light is the one thing it fears.',
      'If we find the five stones and light the lighthouse, the Shadow will be gone for good.',
      { fn: () => { story.look = null; } },
      input.touch ? 'But at night it hunts. If it comes close, tap Flare to scare it away with your torch.' : 'But at night it hunts. If it comes close, press F to flare your torch and scare it away.',
      'Rest by the fire when you\'re ready. At sunrise, we follow the fireflies into the Whispering Forest.',
    ], () => {
      story.lock = false; story.step = 7; story.ended = true; setObjective(); saveGame(true);
      Forge.Arcade.earn(40, 'chapter 1');
      ui.card.innerHTML = '<small>Chapter 1 complete! 🔥</small>Next: The Whispering Forest<em>Chapter 2 is coming soon</em>';
      ui.card.classList.add('show');
      [523, 659, 784, 1047].forEach((f, k) => setTimeout(() => Audio.tone({ freq: f, duration: 0.6, type: 'sine', volume: 0.3 }), k * 140));
      setTimeout(() => ui.card.classList.remove('show'), 6000);
    });
  }

  // ---- Using things (E key, or the Use button on touch screens) ----
  function use() {
    if (story.reading) { ch2Use(); return; }
    if (talking() && talk.cur && !talk.cur.wait) { talk.skip = true; return; }
    if (story.lock) return;
    if (ch2Use()) return;
    if (story.step === 3 && dist(camp) < 3) {
      story.fire = true; refreshPickups();
      Audio.tone({ freq: 180, to: 90, duration: 0.6, type: 'sawtooth', volume: 0.15 });
      say(['Ahh, warm! Nice work!', 'Campfires keep the Shadow away. And whenever you rest at one, your journey is saved.']);
      story.sunTarget = 3; story.sunRate = 0.35;
      goStep(4);
    } else if (story.step === 5 && dist(camp) < 3) {
      story.torch = true; story.hasBranch = false;
      Audio.tone({ freq: 300, to: 600, duration: 0.3, type: 'triangle', volume: 0.2 });
      say(['Woah, look at that glow! Now you can see in the dark.'], () => goStep(6));
      setObjective();
    }
  }
  addEventListener('keydown', (e) => { if (!paused && (e.code === 'KeyE' || e.code === 'Enter')) use(); });
  ui.sub.addEventListener('pointerdown', (e) => { e.stopPropagation(); talk.skip = true; });
  if (input.touch) {
    const pad = input.touch.root.querySelector('.pad.r');
    if (pad) { const b = document.createElement('button'); b.type = 'button'; b.className = 'tb'; b.textContent = 'Use'; b.addEventListener('pointerdown', (e) => { e.preventDefault(); use(); }); pad.appendChild(b); }
  }

  // ---- Every frame ----
  function storyUpdate(dt) {
    story.t += dt;
    updateTalk(dt);
    // the sun (and later the moon) moves smoothly
    if (Math.abs(story.sunEl - story.sunTarget) > 0.01) {
      story.sunEl += Math.sign(story.sunTarget - story.sunEl) * Math.min(Math.abs(story.sunTarget - story.sunEl), story.sunRate * dt);
      if (!story._sunT || time - story._sunT > 0.2 || story.sunEl === story.sunTarget) { story._sunT = time; applySky(); }
    }
    // getting up in the intro
    if (story.getUp) { story.eyeDrop = Math.max(0, story.eyeDrop - dt * 0.6); player.pitch = Math.max(0.02, player.pitch - dt * 0.5); }
    // the camera turns to look at things in cut-scenes
    if (story.look) {
      const e = [player.pos[0], player.pos[1] + 1.7, player.pos[2]], d = V.sub(story.look, e);
      const yaw = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
      let dy = yaw - player.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      player.yaw += dy * Math.min(1, dt * 2); player.pitch += (pitch - player.pitch) * Math.min(1, dt * 2);
    }
    // Pip flies beside you
    const fw = [-Math.sin(player.yaw), -Math.cos(player.yaw)], rt = [Math.cos(player.yaw), -Math.sin(player.yaw)];
    const want = [player.pos[0] + rt[0] * -1.9 + fw[0] * 3.2, player.pos[1] + 2.1 - story.eyeDrop * 0.8 + Math.sin(time * 2.3) * 0.12, player.pos[2] + rt[1] * -1.9 + fw[1] * 3.2];
    const pp = story.pip.pos, k = Math.min(1, dt * (story.step === 0 ? 0.9 : 2.2));
    const oldPip = pp.slice();
    for (let i = 0; i < 3; i++) pp[i] += (want[i] - pp[i]) * k;
    pp[1] = Math.max(pp[1], heightAt(pp[0], pp[2]) + 0.5);
    const toMe = [player.pos[0] - pp[0], player.pos[2] - pp[2]], move = [pp[0] - oldPip[0], pp[2] - oldPip[2]];
    const faceYaw = Math.hypot(move[0], move[1]) > 0.04 ? Math.atan2(move[0], move[1]) : Math.atan2(toMe[0], toMe[1]);
    let dyaw = faceYaw - story.pip.yaw; while (dyaw > Math.PI) dyaw -= 2 * Math.PI; while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    story.pip.yaw += dyaw * Math.min(1, dt * 4);
    setInstances(SM.pip, [inst(pp, 0.85, story.pip.yaw, 1)]);
    setInstances(SM.pipEyes, [inst(pp, 0.85, story.pip.yaw, 1)]);
    // the torch in your hand
    if (story.torch) {
      const c = camera(), tp = V.add(V.add(V.add(c.eye, V.scale(c.fwd, 0.8)), V.scale(c.right, 0.42)), V.scale(c.up, -0.42));
      setInstances(SM.torch, [inst(tp, 1, player.yaw + Math.PI, 1)]);
      story.torchTip = V.add(tp, [0, 0.16, 0]);
      fireAt(story.torchTip, dt, false);
    } else SM.torch.n = 0;
    if (story.fire) fireAt([camp[0], camp[1] + 0.12, camp[2]], dt, true);
    // sparkles over things to pick up
    const sparkle = (p) => { if (R() < 2.5 * dt) emit({ add: 1, x: p[0] + (R() - 0.5) * 0.8, y: p[1] + 0.2, z: p[2] + (R() - 0.5) * 0.8, vx: 0, vy: 0.5, vz: 0, life: 0, max: 1.2, s0: 0.05, s1: 0.01, kind: 'sparkle' }); };
    if (story.step === 1) woodSpots.forEach((w) => { if (!w.got) sparkle(w.pos); });
    if (story.step === 2) flintSpots.forEach((f) => { if (!f.got) sparkle(f.pos); });
    if (story.step === 4 && !branchSpot.got) sparkle(branchSpot.pos);
    // the Shadow creeping out of the forest
    if (story.shadowOn && R() < 12 * dt) {
      const a = R() * 6.283, x = forestEdge[0] + Math.cos(a) * 6, z = forestEdge[2] + Math.sin(a) * 6 + 3, d = V.norm([camp[0] - x, 0, camp[2] - z]);
      emit({ add: 0, x, y: heightAt(x, z) + 0.6 + R() * 1.2, z, vx: d[0] * 1.2, vy: 0.05, vz: d[2] * 1.2, life: 0, max: 7 + R() * 3, s0: 1.4, s1: 3, kind: 'shadow' });
    }
    updateParticles(dt);
    // picking things up
    if (!story.lock) {
      if (story.step === 1) for (const w of woodSpots) if (!w.got && dist(w.pos) < 1.8) {
        w.got = true; refreshPickups(); setObjective(); pickupSound();
        const n = woodSpots.filter((x) => x.got).length;
        if (n === 2) say(['That\'s it! Bleached wood like that is nice and dry.']);
        if (n === 5) goStep(2);
      }
      if (story.step === 2) for (const f of flintSpots) if (!f.got && dist(f.pos) < 1.8) {
        f.got = true; refreshPickups(); setObjective(); pickupSound();
        if (flintSpots.every((x) => x.got)) goStep(3); else say(['Flint! One more and we can make sparks.']);
      }
      if (story.step === 4 && !branchSpot.got && dist(branchSpot.pos) < 1.8) { branchSpot.got = true; story.hasBranch = true; refreshPickups(); pickupSound(); goStep(5); }
    }
    // "Press E" when you're at the fire spot
    ch2Update(dt);
    const near = !story.lock && ((story.step === 3 && dist(camp) < 3) || (story.step === 5 && dist(camp) < 3));
    let pt = near ? (story.step === 3 ? (input.touch ? 'Tap Use to build the fire' : 'Press E to build the fire') : (input.touch ? 'Tap Use to light your torch' : 'Press E to light your torch')) : '';
    if (!story.lock && !story.reading && !pt) pt = ch2Prompt();
    ui.prompt.textContent = pt;
    ui.prompt.classList.toggle('show', !!pt);
  }
  function pickupSound() { Audio.tone({ freq: 660, to: 990, duration: 0.12, type: 'sine', volume: 0.25 }); setTimeout(() => Audio.tone({ freq: 990, duration: 0.15, type: 'sine', volume: 0.2 }), 80); }
  function applySky() {
    story.night = clamp((-story.sunEl - 1) / 8, 0, 1);
    setSun(story.sunEl, story.sunAz, lerp(1.0, 1.75, story.night), lerp(0.0013, 0.0016, story.night));
  }
  function updateMarker() {
    const t = target();
    if (!t || story.lock || !story.lastVP || document.body.classList.contains('photo')) { ui.marker.hidden = true; return; }
    const c = M.apply(story.lastVP, [t[0], t[1] + 1.2, t[2]]);
    let x = c[0], y = c[1];
    if (c[3] < 0) { x = -x; y = -1; }
    const edge = Math.max(Math.abs(x), Math.abs(y));
    if (edge > 0.9) { x = x / edge * 0.9; y = y / edge * 0.9; }
    ui.marker.hidden = false;
    ui.marker.style.left = ((x * 0.5 + 0.5) * innerWidth) + 'px';
    ui.marker.style.top = ((-y * 0.5 + 0.5) * innerHeight) + 'px';
    ui.marker.querySelector('span').textContent = Math.round(dist(t)) + ' m';
  }
  function storyLights() {
    const L = [];

    if (story.fire) { const f = 0.85 + 0.15 * Math.sin(time * 13) * Math.sin(time * 7.3 + 1); L.push([camp[0], camp[1] + 0.8, camp[2], 9 * f, 4.2 * f, 1.3 * f]); }
    if (story.torch && story.torchTip) { const f = 0.88 + 0.12 * Math.sin(time * 17); L.push([story.torchTip[0], story.torchTip[1] + 0.3, story.torchTip[2], 2.6 * f, 1.2 * f, 0.38 * f]); }
    L.push([...story.pip.pos, 0.25, 0.7, 0.9]);
    ch2Lights(L);
    return L;
  }
  function drawStory(p, shadow) {
    gl.uniform1f(p.u('uWindAmt'), 0);
    gl.uniform1f(p.u('uSpin'), 0);
    const list = shadow ? ['wreck', 'lighthouse', 'campfire', 'wood', 'flint', 'branch', 'pip'] : ['wreck', 'lighthouse', 'campfire', 'wood', 'flint', 'branch', 'pip', 'torch'];
    for (const k of list) { const m = SM[k]; if (!m.n) continue; gl.bindVertexArray(m.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, m.n); }
    ch2Draw(p, shadow);
    if (!shadow) {
      if (story.pipGold) gl.uniform3f(p.u('uEmissive'), 3.4 * 3, 2.3 * 3, 0.6 * 3);
      else gl.uniform3f(p.u('uEmissive'), 0.5 * 4, 1.6 * 4, 2.2 * 4);
      gl.bindVertexArray(SM.pipEyes.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, SM.pipEyes.count, SM.pipEyes.type, 0, 1);
      gl.uniform3f(p.u('uEmissive'), 0, 0, 0);
    }
  }
  // ---- Start, continue, or start over ----
  function restore(d) {
    woodSpots.forEach((w) => { w.got = d.wood.includes(w.id); });
    flintSpots.forEach((f) => { f.got = d.flint.includes(f.id); });
    story.fire = d.fire; story.hasBranch = d.branch; story.torch = d.torch; branchSpot.got = d.branch || d.torch;
    player.pos = d.pos.slice(); player.yaw = d.yaw;
    story.step = d.step >= 6 && d.step < 10 ? 7 : d.step; story.ended = story.step === 7;
    story.sunEl = story.sunTarget = story.step >= 6 ? -14 : story.step >= 4 ? 3 : 9;
    story.pages = Array.isArray(d.pages) ? d.pages.slice(0, 3) : [false, false, false];
    story.stones = d.stones || 0;
    if (story.step >= 10) {
      if (story.step === 10) story.step = 11;
      if (story.step === 16) story.step = 15;
      if (story.step === 18) story.step = 19;
      if (story.step === 17) { story.stones = 1; player.pos = [altar[0] - trailDir[0] * 4, 0, altar[2] - trailDir[2] * 4]; player.pos[1] = heightAt(player.pos[0], player.pos[2]); pillars.forEach((q) => { q.lit = true; }); }
      story.pipGold = story.step === 19;
      story.sunAz = 75;
      story.sunEl = story.sunTarget = story.step >= 17 ? -14 : 14;
    }
    applySky(); refreshPickups(); setObjective();
  }
  function newGame() {
    woodSpots.forEach((w) => { w.got = false; }); flintSpots.forEach((f) => { f.got = false; }); branchSpot.got = false;
    Object.assign(story, { step: 0, fire: false, torch: false, hasBranch: false, ended: false, shadowOn: false, look: null, sunEl: 9, sunTarget: 9, sunAz: 205,
      pages: [false, false, false], stones: 0, stoneRise: 0, rising: false, pipGold: false, litOrder: [], reading: false, warned: false });
    pillars.forEach((q) => { q.lit = false; }); shade.pos = null;
    talk.queue.length = 0; talk.cur = null; parts.length = 0;
    player.pos = startPos.slice(); player.vel = [0, 0, 0];
    applySky(); refreshPickups(); setObjective();
    started = true;
    intro();
  }
  let saved = null;
  Save.read().then((d) => {
    saved = d && d.v === 1 && (d.chapter === 1 || d.chapter === 2) ? d : null;
    $('go').textContent = saved ? '▶ Continue' : '▶ Start the story';
    $('restart').hidden = !saved;
  });
  $('restart').addEventListener('click', (e) => { e.stopPropagation(); saved = null; newGame(); play(); });

  // ===================================================================
  // CHAPTER 2 · The Whispering Forest  (and the Shadow that hunts at night)
  // ===================================================================
  const PAGES = [
    { title: 'Day 1', text: 'The lighthouse burns bright tonight, as it has for forty years. But the fog out on the water... it moved against the wind.' },
    { title: 'Day 9', text: 'The fog came ashore. Wherever it touches, the light dies. Last night it stole a Light Stone from the tower. I followed it into the forest.' },
    { title: 'Day 10', text: 'I hid the first stone in the old shrine, where the fog cannot reach. Only fire wakes the shrine: first the Moon, then the Sun, and last of all the Star. Pip, if you ever find this, keep the stones safe.' },
  ];
  const trailDir = V.norm([shrinePos[0] - camp[0], 0, shrinePos[2] - camp[2]]);
  const onTrail = (f, side) => {
    const x = lerp(camp[0], shrinePos[0], f) + trailDir[2] * side, z = lerp(camp[2], shrinePos[2], f) - trailDir[0] * side;
    return [x, heightAt(x, z), z];
  };
  const pageSpots = [0.38, 0.62, 0.84].map((f, i) => ({ id: i, pos: onTrail(f, i % 2 ? -2.2 : 2.2) }));
  const pillarAt = (deg) => {
    const a = Math.atan2(-trailDir[2], -trailDir[0]) + deg * Math.PI / 180;
    const x = shrinePos[0] + Math.cos(a) * 3.4, z = shrinePos[2] + Math.sin(a) * 3.4;
    return [x, shrinePos[1] + 0.25, z];
  };
  // the bowls stand in the order Star, Moon, Sun as you walk up, so the obvious left-to-right order is wrong
  const pillars = [{ sym: '★', name: 'Star', pos: pillarAt(-60) }, { sym: '☾', name: 'Moon', pos: pillarAt(60) }, { sym: '☀', name: 'Sun', pos: pillarAt(180) }];
  pillars.forEach((p) => { p.lit = false; p.top = [p.pos[0], p.pos[1] + 2.35, p.pos[2]]; addCollider(p.pos[0], p.pos[2], 0.55); });
  const ORDER = ['Moon', 'Sun', 'Star'];
  const altar = [shrinePos[0], shrinePos[1] + 0.25, shrinePos[2]];
  addCollider(altar[0], altar[2], 0.7);

  function makeShrine() {
    const b = new Builder(), stone = [0.33, 0.32, 0.29], dark = [0.25, 0.24, 0.22];
    cyl(b, [0, -0.8, 0], [0, 0.25, 0], 5.6, 5.4, stone, 2, 20);
    cyl(b, [0, 0.25, 0], [0, 0.32, 0], 1.6, 1.6, dark, 2, 14);
    obox(b, [0, 0.82, 0], [0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5], stone, 2);
    obox(b, [0, 1.36, 0], [0.62, 0, 0], [0, 0.06, 0], [0, 0, 0.62], dark, 2);
    // fallen and broken columns around the edge
    cyl(b, [3.8, 0.45, 2.6], [5.6, 0.4, 4.4], 0.38, 0.36, stone, 2, 10);
    cyl(b, [-4.2, 0.25, 2.2], [-4.2, 1.6, 2.2], 0.4, 0.38, stone, 2, 10);
    cyl(b, [-3.2, 0.3, -3.9], [-3.2, 0.9, -3.9], 0.4, 0.4, stone, 2, 10);
    cyl(b, [2.2, 0.4, -4.6], [4.6, 0.45, -5.6], 0.36, 0.34, dark, 2, 10);
    return b;
  }
  function makePillar() {
    const b = new Builder(), stone = [0.36, 0.35, 0.32];
    cyl(b, [0, 0, 0], [0, 2.0, 0], 0.4, 0.34, stone, 2, 10);
    obox(b, [0, 2.05, 0], [0.42, 0, 0], [0, 0.06, 0], [0, 0, 0.42], [0.3, 0.29, 0.27], 2);
    cyl(b, [0, 2.1, 0], [0, 2.38, 0], 0.32, 0.5, [0.12, 0.1, 0.09], 2, 12);
    return b;
  }
  function makePost() {
    const b = new Builder();
    cyl(b, [0, 0, 0], [0, 1.35, 0], 0.06, 0.05, WOOD, 0, 6);
    obox(b, [0, 1.05, 0.07], [0.17, 0, 0], [0, 0.22, 0], [0, 0, 0.006], [0.82, 0.76, 0.6], 1);
    return b;
  }
  const facing = (from, to) => Math.atan2(to[0] - from[0], to[2] - from[2]);
  const SM2 = {
    shrine: model(makeShrine(), [inst(shrinePos, 1, 0)]),
    pillars: model(makePillar(), pillars.map((p) => inst(p.pos, 1, 0))),
    posts: model(makePost(), pageSpots.map((p) => inst(p.pos, 1, facing(p.pos, camp)))),
    stone: model(makeCrystal(), [inst(altar, 0.38, 0)]),
  };
  Object.assign(story, { pages: [false, false, false], stones: 0, stoneRise: 0, reading: false });

  // ---- The journal ----
  const journal = document.createElement('div');
  journal.id = 'journal';
  journal.style.cssText = 'position:fixed;inset:0;z-index:8;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);cursor:pointer';
  document.body.appendChild(journal);
  function showJournal(only) {
    const list = only !== undefined ? [only] : PAGES.map((p, i) => i).filter((i) => story.pages[i]);
    const body = list.length ? list.map((i) => `<h3 style="margin:18px 0 6px;font:700 15px system-ui;letter-spacing:.16em;text-transform:uppercase;color:#8a5a20">${PAGES[i].title}</h3><p style="margin:0;font:400 20px/1.55 Georgia,serif">${PAGES[i].text}</p>`).join('')
      : '<p style="font:400 19px Georgia,serif">No pages yet. Look for old journal pages around the island.</p>';
    journal.innerHTML = `<div style="max-width:560px;width:86vw;max-height:80vh;overflow:auto;background:linear-gradient(#f3e6c4,#e6d3a5);color:#3a2a14;border-radius:6px;padding:22px 30px 26px;box-shadow:0 20px 60px #000c">
      <div style="font:800 13px system-ui;letter-spacing:.24em;text-transform:uppercase;color:#8a5a20">📓 The Keeper's journal</div>${body}
      <div style="margin-top:18px;font:600 13px system-ui;opacity:.6">${input.touch ? 'Tap' : 'Press E or click'} to close</div></div>`;
    journal.style.display = 'flex';
    story.reading = true;
    Audio.tone({ freq: 500, to: 380, duration: 0.18, type: 'triangle', volume: 0.12 });
  }
  function closeJournal() { journal.style.display = 'none'; story.reading = false; }
  journal.addEventListener('pointerdown', (e) => { e.stopPropagation(); closeJournal(); });
  addEventListener('keydown', (e) => {
    if (paused || e.code !== 'KeyJ') return;
    if (story.reading) closeJournal(); else if (story.step >= 10 && !story.lock) showJournal();
  });

  // ---- The Shadow: it hunts you in the dark ----
  const shade = { pos: null, stun: 0, cool: 0, rumble: 0 };
  const dread = document.createElement('div');
  dread.style.cssText = 'position:fixed;inset:0;z-index:4;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center, rgba(0,0,0,0) 30%, rgba(14,4,30,.75) 70%, rgba(4,0,10,.98) 100%)';
  document.body.appendChild(dread);
  const safeZones = () => {
    const z = [];
    if (story.fire) z.push([camp, 10]);
    if (story.step >= 16 && story.step <= 17 && pillars.every((p) => p.lit)) z.push([shrinePos, 6.5]);
    return z;
  };
  const shadeActive = () => !story.lock && ((story.step === 17) || ((story.step === 7 || story.step === 19) && story.night > 0.7));
  function shadeUpdate(dt) {
    shade.cool = Math.max(0, shade.cool - dt);
    if (!shadeActive()) { if (story.step !== 17) shade.pos = null; dread.style.opacity = 0; return; }
    const me = player.pos;
    if (!shade.pos) {
      const away = V.norm([me[0] - camp[0] || 1, 0, me[2] - camp[2]]);
      const x = me[0] + away[0] * 26 + (R() - 0.5) * 8, z = me[2] + away[2] * 26 + (R() - 0.5) * 8;
      shade.pos = [x, heightAt(x, z) + 1.2, z];
    }
    const zones = safeZones(), inSafe = zones.some(([p, r]) => Math.hypot(me[0] - p[0], me[2] - p[2]) < r);
    let tx = me[0], tz = me[2];
    if (inSafe) {   // it waits at the edge of the light
      const [p, r] = zones.find(([q, rr]) => Math.hypot(me[0] - q[0], me[2] - q[2]) < rr);
      const d = V.norm([shade.pos[0] - p[0] || 1, 0, shade.pos[2] - p[2]]);
      tx = p[0] + d[0] * (r + 5); tz = p[2] + d[2] * (r + 5);
    }
    let dx = tx - shade.pos[0], dz = tz - shade.pos[2], dl = Math.hypot(dx, dz) || 1;
    let speed = story.step === 17 ? 6.3 : 4.2;
    if (shade.stun > 0) { shade.stun -= dt; dx = -(me[0] - shade.pos[0]); dz = -(me[2] - shade.pos[2]); dl = Math.hypot(dx, dz) || 1; speed = 7; }
    const stepLen = Math.min(dl, speed * dt);
    shade.pos[0] += dx / dl * stepLen; shade.pos[2] += dz / dl * stepLen;
    shade.pos[1] += (heightAt(shade.pos[0], shade.pos[2]) + 1.2 - shade.pos[1]) * Math.min(1, dt * 3);
    // the body: dark smoke that boils around it
    for (let i = 0; i < 40 * dt; i++) {
      const a = R() * 6.283, r = R() * 1.4;
      emit({ add: 0, x: shade.pos[0] + Math.cos(a) * r, y: shade.pos[1] + (R() - 0.4) * 1.6, z: shade.pos[2] + Math.sin(a) * r, vx: (R() - 0.5) * 0.6, vy: 0.2 + R() * 0.3, vz: (R() - 0.5) * 0.6, life: 0, max: 1.2 + R(), s0: 0.9, s1: 1.8, kind: 'shadow' });
    }
    const d = Math.hypot(me[0] - shade.pos[0], me[2] - shade.pos[2]);
    const fear = inSafe ? 0 : clamp((15 - d) / 12, 0, 1);
    dread.style.opacity = fear * 0.9;
    shade.rumble -= dt;
    if (fear > 0.25 && shade.rumble <= 0) { shade.rumble = 1.6; Audio.tone({ freq: 55 + R() * 20, to: 40, duration: 1.4, type: 'sawtooth', volume: 0.05 + fear * 0.12 }); }
    if (fear > 0.6 && !story.warned) { story.warned = true; say([input.touch ? 'It\'s right behind you! Tap Flare!' : 'It\'s right behind you! Press F to flare your torch!']); }
    if (!inSafe && d < 1.6 && shade.stun <= 0) caught();
  }
  function flare() {
    if (!story.torch || shade.cool > 0 || story.lock || paused) return;
    shade.cool = 4;
    for (let i = 0; i < 60; i++) {
      const a = R() * 6.283, sp = 3 + R() * 3;
      emit({ add: 1, x: player.pos[0], y: player.pos[1] + 1.2, z: player.pos[2], vx: Math.cos(a) * sp, vy: (R() - 0.3) * 2, vz: Math.sin(a) * sp, life: 0, max: 0.5 + R() * 0.3, s0: 0.35, s1: 0.05, kind: 'flame', dim: 1 });
    }
    story.flareT = 0.5;
    Audio.tone({ freq: 150, to: 600, duration: 0.35, type: 'sawtooth', volume: 0.2 });
    if (shade.pos && Math.hypot(player.pos[0] - shade.pos[0], player.pos[2] - shade.pos[2]) < 15) {
      shade.stun = 3;
      Audio.tone({ freq: 900, to: 200, duration: 0.6, type: 'sine', volume: 0.15 });
    }
  }
  function caught() {
    story.lock = true;
    ui.fade.style.transition = 'opacity .6s'; ui.fade.style.opacity = 1;
    Audio.tone({ freq: 90, to: 30, duration: 1.5, type: 'sawtooth', volume: 0.25 });
    later(0.9, () => {
      const back = story.step === 17 ? [altar[0] + trailDir[0] * -4, 0, altar[2] + trailDir[2] * -4] : [camp[0] + 2, 0, camp[2] + 1.5];
      back[1] = heightAt(back[0], back[2]);
      player.pos = back; player.vel = [0, 0, 0];
      shade.pos = null; shade.stun = 0; story.warned = false;
      ui.fade.style.transition = 'opacity 1.5s'; ui.fade.style.opacity = 0;
      story.lock = false;
      say(story.step === 17
        ? ['Ugh... it got you. I pulled you back to the shrine. Its fire keeps the Shadow out.', input.touch ? 'Run for the campfire, and tap Flare if it gets close!' : 'Run for the campfire! Hold Shift to run, and press F if it gets close!']
        : ['Whoa! The Shadow got you! Good thing I dragged you back to the fire.', input.touch ? 'Stay near the light. If it comes close, tap Flare!' : 'Stay near the light. If it comes close, press F to flare your torch!']);
    });
  }
  addEventListener('keydown', (e) => { if (e.code === 'KeyF') flare(); });
  if (input.touch) {
    const pad = input.touch.root.querySelector('.pad.r');
    if (pad) { const b = document.createElement('button'); b.type = 'button'; b.className = 'tb'; b.textContent = 'Flare'; b.addEventListener('pointerdown', (e) => { e.preventDefault(); flare(); }); pad.appendChild(b); }
  }

  const timers = [];
  function later(sec, fn) { timers.push({ t: sec, fn }); }
  function runTimers(dt) { for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) { const f = timers[i].fn; timers.splice(i, 1); f(); } } }

  // ---- Little floating signs over the fire bowls ----
  const signs = pillars.map((p) => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;transform:translate(-50%,-100%);pointer-events:none;color:#ffe1a3;font:700 26px Georgia,serif;text-shadow:0 0 10px #000,0 0 3px #000;display:none'; d.textContent = p.sym; document.body.appendChild(d); return d; });
  function updateSigns() {
    pillars.forEach((p, i) => {
      const show = story.step >= 14 && story.step <= 16 && story.lastVP && dist(p.pos) < 18 && !document.body.classList.contains('photo');
      if (!show) { signs[i].style.display = 'none'; return; }
      const c = M.apply(story.lastVP, [p.top[0], p.top[1] + 0.7, p.top[2]]);
      if (c[3] < 0 || Math.abs(c[0]) > 1.1 || Math.abs(c[1]) > 1.1) { signs[i].style.display = 'none'; return; }
      signs[i].style.display = 'block';
      signs[i].style.left = ((c[0] * 0.5 + 0.5) * innerWidth) + 'px';
      signs[i].style.top = ((-c[1] * 0.5 + 0.5) * innerHeight) + 'px';
      signs[i].style.color = p.lit ? '#ffb347' : '#ffe1a3';
    });
  }

  // ---- Chapter 2 story ----
  function startChapter2() {
    story.lock = true;
    ui.fade.style.transition = 'opacity 1.2s'; ui.fade.style.opacity = 1;
    shade.pos = null; dread.style.opacity = 0; story.shadowOn = false;
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].kind === 'shadow') parts.splice(i, 1);
    later(1.3, () => {
      story.step = 10; setObjective();
      ui.card.innerHTML = '<small>Chapter 2</small>The Whispering Forest';
      ui.card.classList.add('show');
      player.pos = [camp[0] - trailDir[0] * 2.5, 0, camp[2] - trailDir[2] * 2.5]; player.pos[1] = heightAt(player.pos[0], player.pos[2]);
      player.yaw = Math.atan2(-trailDir[0], -trailDir[2]); player.pitch = 0.05;
      story.sunAz = 75; story.sunEl = -10; story.sunTarget = 14; story.sunRate = 5; applySky();
    });
    say([
      pause_(4.2),
      { fn: () => { ui.card.classList.remove('show'); ui.fade.style.transition = 'opacity 2.5s'; ui.fade.style.opacity = 0; } },
      pause_(1.5),
      'Good morning! You slept right through the night. The fire kept the Shadow away.',
      'Look at the trees over there. The fireflies are still glowing... in broad daylight!',
      'Fireflies always gather near Light Stones. I think they want us to follow them.',
      'Bring your torch. The forest is dark, even in the daytime.',
    ], () => { story.lock = false; goStep(11); });
  }
  function readPage(i) {
    story.pages[i] = true;
    pickupSound();
    showJournal(i);
    const lines = [
      ['A page from a journal! "The lighthouse burns bright..." This must belong to the old lighthouse Keeper!', 'Keep following the fireflies. There might be more pages.'],
      ['"It stole a Light Stone... I followed it into the forest." So the Keeper came this way too!'],
      ['W-wait. It says my name. "Pip, if you ever find this..."', 'How did the Keeper know me? I... I don\'t remember.', 'And look: first the Moon, then the Sun, then the Star. That must be how to wake the shrine!'],
    ][i];
    const next = [12, 13, 14][i];
    story.afterRead = () => { say(lines); goStep(next); };
  }
  function puzzleUse(p) {
    if (p.lit || story.resetting) return;
    p.lit = true;
    Audio.tone({ freq: 200, to: 420, duration: 0.4, type: 'triangle', volume: 0.2 });
    const ok = story.litOrder.concat(p.name).every((n, i) => n === ORDER[i]);
    story.litOrder.push(p.name);
    if (!ok) {
      story.resetting = true;
      later(0.8, () => {
        pillars.forEach((q) => { q.lit = false; }); story.litOrder = []; story.resetting = false;
        Audio.tone({ freq: 160, to: 60, duration: 0.7, type: 'sawtooth', volume: 0.15 });
        say(['Hmm, the flames all went out. That must be the wrong order.', input.touch ? 'Let\'s check the journal again. Tap the 📓 button.' : 'Let\'s check the journal again. Press J to read it.']);
      });
      return;
    }
    if (story.litOrder.length === 3) {
      story.lock = true;
      Audio.tone({ freq: 523, duration: 0.5, type: 'sine', volume: 0.3 });
      setTimeout(() => Audio.tone({ freq: 784, duration: 0.8, type: 'sine', volume: 0.3 }), 200);
      story.look = [altar[0], altar[1] + 1.6, altar[2]];
      story.rising = true;
      say([pause_(1), 'The shrine is waking up!', pause_(2), 'It\'s... it\'s the first Light Stone!'], () => { story.look = null; story.lock = false; goStep(16); });
    } else say(['Yes! That one worked. The flame is burning bright.']);
  }
  function takeStone() {
    story.stones = 1; story.rising = false; story.stoneRise = 0;
    pickupSound();
    for (let i = 0; i < 50; i++) emit({ add: 1, x: altar[0], y: altar[1] + 1.6, z: altar[2], vx: (R() - 0.5) * 4, vy: R() * 3, vz: (R() - 0.5) * 4, life: 0, max: 1 + R(), s0: 0.06, s1: 0.01, kind: 'sparkle' });
    story.sunTarget = -14; story.sunRate = 12;
    goStep(17);
    say([
      'It\'s so warm... I can feel it humming.',
      'Wait. Why is it getting dark? It\'s the middle of the day!',
      'The Shadow felt the stone! RUN! Back to the campfire!',
      input.touch ? 'If it gets close, tap Flare to scare it off!' : 'Hold Shift to run, and press F to flare your torch if it gets close!',
    ]);
  }
  function finalScene() {
    story.lock = true; shade.pos = null; dread.style.opacity = 0;
    story.look = [story.pip.pos[0], story.pip.pos[1], story.pip.pos[2]];
    say([
      'We made it! The fire is too bright for it.',
      'Now, the stone. There\'s a little door in my chest. I never knew what it was for...',
      { fn: () => { story.pipGold = true; Audio.tone({ freq: 660, to: 1320, duration: 1.2, type: 'sine', volume: 0.3 }); } },
      pause_(1.5),
      'Whoa...',
      'I remember now. The Keeper built me. A long, long time ago. To guard the Light Stones.',
      'And when the Shadow took the last stone, the Keeper went into the fog to get it back...',
      '...and never came out.',
      { fn: () => { story.look = null; } },
      'Four stones are still out there. I can feel the next one, far away, under water. Crystal Lake.',
      'But not tonight. Tonight, we rest by the fire. Thank you, friend.',
    ], () => {
      story.lock = false; story.step = 19; setObjective(); saveGame(true);
      Forge.Arcade.earn(50, 'chapter 2');
      ui.card.innerHTML = '<small>Chapter 2 complete! 💎 1 / 5 Light Stones</small>Next: Crystal Lake<em>Chapter 3 is coming soon</em>';
      ui.card.classList.add('show');
      [523, 659, 784, 1047, 1319].forEach((f, k) => setTimeout(() => Audio.tone({ freq: f, duration: 0.6, type: 'sine', volume: 0.3 }), k * 140));
      setTimeout(() => ui.card.classList.remove('show'), 6500);
    });
  }
  function ch2Use() {
    if (story.reading) { closeJournal(); if (story.afterRead) { const f = story.afterRead; story.afterRead = null; f(); } return true; }
    if (story.lock) return false;
    if ((story.step === 7) && dist(camp) < 3) { startChapter2(); return true; }
    if (story.step === 15) { const p = pillars.find((q) => dist(q.pos) < 2.4 && !q.lit); if (p) { puzzleUse(p); return true; } }
    if (story.step === 16 && dist(altar) < 2.6) { takeStone(); return true; }
    return false;
  }
  function ch2Prompt() {
    const tap = input.touch ? 'Tap Use to ' : 'Press E to ';
    if (story.step === 7 && dist(camp) < 3) return tap + 'rest until morning (Chapter 2)';
    if (story.step === 15) { const p = pillars.find((q) => dist(q.pos) < 2.4 && !q.lit); if (p) return tap + 'light the ' + p.sym + ' ' + p.name + ' bowl'; }
    if (story.step === 16 && dist(altar) < 2.6) return tap + 'take the Light Stone';
    return '';
  }
  function ch2Update(dt) {
    runTimers(dt);
    if (story.reading) { player.vel[0] = 0; player.vel[2] = 0; }
    if (!story.lock && !story.reading) {
      if (story.step >= 11 && story.step <= 13) { const i = story.step - 11, p = pageSpots[i]; if (!story.pages[i] && dist(p.pos) < 2.3) readPage(i); }
      if (story.step === 14 && dist(shrinePos) < 9) {
        goStep(15);
        say(['There it is... the Whispering Shrine.', 'Three fire bowls. The journal said only fire wakes the shrine.', input.touch ? 'Light them in the right order. Tap 📓 if you need the clue!' : 'Light them in the right order with your torch. Press J if you need the clue!']);
      }
      if (story.step === 17 && dist(camp) < 8) { story.step = 18; setObjective(); finalScene(); }
    }
    if (story.rising) story.stoneRise = Math.min(1, story.stoneRise + dt * 0.5);
    pillars.forEach((p) => { if (p.lit) fireAt(p.top, dt, false); });
    if (story.rising || story.step === 16) {
      if (R() < 8 * dt) emit({ add: 1, x: altar[0] + (R() - 0.5), y: altar[1] + 1 + R(), z: altar[2] + (R() - 0.5), vx: 0, vy: 0.6, vz: 0, life: 0, max: 1.5, s0: 0.05, s1: 0.01, kind: 'sparkle' });
    }
    if (story.flareT > 0) story.flareT -= dt;
    shadeUpdate(dt);
    updateSigns();
    const stoneY = altar[1] + 1.45 + story.stoneRise * 0.9 + Math.sin(time * 2) * 0.06 * story.stoneRise;
    setInstances(SM2.stone, story.stones === 0 && story.stoneRise > 0 ? [inst([altar[0], stoneY, altar[2]], 0.38, time * 0.8)] : []);
    story.stoneAt = [altar[0], stoneY + 0.5, altar[2]];
  }
  function ch2Lights(L) {
    pillars.forEach((p) => { if (p.lit) { const f = 0.85 + 0.15 * Math.sin(time * 15 + p.top[0]); L.push([p.top[0], p.top[1] + 0.5, p.top[2], 4 * f, 1.9 * f, 0.6 * f]); } });
    if (SM2.stone.n && story.stoneAt) L.push([story.stoneAt[0], story.stoneAt[1], story.stoneAt[2], 4, 3, 1.2]);
    if (story.flareT > 0) L.push([player.pos[0], player.pos[1] + 1.4, player.pos[2], 14 * story.flareT, 7 * story.flareT, 2 * story.flareT]);
  }
  function ch2Particles(fl) {
    if (story.step >= 11 && story.step <= 14) {   // a trail of fireflies leading into the forest
      for (let i = 0; i < 44; i++) {
        const f = ((i / 44) + time * 0.012) % 1, p = onTrail(f, Math.sin(i * 3.7 + time * 0.6) * 2.2);
        const blink = 0.4 + 0.6 * Math.max(0, Math.sin(time * 2.4 + i * 1.9)) ** 2;
        fl.push([1, p[0], p[1] + 0.8 + Math.sin(time * 1.6 + i) * 0.5, p[2], 0.07, 4, 9, 1.4, blink]);
      }
    }
    if (shade.pos) {   // two glowing eyes in the smoke
      const toMe = V.norm([player.pos[0] - shade.pos[0], 0, player.pos[2] - shade.pos[2]]), side = [toMe[2], 0, -toMe[0]];
      for (const s of [-1, 1]) fl.push([1, shade.pos[0] + side[0] * 0.28 * s + toMe[0] * 0.9, shade.pos[1] + 0.35, shade.pos[2] + side[2] * 0.28 * s + toMe[2] * 0.9, 0.09, 3, 0.4, 5, 1]);
    }
  }
  function ch2Draw(p, shadow) {
    for (const k of ['shrine', 'pillars', 'posts']) { const m = SM2[k]; gl.bindVertexArray(m.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, m.n); }
    if (!shadow && SM2.stone.n) {
      gl.uniform3f(p.u('uEmissive'), 3.2 * 2.5, 2.2 * 2.5, 0.6 * 2.5);
      gl.bindVertexArray(SM2.stone.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, SM2.stone.count, SM2.stone.type, 0, 1);
      gl.uniform3f(p.u('uEmissive'), 0, 0, 0);
    }
  }
  function ch2Target() {
    if (story.step >= 11 && story.step <= 13) return pageSpots[story.step - 11].pos;
    if (story.step === 14) return shrinePos;
    if (story.step === 15) return null;
    if (story.step === 16) return altar;
    if (story.step === 17) return camp;
    return undefined;
  }
  story.litOrder = [];
  SM2.stone.n = 0;
  if (input.touch) {   // a journal button for touch screens
    const jb = document.createElement('button'); jb.type = 'button'; jb.textContent = '📓';
    jb.style.cssText = 'position:fixed;top:56px;right:14px;z-index:7;width:46px;height:46px;border-radius:50%;border:1px solid #ffffff55;background:rgba(0,0,0,.45);font-size:22px;display:none';
    jb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (story.reading) closeJournal(); else showJournal(); });
    document.body.appendChild(jb);
    story.journalBtn = jb;
  }

  story.begin = () => { if (started) return; if (saved) { restore(saved); started = true; say(['Welcome back! Let\'s keep going.']); } else newGame(); };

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
      if (!window.__TE_FREEZE && !story.lock && !story.reading) updatePlayer(dt);
      else if (story.lock) { input.consumeMouse(); player.vel = [0, player.vel[1], 0]; }
      storyUpdate(dt);
    } else {
      time += dt * 0.25;   // the world keeps gently moving behind the menu
      input.consumeMouse();
    }
    input.endFrame();
    updateAmbience();
    updateMarker();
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

  applySky();
  buildTargets();
  markButtons();
  if (!window.__TE_MANUAL) requestAnimationFrame(frame);

  // For testing
  window.__TE = {
    step, render, player, story, shrinePos, pageSpots, pillars, altar, shade, flare, setSun, setQuality, play, pause, summit, spawn, camp, woodSpots, flintSpots, branchSpot, use, goStep,
    look(x, z, yaw, pitch, y) { player.pos = [x, y !== undefined ? y : Math.max(heightAt(x, z), -1.1), z]; player.yaw = yaw; player.pitch = pitch; },
    get time() { return time; }, set time(v) { time = v; },
    heightAt,
  };
})();
