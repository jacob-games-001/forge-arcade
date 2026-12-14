/*
 * Third Person Tester, by Forge Graphics Team: explore the island as your own avatar, seen from behind.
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
  float pc = cos(aInst2.w), ps = sin(aInst2.w);
  p = vec3(p.x, pc * p.y - ps * p.z, ps * p.y + pc * p.z);
  vec3 n0 = vec3(aNor.x, pc * aNor.y - ps * aNor.z, ps * aNor.y + pc * aNor.z);
  p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  vec3 n = vec3(c * n0.x + s * n0.z, n0.y, -s * n0.x + c * n0.z);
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
  if (vMat > 4.5) {   // the avatar: skin, cloth and shiny metal
    float sh = shadowAt(vW, n);
    vec3 v = normalize(uCam - vW);
    vec3 col;
    if (vMat < 5.5) {
      vec3 sk = mix(vec3(dot(vCol, vec3(0.3, 0.5, 0.2))), vCol, 0.72) * 0.8;
      col = shade(sk, n, vW, 1.0, sh, 0.1, 20.0, 0.3);
      col += sk * vec3(0.8, 0.3, 0.2) * uSunCol * 0.08 * pow(max(dot(-v, uSunDir), 0.0), 2.0) * sh;   // light glowing through skin
    } else if (vMat > 7.5 && vMat < 8.5) col = shade(vCol, n, vW, 1.0, sh, 1.2, 70.0, 0.0) + vCol * skyBase(reflect(-v, n)) * 0.35;
    else {
      float weave = texture(uNoise, vW.xy * 9.0 + vW.zy * 7.0).a;
      col = shade(vCol * mix(0.88, 1.08, weave), n, vW, 1.0, sh, 0.05, 10.0, 0.15);
    }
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
  float pc = cos(aInst2.w), ps = sin(aInst2.w);
  p = vec3(p.x, pc * p.y - ps * p.z, ps * p.y + pc * p.z);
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
  let qKey = store.get('tp-quality') || (touchDevice ? 'medium' : 'high');
  let tKey = store.get('tp-time') || 'golden';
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
    store.set('tp-time', key);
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
    player.pitch = clamp(player.pitch - my * 0.0022, -1.2, 0.95);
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
  function cameraFirst() {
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
    drawAvatar(P.depthO);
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
    drawAvatar(P.obj);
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
    store.set('tp-quality', key);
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
    if (finished) resetGame();
    paused = false; started = true;
    hud.overlay.hidden = true;
    input.lockPointer();
    startAmbience();
  }
  function pause() {
    paused = true;
    hud.overlay.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
    $('go').textContent = finished ? '▶ Play again' : '▶ Keep exploring';
    if (!finished) { hud.title.textContent = 'Paused'; hud.text.textContent = 'Found ' + found + ' of ' + crystals.length + ' crystals.'; }
  }
  $('go').addEventListener('click', (e) => { e.stopPropagation(); play(); });
  hud.overlay.addEventListener('click', play);
  canvas.addEventListener('click', () => { if (!paused) input.lockPointer(); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (!paused) pause(); }
    if (paused) return;
    if (e.code === 'KeyT') { const keys = Object.keys(TIMES); setTime(keys[(keys.indexOf(tKey) + 1) % keys.length]); toast('☀️ ' + TIMES[tKey].name); }
    if (e.code === 'KeyH') document.body.classList.toggle('photo');
    if (e.code === 'KeyR' && finished) { resetGame(); toast('Find them all again!'); }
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
  const autoQ = { t: 0, frames: 0, done: !!store.get('tp-quality') };
  function checkSpeed(dt) {
    if (autoQ.done || paused) return;
    autoQ.t += dt; autoQ.frames++;
    if (autoQ.t < 4) return;
    const fps = autoQ.frames / autoQ.t;
    autoQ.t = 0; autoQ.frames = 0;
    const order = ['low', 'medium', 'high', 'ultra'], i = order.indexOf(qKey);
    if (fps < 34 && i > 0) { setQuality(order[i - 1]); store.remove('tp-quality'); toast('Graphics: ' + Q.name + ' (smoother)'); }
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
  // THIRD PERSON: your own avatar, wearing what you bought
  // ===================================================================
  const HEXOK = /^#[0-9a-f]{6}$/i;
  const lin = (h, fb) => { h = HEXOK.test(h || '') ? h : fb; return [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2)); };
  const DEFAULT_LOOK = { skin: '#f1c27d', shirt: '#ff7a2f', pants: '#3a5ea8', hair: '#6b4226', shoes: '#262b44', hairStyle: 'short', hat: 'cap', hatColor: '#262b44', face: '', back: '', buddy: 'flame' };
  let myLook = Object.assign({}, DEFAULT_LOOK);
  const box = (b, size, color, at) => obox(b, at, [size[0] / 2, 0, 0], [0, size[1] / 2, 0], [0, 0, size[2] / 2], color, 9);
  function buildAvatar(look) {
    const c = { skin: lin(look.skin, '#f1c27d'), shirt: lin(look.shirt, '#ff7a2f'), pants: lin(look.pants, '#3a5ea8'), hair: lin(look.hair, '#6b4226'), shoes: lin(look.shoes, '#262b44'), dark: lin('#1a1a24') };
    const GOLD = lin('#ffd23a'), WHITE = lin('#f2f2f7'), GREY = lin('#8b9bb4'), BLACK = lin('#141418'), RED = lin('#e43b44');
    const b = new Builder();
    // positions: [right, up, forward] from the feet; the face looks along +z
    box(b, [0.62, 0.62, 0.34], c.shirt, [0, 1.03, 0]);
    box(b, [0.44, 0.44, 0.44], c.skin, [0, 1.56, 0]);
    const style = look.hairStyle || 'short';
    if (style !== 'bald') {
      if (style === 'mohawk') box(b, [0.14, 0.22, 0.5], c.hair, [0, 1.88, 0]); else box(b, [0.48, 0.12, 0.48], c.hair, [0, 1.8, 0]);
      if (style === 'long') box(b, [0.48, 0.6, 0.1], c.hair, [0, 1.52, -0.2]); else box(b, [0.48, 0.3, 0.1], c.hair, [0, 1.66, -0.2]);
      if (style === 'spiky') for (const x of [-0.14, 0, 0.14]) box(b, [0.1, 0.16, 0.1], c.hair, [x, 1.92, 0]);
      if (style === 'bun') box(b, [0.2, 0.2, 0.2], c.hair, [0, 1.92, -0.14]);
    }
    for (const x of [-0.1, 0.1]) box(b, [0.08, 0.1, 0.03], c.dark, [x, 1.6, 0.225]);
    box(b, [0.16, 0.04, 0.03], c.dark, [0, 1.47, 0.225]);
    const hat = look.hat;
    if (hat === 'cap') { box(b, [0.5, 0.14, 0.5], lin(look.hatColor, '#e43b44'), [0, 1.85, 0]); box(b, [0.44, 0.04, 0.24], lin(look.hatColor, '#e43b44'), [0, 1.79, 0.32]); }
    else if (hat === 'beanie') { box(b, [0.5, 0.22, 0.5], lin(look.hatColor, '#3e8948'), [0, 1.86, 0]); box(b, [0.12, 0.12, 0.12], WHITE, [0, 2.02, 0]); }
    else if (hat === 'headphones') { box(b, [0.52, 0.06, 0.1], BLACK, [0, 1.85, 0]); for (const x of [-0.25, 0.25]) box(b, [0.08, 0.18, 0.18], RED, [x, 1.6, 0]); }
    else if (hat === 'halo') { box(b, [0.42, 0.04, 0.06], GOLD, [0, 2.06, 0.18]); box(b, [0.42, 0.04, 0.06], GOLD, [0, 2.06, -0.18]); box(b, [0.06, 0.04, 0.42], GOLD, [0.18, 2.06, 0]); box(b, [0.06, 0.04, 0.42], GOLD, [-0.18, 2.06, 0]); }
    else if (hat === 'tophat') { box(b, [0.62, 0.04, 0.62], BLACK, [0, 1.84, 0]); box(b, [0.38, 0.42, 0.38], BLACK, [0, 2.06, 0]); box(b, [0.39, 0.06, 0.39], RED, [0, 1.9, 0]); }
    else if (hat === 'wizard') { const pur = lin('#6a3fb5'); box(b, [0.54, 0.08, 0.54], pur, [0, 1.84, 0]); box(b, [0.38, 0.2, 0.38], pur, [0, 1.98, 0]); box(b, [0.24, 0.2, 0.24], pur, [0, 2.16, 0]); box(b, [0.12, 0.18, 0.12], pur, [0, 2.32, 0]); box(b, [0.08, 0.08, 0.03], GOLD, [0, 2.0, 0.2]); }
    else if (hat === 'crown') { box(b, [0.5, 0.12, 0.5], GOLD, [0, 1.86, 0]); for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0, 0.2]]) box(b, [0.08, 0.12, 0.08], GOLD, [x, 1.98, z]); box(b, [0.08, 0.08, 0.03], RED, [0, 1.86, 0.255]); }
    const face = look.face;
    if (face === 'glasses') { for (const x of [-0.1, 0.1]) { box(b, [0.14, 0.14, 0.02], GREY, [x, 1.6, 0.235]); box(b, [0.09, 0.09, 0.03], lin('#cfe8ff'), [x, 1.6, 0.24]); } }
    else if (face === 'sunglasses') box(b, [0.38, 0.1, 0.03], BLACK, [0, 1.61, 0.24]);
    else if (face === 'mask') box(b, [0.4, 0.17, 0.03], WHITE, [0, 1.47, 0.24]);
    else if (face === 'eyepatch') { box(b, [0.13, 0.13, 0.03], BLACK, [-0.1, 1.6, 0.24]); box(b, [0.46, 0.03, 0.03], BLACK, [0, 1.68, 0.235]); }
    else if (face === 'blush') for (const x of [-0.16, 0.16]) box(b, [0.08, 0.05, 0.02], lin('#ff8fa8'), [x, 1.52, 0.23]);
    const back = look.back;
    if (back === 'backpack') { box(b, [0.44, 0.5, 0.18], lin(look.backColor, '#c8452c'), [0, 1.04, -0.26]); box(b, [0.3, 0.16, 0.06], BLACK, [0, 0.92, -0.37]); }
    else if (back === 'cape') box(b, [0.6, 0.95, 0.04], lin(look.backColor, '#c8452c'), [0, 0.9, -0.2]);
    else if (back === 'jetpack') for (const x of [-0.13, 0.13]) { box(b, [0.16, 0.44, 0.16], GREY, [x, 1.08, -0.28]); box(b, [0.1, 0.12, 0.1], lin('#ff8a2a'), [x, 0.8, -0.28]); }
    else if (back === 'wings') for (const x of [-0.38, 0.38]) box(b, [0.5, 0.62, 0.04], WHITE, [x, 1.28, -0.22]);
    // arms hang from the shoulder, legs from the hip (that's where they swing from)
    const arm = new Builder(); box(arm, [0.2, 0.44, 0.24], c.shirt, [0, -0.22, 0]); box(arm, [0.18, 0.16, 0.2], c.skin, [0, -0.52, 0]);
    const leg = new Builder(); box(leg, [0.27, 0.62, 0.3], c.pants, [0, -0.31, 0]); box(leg, [0.29, 0.1, 0.38], c.shoes, [0, -0.67, 0.04]);
    const BUDDY = { flame: '#ff7a2f', rocket: '#e43b44', cat: '#f0a040', robot: '#8b9bb4', ghost: '#f2f2f7', crown: '#ffd23a' };
    let bud = null;
    if (BUDDY[look.buddy]) { bud = new Builder(); box(bud, [0.26, 0.26, 0.26], lin(BUDDY[look.buddy]), [0, 0, 0]); for (const x of [-0.06, 0.06]) box(bud, [0.05, 0.06, 0.02], BLACK, [x, 0.03, 0.135]); }
    const blank = () => [[0, -500, 0, 1, 0, 1, 0, 0]];
    return { body: model(b, blank()), arm: model(arm, [[0, -500, 0, 1, 0, 1, 0, 0], [0, -500, 0, 1, 0, 1, 0, 0]]), leg: model(leg, [[0, -500, 0, 1, 0, 1, 0, 0], [0, -500, 0, 1, 0, 1, 0, 0]]), buddy: bud ? model(bud, blank()) : null, shoulder: [0.42, 1.32], hip: [0.16, 0.72] };
  }
  // ---- A realistic person (smooth shapes instead of blocks) ----
  function ellipsoid(b, c, r, col, mat, seg) {
    seg = seg || 14;
    const rows = Math.ceil(seg * 0.75), base = b.d.length / 13;
    for (let i = 0; i <= rows; i++) {
      const th = i / rows * Math.PI, y = Math.cos(th), s = Math.sin(th);
      for (let j = 0; j <= seg; j++) {
        const ph = j / seg * Math.PI * 2, x = s * Math.cos(ph), z = s * Math.sin(ph);
        b.vert([c[0] + x * r[0], c[1] + y * r[1], c[2] + z * r[2]], V.norm([x / r[0], y / r[1], z / r[2]]), col, mat, 0);
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) { const a = base + i * (seg + 1) + j, d = a + seg + 1; b.tri(a, d, a + 1); b.tri(a + 1, d, d + 1); }
  }
  function capsule(b, p0, p1, r0, r1, col, mat) { cyl(b, p0, p1, r0, r1, col, mat, 12); ellipsoid(b, p0, [r0, r0, r0], col, mat, 10); ellipsoid(b, p1, [r1, r1, r1], col, mat, 10); }
  // stacked oval rings around the up axis: [y, half-width, half-depth, forward offset]
  function loft(b, rings, col, mat, seg) {
    seg = seg || 18;
    const base = b.d.length / 13, pts = rings.map(([y, rx, rz, cz]) => { const ring = []; for (let j = 0; j <= seg; j++) { const a = j / seg * Math.PI * 2; ring.push([Math.sin(a) * rx, y, cz + Math.cos(a) * rz]); } return ring; });
    for (let i = 0; i < rings.length; i++) for (let j = 0; j <= seg; j++) {
      const p = pts[i][j], up = pts[Math.min(i + 1, rings.length - 1)][j], dn = pts[Math.max(i - 1, 0)][j], side = pts[i][(j + 1) % seg];
      const n = V.norm(V.cross(V.sub(side, p), V.sub(up, dn)));
      b.vert(p, n, col, mat, 0);
    }
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = base + i * (seg + 1) + j, d = a + seg + 1; b.tri(a, d, a + 1); b.tri(a + 1, d, d + 1); }
  }
  function ring(b, c, R, r, col, mat, vertical) {
    const n = 20;
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
      const at = (a) => vertical ? [c[0] + Math.cos(a) * R, c[1] + Math.sin(a) * R, c[2]] : [c[0] + Math.cos(a) * R, c[1], c[2] + Math.sin(a) * R];
      cyl(b, at(a0), at(a1), r, r, col, mat, 6);
    }
  }
  function buildRealAvatar(look) {
    const c = { skin: lin(look.skin, '#f1c27d'), shirt: lin(look.shirt, '#ff7a2f'), pants: lin(look.pants, '#3a5ea8'), hair: lin(look.hair, '#6b4226'), shoes: lin(look.shoes, '#262b44') };
    const GOLD = lin('#ffd23a'), WHITE = lin('#f2f2f7'), GREY = lin('#8b9bb4'), BLACK = lin('#141418'), RED = lin('#e43b44'), SOLE = lin('#2a2a2e');
    const SKIN = 5, CLOTH = 9, b = new Builder();
    // hips and body
    ellipsoid(b, [0, 0.96, 0], [0.152, 0.1, 0.103], c.pants, CLOTH);
    loft(b, [[0.98, 0.15, 0.1, 0], [1.08, 0.145, 0.098, 0.005], [1.2, 0.16, 0.105, 0.01], [1.32, 0.185, 0.115, 0.012], [1.41, 0.2, 0.11, 0.005], [1.46, 0.17, 0.09, 0], [1.49, 0.08, 0.06, 0]], c.shirt, CLOTH);
    for (const s of [-1, 1]) ellipsoid(b, [s * 0.185, 1.415, 0], [0.06, 0.055, 0.065], c.shirt, CLOTH);       // shoulders
    // neck and head
    cyl(b, [0, 1.46, 0], [0, 1.58, 0.005], 0.052, 0.048, c.skin, SKIN, 12);
    ellipsoid(b, [0, 1.68, 0.005], [0.093, 0.118, 0.108], c.skin, SKIN, 18);
    ellipsoid(b, [0, 1.61, 0.035], [0.075, 0.06, 0.07], c.skin, SKIN, 14);                 // jaw
    ellipsoid(b, [0, 1.665, 0.112], [0.016, 0.03, 0.02], c.skin, SKIN, 8);                  // nose
    for (const s of [-1, 1]) {
      ellipsoid(b, [s * 0.094, 1.67, 0.0], [0.018, 0.032, 0.022], c.skin, SKIN, 8);         // ears
      ellipsoid(b, [s * 0.036, 1.7, 0.09], [0.019, 0.013, 0.01], WHITE, CLOTH, 8);          // eyes
      ellipsoid(b, [s * 0.036, 1.7, 0.099], [0.008, 0.009, 0.004], lin('#2b1d12'), CLOTH, 6);
      obox(b, [s * 0.037, 1.728, 0.1], [0.022, 0, 0], [0, 0.005, 0], [0, 0, 0.006], c.hair, CLOTH);   // eyebrows
    }
    obox(b, [0, 1.615, 0.1], [0.022, 0, 0], [0, 0.003, 0], [0, 0, 0.004], lin('#9a4a42'), CLOTH);   // mouth
    // hair
    const style = look.hairStyle || 'short';
    if (style !== 'bald') {
      if (style === 'mohawk') loft(b, [[1.73, 0.02, 0.09, -0.01], [1.79, 0.03, 0.1, -0.01], [1.84, 0.018, 0.08, -0.02]], c.hair, CLOTH, 10);
      else ellipsoid(b, [0, 1.715, -0.012], [0.1, 0.09, 0.115], c.hair, CLOTH, 16);
      if (style === 'long') loft(b, [[1.72, 0.1, 0.07, -0.05], [1.58, 0.11, 0.07, -0.06], [1.42, 0.1, 0.05, -0.07]], c.hair, CLOTH, 14);
      if (style === 'spiky') for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2; cyl(b, [Math.cos(a) * 0.05, 1.78, Math.sin(a) * 0.05 - 0.01], [Math.cos(a) * 0.09, 1.86, Math.sin(a) * 0.09 - 0.02], 0.025, 0.002, c.hair, CLOTH, 5); }
      if (style === 'bun') ellipsoid(b, [0, 1.79, -0.09], [0.045, 0.045, 0.045], c.hair, CLOTH);
      if (style === 'curly') for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; ellipsoid(b, [Math.cos(a) * 0.085, 1.76, Math.sin(a) * 0.085 - 0.01], [0.03, 0.03, 0.03], c.hair, CLOTH, 8); }
    }
    // hats
    const hat = look.hat, hatCol = lin(look.hatColor, '#e43b44');
    if (hat === 'cap') { ellipsoid(b, [0, 1.75, -0.005], [0.105, 0.075, 0.118], hatCol, CLOTH); ellipsoid(b, [0, 1.755, 0.13], [0.09, 0.01, 0.07], hatCol, CLOTH); }
    else if (hat === 'beanie') { ellipsoid(b, [0, 1.75, -0.005], [0.108, 0.09, 0.12], lin(look.hatColor, '#3e8948'), CLOTH); ellipsoid(b, [0, 1.85, -0.01], [0.03, 0.03, 0.03], WHITE, CLOTH); }
    else if (hat === 'headphones') { for (let k = 0; k <= 8; k++) { const a0 = Math.PI * (k / 8), a1 = Math.PI * ((k + 1) / 8); if (k < 8) cyl(b, [Math.cos(a0) * 0.115, 1.68 + Math.sin(a0) * 0.13, 0], [Math.cos(a1) * 0.115, 1.68 + Math.sin(a1) * 0.13, 0], 0.012, 0.012, BLACK, CLOTH, 6); } for (const s of [-1, 1]) cyl(b, [s * 0.1, 1.67, 0], [s * 0.13, 1.67, 0], 0.045, 0.045, RED, CLOTH, 12); }
    else if (hat === 'halo') ring(b, [0, 1.92, 0], 0.11, 0.012, GOLD, 8);
    else if (hat === 'tophat') { cyl(b, [0, 1.77, 0], [0, 1.79, 0], 0.17, 0.17, BLACK, CLOTH, 18); cyl(b, [0, 1.78, 0], [0, 1.98, 0], 0.1, 0.105, BLACK, CLOTH, 18); cyl(b, [0, 1.79, 0], [0, 1.82, 0], 0.107, 0.107, RED, CLOTH, 18); }
    else if (hat === 'wizard') { const pur = lin('#6a3fb5'); cyl(b, [0, 1.76, 0], [0, 1.78, 0], 0.2, 0.2, pur, CLOTH, 18); cyl(b, [0, 1.77, 0], [0.03, 2.12, -0.04], 0.11, 0.008, pur, CLOTH, 14); ellipsoid(b, [0, 1.86, 0.1], [0.02, 0.02, 0.006], GOLD, 8); }
    else if (hat === 'crown') { cyl(b, [0, 1.76, 0], [0, 1.82, 0], 0.1, 0.105, GOLD, 8, 18); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; cyl(b, [Math.cos(a) * 0.1, 1.82, Math.sin(a) * 0.1], [Math.cos(a) * 0.1, 1.88, Math.sin(a) * 0.1], 0.018, 0.003, GOLD, 8, 5); } ellipsoid(b, [0, 1.79, 0.105], [0.015, 0.015, 0.008], RED, CLOTH, 8); }
    // face items
    const face = look.face;
    if (face === 'glasses') { for (const s of [-1, 1]) ring(b, [s * 0.036, 1.7, 0.104], 0.026, 0.004, GREY, 8, true); cyl(b, [-0.01, 1.7, 0.106], [0.01, 1.7, 0.106], 0.003, 0.003, GREY, 8, 4); }
    else if (face === 'sunglasses') { for (const s of [-1, 1]) ellipsoid(b, [s * 0.037, 1.698, 0.103], [0.03, 0.02, 0.008], BLACK, 8, 10); cyl(b, [-0.09, 1.705, 0.09], [0.09, 1.705, 0.09], 0.004, 0.004, BLACK, 8, 4); }
    else if (face === 'mask') ellipsoid(b, [0, 1.62, 0.07], [0.075, 0.05, 0.05], WHITE, CLOTH);
    else if (face === 'eyepatch') { ellipsoid(b, [-0.037, 1.7, 0.1], [0.027, 0.024, 0.008], BLACK, CLOTH, 8); cyl(b, [-0.1, 1.74, 0.0], [0.1, 1.68, 0.0], 0.004, 0.004, BLACK, CLOTH, 4); }
    else if (face === 'blush') for (const s of [-1, 1]) ellipsoid(b, [s * 0.058, 1.655, 0.085], [0.02, 0.012, 0.006], lin('#ff8fa8'), CLOTH, 8);
    // back items
    const back = look.back, backCol = lin(look.backColor, '#c8452c');
    if (back === 'backpack') { ellipsoid(b, [0, 1.22, -0.17], [0.14, 0.19, 0.07], backCol, CLOTH); for (const s of [-1, 1]) cyl(b, [s * 0.1, 1.44, -0.06], [s * 0.1, 1.44, 0.04], 0.014, 0.014, BLACK, CLOTH, 5); }
    else if (back === 'cape') loft(b, [[1.46, 0.17, 0.035, -0.105], [1.2, 0.22, 0.035, -0.14], [0.85, 0.26, 0.035, -0.17], [0.5, 0.28, 0.03, -0.19]], backCol, CLOTH, 18);
    else if (back === 'jetpack') for (const s of [-1, 1]) { capsule(b, [s * 0.07, 1.36, -0.17], [s * 0.07, 1.06, -0.17], 0.06, 0.06, GREY, 8); cyl(b, [s * 0.07, 1.04, -0.17], [s * 0.07, 0.97, -0.17], 0.04, 0.055, lin('#ff8a2a'), CLOTH, 10); }
    else if (back === 'wings') for (const s of [-1, 1]) for (let k = 0; k < 5; k++) ellipsoid(b, [s * (0.15 + k * 0.08), 1.4 - k * 0.07, -0.14 - k * 0.012], [0.12, 0.045 + k * 0.01, 0.012], WHITE, CLOTH, 10);
    // arms hang from the shoulder (origin), legs from the hip (origin)
    const arm = new Builder();
    capsule(arm, [0, 0, 0], [0.005, -0.18, 0], 0.058, 0.05, c.shirt, CLOTH);               // sleeve
    capsule(arm, [0.005, -0.17, 0], [0.008, -0.3, 0.005], 0.043, 0.038, c.skin, SKIN);
    capsule(arm, [0.008, -0.3, 0.005], [0.01, -0.54, 0.03], 0.036, 0.03, c.skin, SKIN);
    ellipsoid(arm, [0.01, -0.6, 0.035], [0.028, 0.05, 0.04], c.skin, SKIN, 10);
    const leg = new Builder();
    capsule(leg, [0, 0, 0], [0, -0.46, 0.01], 0.095, 0.068, c.pants, CLOTH);
    capsule(leg, [0, -0.46, 0.01], [0, -0.86, -0.01], 0.066, 0.05, c.pants, CLOTH);
    ellipsoid(leg, [0, -0.89, 0.05], [0.055, 0.045, 0.12], c.shoes, CLOTH);
    ellipsoid(leg, [0, -0.925, 0.05], [0.058, 0.012, 0.125], SOLE, CLOTH, 10);
    // buddy
    const BUDDY = { flame: '#ff7a2f', rocket: '#e43b44', cat: '#f0a040', robot: '#8b9bb4', ghost: '#f2f2f7', crown: '#ffd23a' };
    let bud = null;
    if (BUDDY[look.buddy]) {
      bud = new Builder(); const bc = lin(BUDDY[look.buddy]);
      ellipsoid(bud, [0, 0, 0], [0.13, 0.12, 0.12], bc, CLOTH);
      if (look.buddy === 'cat') for (const s of [-1, 1]) cyl(bud, [s * 0.07, 0.08, 0], [s * 0.09, 0.17, 0], 0.035, 0.004, bc, CLOTH, 5);
      if (look.buddy === 'rocket' || look.buddy === 'flame') cyl(bud, [0, 0.09, 0], [0, 0.2, 0], 0.08, 0.005, bc, CLOTH, 10);
      if (look.buddy === 'crown') for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; cyl(bud, [Math.cos(a) * 0.08, 0.08, Math.sin(a) * 0.08], [Math.cos(a) * 0.08, 0.16, Math.sin(a) * 0.08], 0.02, 0.003, bc, CLOTH, 5); }
      for (const s of [-1, 1]) { ellipsoid(bud, [s * 0.045, 0.025, 0.105], [0.025, 0.03, 0.012], WHITE, CLOTH, 8); ellipsoid(bud, [s * 0.045, 0.025, 0.115], [0.012, 0.016, 0.005], BLACK, CLOTH, 6); }
    }
    const blank = () => [[0, -500, 0, 1, 0, 1, 0, 0]];
    const two = () => [[0, -500, 0, 1, 0, 1, 0, 0], [0, -500, 0, 1, 0, 1, 0, 0]];
    return { body: model(b, blank()), arm: model(arm, two()), leg: model(leg, two()), buddy: bud ? model(bud, blank()) : null, shoulder: [0.215, 1.43], hip: [0.095, 0.94], real: true };
  }

  let AV = null, avStyle = store.get('tp-style') || 'real';
  function setLook(look, force) {
    const next = Object.assign({}, DEFAULT_LOOK, look || {});
    if (AV && !force && JSON.stringify(next) === JSON.stringify(myLook)) return;
    myLook = next; AV = avStyle === 'real' ? buildRealAvatar(myLook) : buildAvatar(myLook);
  }
  addEventListener('keydown', (e) => {
    if (paused || e.code !== 'KeyB') return;
    avStyle = avStyle === 'real' ? 'blocky' : 'real'; store.set('tp-style', avStyle);
    setLook(myLook, true); toast(avStyle === 'real' ? '🧑 Realistic avatar' : '🧱 Blocky avatar');
  });
  setLook(null);
  Forge.Arcade.onItems((items) => { if (items && items.look) setLook(items.look); });

  const me = { yaw: 0, phase: 0, speed: 0, wave: 0, air: 0 };
  function updateAvatar(dt) {
    const v = Math.hypot(player.vel[0], player.vel[2]);
    me.speed += (v - me.speed) * Math.min(1, dt * 10);
    if (v > 0.4) {
      const want = Math.atan2(player.vel[0], player.vel[2]);
      let d = want - me.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      me.yaw += d * Math.min(1, dt * 12);
    }
    me.phase += dt * (2 + me.speed * 1.7);
    me.wave = Math.max(0, me.wave - dt);
    me.air = player.ground ? 0 : me.air + dt;
  }
  const inst8 = new Float32Array(16);
  function drawAvatar(p) {
    if (!AV) return;
    gl.uniform1f(p.u('uWindAmt'), 0); gl.uniform1f(p.u('uSpin'), 0);
    if (p.u('uPaint')) gl.uniform3f(p.u('uPaint'), 1, 1, 1);
    const feet = player.pos, yaw = me.yaw, cs = Math.cos(yaw), sn = Math.sin(yaw);
    const at = (r, u, f) => [feet[0] + cs * r + sn * f, feet[1] + u, feet[2] - sn * r + cs * f];
    const swing = Math.sin(me.phase) * Math.min(1, me.speed / 5) * 0.8, jump = me.air > 0.05 ? 0.5 : 0;
    const put = (m, list) => { gl.bindBuffer(gl.ARRAY_BUFFER, m.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(list.flat())); m.n = list.length; gl.bindVertexArray(m.vao); gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, m.n); };
    const bob = Math.abs(Math.sin(me.phase)) * 0.04 * Math.min(1, me.speed / 3);
    put(AV.body, [[...at(0, bob, 0), 1, yaw, 1, 0, 0]]);
    const wave = me.wave > 0 ? -2.7 + Math.sin(me.wave * 14) * 0.35 : null;
    const [sx, sy] = AV.shoulder, [hx, hy] = AV.hip;
    put(AV.arm, [[...at(-sx, sy + bob, 0), 1, yaw, 1, 0, swing - jump], [...at(sx, sy + bob, 0), 1, yaw, 1, 0, wave !== null ? wave : -swing - jump]]);
    put(AV.leg, [[...at(-hx, hy, 0), 1, yaw, 1, 0, -swing + jump * 0.6], [...at(hx, hy, 0), 1, yaw, 1, 0, swing - jump * 0.3]]);
    if (AV.buddy) put(AV.buddy, [[...at(AV.real ? 0.5 : 0.75, (AV.real ? 1.78 : 1.95) + Math.sin(time * 2.2) * 0.1, -0.2), 1, yaw + Math.sin(time) * 0.3, 1, 0, 0]]);
  }
  // ---- Third-person camera ----
  let camDist = 4.0;
  addEventListener('wheel', (e) => { camDist = clamp(camDist + Math.sign(e.deltaY) * 0.5, 2.2, 9); }, { passive: true });
  function camera() {
    const cp = Math.cos(player.pitch);
    const fwd = [-Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp];
    const target = [player.pos[0], player.pos[1] + 1.55, player.pos[2]];
    let d = camDist;
    // don't let the camera go into the ground
    for (let k = 0; k < 8; k++) {
      const e = V.sub(target, V.scale(fwd, d));
      if (e[1] > heightAt(e[0], e[2]) + 0.35) break;
      d *= 0.8;
    }
    const eye = V.sub(target, V.scale(fwd, d));
    eye[1] = Math.max(eye[1], heightAt(eye[0], eye[2]) + 0.35, 0.4);
    const right = [Math.cos(player.yaw), 0, -Math.sin(player.yaw)];
    const f = V.norm(V.sub(V.add(target, V.scale(fwd, 2)), eye));
    return { eye, fwd: f, right, up: V.norm(V.cross(right, f)) };
  }
  addEventListener('keydown', (e) => { if (!paused && (e.code === 'KeyE' || e.code === 'KeyG')) { me.wave = 1.6; Audio.tone({ freq: 700, to: 900, duration: 0.12, type: 'sine', volume: 0.1 }); } });
  if (input.touch) {
    const pad = input.touch.root.querySelector('.pad.r');
    if (pad) { const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'tb'; btn.textContent = '👋'; btn.addEventListener('pointerdown', (e) => { e.preventDefault(); me.wave = 1.6; }); pad.appendChild(btn); }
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
      if (!window.__TE_FREEZE) updatePlayer(dt);
      updateAvatar(dt);
      updateCrystals();
      hud.time.textContent = fmt(playTime);
    } else {
      time += dt * 0.25;   // the world keeps gently moving behind the menu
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

  hud.count.textContent = '0 / ' + crystals.length;
  setTime(tKey);
  buildTargets();
  markButtons();
  if (!window.__TE_MANUAL) requestAnimationFrame(frame);

  // For testing
  window.__TE = {
    step, render, player, crystals, me, setLook, setTime, setSun, setQuality, play, pause, summit, spawn,
    look(x, z, yaw, pitch, y) { player.pos = [x, y !== undefined ? y : Math.max(heightAt(x, z), -1.1), z]; player.yaw = yaw; player.pitch = pitch; },
    get time() { return time; }, set time(v) { time = v; },
    heightAt,
  };
})();
