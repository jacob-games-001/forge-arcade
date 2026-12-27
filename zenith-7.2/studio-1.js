/*
 * Forge Engine — a small, original 3D game engine built on raw WebGL2.
 * No external libraries. Load with a plain <script> tag; exposes `window.Forge`.
 * Copyright (c) 2026 Jacob Burbea. Forge Engine License, see LICENSE.
 * Games made with Forge Engine may be published only on Forge Arcade.
 *
 * Modules:
 *   Forge.Vec3 / Forge.Mat4   math
 *   Forge.Mesh                procedural geometry (box, sphere, plane, cylinder, torus)
 *   Forge.Model               editable triangles, OBJ import, transform keys
 *   Forge.Renderer            WebGL2 lit renderer with fog + checker texturing
 *   Forge.Entity / Component  scene objects with attachable behaviour
 *   Forge.Scene               entity container, camera, lighting
 *   Forge.Physics             AABB collision, move-and-slide
 *   Forge.Input               keyboard, mouse, pointer lock
 *   Forge.Audio               tiny synthesizer for sound effects
 *   Forge.Engine              fixed-timestep game loop that ties it together
 *   Forge.Spinner / Mover / FirstPersonController   ready-made components
 */
(function (global) {
  'use strict';

  // ===================================================================
  // Math
  // ===================================================================
  const Vec3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    length: (a) => Math.hypot(a[0], a[1], a[2]),
    normalize: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    distance: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  };

  // Column-major 4x4 matrices stored in Float32Array(16), matching GLSL.
  const Mat4 = {
    identity() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },
    multiply(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          o[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return o;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2);
      const m = new Float32Array(16);
      m[0] = f / aspect;
      m[5] = f;
      m[10] = (far + near) / (near - far);
      m[11] = -1;
      m[14] = (2 * far * near) / (near - far);
      return m;
    },
    // Flat 2D-style projection: no perspective, things stay the same size at any distance.
    orthographic(left, right, bottom, top, near, far) {
      const m = new Float32Array(16);
      m[0] = 2 / (right - left);
      m[5] = 2 / (top - bottom);
      m[10] = -2 / (far - near);
      m[12] = -(right + left) / (right - left);
      m[13] = -(top + bottom) / (top - bottom);
      m[14] = -(far + near) / (far - near);
      m[15] = 1;
      return m;
    },
    lookAt(eye, target, up) {
      const z = Vec3.normalize(Vec3.sub(eye, target));
      const x = Vec3.normalize(Vec3.cross(up, z));
      const y = Vec3.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -Vec3.dot(x, eye), -Vec3.dot(y, eye), -Vec3.dot(z, eye), 1,
      ]);
    },
    rotationX(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    },
    rotationY(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    },
    rotationZ(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    },
    // Translation * RotationY * RotationX * RotationZ * Scale
    fromTRS(p, r, s) {
      let m = Mat4.multiply(Mat4.rotationY(r[1]), Mat4.rotationX(r[0]));
      m = Mat4.multiply(m, Mat4.rotationZ(r[2]));
      for (let i = 0; i < 3; i++) {
        m[i] *= s[0];
        m[4 + i] *= s[1];
        m[8 + i] *= s[2];
      }
      m[12] = p[0];
      m[13] = p[1];
      m[14] = p[2];
      return m;
    },
    // Inverse-transpose of the upper 3x3, for transforming normals.
    normalMatrix(m) {
      const a = m[0], b = m[4], c = m[8];
      const d = m[1], e = m[5], f = m[9];
      const g = m[2], h = m[6], i = m[10];
      const C00 = e * i - f * h, C01 = -(d * i - f * g), C02 = d * h - e * g;
      const C10 = -(b * i - c * h), C11 = a * i - c * g, C12 = -(a * h - b * g);
      const C20 = b * f - c * e, C21 = -(a * f - c * d), C22 = a * e - b * d;
      const det = a * C00 + b * C01 + c * C02 || 1;
      const k = 1 / det;
      return new Float32Array([C00 * k, C10 * k, C20 * k, C01 * k, C11 * k, C21 * k, C02 * k, C12 * k, C22 * k]);
    },
  };

  // ===================================================================
  // Geometry — interleaved [x y z nx ny nz] vertices + Uint16 indices
  // ===================================================================
  class Mesh {
    constructor(vertices, indices) {
      this.vertices = new Float32Array(vertices);
      this.indices = new Uint16Array(indices);
      this.gpu = null; // filled lazily by the renderer
    }

    static box() {
      const faces = [
        { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
        { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
        { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
        { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
        { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
        { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
      ];
      const verts = [], idx = [];
      for (const { n, u, v } of faces) {
        const base = verts.length / 6;
        for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          for (let k = 0; k < 3; k++) verts.push(0.5 * (n[k] + su * u[k] + sv * v[k]));
          verts.push(n[0], n[1], n[2]);
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      return new Mesh(verts, idx);
    }

    static sphere(lat = 16, lon = 24) {
      const verts = [], idx = [];
      for (let i = 0; i <= lat; i++) {
        const t = (i / lat) * Math.PI;
        for (let j = 0; j <= lon; j++) {
          const p = (j / lon) * Math.PI * 2;
          const x = Math.sin(t) * Math.cos(p), y = Math.cos(t), z = Math.sin(t) * Math.sin(p);
          verts.push(x * 0.5, y * 0.5, z * 0.5, x, y, z);
        }
      }
      const row = lon + 1;
      for (let i = 0; i < lat; i++) {
        for (let j = 0; j < lon; j++) {
          const a = i * row + j, b = a + row, c = b + 1, d = a + 1;
          idx.push(a, c, b, a, d, c);
        }
      }
      return new Mesh(verts, idx);
    }

    static plane() {
      return new Mesh(
        [-0.5, 0, 0.5, 0, 1, 0, 0.5, 0, 0.5, 0, 1, 0, 0.5, 0, -0.5, 0, 1, 0, -0.5, 0, -0.5, 0, 1, 0],
        [0, 1, 2, 0, 2, 3]
      );
    }
  }

  // Shared instances so every entity doesn't upload its own copy.
  Mesh.BOX = null;
  Mesh.SPHERE = null;
  Mesh.PLANE = null;
  Object.defineProperty(Mesh, 'shared', {
    value: {
      get box() { return Mesh.BOX || (Mesh.BOX = Mesh.box()); },
      get sphere() { return Mesh.SPHERE || (Mesh.SPHERE = Mesh.sphere()); },
      get plane() { return Mesh.PLANE || (Mesh.PLANE = Mesh.plane()); },
    },
  });

  // ===================================================================
  // Renderer
  // ===================================================================
  // Periodic color maps. Keep this function self-contained for the texture worker.
  const superCatalog=[{"id":101,"category":"Automotive","name":"Volcanic Candy","a":15215383,"b":16759636,"finish":[0.18,0.52,0.95,0.04]},
    {"id":102,"category":"Automotive","name":"Pacific Pearl","a":1207449,"b":7798777,"finish":[0.18,0.52,0.95,0.04]},
    {"id":103,"category":"Automotive","name":"Violet Flip","a":5317544,"b":16740511,"finish":[0.18,0.52,0.95,0.04]},
    {"id":104,"category":"Automotive","name":"Viridian Flake","a":287568,"b":10289051,"finish":[0.18,0.52,0.95,0.04]},
    {"id":105,"category":"Automotive","name":"Solar Tangerine","a":16475408,"b":16770968,"finish":[0.18,0.52,0.95,0.04]},
    {"id":106,"category":"Composites","name":"Midnight Twill","a":1382695,"b":6713468,"finish":[0.3,0.43,0.6,0.23]},
    {"id":107,"category":"Composites","name":"Kevlar Cross","a":1514019,"b":15317076,"finish":[0.3,0.43,0.6,0.23]},
    {"id":108,"category":"Composites","name":"Cobalt Tow","a":464165,"b":3380430,"finish":[0.3,0.43,0.6,0.23]},
    {"id":109,"category":"Composites","name":"Copper Basket","a":2433061,"b":14122307,"finish":[0.3,0.43,0.6,0.23]},
    {"id":110,"category":"Composites","name":"Arctic Forged","a":4081745,"b":14805745,"finish":[0.3,0.43,0.6,0.23]},
    {"id":111,"category":"Machined","name":"Radial Titanium","a":7504793,"b":16055551,"finish":[0.24,0.94,0.42,0.16]},
    {"id":112,"category":"Machined","name":"Engine Turned","a":9341052,"b":16776166,"finish":[0.24,0.94,0.42,0.16]},
    {"id":113,"category":"Machined","name":"Knurled Nickel","a":4409937,"b":13359844,"finish":[0.24,0.94,0.42,0.16]},
    {"id":114,"category":"Machined","name":"Lathed Bronze","a":10180132,"b":16764547,"finish":[0.24,0.94,0.42,0.16]},
    {"id":115,"category":"Machined","name":"Polished Milling","a":4608868,"b":13294049,"finish":[0.24,0.94,0.42,0.16]},
    {"id":116,"category":"Patina","name":"Verdigris Plate","a":11293733,"b":4766106,"finish":[0.55,0.68,0.19,0.45]},
    {"id":117,"category":"Patina","name":"Iron Bloom","a":2634043,"b":14838308,"finish":[0.55,0.68,0.19,0.45]},
    {"id":118,"category":"Patina","name":"Weathered Zinc","a":5136745,"b":15134191,"finish":[0.55,0.68,0.19,0.45]},
    {"id":119,"category":"Patina","name":"Tarnished Gold","a":4466201,"b":15317842,"finish":[0.55,0.68,0.19,0.45]},
    {"id":120,"category":"Patina","name":"Salted Copper","a":9585453,"b":10613978,"finish":[0.55,0.68,0.19,0.45]},
    {"id":121,"category":"Industrial","name":"Diamond Deck","a":4542039,"b":12765388,"finish":[0.53,0.77,0.18,0.77]},
    {"id":122,"category":"Industrial","name":"Stamped Slots","a":2305335,"b":6909559,"finish":[0.53,0.77,0.18,0.77]},
    {"id":123,"category":"Industrial","name":"Hex Vent","a":1449515,"b":7109265,"finish":[0.53,0.77,0.18,0.77]},
    {"id":124,"category":"Industrial","name":"Ribbed Alloy","a":4672593,"b":11321032,"finish":[0.53,0.77,0.18,0.77]},
    {"id":125,"category":"Industrial","name":"Cargo Plate","a":3557193,"b":14128450,"finish":[0.53,0.77,0.18,0.77]},
    {"id":126,"category":"Tires","name":"Winter Sipes","a":1053465,"b":4606544,"finish":[0.8,0.0,0.05,0.88]},
    {"id":127,"category":"Tires","name":"Slick Channels","a":724498,"b":3750976,"finish":[0.8,0.0,0.05,0.88]},
    {"id":128,"category":"Tires","name":"Dirt Claw","a":1513234,"b":5920587,"finish":[0.8,0.0,0.05,0.88]},
    {"id":129,"category":"Tires","name":"Drift V","a":987926,"b":4475471,"finish":[0.8,0.0,0.05,0.88]},
    {"id":130,"category":"Tires","name":"Enduro Blocks","a":1250328,"b":4408913,"finish":[0.8,0.0,0.05,0.88]},
    {"id":131,"category":"Upholstery","name":"Cognac Diamond","a":5513493,"b":14455118,"finish":[0.47,0.0,0.32,0.61]},
    {"id":132,"category":"Upholstery","name":"Ink Perforation","a":1053986,"b":4344925,"finish":[0.47,0.0,0.32,0.61]},
    {"id":133,"category":"Upholstery","name":"Ember Stitch","a":3086104,"b":15620403,"finish":[0.47,0.0,0.32,0.61]},
    {"id":134,"category":"Upholstery","name":"Caramel Tuft","a":5317654,"b":12284481,"finish":[0.47,0.0,0.32,0.61]},
    {"id":135,"category":"Upholstery","name":"Cream Pleats","a":10584419,"b":16771786,"finish":[0.47,0.0,0.32,0.61]},
    {"id":136,"category":"Concrete","name":"Rainwashed Precast","a":6712176,"b":12897479,"finish":[0.8,0.01,0.05,0.63]},
    {"id":137,"category":"Concrete","name":"Rib Form","a":7037527,"b":13089964,"finish":[0.8,0.01,0.05,0.63]},
    {"id":138,"category":"Concrete","name":"Pitted Brutalist","a":5526871,"b":11316912,"finish":[0.8,0.01,0.05,0.63]},
    {"id":139,"category":"Concrete","name":"Pink Terrazzo","a":13539721,"b":16771528,"finish":[0.8,0.01,0.05,0.63]},
    {"id":140,"category":"Concrete","name":"Lava Aggregate","a":2435123,"b":7897484,"finish":[0.8,0.01,0.05,0.63]},
    {"id":141,"category":"Masonry","name":"Rustic Flemish","a":10767408,"b":14139556,"finish":[0.78,0.01,0.08,0.81]},
    {"id":142,"category":"Masonry","name":"White Stack","a":14405046,"b":7760735,"finish":[0.78,0.01,0.08,0.81]},
    {"id":143,"category":"Masonry","name":"Charcoal Bond","a":4540757,"b":1318181,"finish":[0.78,0.01,0.08,0.81]},
    {"id":144,"category":"Masonry","name":"Tuscan Block","a":12945240,"b":15190938,"finish":[0.78,0.01,0.08,0.81]},
    {"id":145,"category":"Masonry","name":"Mossy Ruin","a":7893084,"b":6849352,"finish":[0.78,0.01,0.08,0.81]},
    {"id":146,"category":"Glazed tile","name":"Lagoon Subway","a":1213321,"b":14540241,"finish":[0.18,0.0,0.91,0.46]},
    {"id":147,"category":"Glazed tile","name":"Midnight Mosaic","a":2307696,"b":14659153,"finish":[0.18,0.0,0.91,0.46]},
    {"id":148,"category":"Glazed tile","name":"Mint Kitkat","a":7057314,"b":16181963,"finish":[0.18,0.0,0.91,0.46]},
    {"id":149,"category":"Glazed tile","name":"Tuscan Checker","a":14268286,"b":6633768,"finish":[0.18,0.0,0.91,0.46]},
    {"id":150,"category":"Glazed tile","name":"Azure Zellige","a":1339311,"b":14537393,"finish":[0.18,0.0,0.91,0.46]},
    {"id":151,"category":"Parquet","name":"Oak Herringbone","a":8143643,"b":14394981,"finish":[0.42,0.01,0.43,0.38]},
    {"id":152,"category":"Parquet","name":"Walnut Chevron","a":4334359,"b":10646609,"finish":[0.42,0.01,0.43,0.38]},
    {"id":153,"category":"Parquet","name":"Bamboo Strip","a":11371076,"b":16111769,"finish":[0.42,0.01,0.43,0.38]},
    {"id":154,"category":"Parquet","name":"Ash End Grain","a":8737074,"b":15119480,"finish":[0.42,0.01,0.43,0.38]},
    {"id":155,"category":"Parquet","name":"Smoked Basket","a":4337448,"b":9594953,"finish":[0.42,0.01,0.43,0.38]},
    {"id":156,"category":"Timber","name":"Redwood Rings","a":6631714,"b":15046740,"finish":[0.66,0.01,0.14,0.57]},
    {"id":157,"category":"Timber","name":"Cypress Bark","a":3416859,"b":10121808,"finish":[0.66,0.01,0.14,0.57]},
    {"id":158,"category":"Timber","name":"Sanded Birch","a":12882784,"b":16773307,"finish":[0.66,0.01,0.14,0.57]},
    {"id":159,"category":"Timber","name":"Ebony Swirl","a":2167827,"b":7754564,"finish":[0.66,0.01,0.14,0.57]},
    {"id":160,"category":"Timber","name":"Driftwood Planks","a":7628889,"b":13747882,"finish":[0.66,0.01,0.14,0.57]},
    {"id":161,"category":"Marble","name":"Alpine Gold","a":15592163,"b":12023846,"finish":[0.19,0.06,0.84,0.12]},
    {"id":162,"category":"Marble","name":"Noir Lightning","a":1251364,"b":15193771,"finish":[0.19,0.06,0.84,0.12]},
    {"id":163,"category":"Marble","name":"Verde Antique","a":479817,"b":9818796,"finish":[0.19,0.06,0.84,0.12]},
    {"id":164,"category":"Marble","name":"Rose Breccia","a":12547433,"b":16773338,"finish":[0.19,0.06,0.84,0.12]},
    {"id":165,"category":"Marble","name":"Blue Calcite","a":3299465,"b":14218239,"finish":[0.19,0.06,0.84,0.12]},
    {"id":166,"category":"Gemstone","name":"Malachite Eyes","a":343077,"b":7666855,"finish":[0.21,0.18,0.84,0.23]},
    {"id":167,"category":"Gemstone","name":"Desert Agate","a":7484700,"b":16763011,"finish":[0.21,0.18,0.84,0.23]},
    {"id":168,"category":"Gemstone","name":"Amethyst Lace","a":3216476,"b":14129151,"finish":[0.21,0.18,0.84,0.23]},
    {"id":169,"category":"Gemstone","name":"Ocean Jasper","a":550009,"b":15524266,"finish":[0.21,0.18,0.84,0.23]},
    {"id":170,"category":"Gemstone","name":"Tiger Eye","a":4200465,"b":16099125,"finish":[0.21,0.18,0.84,0.23]},
    {"id":171,"category":"Granite","name":"Pepper Granite","a":4278349,"b":15461081,"finish":[0.5,0.1,0.35,0.36]},
    {"id":172,"category":"Granite","name":"Porphyry","a":6895160,"b":15112323,"finish":[0.5,0.1,0.35,0.36]},
    {"id":173,"category":"Granite","name":"Baltic Blue","a":2108221,"b":9745100,"finish":[0.5,0.1,0.35,0.36]},
    {"id":174,"category":"Granite","name":"Silver Gneiss","a":4736064,"b":14209211,"finish":[0.5,0.1,0.35,0.36]},
    {"id":175,"category":"Granite","name":"Black Basalt","a":1316378,"b":6644841,"finish":[0.5,0.1,0.35,0.36]},
    {"id":176,"category":"Cliff","name":"Canyon Beds","a":9255201,"b":16362337,"finish":[0.85,0.01,0.02,0.92]},
    {"id":177,"category":"Cliff","name":"Coastal Slate","a":3161942,"b":8756660,"finish":[0.85,0.01,0.02,0.92]},
    {"id":178,"category":"Cliff","name":"Limestone Shelf","a":8614747,"b":15392711,"finish":[0.85,0.01,0.02,0.92]},
    {"id":179,"category":"Cliff","name":"Obsidian Fracture","a":1709603,"b":7628680,"finish":[0.85,0.01,0.02,0.92]},
    {"id":180,"category":"Cliff","name":"Weathered Shale","a":4867131,"b":12166271,"finish":[0.85,0.01,0.02,0.92]},
    {"id":181,"category":"Terrain","name":"Dry Lake","a":6569769,"b":13145692,"finish":[0.91,0.0,0.01,0.78]},
    {"id":182,"category":"Terrain","name":"Wind Dunes","a":12156995,"b":16769184,"finish":[0.91,0.0,0.01,0.78]},
    {"id":183,"category":"Terrain","name":"Forest Loam","a":2365713,"b":8938300,"finish":[0.91,0.0,0.01,0.78]},
    {"id":184,"category":"Terrain","name":"Mars Dust","a":6760989,"b":14513217,"finish":[0.91,0.0,0.01,0.78]},
    {"id":185,"category":"Terrain","name":"Salt Flats","a":10330274,"b":16383231,"finish":[0.91,0.0,0.01,0.78]},
    {"id":186,"category":"Gravel","name":"River Cobbles","a":3749692,"b":11970194,"finish":[0.81,0.01,0.03,0.75]},
    {"id":187,"category":"Gravel","name":"Quartz Chips","a":7565680,"b":15657682,"finish":[0.81,0.01,0.03,0.75]},
    {"id":188,"category":"Gravel","name":"Black Cinder","a":2105126,"b":7301997,"finish":[0.81,0.01,0.03,0.75]},
    {"id":189,"category":"Gravel","name":"Beach Pebbles","a":8284237,"b":16373922,"finish":[0.81,0.01,0.03,0.75]},
    {"id":190,"category":"Gravel","name":"Railway Ballast","a":3355707,"b":10390915,"finish":[0.81,0.01,0.03,0.75]},
    {"id":191,"category":"Botanical","name":"Fern Floor","a":931357,"b":9025598,"finish":[0.8,0.0,0.07,0.64]},
    {"id":192,"category":"Botanical","name":"Emerald Moss","a":1522713,"b":10341958,"finish":[0.8,0.0,0.07,0.64]},
    {"id":193,"category":"Botanical","name":"Golden Straw","a":7229211,"b":16439928,"finish":[0.8,0.0,0.07,0.64]},
    {"id":194,"category":"Botanical","name":"Heather Field","a":2443051,"b":13928939,"finish":[0.8,0.0,0.07,0.64]},
    {"id":195,"category":"Botanical","name":"Spring Clover","a":938542,"b":10873687,"finish":[0.8,0.0,0.07,0.64]},
    {"id":196,"category":"Ice","name":"Frozen Fjord","a":1726075,"b":13104895,"finish":[0.23,0.07,0.88,0.4]},
    {"id":197,"category":"Ice","name":"Snow Crust","a":10074320,"b":16777215,"finish":[0.23,0.07,0.88,0.4]},
    {"id":198,"category":"Ice","name":"Glacier Flow","a":1275288,"b":14024703,"finish":[0.23,0.07,0.88,0.4]},
    {"id":199,"category":"Ice","name":"Lake Cracks","a":1657197,"b":12973818,"finish":[0.23,0.07,0.88,0.4]},
    {"id":200,"category":"Ice","name":"Winter Frost","a":4486307,"b":15728639,"finish":[0.23,0.07,0.88,0.4]},
    {"id":201,"category":"Volcanic","name":"Magma River","a":1840929,"b":16732691,"finish":[0.56,0.16,0.16,0.64]},
    {"id":202,"category":"Volcanic","name":"Ember Fields","a":2430747,"b":16752161,"finish":[0.56,0.16,0.16,0.64]},
    {"id":203,"category":"Volcanic","name":"Plasma Rift","a":1644331,"b":13452031,"finish":[0.56,0.16,0.16,0.64]},
    {"id":204,"category":"Volcanic","name":"Hydrothermal","a":1254700,"b":3796712,"finish":[0.56,0.16,0.16,0.64]},
    {"id":205,"category":"Volcanic","name":"Sulfur Veins","a":3747880,"b":16770131,"finish":[0.56,0.16,0.16,0.64]},
    {"id":206,"category":"Water","name":"Pool Caustics","a":617361,"b":9633777,"finish":[0.13,0.08,0.95,0.41]},
    {"id":207,"category":"Water","name":"Deep Swell","a":336963,"b":3509422,"finish":[0.13,0.08,0.95,0.41]},
    {"id":208,"category":"Water","name":"Rain Rings","a":1983318,"b":9621711,"finish":[0.13,0.08,0.95,0.41]},
    {"id":209,"category":"Water","name":"Tropical Shoal","a":163456,"b":12254946,"finish":[0.13,0.08,0.95,0.41]},
    {"id":210,"category":"Water","name":"Storm Foam","a":1914698,"b":13296622,"finish":[0.13,0.08,0.95,0.41]},
    {"id":211,"category":"Roadway","name":"Pit Stripe","a":3422268,"b":16769116,"finish":[0.76,0.03,0.14,0.45]},
    {"id":212,"category":"Roadway","name":"Taxi Chevrons","a":2566451,"b":16755731,"finish":[0.76,0.03,0.14,0.45]},
    {"id":213,"category":"Roadway","name":"Red Kerb","a":12858404,"b":16249311,"finish":[0.76,0.03,0.14,0.45]},
    {"id":214,"category":"Roadway","name":"Worn Crosswalk","a":3750718,"b":15130314,"finish":[0.76,0.03,0.14,0.45]},
    {"id":215,"category":"Roadway","name":"Runway Dashes","a":2698545,"b":16771003,"finish":[0.76,0.03,0.14,0.45]},
    {"id":216,"category":"Roofing","name":"Terracotta Roll","a":7548961,"b":14252873,"finish":[0.68,0.14,0.11,0.69]},
    {"id":217,"category":"Roofing","name":"Scallop Slate","a":2373704,"b":7638689,"finish":[0.68,0.14,0.11,0.69]},
    {"id":218,"category":"Roofing","name":"Cedar Shingle","a":4665383,"b":12224351,"finish":[0.68,0.14,0.11,0.69]},
    {"id":219,"category":"Roofing","name":"Standing Seam","a":2444880,"b":6658193,"finish":[0.68,0.14,0.11,0.69]},
    {"id":220,"category":"Roofing","name":"Copper Fishscale","a":2909025,"b":9160365,"finish":[0.68,0.14,0.11,0.69]},
    {"id":221,"category":"Tailoring","name":"Indigo Selvedge","a":1453398,"b":9152200,"finish":[0.74,0.0,0.08,0.4]},
    {"id":222,"category":"Tailoring","name":"Burgundy Glen","a":4722977,"b":13068932,"finish":[0.74,0.0,0.08,0.4]},
    {"id":223,"category":"Tailoring","name":"Linen Windowpane","a":9469285,"b":16050382,"finish":[0.74,0.0,0.08,0.4]},
    {"id":224,"category":"Tailoring","name":"Mustard Rib","a":10311182,"b":16763214,"finish":[0.74,0.0,0.08,0.4]},
    {"id":225,"category":"Tailoring","name":"Charcoal Suit","a":1581357,"b":7637916,"finish":[0.74,0.0,0.08,0.4]},
    {"id":226,"category":"Weave","name":"Natural Burlap","a":8409893,"b":14268022,"finish":[0.79,0.0,0.05,0.64]},
    {"id":227,"category":"Weave","name":"Olive Webbing","a":2963488,"b":8688979,"finish":[0.79,0.0,0.05,0.64]},
    {"id":228,"category":"Weave","name":"Sailcloth","a":8032672,"b":16249311,"finish":[0.79,0.0,0.05,0.64]},
    {"id":229,"category":"Weave","name":"Teal Boucle","a":1130822,"b":6665133,"finish":[0.79,0.0,0.05,0.64]},
    {"id":230,"category":"Weave","name":"Rope Braid","a":8082225,"b":15516290,"finish":[0.79,0.0,0.05,0.64]},
    {"id":231,"category":"Leather","name":"Chestnut Grain","a":5710606,"b":11626036,"finish":[0.52,0.0,0.26,0.56]},
    {"id":232,"category":"Leather","name":"Forest Croc","a":1321764,"b":5534550,"finish":[0.52,0.0,0.26,0.56]},
    {"id":233,"category":"Leather","name":"Wine Pebble","a":3608090,"b":9847380,"finish":[0.52,0.0,0.26,0.56]},
    {"id":234,"category":"Leather","name":"Blue Stingray","a":1057606,"b":6989023,"finish":[0.52,0.0,0.26,0.56]},
    {"id":235,"category":"Leather","name":"Sand Suede","a":10054475,"b":15716001,"finish":[0.52,0.0,0.26,0.56]},
    {"id":236,"category":"Tech panels","name":"Orbital Armor","a":2108481,"b":6342655,"finish":[0.36,0.64,0.46,0.55]},
    {"id":237,"category":"Tech panels","name":"Hazard Bay","a":3224117,"b":16757543,"finish":[0.36,0.64,0.46,0.55]},
    {"id":238,"category":"Tech panels","name":"Ceramic Hull","a":11318463,"b":2505561,"finish":[0.36,0.64,0.46,0.55]},
    {"id":239,"category":"Tech panels","name":"Reactor Plate","a":2892605,"b":15041279,"finish":[0.36,0.64,0.46,0.55]},
    {"id":240,"category":"Tech panels","name":"Stealth Hatch","a":1186594,"b":9348533,"finish":[0.36,0.64,0.46,0.55]},
    {"id":241,"category":"Circuits","name":"Emerald PCB","a":535845,"b":15055697,"finish":[0.32,0.68,0.55,0.3]},
    {"id":242,"category":"Circuits","name":"Sapphire Bus","a":661584,"b":4711167,"finish":[0.32,0.68,0.55,0.3]},
    {"id":243,"category":"Circuits","name":"Graphite Traces","a":1120028,"b":10135472,"finish":[0.32,0.68,0.55,0.3]},
    {"id":244,"category":"Circuits","name":"Ruby Relay","a":4264482,"b":16738644,"finish":[0.32,0.68,0.55,0.3]},
    {"id":245,"category":"Circuits","name":"Neon Matrix","a":1903926,"b":11693567,"finish":[0.32,0.68,0.55,0.3]},
    {"id":246,"category":"Architectural","name":"Deco Fan","a":1582633,"b":14202218,"finish":[0.28,0.37,0.62,0.53]},
    {"id":247,"category":"Architectural","name":"Porcelain Star","a":16773336,"b":1658490,"finish":[0.28,0.37,0.62,0.53]},
    {"id":248,"category":"Architectural","name":"Copper Hex","a":3351331,"b":14652000,"finish":[0.28,0.37,0.62,0.53]},
    {"id":249,"category":"Architectural","name":"Opal Waves","a":2315866,"b":9363146,"finish":[0.28,0.37,0.62,0.53]},
    {"id":250,"category":"Architectural","name":"Ivory Inlay","a":16049612,"b":7750443,"finish":[0.28,0.37,0.62,0.53]}];
  // Seamless material layers. All coordinates are periodic in both axes.

// Twenty collections, each with ten coordinated finishes and its own noise seed.
const ranges=[10,11,12,13,14,7,8,9,23,29,2,3,6,24,25,26,15,18,20,28];
const pigments=['e2c5a3','94aead','b35c42','394e68','b3b879','d8b98b','654d55','a8b9cc','c88a51','495451'];
const series=['Dune','Glacier','Ember','Twilight','Sage','Wheat','Plum','Mist','Amber','Basalt'];
for(const family of ranges)for(let n=0;n<10;n++){
 const ref=superCatalog[family*5+n%5],pig=parseInt(pigments[n],16);
 const tint=(v,t)=>[0,8,16].reduce((s,i)=>s+(Math.round((v>>i&255)*(1-t)+(pig>>i&255)*t)<<i),0);
 superCatalog.push({...ref,id:superCatalog.length+101,family,variant:n,name:series[n]+' '+ref.name+' · 8K',a:tint(ref.a,.54),b:tint(ref.b,.29)});
}
  function superPixels(id,size,heightMap){
    const entry=superCatalog[id-101],family=entry.family??Math.floor((id-101)/5),j=(id-101)%5;
    const {a,b}=entry,ar=a>>16,ag=a>>8&255,ab=a&255,dr=(b>>16)-ar,dg=(b>>8&255)-ag,db=(b&255)-ab;
    const out=new Uint8ClampedArray(size*size*4);
    const {floor,abs,sin,cos,sqrt,min,max,imul}=Math,T=2*Math.PI;
    const frac=x=>x-floor(x),edge=x=>abs(frac(x+.5)-.5),sat=x=>min(1,max(0,x));
    const hash=(x,y)=>{
      let s=imul(x,374761393)^imul(y,668265263)^imul(id,1274126177);
      s=imul(s^(s>>>13),1274126177);return ((s^(s>>>16))>>>0)/4294967296;
    };
    const lattice=new Float32Array(512*512);
    for(let i=0;i<lattice.length;i++)lattice[i]=hash(i&511,i>>9)-.5;
    function noise(u,v,n){
      const x=u*n,y=v*n,X=floor(x),Y=floor(y),mask=n-1;
      const i=X&mask,k=(X+1)&mask,h=(Y&mask)<<9,l=((Y+1)&mask)<<9;
      let p=x-X,q=y-Y;p=p*p*(3-2*p);q=q*q*(3-2*q);
      return (1-q)*(lattice[h+i]*(1-p)+lattice[h+k]*p)+q*(lattice[l+i]*(1-p)+lattice[l+k]*p);
    }
    // Nearest two jittered sites give stone centers and fracture lines.
    let gap=0,dist=0,seed=0;
    function cells(u,v,n,wobble){
      let first=10,second=10;
      const x=u*n,y=v*n,xx=floor(x),yy=floor(y);
      for(let a=xx-1;a<=xx+1;a++)for(let b=yy-1;b<=yy+1;b++){
        const i=(a+n)%n,k=(b+n)%n,h=hash(i,k);
        const dx=a+.5+(h-.5)*wobble-x,dy=b+.5+(hash(k+51,i)-.5)*wobble-y;
        const r=dx*dx+dy*dy;
        if(r<first){second=first;first=r;seed=h}else if(r<second)second=r;
      }
      dist=sqrt(first);gap=sqrt(second)-dist;
    }
    const f=4+j*2+(entry.variant>=5?4:0);
    for(let y=0,t=0;y<size;y++)for(let x=0;x<size;x++){
      const u=(x+.5)/size,v=(y+.5)/size,g=hash(x,y)-.5;
      const l=noise(u,v,4),m=noise(u,v,32),h=noise(u,v,256);
      const c=l+.55*noise(u,v,8)+.28*m+.12*noise(u,v,128)+.06*h;
      let q=.5,z=.5,k=1,light=0;
      switch(family){
        case 0:{
          const flake=noise(u,v,512)+.32*g,pearl=sin(T*((j+1)*u+v+c*.45));
          q=.15+.13*c+.18*flake+(j===2?.32*pearl+.21:j===1?.13*pearl:0);
          if(j===3)q+=.16*cos(T*(v*4+.4*c));
          if(j===4)q+=.08*sin(T*(u-v)*8+2*c);
          light=290*max(0,flake-.27)+7*g;z=.5+.04*flake;break;
        }
        case 1:case 25:{
          const cloth=family===25,n=cloth?[68,76,88,102,112][j]:[24,32,36,42,48][j];
          const X=u*n+(j===2?v*n:0),Y=v*n+(j===2?-u*n:0);
          const over=(floor(X)+floor(Y)*(j===1?-1:1)+n*4)%(j===3?6:4)<(j===3?3:2);
          const a=over?X:Y,b=over?Y:X;
          const arc=sin(Math.PI*frac(a)),fiber=sin(T*(a*10+.07*m));
          q=.1+.42*arc+.22*Number(over)+.07*fiber+.08*cos(T*b)+g*.12;
          z=.21+.44*arc+.12*cos(T*b)+.025*fiber;
          if(j===0)q+=.12*sin(T*(u+v)*n/2);
          if(j===1)q*=.62+.38*Number(frac(u*10)<.58);
          if(j===3&&cloth){q+=.45*m+.25*h;z+=.31*h}
          if(j===4){
            const tow=cloth?sin(T*(u*12+1.8*edge(v*12))):sin(T*(c*9+h*.08));
            q=.31*q+.37+.28*tow;z=.5+.18*tow+.09*arc;
          }break;
        }
        case 2:{
          const X=frac(u*f+.5*(floor(v*f)&1))-.5,Y=frac(v*f)-.5;
          const r=sqrt(X*X+Y*Y),rings=sin(T*r*43);
          if(j===0)q=.5+.24*sin(T*edge(u)*160+T*edge(v)*160)+.16*sin(T*sqrt(edge(u)**2+edge(v)**2)*428);
          if(j===1)q=.52+.21*rings+.25*X-.18*Y;
          if(j===2)q=.14+.77*min(edge((u+v)*24),edge((u-v)*24))*2;
          if(j===3)q=.42+.25*sin(T*v*160)+.22*cos(T*v*20)+.11*m;
          if(j===4)q=.49+.28*sin(T*X*31+5*cos(T*Y))+.16*cos(T*Y);
          q+=.14*g;z=.45+(q-.4)*(j===2?.9:.27);break;
        }
        case 3:{
          const stain=c+.41*m+.2*h+.09*g;
          q=sat(.46+stain*(j===2?1.1:2.8)+.14*sin(f*stain*4));
          if(j===1)q*=sat(.54+.9*noise(u*4,v,8));
          if(j===3)q=1-q;
          if(j===4)q+=.22*noise(u*8,v,16);
          k+=.24*h+.14*g;z=.37+.35*q+.12*h;break;
        }
        case 4:case 27:{
          const n=family===4?12:4;
          const X=u*n+.5*(floor(v*n)&1),Y=v*n,A=edge(X-.5),B=edge(Y-.5);
          const rim=min(.5-A,.5-B),d=max(A*.87+B*.5,B);
          if(family===4){
            if(j===0)z=sat((.38-abs(A-B)-.52*(A+B))*11);
            if(j===1)z=sat((sqrt(max(0,A-.22)**2+B*B)-.115)*28);
            if(j===2)z=sat((d-.32)*20);
            if(j===3)z=.5+.45*cos(T*Y);
            if(j===4)z=rim<.024?.14:rim<.08?.9:.53;
            q=.05+.83*z+.07*sin(T*u*384);
          }else{
            const panel=hash(floor(X)%n,floor(Y)%n),bolt=abs(sqrt((A-.398)**2+(B-.398)**2)-.029);
            const slot=A<.26&&B<.15&&frac(Y*(6+j))<.4;
            z=rim<.017?.08:bolt<.011?.18:slot?.24:.55+.14*panel;
            q=.06+.19*panel;
            if(j===0&&A<.32&&B>.32&&B<.344)q=1;
            if(j===1&&B>.25&&B<.36&&frac((X+Y)*5)<.55)q=.9;
            if(j===2&&A<.28&&B<.17)q=.87;
            if(j===3&&abs(d-.26)<.018)q=1;
            if(j===4&&abs(A-B)<.044)q=.64;
            if(slot||rim<.018||bolt<.01)k=.33;
          }
          k+=.16*h+.1*g;break;
        }
        case 5:{
          const X=u*(4+j),Y=v*(14+j*2),r=edge(X-.5);
          const tread=j===0?edge(Y+.28*cos(X*T*3)):j===1?.49:j===2?edge(Y+.25*(floor(X)&1)):j===3?edge(Y+1.5*edge(X)):edge(Y+.27*sin(X*T));
          z=.09+.79*sat(min(.44-r,tread-(j===2?.135:.057))*27);
          if(j!==1&&edge(Y*3+2*r)<.026)z*=.62;
          q=.06+.76*z+.16*h+.08*g;break;
        }
        case 6:{
          const a=(u+v)*6,b=(v-u)*6;
          const cell=sin(Math.PI*frac(a))*sin(Math.PI*frac(b));
          z=.15+.73*sqrt(cell);
          if(j===1)z=.15+.62*sat((sqrt(edge(u*36)**2+edge(v*36)**2)-.22)*16);
          if(j===2){z=.54-.4*sat((.035-edge(u*7))*35);q=edge(u*7)<.04&&frac(v*64)<.65?1:.05}
          if(j===3)z=.15+.7*sqrt(sin(Math.PI*frac(u*6))*sin(Math.PI*frac(v*6)));
          if(j===4)z=.16+.77*sqrt(sin(Math.PI*frac(u*13)));
          if(j!==2)q=z*.89;
          if(!j&&min(edge(a),edge(b))<.026&&frac(u*90)<.6)light=89;
          z+=.03*h;k+=.11*g+.14*h;break;
        }
        case 7:case 14:{
          const speck=noise(u,v,512),vein=sin(T*(5*v+.92*c));
          q=.46+.34*c+.24*m+.26*h+.32*g+.27*speck;
          if(family===14){
            q+=.48*speck+.32*g+(j===3?.22*vein:.12*c);
            if(h>.29)light=j===1?66:38;
            if(j===2&&m>.24)light=38;
            if(j===4&&speck<-.21)k=.56;
            z=.4+.21*q+.07*g;
          }else{
            z=.5+.12*m+.09*h+.08*g;
            if(j===0&&min(edge(u*2),edge(v*3))<.005){z=.1;k=.46}
            if(j===1){const rib=.5+.5*cos(T*u*18);z+=.29*rib;q+=.38*rib}
            if(j===2&&speck+h>.45){k=.28;z=.16}
            if(j>=3){cells(u,v,32,.93);if(dist<.16+seed*.17){q=seed;light=(seed-.45)*138;z+=.05}}
          }break;
        }
        case 8:case 9:case 23:{
          const tiles=family===9,roof=family===23;
          const cols=roof?10:tiles?[5,14,20,8,9][j]:[5,6,4,3,4][j];
          const rows=roof?10:tiles?[10,14,4,8,9][j]:[10,6,16,4,8][j];
          const Y=v*rows+(tiles?0:.027*h+.035*m),row=floor(Y);
          const X=u*cols+((!tiles&&j!==1||tiles&&!j)?.5*(row&1):0)+(tiles?0:.028*m);
          const col=floor(X),r=hash((col+cols)%cols,(row+rows)%rows);
          const a=edge(X-.5),b=edge(Y-.5);
          let seam=min((.5-a)*rows/cols,.5-b);
          if(family===8&&j===0&&(row&1))seam=min(seam,edge(X*2));
          if(roof&&(j===1||j===4))seam=min(seam,abs(frac(Y)-.88+(j===1?.9:1.55)*a*a));
          if(roof&&j===3)seam=.5-a;
          z=.12+.64*sat((seam-.012)*(tiles?28:13));
          q=1-sat((seam-.009)*(tiles?74:28));
          if(tiles){
            if(j===3)q=max(q,(row+col)&1);
            if(j===1&&r>.87)q=1;
            if(j===4)z+=.13*c+.06*m;
            z+=.105*(1-4*a*b);k=.88+.27*r+.07*c+.04*g;
          }else{
            if(roof){
              z+=.16*(frac(Y)-.5);
              if(j===0){z+=.2*cos(T*X);q+=.24*cos(T*X)}
              else q+=.42*r;
            }
            if(!roof&&j===4)q=max(q,sat(2.6*c));
            k=.75+.45*r+.19*m+.22*h+.16*g+.18*c;z+=.06*m+.06*h;
          }break;
        }
        case 10:case 11:{
          let X=u*6,Y=v*6;
          if(family===10){
            if(j===0){X=(u+v)*4;Y=(v-u)*4;const flip=(floor(X)+floor(Y))&1;if(flip)X=frac(X)*4;else Y=frac(Y)*4}
            if(j===1)Y+=edge(X)*2;
            if(j===2){Y=v*16;X=u*3+(floor(Y)&1)*.5}
            if(j===4){const t=X;X=Y;Y=t;if((floor(X)+floor(Y))&1)X*=4;else Y*=4}
          }
          const along=family===10&&(j===0||j===4)?(j===0?((floor((u+v)*4)+floor((v-u)*4))&1?X:Y):((floor(u*6)+floor(v*6))&1?X:Y)):Y;
          const radial=sqrt((frac(X)-.5)**2+(frac(Y)-.5)**2);
          const axis=family===11&&j===1?u*7:along;
          const streak=(family===11&&j===0||family===10&&j===3)?radial*2:axis;
          const rings=streak+.19*c+.013*m+.004*h;
          q=.53+.16*sin(T*rings*7)+.089*sin(T*rings*33)+.23*c+.12*g;
          if(family===11&&j===0)q+=.23*sin(T*(streak*6+c));
          if(family===11&&j===1)q+=.27*noise(u*8,v,16);
          if(family===11&&j===3)q+=.24*sin(T*c*2);
          z=.42+.25*q+.042*h;
          if((family===10||j===4)&&min(edge(X),edge(Y))<.013){k=.39;z=.2}
          break;
        }
        case 12:case 13:{
          let a=c+(u*(j%3+1)+v*(1+j%2))*.5;
          if(family===12){
            const vein=abs(sin(T*(2*a-1.68*c+1.3*l))),branch=abs(sin(T*(.57*c+u-3*v)));
            q=.05+.12*c+.06*m+.88*sat(1-vein*(3+j))+.32*sat(1-branch*11)+.11*sat(1-vein*1.6);
            if(j===3)q+=.24*sat(5*abs(m)-.8);
            k+=.13*c+.055*h+.04*g;
          }else{
            if(j===0||j===3){cells(u+.067*c,v+.075*c,4+j,.86);a=dist+.14*c}
            if(j===1)a=2*v+.48*c;
            if(j===2)a=c*1.6;
            if(j===4)a=2*u+.16*c+.12*noise(u*4,v,8);
            q=.46+.24*sin(T*a*5)+.13*sin(T*a*19)+.14*cos(T*a*2)+.1*c;
            if(edge(a*9)<.04)light=51;
          }
          z=.47+.067*q+.017*h;break;
        }
        case 15:case 16:case 19:case 20:case 21:{
          const rock=family===15,ice=family===19,lava=family===20,sea=family===21;
          const wave=sin(T*(u*(j+1)+v*(4+2*j)+.58*c));
          q=.52+.54*c+.21*m+.16*h+.17*g;z=.43+.38*c+.14*m+.075*h;
          if(rock){
            const shelf=frac(v*(6+4*j)+.68*c);
            q+=.32*(shelf-.5);z+=.26*(shelf-.5);
            if(j===0||j===4)q+=.12*wave;
            if(j===2&&shelf<.05)k=.47;
            if(j===1)z+=.12*wave;
          }
          if(family===16){
            if(j===1||j===3){q+=.22*wave;z+=.16*wave}
            if(j===2)q+=.32*h+.35*g;
          }
          if(ice||sea){
            q=.45+.48*c+.087*wave+.052*g;z=.5+.12*c+.06*wave+.018*h;
            if(j===1)q+=.17*h;
            if(j===2)q+=.12*sin(T*(u*4+v+1.5*c));
            if(j===4)q+=.29*m;
          }
          if(lava||ice&&[0,3,4].includes(j)||sea&&j!==1||rock&&j===3||family===16&&(j===0||j===4)){
            const n=lava?5+j*2:sea?7+j:10+j;
            const warp=c*(sea?.107:ice?.026:.043);
            cells(u+warp,v-warp*.66,n,.87);
            if(lava){
              q=sat(1-gap*(j===1?3.7:8+j)+.19*m);
              light=q*q*62+g*9;z=.24+.38*(1-q)+.18*c+.1*h;
            }else if(sea){
              const line=j===2?edge(3*dist-.45*seed):gap;
              const foam=sat(1-line*(j===4?4:9));
              q+=.61*foam;z+=.11*foam;
            }else{
              const crevice=sat(1-gap*(ice?17:10));
              if(ice)q+=.56*crevice;
              else{q+=.19*seed;k*=1-.74*crevice;z-=.28*crevice}
            }
          }break;
        }
        case 17:case 26:{
          const hide=family===26;
          const n=hide?[78,13,43,60,106][j]:[16,41,36,22,28][j];
          cells(u+.004*c,v*(hide&&j===1?2:1)+.004*m,n,j===3?.47:.88);
          const rise=sat(gap*(hide?7:4));
          z=.18+.61*sqrt(rise)+.038*h;
          q=.18+.56*seed+.14*rise+.07*g;
          k=.58+.46*sqrt(rise)+.13*h+.08*g;
          if(!hide&&j===1&&seed>.7)light=44;
          if(!hide&&j===4){k+=.32*m;z+=.1*h}
          if(hide&&j===3)q+=.25*sat(1-dist*4);
          if(hide&&j===4){q=.56+.3*c+.24*h+.21*g;z=.5+.13*h}
          break;
        }
        case 18:{
          const X=u*36+.27*c,Y=v*36+.32*m;
          const blade=cos(T*(X*3+(j+1)*Y*.5+sin(T*Y)*.42));
          q=.42+.36*c+.26*m+.35*h+.21*g+.15*blade;
          z=.36+.32*q+.073*blade+.105*h;
          if(j===0)q+=.18*sin(T*Y+abs(sin(T*X))*5);
          if(j===1){q+=.21*h;z+=.15*m}
          if(j===2)q+=.2*sin(T*(u*306+v*36+c*3));
          if(j===3)q=sat((h+.41*m+.12*g-.14)*4);
          if(j===4){const petal=sin(T*X)*sin(T*Y);q+=.31*petal;z+=.13*petal}
          break;
        }
        case 22:{
          const a=edge(u*2),b=frac(v*4);
          q=Number([a<.12,edge(v*4+2*edge(u))<.17,b<.5,edge(u*9)<.29&&edge(v)<.35,a<.063&&b<.62][j]);
          q*=sat(1.18+.86*m+1.12*h+.75*g+.42*c);
          k+=.2*c+.28*h+.27*g;z=.43+.12*q+.13*h+.12*g;
          if(j===2&&edge(v*8)<.012){k=.44;z=.21}
          break;
        }
        case 24:{
          const a=sin(T*u*152),b=cos(T*v*176),twill=sin(T*(u*72+v*64));
          q=.42+.12*(a+b)+.11*twill+.095*g+.08*m;
          if(j===0)q+=.19*sin(T*(u-v)*32);
          if(j===1)q+=.23*((edge(u*4)<.19)+(edge(v*4)<.19));
          if(j===2&&min(edge(u*8),edge(v*8))<.05)q-=.38;
          if(j===3)q+=.28*cos(T*u*30);
          if(j===4)q+=.2*cos(T*(u*12+3*edge(v*6)));
          z=.36+.31*q+.04*(a+b);break;
        }
        case 28:case 29:{
          const X=u*f,Y=v*f,A=edge(X),B=edge(Y),r=sqrt(A*A+B*B);
          if(family===28){
            const run=edge(X+j*Y),pin=edge(Y*2);
            q=run<.034||pin<.045&&A<.31?1:.055;
            if(j===1)q=max(q,+ (edge(X*3+Y)<.04));
            if(j===2)q=max(q,+ (abs(A-B)<.038&&A>.21));
            if(j===3&&A<.22&&B<.19)q=.73;
            if(j===4&&min(A,B)<.03)q=1;
            if(r<.13)q=r<.055?.14:1;
          }else{
            const D=max(A*.866+B*.5,B);
            const line=[edge(4*r),min(abs(A+B-.45),abs(max(A,B)-.32)),abs(D-.36),edge(Y+.34*cos(T*X)),min(abs(A-B),abs(A+B-.5))][j];
            q=sat((.041-line)*85);
            if(j===0&&abs(A-B)<.023)q=1;
            if(j===2&&D<.21)q=.26;
          }
          z=.37+.34*q+.026*m;k+=.14*c+.06*g;break;
        }
      }
      q=sat(q);
      out[t++]=(ar+dr*q)*k+light;
      out[t++]=(ag+dg*q)*k+light;
      out[t++]=(ab+db*q)*k+light;
      out[t++]=heightMap?255*(z+.017*g):255;
    }
    return out;
  }

  function texturePixels(id,size=4096,heightMap=false){if(id>=533&&id<=537)return window.canopyPixels(id,size,heightMap);
    if(id>450&&size<=512&&global.Forge.Ultra?.byId.has(id))return global.Forge.Ultra.pixels(id,size,heightMap);
    if(!Number.isInteger(id)||id<1||id>450||!Number.isInteger(size)||size<1||size>8192)throw RangeError('Invalid texture');
    if(id>100)return superPixels(id,size,heightMap);
    const data=new Uint8ClampedArray(size*size*4),tau=Math.PI*2;
    const group=Math.floor((id-1)/5),j=(id-1)%5;
    const colors=[
      'cc1411 0572b6 5d22ab 008780 f2af18','343843 575963 252632 76532c 0b5069',
      'c4c8ce a87554 d0a455 767b83 485463','212326 292929 17191c 323137 1b1a1e',
      '484950 343842 756e66 4f524f 363435','b6b4ae 949698 817f7e b0a090 696867',
      'b15a3c 976151 b39c81 6d777b 803b31','804425 b88a52 563320 d2af7e 956342',
      'e9e7e3 34343a 659784 c6a27d 778395','483028 87251d 1f222a 975d34 314866',
      '454e63 8d8980 2d495d 854c41 635434','536b2e 9b8146 526433 276354 65793c',
      'a9875e d6b886 894831 695244 c99160','1b2636 133f51 342a54 371f25 303133',
      '284438 565968 865738 5c6e85 464248',
      '321e1c 452921 583128 693f32 80503a','945442 9f674d b17651 c08964 cc957a',
      'd7a37b e3ad95 ecbf9e f2cbb9 f9ddcb',
      '35668b b4513c 427063 e8d8af 7e94ac','623254 4d5965 962941 224659 78513e'
    ];
    const c=parseInt(colors[group].split(' ')[j],16),r=c>>16,g=c>>8&255,b=c&255;
    const frac=x=>x-Math.floor(x),abs=Math.abs,sin=Math.sin,cos=Math.cos;
    function hash(x,y){
      let z=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(id,1274126177);
      z=Math.imul(z^(z>>>13),1274126177);
      return ((z^(z>>>16))>>>0)/4294967296;
    }
    function noise(u,v,n){
      const x=u*n,y=v*n,i=Math.floor(x),k=Math.floor(y),m=n-1;
      let a=x-i,d=y-k;a*=a*(3-2*a);d*=d*(3-2*d);
      return (1-d)*((1-a)*hash(i&m,k&m)+a*hash((i+1)&m,k&m))
         +d*((1-a)*hash(i&m,(k+1)&m)+a*hash((i+1)&m,(k+1)&m))-.5;
    }
    // Bot1036, Human Skin.jpg (CC0), https://commons.wikimedia.org/wiki/File:Human_Skin.jpg
    // Lighting-normalized, edge-blended luminance tile. Embed for offline and worker use.
    let skin;
    if(group>=15&&group<=17){
      skin=texturePixels.dermis??=Uint8Array.from(atob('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fp1+hY2Rio57lYyEgXiMmZWjlouLa29lWW1rbG1xZZx+eYB9h5KZp8esrqSno4x/hpGcu6aPio2OjZ2apIR7g4qGm7TJpZmdnYR9g4GMf3Z0gYuNeGpaV0pcUlROYWJxaFlaYFthfnt3h6iio5+gs7LV6LCvyMW3no+ChpCSipKCjZ2eur2IZl9cUEJaTkZMSVNbSVRdaH+Zb4xXMjJhMBAsQ118gG1jX2VtYoaWiJenl42fmaauprOYuJSIg4p8lpOTsaGWk5KcpJqjptapo8bRqbjHwZ2ef2hlU1BJRkVKVk88REFCQDlBQURXWXd4g2VSXkhHPD88O0RWeXV5bm56ZG12alxYTFhweG1WOyk8PEdXT0hIWGBhQTM/Ozc7SFFJQ1BiW3pmTEpWY2VtbXyEnKuOgJq1qMKtb1tkWHiOmJnFuFZWaHluanSPgYmisqugvbasucnNrK+2p6Shm6HH18mmo41ub4qKh5eMhnt9gYKOc4R1hJ6fj4ONe26aiG1pZGReeXlqYF5mbHKKoZOWqaqXhW55d3yKgXOFeYyFhI2RwNzMvrabjZielZJ7hJ6mn6Gpo5ece3tkY2pjg6CpsaSqmV92e3CHlJm/w6ySvcGMgXR9alxojp6CmJl7gWdncXx8iHp4hHVybGRhbGxydnl1bnqCgHl+Z1dWaHt7koaRf4iKjJqUiYJ9foaelJuAa3pta3BlbmloanFtlpiEhoqGiZCaoLCZqJqYjY+Om6GvnJqZnI+Oj5WLgoOHlZOtvcCnoohue3h5gIt6eIOBhYR7a2lgU0lQTUZgVUtaY2FeZWyBlJiIjqadnZOblKShoKWnoqm0l4SEmJCMe3uNkH+Qnn5dWVJeU2RnWGRlcXJ+kZaYlK/VfWZycpCXX1VRc5qcl3thaIFoaGqBd2xxfnp/h5WNgoSFgX6OiYqGjJiekXyNh5ucjpiawqWq1L2Uv7vLxbi0kWlfSUpHPztENiM2UEVDKSoyLSo+YFZPYUtQSUNANDE9RF50eG1mcnBpe25qY01Ya29wa1U/JTEqQ0hETExIPT4vKTUxODxFNzo+RllSeXNrbYGMkaS6sKrR7MDU1c7Vyq5+eIB5iZCbmKmKemFVbWZmcIienoeejKexubbDt7qrlJuun5uZnbTXtoqAbXNphn6em3Z3iI6YlZl7f3G52NTL0t2vkMG1b11kaGFmVGxsbmBecnGMhXd1iZiJfnOIjI+MiomAkKOzsJalwLGknZC3t5eUjn2Mk5qUmJSXkH5xZmBZZ2+NlHp/kJh7ZIOLg4eMlaKnp5i5ypB5aWFXa5GZgo+Cdn1/bHZylYx4em11X2VeXGpwe2p8jHFoamt8dHxwY2t2boKClJh/hYyNmIGIhYV8fYCJeXl0bmFga2VhbmJvj5KGgG6Ij4uYi4eJmKS6qqWUmpqgrqmnpKGUg4p/hoCHi5WYmqKur7GbiXeFiX58h4eOlYmThnh2hHNeV19TXFlRXWJubXaDg39+eomKgZiJhZqVmIyNmpygsquag4OEfWxreXxvbHNsX2pydW1wcHuGlai4w8HA1MTb///QuM/kyq6CZGuLlsKwiHF5jXp/c316d2twY3SWhpWdfYd/eoF9gpCQl4SCe4yYn6KjoaevobTWw/O4n4+QmYZ8aldYQi1mXzMwNzYuJzMxOTVBPTNUXEdlZkgqKTUpQExWYWloaXNwcXCAdWtfUWNgYGBfPzw1HhMuPjZBREFGPzwxIxwUKydAU1NbY4CQlIqZoLC/yvPt7uLkx97DrqOknYCXo6WporzAm5x9amtkbFl0dIealoR8lqGsmaWmuLKkj5SHipCVo6yphHh4aGxgdIqCanyQi6evzdTQ3f//tZyQv62evLqIdnt5dW5tdGliX2xwiKOYenZ8dHqBd3mBd4Oam5a52uPYsZiQkYCCco+gj5CNhZGCjX6Ni4OEh3VUXmFkZJGWfoKRjnx0f4aFf4SIjZmim7K1i2RVVWZ1hoVre2hsb3JpanKXjIJoc3VqYGFpcHl9h5+YeGdpeWRue3B2ZmF3fXqKlYh5foJ7ipyQiHJxgIaAeHtoZm5ybGp3bn1/iXdpe5WTdoSVmIiRm7Goo5qOkJqdoqWYko6QiI6MjImHmJmtl5KZkYODeYOQh4OOk5iQd3l2bX+GindnZ2FjXm1vZnB2mKaMiY6cp5aGn6SKkaCRiZahmKejpaKFgntrd3yDemh7eHFsgMKhjpWNtMW/vJ+st8G3qZ7XzZG42NOahXB4e36XxKyrg3WGiYN8f3xpaGxfcXKFfoSDhYJ8dn6Jjox+hnp3g4iLiZGVkZSNt9HS27yVfGlid6CHcXx2UnmXSD86IDEsHCwtKy41IyQxMkM8LiYtLTllVVldaGtedGp0f3hYXVlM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p6qXk3t/maaBin+Mgn2JmpuKhYuPk5OLgYqOfX1rZmFsgol2e4aEhIN1fYBpY2hnbG52dnpwY11aVUU4QG59fmdyY2VjaGdkgnp4gZSLh6qysLOhioJzgnJjT09cZGl4bnlvbmRkYXBZZGpxg4eFfXJwc36Ghn2Fk4mPj4F8fnufpKPErHhvbmVvam9pcnyJiId6Z2V0c319h46WhouWmJ2bkZqPhIqPhJOQiJaNj4+fn42Im5OSk6CwooyRtKalqpqisKiemqKik6aqoIR+fHxucoSBoK+yyppzhHV1h4WRjJyblp6IhISHiqiXrqmelZ+dkH9teImHlaSEfWVnc25obnl6gX+ClZ2vt5mBe314doKHiKmDfnhycnlrY2VjXV9oaGZjdXlucop0YmtjaHRrcHyQhH99g4mJjXp8e3eBd3Job2pWXHNoSjs1LSABABQeFjJGcYRpjJykuLOgmqif0NXFwqd/maCxmHmKoZ6fmomXkZSYjYNoXVVmWWdOQDgzLTtIW31tZWZ2h32No5WdnrKlsr6uoq14fIqYj5GUipKOhnZ+gIyNlH9sYW1uZ3J9eX57f354emthcXqGkpufp5WjnHaJobKnn6KrsaKigHB9foR6eXJ8k5WQkY+Ag3t0hZKjqaqXpJqmjqSdmpd/iYZ6fHh2YWVqaJCgtrClnZKHfHR2gXd7coaGkoqLgX+ChXl8kZiDg4l7YWZsbnR9fHl4eXiAhnZ3gndlWlRfbGlhYWFbTD41Ky1ScGlpY2ZUWmKBm5eaqqRxeHiCsLion4yNlZKflmhXUmlqbn5qWGtza2NVd3JtdIadqZ6olJSMi4mSjpSOiICUipZ8hIyZtq6Ke4NrgoB7eHR9hoGCj4ZzY2V9f3uHj46GlZKTi5OMj5WGfIaIk31+hYOGjZONg4iPjJKPn8a9jomgko6WfoeboY57lKqnqMG6qoZoZHdvfIGKl6KdcXx8e4CKi418fI6NkpGcgX16kpaJd4F3d3+HlYKCkJGTjIOFiHdsdXFpc3mIg5Kusqa4oYx5lZZ/joh5g35ya2F0fmlgbmZgbG9qd32JfHuAkIl4aWhvcGxscn6JcXp+hnt+hJSHe4NgZWJfX2BZYVVFYU0tKR8lQE1ZV2qLdXVmXXWBbnmJmKjR+//oxpBxko9/jYqSnp6HeHyMdHqSmYaBjo+gi2FkW15TZXaIaWptaXF2hI2YjqWzsaCgpZmdhX6IgKSWkqeajomMi4KBjIyEfYhua2BhdWtycn5ue4qOgG1oX4KYoLzBtNq2j4yaua+dl6OkppZ/f3l8inx+noCNgZF+hYd1bXaGmaahn4uon4SZhYmMcHOAi4GOiIFWU2RsjnR2ko56dnt5dXVoZWhlcHeBfn6ThnmJf395j3+KdVFgdn12b3R2dnJ1bnV6e3eDh2NWVVRYXVhOYUU2LyEoVWducmpgZmRuiaDTy8jzxX5lhYyZnJ2pnKXFtci0cGJabWd0e3dqZ214d3N5i4KMlLvPyq6ojIWXg5OYhnuBfYZ+lIB6foOCe3iBd3iCeYB1fISKlo6UmIN9bYmEh4aEiI+MiY6FioWEiICCio2KfIJ/g4uDj6CTlZeWp5udvb6fhJF7h5SDhI6TjImgxLGXqJuPi3NyaHdxhYqRpYhyd2duf4iOcmluf4SLi5uijHmRno2HjoiHg4KTk3+FhoyMipOah3Z5dnB3goiIj7KmpKyil4ig0bGXkIR/b3lrYWdyamZsXmFraXqHh4JveIKEdXliV1dhY2RfdXV+dnVwcX9zeGVsaV1oZ05cZllkaH19U0lMWmiCloplgYxhhoV8hYVkY2xsjLKmopidmHFpbmh5hoeSn3l1YmmFfIujuaOctaSFeHd3jomMm8m7mKKlpJCupZ2jnJ6RpaGOk5J+j4Jul4aPhnhzgIWHeYV3fYR/dGxnYFlcTGaJl4OYoK6bmH6In6q1xcHD4LCagIWRiISHiZCUkoWHk4uPeo6oinZvcmx7fnhxeIiboaSPh3+AjYyFgn9xXW9+enZ6mndpcXqAgnBoaG9eWGZrcWNgZ2VpXG53a4WBdXR2d3ZkYWZgUHJ7b15lc2Bvg3VjXnBzYnZxZmVZYl5dV1pfOxwUGUpYY29vcmlzjJCi0v/VtNK3gHyKlpyapK2kpsXK3qGCdHaBa215cXx3fnyVmpSVnaiutKStopmHe5WAjId3dXp3h4eCeoB5bHVufICAfHR2dHKCi5KYoIl6mKCMg4F7j5yOkoWKhn2EjISGgoCVh4mJg3mCkIWNk5CXmp2nop+uuL58gY2Po5GEgYqMobG6rZOLi3l5mYVqbHl6fISMb3J7eHR/gY12Ym96fYSUscSlhIyjkZqPf36FkZOniIJ+d4CCg4mVeWpnaXF3fY6JrKeZlqfDt7r8+8m6l5KAcG9lUltcXGBcZmJhcXOAeWp9c3ZtXk9hWVNhYGJuenlwfHh6kIF4cG1kbHaBcYCTjJeiopuGd3aIianCnmiJgm2Aa1pdUElLaXx7kJuCc2x5b3GGeHZ/iX5/bU9nV3dzenR5gn+lm4yWk5yYipefr9rOxMjLq9zx6sWYsqKRioyRhYaAfYqDgoVmZnN3cmp0hnp/b3iAcGlwcnhtjK6+3ai41K6Qe4SmrZ+akZaVhY94d3F2b21gVnBzlKyroZyDiYSKeXJpYmBmbHWEhoSIiYR/hYSFcH1+dl1jWGZldo6nfl96jYJ3WlBSXVpTY2lrXmZhbW9jbXBvX2t1bXNocFtNXGFuc3BjY2txcot9a25ybm5kcoJwaWhraGdialMnEhQrTVVnd2V3aoSbqavN1qqgq5qLlJWxvcOxp5+dp626moN1fX1qcJKYm56kq6Cbq6OhpZKJiI+Kj3l9lH5zc3x1bXSTm3dzd2p6cXBxeIWAinhxcISDn5iQmImRlYd4gYGnlJOGiX2DeYWIfISFiImCe4h9hHl1fXd7gICDgYmHd4+WhXx+hpGZoX2Ig4+ioJ+Qi4+MnJajsKyIa2aFcWlrhXWEjXh+j31pZnl4ibPI68uRcoWFlodyeX+BnqSChoGBfIN6hIt3aV5qd3mGjIGYnaGdmputuZ2nsp6MkqOPe3dfUV1rWmNmYmdibmpkdGlwZmxfUWFcW2FfXmNsc3N7dnaJh4iJeYGXmZWcrMS6w8O5vquVtMDCxryfgYCOfnpcY15GU2p5hIeAjIB5f4iEl56ZgHR1f3luX1tiWmh+gWh5hIyuuK6gqoyEgoahrsLCz9DAwuH////j3N+5q6qOg3mAhYmDd3NrZWiOg3N0iICChYl9c3l4eoB+nr7FnaPFv5qMh5OVmZmBhoyRjHx2cF5janZkaG+CkayigYuMiouTg2lVWGhzdIyCfoOFg36Ng2xqgHZ1aVhnZWRjemlJUF5wXVleYlthcHh1cHFjbGVmanJva4Z1dmtra1lVXGZqbnRuem9qbWqBlIeUmpB/eIGOlZOAeH58ZlZVOxkeKT1bZXiMYW5tl6yhr7SvmJSVm6inocHTxa6jlJCVkamTaoF7k4SPr6u8ubKpl6u1mpyUgXyJeoOKi4JyfXiChXJufYWTfHF5bH5xam53hYJ1enp9gImSsqKci3l6bG5zeYN5fn5/goqHhISBg4SHeH9ybWt9f4B6d3ByfHt9gYZsiZJve35/cX+LhHyAlIeRnISFjZanoK2zuaV3ZnZ3dXqKeHRqcHJ3cGtvhX16hoy5o3p0en6Mi3qFf4WKfHiai5KDgn+Fd3t3bYJ8h415mYyfmI2QjIeYlI6XiYKBfmx/gWJPZWBqgHyAaWJvXVlrZF9fVl1jeHRubmpjXlphYmx1hJuInJullqnEyPTu6NrUxcOvqJXC4tbVt52Me31qb3VkY2tscn2CkpadjpeirrOmqpqSi4FhVHB3Wldga3KQkayzy/Hh1bOxpKOZl6Krxr/Pwcqzp7q4wLKusK6kqJmPjqR5fYqCb3Zue5+dk3CGjo2QbId5fXJib2eAnXeOkpSVmHuFmZCAh4uAfHpvcHFqaWBVZ3FsZHqGgFNng4iYtq6Rg2pnaICIi4CDhIOGj4uFcXZ6dmpoYXdqdnRmVkxfYV9lbnN1dXqUi5KKjHlyfnt8fpZ/npeHgXRcaGt0fYCKh36FempthZGer7Sptq2Tn7CVlYp+gHFRRDEgIilDX212g4plbXKesZSVlKailaOurKukw8arppKNnY9/uKF1iJK6pqPGxNnRspqNkKeYlZ6PfIl0d5CPfIB1eo15dHR0aoWFgoF1g4Z7bnWHhXl7hIJ0mqOzoIyBeHtsc29uZ2pzgHl+kJCHf4B7gYRud3p6e392e25udnOHeYF9eX+VmZCEgoWDiIaNjZOPmZORhZCMmZGSkamlj3Zvcm1wbHRycHl5fXOAh251fYKLjn9peXJ7goWHhIaId3t5gqGLfoN+gYeEl5ORk2qKh4SKiYuOlp+OhHl+jop0fn52fYSBf3Rzf6ynwtLGa2lzWl9eVlhZVlpRV05WU05tV2JxcJCjqr++4v///KfEtKa5oqGvs6WVsdzhv6aWiIKRjXt4c21kX2p0hIuOmaSQj5qZorG2nrGWnnNUVWdrVWd1fpSxutzr9unYsLLOz6ycoZ+1rLGixKydnJaWj4h/g3pucX2OpYV7d4p7dWeMh457a3R9kKSQj5GGaVhscnSFfJWMg49+bXuEc212iYGBhnF1hYSEenF0eXhTaGltZm99iZXFnYqHZWFbYXBtf2hoc3F2dHRtZ25+en1zgISBmYJudHt9gn+VppuZq7m0pp6dind9W3+HqaKxv4CNfWyCgJWlnJqNoJuAfIR4prulo7O+qKCwtJeReHNvWUAqFCg5SVhhenx6dmKBgoqjioSYr62cmJazwZ23q5WVjZSNl5Cvp4qTvL7vuMG0w6yTiomZlY+dnJaFloJlboZueYWHh392b3d7hoKAhISNfXZ2d317e42TiYmVl5ibioFydHl9fXtvbIKAfoeJiY+GhnmCfYN6cnR2hYV8e357eH51hoJ9ko+Ni5GNiY2Mhp6Ni5GZlY6Xl4qEcnlygH1waW5pY3FicYJ1fIiNjZebinCAeHOLbXVxenF5g3yBhpCBdnJ5doVvfGh4hYqgpq+JaHuboJyvraSvr5GpkX17bXt7e4mSiYWbiGFtin+WoHhrYF5pXWldUVVgS0RORktXZmRsgY+Xwej////03//qusylkp6SnZOLiZC0w9S0joZ+anN7e3ZteGBganR2fZeOf32Ki42Nm7epmJLI3aBmcm9baXV/m6q5utHbwa+bmaS0p6qhnrGotbK3qaaMcnVtfIF3d3SMla6kuI+Aj4SEg3qCeWdxbnOKiYeYqaSghHN9e4R8jYaVmIh/bG97fHOAfW9pZmaKioN8cWxxdWBlcH6NbXBvjYaEinZmZGdUYXJrcmJ5cX5xbW93goOHk52ZiZmjnYyOj4SOiavAwKunqaiLfoeDfmZyf216f4eCbpCRkpulqqmptJyLjoKIpbT/44aWorSdlpeLgXVuaV9JQSYpPUVYZWJ1Zmh6h495dYaIkJKOl4mRn6Okpaiglo6SipW3rrWrlrm6xP+9p5+NgouZnJeKnZyKg46ulY5/dm5/fHuGjHSAfHmFeXN8io94eIV+g3h/iIiKeoScoZWGhnV1iHx5g3ZxeX58hIJ9e3+MhIJ5eHNxdnaJjoeSkIJybXqVj4SNipCTlYh+g5KGlZCEi46RipCDgoOEgHZ4fHdzcmpyb2mFdnR0bmt2iod1gYF2dW1iY3Zxanh3e32GlIN6dHJri4KAioWUjpKXqoiBkbW7mpeNna2rp5eRbm2Fc4eBhpmftsa3fFlnbWZ+XFxbWF5ec1tQUVZTU01lcG17hH+YmKCwyu7//+jf/7avrJ6YjZ6KhHyUlaChraORiW5dXFlweXR7c3VveG2Hmot5bWprhIyMk4iNnr64lXZ2foVvfoCZo5uWtsSpoo+bqKqok5iXpZSbm46hlHxiWW5wb4uUoKeyvKaqe3h7hYWPkHxfWV1jfIeVpLzNwKWtmpygp3x2fZ6YgHhlWnB4cHCAbFdSZYaRk317XVxiXmpsW2ltdnF5dmtrZHZkXFZkXmRycX6JiX2BhoSnqZyv1LiOoJSKraOQhHqCq7erlo2YlJV6bX18bXF/iIaGgoeImZ3AvrWenpekkZKcmpafvvLXkYqMnoqOf3ptVVNaWUVCQlRST1phUV5oe4aUhXd9hqawsZWNf5GclaCkmJ6LjZ2Ym72nmpmowq3IvZaUjIF6lKahl3+FfXaJlqGdkIN5b3mCgoKCeX12d4CPen9/fHmFloV5cnh9fY2Cg4eVlI+EgouFhoJ4eHt3d4J2enx2dXmCbXl8f353e4+Emo6IfYR7g4yIfYB4hoF1dXh8hoWIfHKHi4aQh3J5fX1/gIFwam93d3R6f2xvbWx4bXCFdl59cWBcamdkZF9oeGN5eIuAf418j5e61bGajICJe46RepqbpayZdnB6i52VmpdvdZGAh4CGin6Rl7N4XlhnY1pWT1tlYGRuX1dgX2VqdISPnsHAqZiQq7y1prC0vtbGqL+xmaKIn4l0cpehp4+Og36Ph2pdWWuLgnl+fIKCcHRra4V0X2tpcX1zZ3aPm4WKkIyys3NyfpGSi5ifn6GUiIyImJianKGck52qoa6OfHRrdXl6kaKoi4eGh4hygH+BhpmZhGhldXCFipiNiJiTjXaDhIN1Y2Npd3RzXl9jXmVpXl1eaFh3kpeXk3RVX1hXYmpsZX54cnB9fmRpa21WX3djcIiGmLK4v8e9mZ2ssaSxnpStmJSqkH6AfnJ2gIeMiI6TlntkfYKPioKYlYR3nrnMx+PXoJWPjpONlaCkqImZsJJ7cGyChXhVZF9VWVBNV2dyeoJ8VlhaWW51eXyTioqLnaylmqGFkYmGkoybjomhqqmksZSZjaO+wKOTjId/d4GXkHqEfYR7douHlJmKg29ug3t0dnt4Z2t1gomBipB+hI6ZmH5vd3FofoR9gIiVk4aHiYKSjI14eHVwf3JxeXNzbXBufoaIkXF6iXB0b2x4kXxydXl0fHOJbHJ7goF4gYh6g5yEdoSDc3t9goV+hoiMl5mloaiKiHp/gYF7d2ZzcXlxcWBlXmtmc29qX4GBind5dn+EiqelpJqBgHddiIV6lY2Uf4d7a3J7iZahnYN/fIV/hIF9fYmRkJh9TElcWkNKYFJsXmx5bnyDhoGgp7S3y8ijjY6Wl6uYlpeatqJ7lZqBhpGJc3CAh5iTgoJxhZGcdldfWXaDg4iIhoSEf4KEhndkXmVmWFVccnqOj6zC2f7+woqGj5qShZOSgI2GhYKKi5mRnZmUkZeij5B9gHKClp+u1reWbWpiZ2xveIOgm4+hkmZfbnF6e3aCgX6IcoBwdWNMWGdta3VbW19qVnVtZGliZomYi6KNZnlkVlhkanB1eYCIi4J9g35tbG1+i3eLqaHJ7uTlw7aQjn6Unox4eoh/hYl9fX2FdYaGeH53gnyCe3+Ag5aLhZKSioHDxMKzw6eFeoNzc5KIopF3eYN4Z2lsaWxmXU1DNkdASV15m5SKhoFqZF1lZ3J0ho6ipKapp6qipJ+bmoqEkpKPgqi0nJmZgH2av8S5iIeOgXF/gHd8dGp1e3V6b4iRfYOBcYOFe3Z5hW1qcnp/hYWXj3t9jZiWh3ltaGh+gIqQgoWNf4GCeoWBl4p5gHh0Z3N0fXd2enyQhIKIdG5yam97eoiLfHZ3dHV6eX9ycH6IhHt4g4uMi4CKmZCPj5ebnqG3wcHLyrrKuMDsua25hIJ/eGyBhHN3ZF1oaGJufmRbaIaGjnd0hYmMpIF/fXRyanGEhYWVioh7dnF1fn1yi5SEiHlueXKJdGt2cXRyhHFcVVZTR1JUUHaHhqayqLOVk5qepJOWoJONgoqSnp2Nj5aVjZihmIl4hG13dJCamZiIgmuDkH9+blRKUWJxeHBwd4GDj6GMfoJhVGB5V2p8jKTA2e3/9eXYzK64vLOejYF9i4KBdXmCiYuQmaSVj5eLf3SBjpqVuKCtqJp1hIGEbG12e4aRipOGcHJ6a2RgbnBueXZqaXpwb21gZnRtWF9YZVhccWlrYF5hc26Bk21+e3J2cGxxg5SIh5qmhISSgoqNpK+umZqkqcTW4P+mhYmBfI6GaWxyiXx8inxxb2Bze4yGe4uXmpuUoI2Nj419gZ6XmMWknZ2UgYJ/jpN5hZSbhWtxcndmZmdmYmZfUE41PTNJcZq1oXZwbHh1b25eXmtzcIeUqaihl5qiopiUlpKXlYmAnJWFmpOFnq+8p4GJfXiJeIKQg3aBdnmKiX50gpSFjZB4gpmBgoiBhHp3bHF+g4yBcXKGo6iBeG5ucXeCgX6GgoZ7fXh6en+Rj3R0bnN8cXeBf4mCfZKLf3Zvb3d5f3t4hYSQfXF1cntvbndsfZx/d3JwjpmMm66qtb6tqr/DwsPHt6i1rbWSu8CXqKiKnZChl52Xd2t0Y2hpdXqLkIKGnMXLjYKSkY2IjohpaFlYeIB8gnt+dWtidYGQe3qLknyBbnV1fXxuc2Jycm5gXmhiU1FdVmp3lMe44PLp4pR0e5GJm5+Fjo+IhZCRmIuKiZuSjJWGg390foOIjJCSgnh+Zl5ocm1uTj5NUmZmZGlsdXNsamVkYl9acHBtipaWq8Pi8OSqpZCOnaG2wLWojnd4bnBvgH19fIulq5iiioFxeYKfpKOsinuKk42KjYaFf4eUf26JoYiAiHx2dG1qYXB4gWZccHZvZlRXZWRXVlxaSWZTWl1fW2WHgH6Ei5CNjIN7l5ylzLqautOtsby13tDOycarg4WQgYiWonJ6inByf3hlc4iZgnx4d3B2bHpzjnyGsKqyr6Oxknpmb4mRuY+Lm5eNkpWSfJCCfHNxj5V7al1daWNnYm5taF41Pi01S2ias4tsXGd4iYGTk2lTYnCEgIuVlZqPj5WTl7KnkZ6lkZSOk5mcjJqon52DbIBuen12fYuFfYNzf4uCi4GBjYiJfXR8kYCXpIWPdGlue3V3ZHV7fYearXl1b3J1cnF5eXZ+gH1+gXl4g4d/cXBydoR7dXl5jYB4fWpsdXeNjImRfn6Eh5aEdmZdaWhzfnF7qZeHg3uAkZKpqqa+wJ6UrauVm6iIj6Wkr6qgm6zBmYuQoqWaobOVipaSeouHm6qgo4WPuqespKy2rZ2Kj4NgWWV8cW91cGlpW197gYWHf32gj311dWJrcG93VGZwZVpUY25vSGF1f4WwzPG8p7+hf46SkJCdj4uanp5+h5OBh4uAnZKGhXx3gICMf4OEiISFcXZrWk9ZXUdWO0pQW2NnYWZtbmJRWVxga3uEjYqOqo6HiKOmoaCMiYaIjpmno52TfXZpYHBxcISGi5ynmpR9h4WUjqjGypmLdoCSg3t9d3l1fYl5fIibm52fd25kdWtnbH2FgXF2h41/XFJeUFpeXlxdb2FYXmV8hJOZp6mrp6eusbOx4Pb2///X1tGxpaWepa6oqIV7g4uLgn9wanNxamppYlZgfYOFg3l4aGFxdYSgiqy6t6mlmYx9a3lzkqGon56WmJGLhI1/hpF7al9tX2VpYWFXY1xXW15SOBknLFN0gHt+Y1VhbnuJjrKhc2ZnW3Ryj5qblnR7jZSFo5iOmKuVn42MnqGXl4eEeG93dICKh3x7d4SCemt/h3p4hn+knXt9e4WDhpOednZkYGxzhHZvgH2BfYqHdntxanFtcnh0b3R9hHp2eHN+iIN0cXyEg4R0bXN6d3dzcGyEjZ2aiYKMjYl5c3JqWFhhYnh5eoeQlXt6doaLkYeJipKXiouGkI9/fnmGiJSVn5iQu72rioWvhHuTkI+LlJl/oK/AsKqZhJGWkJups6qmmo58hmpba291cnZnbGtncXd0d4eGfX2LdXdxWmRuZl1cZmpWa21uiZ9rXIaGfoN7gIOBeXZ+gXhpe4yHl7CiloyIgnqBhI+DhYOEiXx/hJ2bi3yFhX94dHZlWFdSWFxBU2BXWXteY2JkYmVoc4CFk6y4sKyYm52YqY6Dl5iWq316gIORjYeFf3pueXl7j5iSjpipnoGHjY6QpK+tl4h5dnBtb2NxcXt0boCKlY2UoIN9fHBtZWd2eHBqX3iAfWZbTlpscXNudW5xenJufp69ssDN1sy5xsaxuJvE5Nfx/9quppKMlZ+Yro90bnSBfY6KXV5tZWNiYl5bYGJyhZCLn35zYXiPlq2joJuomZRpdHJ9iZCjm6eiop+Kf42GfXx6f3V0bWlrbF9oaFFcVVFTTEIlIiFKfYF/b15XVmNkd3mUmZtsYmNzZnuGfoOMgZCEeIukiJqXoZ+fl4eXkY6LiHR2c3t6n5l6eol3eot7e4F7fnyMdZyMd3mBfIeRiH5tc29qanh+cHOCgHhtenZteXlyZ2NueHZ6d3V6cHZzc3SEhYV8f36DiGZqaGZpc3N+gn+UkIGHdXWAkXNdYF1TVmJkdW9tdHFya2Rsd4eIiIp0d4+thXp0d3Rnend2joiRkZGbjYOBeoZycX55eXyOnaCnxqySk5SPkZGRlpKOjZCIe31fVmBxZWp3dXl3aW54d2x2h5SCcYVrf3ViWGNfaF9teGV5jbDB3/eIanV1eH1yam93hpCJeWx1g46VuKagkYuGhnp0e4WEg3yAi3+MmKiVi3qAeX19cWpOSkdLPUVVYFJWa1JTWWR1hJmiu9P//+D21KWlj5WSeY+dnaiicWdxfo2Ni4eLl4qDg46XmZqHdH+Lf5B/d5WYhpd0fnp6YlVrZXJxfHVufH2HfXuEXGp2cF9cZ3djYF9gd2xrW25bV1eDjImOrLWWkLrMwfjW7vTWzaCjrJeXo6Kzu6u4uambj4iHmIGGf3Jkantrf4BxX1VmUVNUWmRbW2h1fIijeW5veo6GoZ2IjZabh1xfbYV/mJietKqYl4SHj5aLf35td4NyZmlSYWNXUVhSST0uJhojSG5xcnVfX2lwZGR+jpKYi3Zwd4V1b3F2f4B/iIWLgpOIjJyWk4qPh5WpjoB+bn92eYafo36UhXCAjX6CfH2ChpJ/lomDgox7lJGQfnJ2gW93fId9d3GBcnFya3Nucnd1a3B0cWVueXh2c3Z3en16fnh1cWliXF9XYGeBgXVydId5dnxxaW5xbGthXlZSYGNiWWl4bnJ9dW1pcXtwbnJ0eoSBeVpnbGp+gXF+f35+eXaDcHeHi4RrYXGAipe5x5WknI2Pkn57doKDen+Cj4p8Y2FeaWt9d3eBmI+FiHRvc3eHhol8dW99Y2JkXGRzeH+PnKi/1Nrow75+aGh3dW53fHaCiYJ2dXeDl7G3pqiVhnl7e3qIhXR7emx5hoOEgXd7eWZ0cGl4f15dU1NIXktZZVthYFlUco6Kn7TC8v///9Opnp+Hk5WEfX+XhnhvYXJ+lZmQlpainnl2bouPfoV2d3F9kId5foJzeWtta3dxZmhtcmx7gXp2cHt6dnR8enNwaWRgdXJyWmp7iHpofIRpZKbGusba5fDIuNq8ztXKtqylnpuQmbGdh4mam5WLkpmRh3KGfG+Ba11ucmVvdHF+YWRmUVtkYmZpbW52h46JeXB2j3l5iH1kZG5xZnGDfY6XjY+QkpF+eoyVmZN9fGR3dF1aW1NfW1ROOzU8OygbKzRcYFxaWWNmamxqan+Moq6SfIGcoo99dWZ1iIB2iq6Rlox8j358iIWBmKKOfnt6g4WXj5abjZ1+d4iIgHt3fISCn4uouJyPl4mKlZeJfoGIe4x6emlycm57dnhxdm50cXdnbGNdZmNud3Nzf3pzcXNsbG9jY2dkYF5vdYZza3Bia2NyZmJlam9la2lmaFZcZ3B3d3yFfn1za3JrZX9+d117e3mAi3hseId6b3OCiImSe392anN2fmxsf4eNeY6SeYh+ZYeMb25+eoZ3d4mIdINjZnl/doNyeYuLfYeSfHR6fnZ8j3peY21hbHVsdIWYkaS3taWwssa30bFvbXF0d3B1e4qIgnZzfX+PmaigmZZ9bXBweXBtbWllcXF5e3x2b3Nxam1meZWUeGZlX1xZWF55dXZ3g4aSrK6NoHuHtouIgpCanYJ3goCCiH11dWxvdnqXrZmOiomHgIR+hKx5cXpzdZGbo3x8iYFzdnVlZW50aWdwdYWBfHBxZ3R6W2B2cF9eUFBdWGVZZnyOm56ws415rf7/1u78//+BjYR9l4GEhpKdnJOlroh8gHuIiH51eHpxd3Vsbmdlc4h9c2tkandscW5ncG9damRibHuDgIZ7c2xqaWdgWGRka3d/eI2DiqKZj4iCh4GBioyJf391YXpdVllRV1hUXEknMCMnLTM3PktQTVlMWFprZ3F/hYWUmo91oKuplZCAaXODfoSWo5iLlIOEfYCDc4ynnYmGeXmRloaFk5yKjYl6jYyBfHp6gHiNkp22yZaBk5SZmIyCg3Z+j3Fpbm5udHh7gHx0aV1malxYXFRZb2lpbmhqbGZ6a1ljZGljY3BzaGVlb2lkX1dRZXNzbndzaHF3fIKFdW51fpSJg4JyfnBte2Rren17bHptiHKBYmtzfYOMiJKSgoF2fnVsaHJzdIl1lItxfYOAf2t2gHV0c3h1iH91fYN1bWZrd3NwWnN9iIB6fHZ/cWtvb3d3YWNrb3FvdoGbocO0taGomZ+0ydDLuKF8Z3ZwZHyFjYyKgIl/dICFi6CgjnZqc2hwcWRzbGd/bm1zc4J9eXFpYm+JhoN7aWNnWE5faYGKori5xbm2x5yfm4Sik5aLjqyui3N1dn59bV94b2ptho+eqKKSl42Ii4yZoKKTc3NxjJZ8Z3Bwc2xucndnU3VjXXR6eW51ZHVwf3NqYF1dSldKU19dZ3+UmKbN1uLLu6i//e+205SdnnJ0Zl5zfYmCk6Oci5yjkoeHfmh3d3Z4fHp4hXV0dnFxeXpxaW9wdYF0b2yBdXtlY2hoeYaAgnl4aFZba2JUbIOFgIFwd5KfsrGGh3Zyd4aBe4SBenJtaFhSTFRTRT1AJyYuKyotNEA8P1VpZlFWWmFnZXF/gICPiniHlp6QgIB6ZnpvfpaUlpKRhXBsbnaHkJmbhn+AhHaBc22AgYB5gXmFg4F+enl4fYmilrXCgHCbmKuei4t+cXp8c2pybGtyZ3WJd3NdWGlWVVRbVV9nXVlaX1xeYYBnXGdgaWBxgnxoX2ReX11eYl1uc3p8hXl4foeWn6mtgHZ8gnp0aXd0bXF8aGpmbHVsfniLfHBpgnl/gKSZg4Z5eYJ5bn17gnF9jXR7enh/cnp8bHd+dYFyc3mPg3hzeGhYa3paaG9xc3eGh4d/c3J6b2xxZGdobHuDgXWChZSKorGQgIiJiJ2hsbamrY55eHd0d4iPi35zfXJ7eYF5iIl8cHNucG2EaFllcHB0dX2LkpuSfXV3dXV8bHJdVmJjZnCApr/Y1c7HrpiQf3aFjo6EioODp6KDfYGDdmh3fHl8f3iAiZCRlY2Wmo6Km6Wfn5x/dmJmallubWViY3qBdWdYa2FpaXN1ZnNmbHt4cmZWW2RiZoVucHKPsMnS1/Ty7dziyJmgk5SnnYxvjXxwZWiBj5WTj4mGmqejl5COe3yCjoGKlI6Yl4mAcHN3eW5ohoeDiH53gI2BhWhband9g4WHf2ZiW11UWlFyh32Hen17jpqXnYeVenJ+f3RqZnRwdGxhU0M6RkQ/LC0qNDApMT8xODY9MVZnVlhgaGRsanB9iYB8g2x9jHtzam91bXF4fI6BgYuJeHNsZ4uMhod8cHOSe2llY215d3xzcYJ0eoB1Y2h1eoWQp5BxeZGVsJ2Qi3pzdnJ2cmlmZmtnZnR7aGRbXFxeX1FZW1NSVlhWWVxkcGJqXGR1boaAamNiZF9YUWRfc3FxcoOIgH+HnaCvt9e0bmZvb25jZ2Bsa2hsZ2FdZnaAc3iBdn2RZl9sm4Vsd3Z4fn+Oi4eCeX16bGiCfoKCgH2CjJOUnYN/dnt4gmh9alV0bmhwfX9tb2tyen5vdXFpd2p0hYKLnrOtfnuCeH6EeWNocnp6ipeIiZWbinlmb2tsc4V8e3ZmamJucHNwdntvaWFXW3VkY256h5CWorC1s6mKdndtaG1ucmpygXx9eYOktcXLo6mQdm1ZaniIkop/eoKVgXGDh5CGZXGRenJ7cGhwfXqHgHmGbnx2fIF6enxvbmFhbHRiU2JcbGxZYmNjZllbcHRpaXB5gW1zdGpzd4ierZiMgKzN4OfRwLS30MSehoRvdoJ5Y2aAgm9wdIJ8e4F6f4aJiZKeoaCXh3p7hpqluLaCiHtrb3FkZ3F/iHJ5dneckpKNemhpfYKDg3pyamBYW1FWWG54en99h3uAiH6GmZF9dnt2Z21tbHB0bF1cOTI2MTIyOjI1JigqNTQ2Q0tRXGpSXE1jYGxkcHSAeXFnZ2Zzd3NtbHVwhW9xg3NzentuXltrcHh9f3Rocpd7b3ZwdHBqZ3NxdHB2jn1yem98fpKzjoCEgIyRg4WTg3Jxc2duaGhmXmtkaWxrbFdZX2NqU05ZXlZcXldVWF5UXmBfXWRmb2pmbmtdVV9RXGuBcW1zgYWLipCYnqaku6l4b3NuZltYYGdmXGNwYmNfcoJrZWZih3lSYG+AbmF0goZ/r7ChjoF4fHhpYYV/kpiFiYuHiIJ7hIFpd3x/bYBmaHpueYOGenVpY3BvanBsXG15cY+YoKWp2eGZh4yJioRvam14fYOQmH2Fi4l/eWhtaWlkd2xncV9hbWlqbGV6fHV0fGxnbnGEhZWhqbyvnKehkJB8c3l9fHOKmJKmqqF/hn60r6mMfn5uWllicH6DfndzgHl2h4+hmZmPh4OCen91aHN8c22CfXBmdHGDhIFxe3t3dnyCf3ZiX2JhY1ZaWGxiZm+Ah5CMh3Bxcnx9krWzxejKxZB7kaqlh4iZj6erl4uGbXdwb3ZvdXFqgXd4hHyGgn+Qi4WFk5qmsq6giXB4kqGvzKaLfGhtZ3B7em18bmttf5iXlJiNiYNxdHuFdmhmZWFeYlViWGpzeoGHhXx+ho6VhHZtZmlnaW9kXm9wV0M0MSovOz40KBwhLCUsMjdGW2h2d11wY1xif3JziJGAfX9tfIJ8b3Rvf3d7bW1vb2VkZXVlWllleWpva3l2g3BpaXdob2lrcWZlcXx5a2+CdXR4g5WOhXl3hX16iIlyamZubG1vbWBbXWBeX2tnZFxeXFRHQkhWVFhSVFFTSE9VU19ZW1hZX3J5eXFgYFxicYh7dnx7goiImIyNhYmboH17b3NrZmJiYllZW2FhXWdsc21gWF1gSExnZlpsdXeIiqKzp52fg4WMj3JrdHp2bm5oam50a2h5dXR2dnBqb1Fjd4KMhIGGhGVbZWdqbHFxepCQobKpoKfEtqWId4GNi3lsaHSChpSZjox+hoaCdHFlZHN5bG1oYmdzcHNtcnp6eYqDcGppcouOkIeAmIeBi4aLiHFrfIl/gKC0rMbyvoWQkp2ko49/cWRgY1htfXpzdnJmYGZ3gYyIhYF8iIl6e3txeYt1bX91f4KGanJ5hHWAd4KJg49+fGJVYVlJSFxfdW9/fYmTmKezupeZpJGkuKeiqqeZdXeQlZVxh5p9h6Kek4d5anSDdG59YWuMmoB8gHZ6ho6Ej5aKjqGsra6ffHB1e215dHN0Zmxoam1pbmhhW2x2h4uZqa2knnFycGdgXWtpa3RwaW1qfGxuc4F6hISLkJJ/bWZiVlpocVpDX1Y/Kis1MjFEPyYgHzA6KS0yRV1wfoqGhnNhe42ao5uspaKVjYSTkJCOioGHiX52dYF5c2x4bntsUnFyeXJodn+HdGFxin90YG9lYlVcc2pocXlra2x+eXOFgIV4dHdzbG1sdG5qaW5nZ19eaWVjZ2xrWllSUlVIRkZLSlJcYFJHVVNYX19hXl1ZcnZsdWpTV2J8cXuEkoqDhIaRgIWCgIiEe3d1cGRkam5SVmBkZWRVW2tscVtSW0xGTVpud6GEjJGKp6OChpyMkJOnjHGDho2Cd2xmf3eAgot+e2lcT09UVXZ7gn55anVxc2NdX3JxfZOWoa3AuZy2s6yjt5VyaHh6eXN4gIeYpaSQkHyRg4Z8eGtoY3Z2d316f3h9dXZ+ZGZvbVhKUmVpd3h9d2yBeYCFgoN4cGx5i5ObrsC/qbqVj4OXjHmAjHtxcnNpb3R4goF5cm5/eHufnaOUaHt4dHpxbIB4cXB1hHOMhoFqZGVvem5zdoJycmxeSlRfamRcdX+aoaWpsLXG2vPoyJynhHlxiIWAkIR0dYONlY6eoomSnJ2Pfn9waHFubGdebXltdHhuaXycmIyitKSRorG4taF8a2Zoa2podF9sem1ccWRsV1Rfa3Z4iJaWmKKedGxqbGJseHp/fW9vanGAd2hobnNkbnSHgnRrZl9UWmJbRTxNSDo7Ozw1MTM1LSozUkc6Rk5qiJWwpp60pHqGq9DS/+TJzcO6pZipsa+rlpiZiIeSpqGLfY+MkYl5dHKGg3x7e5J7WHaEhnV9cGhjbmFhcmx6dnBwcXJ4b3SAhH52bWZea2ZqZ2tkWmlsbGRkY2JxZWVZWVJOT0lHQ0dCTEhaVlVPTVJgZF1eXlxqY2ZuXFp0dGppf4aFf4CJioOHgoyEh4OHfXFvZGBhZV5tc3FrZmRnallWU1NaT1dgYmiOtbeHg42FiI6TnX+KhI6Oh42MlJOdhHJ+cHOAdX+Ca1VKPkVsc3Z3fYN2c3N0dHR8i4qGipeqqbCuobKjn6SqkH5pZWFfa3yBfpWSi4SWkZ6Oe4Z+iXdpe4WUn5ikmYmGcWx3eWhcTmJmY2Nyfo5/gYmCgYV9c2aBjW6LoYiWlqKKgH55dn15fHyEiYN8c25pc293eHl0cHh4dIiUeXt+jYKEf3+EgINra3hvbHhyhXhpaGdxY25hY1tZZVxna3prepSTt8G+1t7W3Ozi///ovJqJeWFwf46BgHd1hoKSqoh3eoKKhoJ2lHlsa2tybGprcVxya2+Bj5GNjIOEk46JlqWwlIZiXWNzdHh2YGZtaltbaVthV1xjb2yBgHmAi2RnW21hc4B0fX9vaHZnZ2x+dXt3emtscoJ7eW9wZmxfXFlGSmBmYVxbQjYoGiw/VmVhbXuFioqp1erJuN3Tl4+t2fL///bx6b+6oaiwt6GbnpaMlZeyt7STlpqat6eLgJKeg36DgX55bXuegYGQiICBg29kb4BqZmhwd355bYKdiGliWWNgZmhhYWVweImHb2RqZmVeZl1dR0lGQEJERUFKR1VUUVNZUlpeVVxYWl9oa2FQVWtkXWRodnpxhH51foqPiYmHgHx/dXNva2RnX3eDe25zZHB/Z1lbVk5aa3R4e4ikoHZ9hHZ0iJmOgqOQg4SQhH98dX90Z2JdXGhdaV5WTTlHY4V8goh8joqCg5CQnpqyubebodDXxqmbjJiPl4uGk39mWVxkb2eHoZyFgI2jqYl3h4annpKFgZamk6eqnrGahot7aVZNdnVvZmmBj6CMhHN2hXRndoOPjn5+d5eDdX12cWx4d3qAfnqKdm50ZVVua3eFf31xZ214g4Rld3t8cXl6enNndXZ3cm9yenFzcGFWX2htcGRxfXR2f4yZm52Znq69vbm5wK6dsZaLqKuXh410YGhzfnp9e2tyeo6rmXN/iHd7f3KGk39oc3pzdnxmZ31jYWx7g5GKi4t/gnmSkJeVh2ZeY2dpfG9jaHN4aVtia11TUFRic39wdIFrQVpkkI6IeHd3d3yBgWtkaXR5enxzaG99d3Z2bl9rf1tKSl9ncoGVf2hHMSM2UG6Fe2eqs6O2scTY3cW8y9iqqKevzufr8u/Nr76irrCljJWkn5yZjpimoX2WoKPGqJiOqayHg5aWeoiAqb2RgImHhpGEen56fYJydH1+iYmCfpqgb2lbYGZlcm1ue4OOopZ8dnuDbmBpYl1NQkM8RUFKUFhaXmFgYmRaUVZeZ2ZhYFpXWFJoamRxfXF2c3iKgH6Jh42JgIOBfnx8cHBvZ2lwdnNsbW1cZGVbWlVVXnJ2fJWBcHpwdG9peHiMppiSkZuMdo2OZl9cUF5JXW1SWFZAMTM8MkFocGxqZHN4dYZ2fKuqmqfFwpSNkZuym5CIj4yYlpuimIFoamRhcIagqpd0e5eSh4WQk6e2t4p8hI+AfYWYlomEeWFXXWCGnJF3epGcsK+Wc3l1e3iPkpOOkXhven98fox8b2V+gIeCdISAb21dcoJvdoh8b3Job3l4dHV1eXpzeoZ4bGtvcXFxcG5xbGhrbV10cG+Hi4yena7ZzL3PvJt2hJujpK23r5OHj49/dHhxZ19Sc3x3eGtbaoWIo7S4kIeOfoyGfXKJimdsbnWKimddY1VgZmt4hH+Fg32Fe4GAhYSAb2ptcXRsZGFiW1phT1VTT09KT158gmhlZlJRX36owKCDjYFzgoF8X3FneHdreHRufnF8jIiOgHRmXYx/fIKNp7KSa0w3OEpvlI6Cf5yRlKGkv8S9rJebsau5t7TDr9HuzKylvaKouKWZlZejl4eNf3eGdY6FgaGYjZmqspqOf5B+g4q2tJiKjY2LmIJ/f3aGkIqMlJWXkZeGgnlscm1jZXSLjYqVm6ipqaGaj6yWc3xrYllIPDxMU1dohnlwc29pc3N2WWNyd2tybVtRZoF/i5mOjn+EhJCUioeMlYCFgomIfnRycHZzbWdwb311aGprZFZZS1t2ip+ipH9qYF5xd2yAiIaLi4J6onVldX1YSllPSz1IUU9SQT43OkM3OWRmU09ibXx6npeGn5iLk52hkYWAeYCBfX97c4J7g4uThnBncGBwXm2EiYuFgomPmpOLkqCxlX1ue4ORmJxsX2RtZlNYYX6dnoyAhYt7qKh0joaAj5yeqJN7cmVibHF8fWxvcoh8iI2VjJp/al9yf25hY19aaXhva11pZ2dmg4BtcWtnb2VhY2prcHlubm56c3yElZq43Ojs0evay9auqYZ3f4WXq8PItJuipISDdnBzbWl3a15bXWV1hJSSlpmFgnZ8e3d5hIN7bWNpcYuBc2tib2dwd3x9dXtydHh+c21vdW5sZGBiZWNfWmhgVGNWTkdPTlZfX2ReXl1cZmtuiqHMh4CKiImQlouDgXR5cHBse39+gJKOoq6FgXh7obiXkZu7p5ZxV1RabY2KYmh+in6bmaTAv6OTiIqir769uM+7rL+6pLG3tMPFyrSQi5CIhX17e4uCf2+EiImClKW3j3l/n8KGkrOtoJmckI6cg32Bi5uWop+bsLWkoI2QloWJf3N2f42aoL+oqq2sqquntKiEgXZpZlRFU2ZzcoGQf3eGhn2KfZOCbY6HaHxwW1d0kqKurJmLhpmUlKGmjoqKiZqLi4yGgYaOnJRrY2Zvd2NrcHNqXk1ldYGCkYt4dGNaVGJzbHqJin+FgHd+alpubllMTEU9PkNEPUM2N0EzMkhKSV5OYGVrj46cqJiWdX2Ne3+cmoZqcHJ1b3Nsd2lzh318hIOGgnVwbIiWoZ6Ui4WFgomImpyafnR8bHWBhnJfYWljUlhzh6GQi36Nf2xzb3yBjIiLlZmkgG1bX295c4qBa3F2fISYqryluKp2b2JkWGZmbGFhcGphcXdqZWd0fWxhZ2lnamxqa3l3hpKXiY6Ok67M1OL6/+/Otru4rJijood1e4+en4iClJ6tl5ibk5mOf3tuaGRgb3qEhoGBd3pzd4N6eoWHgXlzYWZoc3NzeomKfnhyb2l5f3F3ZW9sZGZiX11gXVBaVFZZWmhrWExJVFJXS1ROVVRacXiHeX6kmY5+hYabrrO7rJt7foeDhJCao5KPlpWZiX1+h4ihqJ6NnqudkntXZ3J9n7Bkcn10foyRmqOalJ+dmKywpbLU4quknaihv7++srW+lISDiIeCh42DgYV7eIuOjJaSlqahiYKsyYqfpKmgmJt+kYSGl5any8aekp22p5ack4uSjouGhouNmYiss5eeq6mhubCQoJaKgnJkXGNreaqHeYaOi4R+iIpphH9nioh4c25bY3iFssKKlZOYl5eanqWNkJaWnIqUjZGYmY2kkoF1Z3NraWpoZl1OUGBkcG9mXFRTTVNdWGVpa4KBgIR6eIaBdWptZVpNTEQvOS0wQz1EQUJIV11oZF1zdHuKi5iXoZRre3yChYiBh4mCdnB0aG9tY31/k46VooWAho11eYSSjoZ+cm5ze4OGl5aMf3F4dnR2dmxya2tibnqSmZKLh4yDalRriomAfYF5c3xra2Jtb3Z+i4R0a4x9ioyijYmtmHVsa29vd3NmWGVkYWhsZmp+bH1xaGl0dWp5e36BjJyksru5xJqasNHh1ZuxsqGNl5mKmpOjkXlucqiWfnl6dn2NjJSWpqmru56WiHuHen2XnJJ/got8cnFpZV9eZGxVVlxTXW5lYXB6jXtiY2NqcXJtdHpeX2hbUltlWFRQUlJYY1tTV1pQTVlRW1FSV2aBsMrDutXappOIhp6py8+xpYqHgIman5aYfnVrgXZ7jpeZlaano6COmI5+fG9yioi8s2N5inF0fH93jYyuu7eal5eRnrbssZWspbCzuMGxqpyJhpCBiHx/gH+Hh350fI+Sl4+Rn8Wcg4uOjquIrKigkYaaoqWjtMDl2ZOMnLSilZ2Rk56XrJiMlZ6MjI6Ok56kq6Sxm4+Vgol+cnB4cWiC7Lh/e5CMdm57emuGc2uDdntkZGJmf42irJComZKRmJCIioiUmqOjnJ2PkYaGjY2TnndybXVyYF1gZ1lkWGJvfXNPUk9FVVVTX19lb2ZucHF2a3htbW1dWllJVD0wOztMSU9UWGJob4J4hIZ5iJSRjH+Gk3dzhHtygHp5g4Ryb3Ntb3qDhJmZk6G/rXBxcXJtbV5jbGd0bV9oiHuNkp6UeG51cmp9cXp4eW2NmqWQkYuMhY6EdnF9e3RqXF5tdG9rdXJyfHt+iHZldH16f3hwhZRxbnJ7cXFmYGFUZGdfaXJ6dHh6hHZ5iHmJjpbBt7G1yuTy3dDBlJ2XtsOfiJaQfomGjJadlJ6ZnIR3eHF9jId2g5J+foyln6qyn6G4rcrWwqjAnZWSoI+GdHdlblpIYl1bZ09bZl9hc3d/dGloWGFgXF11cmBiU1JdbWJYV1BIR0FJQk5laFxPX1ZiaHSKh6LX39G5ub+Ue4t4g4yfvaahmIiKjp+ejHtpYF96hZuzrqGXnqOdlYKHg358dHV5hKyXW3V6bXd9eHuOlKisr6CHlKiwu8iWlqSkqaKds6WfjZGDin2MjIVsZ3eKd2+CiZGHl5uUm5WLjomToYWOlJqaipOusbSzwsexhoaXpKOywI2Sn6qumpOmqY6Ojoibqp6qn5yEkZuGhomBgHdvdH6mn3J5gY2VdGBjbW5kZm9vcF9pcniFmpGDkZyNkKSmmZuNkJGTkaGdioyOkIiAdI6IcYNlbGRbWmFuaWdlYGNpZE5QWExZRkxWXWBoXGBkbYBqd3FtWGRiVDs2MjdVUFBJUmaQkYKMpqx/l4d+e4GQe2p9f3yBeXWDfnh+b2dveX+FiJSLp4iVrLi5jGVtd29tY2drZ2RjYW54gXB5hoh7fn13b3p9hoeFjZi4uaaYiYOKhId/dXp1c4V4fXl0eHBlcmtoZmx1a3VyanlxaHZ2c2VsdmthYmZZYl5wfHF7iqCZi6DIvKvS4s+9tLm9ta+ut7adqJ6dlpGsj359cnltfYaPlJShpZOZhY90cH+Mi2+EfXl6hI5/gnh7lKnC2f//3tXd2bScopiHgnVgZ1NaWGRrZ2FTV1tnd3qAe2RZYGRPXmNUUFJdW1xeXUxFRENCQkZDVGFpVFFldW+SkpySkZeooI6ooI1ulJ6IdYWPk5eGeYSLiYV4aFZieH+PprvApZuhkpOAh4WTgnNsbn2CgmJQZ3Jodnp5goqVq7Otpp+ftcvGtaCgpq2ppJernYqJhoqDfoSJindyb25lb3mBgoCWkpePkI+QjKOSfYOFl5CCmpyalJ+oo5N8gYWXmrS7kZKhuLGYo6ehoouNkaCdnLyghoGer6OTjJGIc25sam9vc32Og312YGZdWWJgXWNwdnl/f4OZi4CBioyfpaCZtpmOj4+LiJWQlZOYgHV8fXFjcGNmYVhSXWBkaFtPWmFYTVJRVUdOUE1WUWRcT2FVZ21pZGRRV1I0FyZFR1JITVljfJeosKKdooVtcGJ/iIWIc4KXinpzhYeAi3p8eYOEm6WnnKW3oJmPkpWOe2d4eWhxcmxYWF1zd3WCcnOIkpmUioaCjo+Iho+2mqC3yKCFg4eKiXV7eFxtcXuCc3JwdGRtbGNOX2xrZGFTVlplYmRZW2Nlbnx/g3JufoSIjZ27+P/X1uHt5rjy/LWxmZaPk5ukjouIeXiBioR3eIN1am1raoCBf4SQlJaFcmtvdYuJenhocG+GiYOUjY+gnaGdnry3pZ+71MSnrKaRh3d+dW9udn1pX1xYYVdydHZtbmpgVVdbVFJSW2dgXlNSSUQ9REI7PUZKS1lUZ2xxaHmMgJaSjpKNkLvHkm+EnnlyfIt/kZODf3xien9reIB4hI6ir7q3q4yBc32LkZSCc2xshXx+bm1xe2Jtb3Z4gaKstJqeqpqjqpuTl5+0s6mimKehinuPmoWCf3B+hHB6a1l2bHN+hY+XlIyToZuSkYl3eoyPiIuelpR7eoOPgoiVgouVqKGgnLS2npSLj5WdiIaemoaavrCOlbHIwKaTioNzbHByaGlxeY2FeXF1cnB7bWBianmDfHh5ipWTjoV+jp2inJefhJKXmJ6Vho6Nk46AgntrbGxycGJZYV1iYFlZUE1UT1NKV1FHQ0lPWWRaX15ibmheYWFhSVJCGR4wO0g7SEJNSm+OlKS3s6STbFhxaHqBdoiMk5CQeouLhpCUgoWDg4mKko+NrpaBhoihgIx/dH12c3h4b2NqXGh0fYN3bnWHi5CWjnB5i5e0oaiSoJSmoHBpY2uCgHduZ3BpZWdobGx1a2VscGddXGBYS1RYWXReaWp2gYOJnZi3p5uQipGksMr+/+Px8tjgyp+sqqOimXp3i5WPfH1wdYmWfHV/emRidHFwdnZ0loORk4KAeWh1h4RuZWl5domUnaunn46TjZ2fn7KstcXMspeQl5iDmZWQmqWcrZqDanFxdIyUeIuDg355eolnXoN4X15PV19gUk9GUUE6PUNHUlFlZmdrkpywo5+OgomJlqiIc3mBd2d7hH2EinVhaG9/l4GIgoiEjqCfi5udj3ttdH1+fnp9gm50co12fo+SZGNreoqNn7vEnpmipLKgi4ydiZqcoZWXm5SPe4WLhHt+jZGPcHZpbl18gYuKkJOTqJ6ZioyGg4B1fYSInJ19b21+hJGMjI+Ul5yzqrSwr6CBh5N5e4CFjZmalqvB0au0tsS6n5R1e3lzgnlwdHKFiIJ6b3N7d3ZzaXB9hIBxcYCQnJSKkYWKhYWKhYBzhoWAlJqIj4aNi3x7gmxpa3V0XFpdW1xYUlpbTEtSTlhbYVVLT15kcnt9hIOSg4KAh4VgXUpBR0dAQjI7V1VZYYmig316dXlhYVpaZ3aEiJCHkZeAf3iHjoaDgoqLjYZudn6JhXRyfY+KjYJvb2lvdGhtbmxna3GNe4N5eYOIfI6Sjo6bprmOfoF5eXZyb2tgYWJ0eWZwf3dlYHVlXV9jZmhfVV5jV11gbWp2foiTj6SprLze397Rt5Oai46Uo7+2w8nAxKa5ppW0v7Kwj3+Lio2BeoF6d3RofoR5aE9YZ21vcW2MfYV+dnNpbnNyZWpsbnqBjJqts6maiIuCfoiSh3+TnJqMkHtwh21vkZi1vLzApKCBkZWPoq6bma2vqq6amquer62chXxxcW9wXl5nX0lBUlp1f5iAZG99naCOenxyfIOBeXRndHxpcHh1amVcZGlxeIeXmod9k5OXlZOMopt6cH9zcWpmc4SHhHN2f4N3knpjYHONp6i7vaqRnrCWm6mSl5OZm7GmjpaLmoF+enB0g5GGhYNrc2lia3Z1gYent5uJg4x1fouJioR4hoyPh3d0d36RnJianqqipbKxr6KUhHFwioN+gYaQmoybuMr648KimqOZjXqHjIqNd3F5c4iCgXFkbH5ydHl3hoSAcHtweJmal5aVkYSId3qCgoSFf4ODjYmChZR+coWOa2Zze2VTWVpaWlBYV1lOTVFPW2VzemhqcHt5dI2HoaGYqaGvk4Rwc3FZV04/NjdJW2xabXB3Y2lmZnd1YWZjb5GBfXyHh5SHbX+Si4qTloN+koFyb3JxbXd1gYqTgXdnaWpoW1xpYmZzcXtxgnV5g5WkhJSvopGIdGxvenlseHl+cFVhYWJjYGZtdGxiaGxhYmZlbWlwdHtqbYKRoba1u66vtLq3q8fArrG4rq+HjZegmZ62tJqLjpWdoKKtlJ2Idn56fHZsc3V0dXGAhaGRX2hhYm5jZIB4dHJ4c11mc29reW92e5ihmKGkj4GUj4CGfolyhYCHfHx3cG53dXmPpbmejp2Ui46Wn62vsb3P39zZ1tTE1cbE1fTRqp2NfX1ueYOLf2tzdoSaoYZbYWtxd3l3eYCFf450bmxseW96ZFpealpnc3yEkZCRiIZ+kY2TkoWMkX16bnBsb3eCgH5/aG53hG1vaXJxfH2dnZyXlJnHr42UlI2UlZSYs7mckZWunIJ8dHF/kIp6fHh3dHWEeoN7ipmWiIKKhoF+gIaJi3iChGuEg3yFkJ2cnJmYtK+gkZKUjn16hntve4ODhZOlop6hs8XDnZqTf4iPiJqciYOCeYF3fX59cm10fHiCd5GngHFldHZ0iJSeqpqadXV/foCBgoGHi3x+eXJ9hHVti5d1aWtoWldeVlFSUFFTUFBMUmVkdYqZjHRvfH9mbW54e4+Ng4WEdWxybWdXU05MRlxvb2BpZXhvdXJohoV8bWN7iI52c4CDk4mOipeQfnpse4KAbXF0d3Bqan2cknt5iXVtbWNqYGVfZ2BiaXOFeYqElbGUrqaDa2ZranRvbW9xc3dhX2VWXlxUV1xXdHZqd314g4WKg42mt6aSrLa7yrOknaSsr6uimZ+rraWwrpqQl5yXl5mkm4yPlZOdqauclYKEeYBzY3R+cG50gX1/m513Y2RcYV1uZmd2b2NoYmd4cXF5enGDkZKDjIqIeneFfYV4eHl+eH1yc21lgYBqe3ORr7qTmZmUl5qdqaGloa/Hxt29sLi1sqyutJWDjYiIjn18eY6OioeCfZOcsK5iaGpucniDi4R/fGlnZ2VVYmFUa21qY3iDf3uGj4qFiYiOf4iBf3x8bHhddXJ6fomYinZ0ZmR3bGZxioqNgI6RjJSVmqSfj5uCioCRjKunnouVoZyJhX15cnGBin9/eXB9g3Z5gm6RkIZ6eoBwfHl6f392foNxdXd/gX2Pm6mSipu1s5eNfISGhI2SkHV0cneBnaauqZ+mm56jmI2AkIqNmqKJh4N3hXx7cHJvaHJ2cnR+nbN+bXR2eHt6iZeOlpeKiYJ7goeDjIGBd2xtZmptYGpuaWhpYllXXk9PTFJLU1FIUFdcZHKBmJFuZ3F3bV1ial1IYG55cWhobW1ncXR5c2NscJHAtaaKf3FsY29wb3SDgXl8eXpye4aNh4SQkYJ8cV5ocXpkc26BfHNtcp+3pICckXxhV2JPX2pzeH59h36BnY2uuaGGamVlVV5kampoX19VWU9TPjhTWlFOU153goCEjZ6gub7D3e315MPG16SOnX2BiJynn7OirrGknKCblpWQiYyPi5SUhnR7gY6Tjn6Gh4R3hINnd3lzZGh1fIGHkIpjZVpYXW9qZ2RvcGZqc35+h3J4f4WKgnR8h3mMjouHgY58g3Z/hmluanR/fHR1f4um0LOnqKKTi4SPkaGUhZilqa2ak5+sk52MfYJ+bYubcHeOm5yulI+Hj5mvuod9gop8ZGhxd3prX1xLREtaYmhvb3R5i49+f4OHi4V9eX2FiYF6W1VYamhyc4aIg4J6h2dje5KDhnt7iIN6god6hY2NenqIj4mNipWKm6aTh4+MhHaFhX92bXCOend7d4iHh3ZqdX95dHx7eH15b2x7kIuFgXhzc3d6jYJ8lJaLl6Ksmod3foyXkJeXdnxzdICbvbSrjIqPkZOIg4KEg36Ej4OGfHt2eYZ5bmdoc3Rte4KMlnR6fICAfHqKjoV9gYeQhoJ7fYGEfnp1aWFqcWdiZF5bYV1cgoZpTlpQUFFRSFBYXV9WY2R8cF1cYGtiTVpTU1pYaXlxaG1xdneCmqWqkoySyNzYubWwonxzeGtca3twgnl3eYSGiJF+gnmCe31lZm1qaGhyaW6AY3V8dInKmZSihl5OX1Zea3Z9gYePgJGRiZWLV15gWFZhYW91Xk9STkxOS1FHWmZgZWt+f5Kepqejv9DV1cLP3czFtay9oIF7f3x/l6OgsbW8r5WenZSHkoaEkZ2WpJeXb2x+fX6AbXt6d3V+hIp6fXJta2BhZXB3f2xmVFlhaGBmaGlweHmNkJWfiHN1gHh6dYufkISLlpSHm5mOhXd+fYFsjZiZhoaTj5utsrCzuqGJioOSmJCDiJGIlqexpLGRl35tcGBTh6WKqcGzpKKenI2JoaWwkJemm5V/bnNnZV9cUVJTXF91fXqAhHaKm4uRh4GAgHJudYOFgHBdWV91jICEfZGQgoqLb2eRoZKUjIKBfndmamd9fImFioOIiY+QkI+Up6CTj4qNiXxxe2xweZF9cXh7hXBxYGVrbnZsfIGCe3lxd4SWpYZ3cWyCfm96iXx9f4OLlKOLeXuGj52anoNybGxzkJiolJR6fIGEg4WCfYCBeX+Bj4uAcXmAioBrXVthbXp+eHBvbXqIg4iDgYKAgn6Af4SOhXV+gYCCbmljWGZqc2ZYXmJcWnWCjFNEW0pEQTRCUVtWV01SV2FdWVpWU1JTaGZxc2Z5d2ZgbXV/i5W2w8bAl6Gf0qGerrSou5N/lH1wf4eoin54eYSGgnKMa2Jub2xdYmNaV1pdaGplf4Z+fHCAhoJnXVFTWlphZG1ydXB2iHJxc1lYYmNfVWpjWVpLSEhMTVlmZmeAen2Nl5GatLu90ripnqWtsaG2ppyiqJ2Sh3l5dX+ZpK69wMegfIaBjoR9foabmp+gmJNoYW9wbmx5enR1dIWPiYJ7dHBrdXp9jIV7dGhcXV1XW2Fbal93may1ya2agm94d2lqcn+UiI6SjoWNkpaRgYqgf3OYnaaOeY6LiJWsuLWwr6CQj4F9hIh8kIh7fYmFjYaHbXNzanesr8C1vdCvk5ORhoimp7uknrCrt5NsdVxdXltXZn1/fpWXjJN6d4WUiHaCgH6CdnNsbnhrYm9qbYWah4uFkqmoqYh3bYCIoZ+il4R2d2diWmZzcHiHjnt3g5OFiYeIjIiCfY17eoV2doWIiXpoc3h2XGNVXVZdbIKDg4Z8d3iCgZOKfHd4g5eNbnKHfIaWkIyRkYiGiIGDho+LdGt3hX6Yl5B/enNxeHqGhoB5hYqDjYmPgHp8fIaPempYWGNwfoJ7bWBodX14hJCJgXRye3R0goGJfYWCkY96bmNmcGpja2RdYV1gYGBbTVBKRk1QPU5STllOTlBTTk9jVUhRXoSWe3JYcHp1aGBle4+gtaqwsaCNhpilkZyhncHp4autoZGSk8O5rpiVpIx0hnteZGxwaVJSV15aWF5qb3p/kZaNgXx5bGpsWUpaTlVnaG50fYh7WmZoYVpgWlllbGdiZ25idVxieoiMlZGTlpytlKK4vL/qsqmVm56QkJeQj5uqmHp+g4OGg6KupaeUjoR8e3qCf4J3f4GPe351WmZoX2FncHx/cHWEgouBcXdzcGJufI2Gg3uJeGRrYFZXWmNsZ42wyMnErKGOd2V0aXh9kaOEgZGOi310hYBtcoJwY3OJjoJaXnOKlq+/tJu6somJdX6CiYuKgYt2go+Hkn9siKGeu7KyzqiqtbKylnuDgpOUkZWYlJCLZ15mYHl6a3N3g5GZm4+Phnd7gYCHd3h0bXJ5eXFhZlxreoCEipCCgpectrKXeml3b4KgqZ6cinp5d2tXWldaWHKSgm9qcIqMg3+HfHOBjo+Oh3+AgZabjXuFcWdYaV9ZV2x4f3OEg3VjcH2LiHl4gI2gmYVzfoqMlaCSl4+VjpOdmY5/dnd6fYSRkpCEi5qBcXd5fnh1dnR8gX+am5aTe395gZCFd2toc3R5fH19aHV2b3h6gYh9eHxqcXyBgIqFhpmsp5aBdniKl5l/d352bHlvbFxaYFpSUVVWZ2ZeWEtOQkdOVFFjU21vdHxvYmdzcHNvdn17iKq9pYaFgnd9f3Z9kpakrLzhpa2doKOi3fHhvceWiIKDim9fY3h5bmRZYGNvZ21pe3yGhYF3c3FpbHRhUEpJXGZhhnh/gGBjYF1bX1lsZnWBfn+fo5uevdXNuqGamJWIf4aKiKCwt8KkprywjYCQkI2Ko6yOhYN8f5mZmZChj5SQhH+EfoB/gXt2anN2cG5fb21vcmtjcXZmboF3dX9wenB5fHmDl4aUg2FfcX9tYlthY252fpannpWUhHd0bF1leICZhHuBfn6VhXVraXFjX2Foc3t9hHxkZ3eFmaufjqOrk5CEhISCin13hXOCnZbPqIyiyejn5cqwn7GoqLCWh4WOhIF7gHyDeGBNXGeBnIyCiJKAhYWBeHyIf3h0XXV7dHl0fotrW1NZcYyclpSOjIKNm5u5yIxxdHx8gpW0pJqZi4V2dGZjW19RWWh4aWtshayOeHZtf3+Uo5mPgHuCg5SRkIeDd2h6blZdZ3FzbXJeW2NygpNub3pucYqBd2xzhZaYloWopZqOk5ekkpaBiImHkpeWiYmUoYF/gX2GeXpzc3p8g4iMioZ5gXmCiH95cnaBh4WCeX6HioiRm357hYh/j4Z0gYiMmI6GpLijf6Oej5emqZuZnreIjZB+bWpvdHFpc3Bzc3xvZVZCO0ddW317Z15kYlxhcnd1ZnB0gYGLh5KPnZeUhoaVhYeUqq2fqZqxr7zTvqTD4Navq5F9lYB9fn5jhZWJbW9jWmJxe1p1d2JkZHN6c2FmhXRfVlNeZFZ1c3aEbmBkYVFbXGl4fYmSoMfIu8zu5Mu+uKiTl6WQeYCApaurlZOIkJaGhJOOmYyLkYF9f4WGlpCIjZCOjJSMjo6AfnaBaWh1hoN4dHN3d4OCalVVYWh1dW9tcXR4e4SFi5uano58bnp6fXVxcW1uX15oeXdwdXmAd3KEZVpddIZ9c3R8fXh2cWd+bVphY2JydGp3eG1reYmLpJ6PopqOk4RvdnF4b3Z5gZCpwc+jnqqzv/Tcr7eboqmfrZGIfIyIeXZvWkNZenx9d5eZl6OTmqCPd41/fIJ8bG5jbXKEc26CeV5dZ3Z+iKiwnoZ8f4mWlbfElXByc4aTnKuilZqKlId/cGNaV09PS2NkbGt7mHtuZ3eAh4mVkIqFjoWFnYaGh4qIf4WHaXRwT1p3c2xxaGhgbWNldHZjYHJ0e3KAg4KZlKSomJaemaaimY59i46enZKBgpCVgoyLjHt2bXRybX+DeXd6gnZ+h4+Uk357ioyWkJKIgKSZhqzFhZCOm4+bnYeOkaCnrZqboKeIlpaCgIqNnK+vqZqMk4F+fXuIi4aHlIaEm4iDa11YXW54f3nAh2BtaH1scXZ2cICKiIp8foeTjIKDhqGhh42SnaWnqMXx/+28mI6inK2+u6i4tYuMt5aNrK+RjaBxTlRhalddWXBeal5aYl12dHJnV15jT0tRUmRrbmhnbG91eoqLi52coL6jnKupm6yoq6uvraqXh5iQjJuWhpmYnY6NiYWPkZl+gICLjYiJgXh3cn+Mj4+whnaAe2hgcHx9cXx6c2x3eHZRTk1WZ3aDendle3yRhomIjJqjg2BScIV1fI+Gend0ZW6Gdnp/iaCGcYJ4W1NkcYB7d3N3amdbVVFFY3J1cXx9cl9ibGlteoWbhIqUkIp7fWZufXl4fnxwfZ64x664r5+pzKKYoY+SqKCekZaFbmhcWHpvdpyttKWXkpe2uKypoYiMkHl+c5eOgHJsenpcTmp5cnF5hYWXqbifknZ+fX2VjaGQZ296gZmeo4qSn5uYnnprYVlFQUVRWmBuWXB6hJB1dXaPiIqPeHl/mZ+Sh4l1hH6AcH95iIJba3F2gYB2b21xg3dvf3ZjanF1dnd0dYCAgYmYmpyYnaKVeHaljI6Zg3t3eo2DiaKZd3ZzfX1wcnWGg39zbneKqrylkpaqnZGQloWPqqGVp5+BlJWRlJ+GgouOn7Gjk4+Zk4d2b3FzcHyUkpaSnJ6hmY+IiZ+IkIyjqJKasKSJj417hHx+nvCMg4OChGpudm1pfXl0e32Dh5OQbnmKl5yBkJGgsLvCzdnW0MyelZ2hvsGyvsHMyK+ooJmqtq+ko6ekcGiKZ3N4eXJ3a15fUlVpa2tmWFxjVlVhaXCDioePhIiTmIWOqq24vcaojJudlJimmY+MnJKEi42XrpyTrrHDvLSnk42KiYeOg5qUm5yFfHJ+dYKMmcuReHp7aGVyhIB7dnRvaWh1c15YYGBufZGDgnR/f5p/iIF8f4d6WmF3hYiMop+Oe2ZgY3J2cHuPkoR1b21rZGBvdnp1aWpyb2BsWmR2bnFvcnR5d2RranZyg4Jwe3B1e21gZnBnY3l+hZF3nazCrK2NfI6Rh3SNmqGjn6CThH1tanN7ko+grrC0qoZ/m6mxsZiehJGbjISBkYeAcmRydFxlcod9cGpwa4OcmoqNfnh7foGEkodxdoSAkKCkjoqVmpajeXZzbV5FQE5YXm9jZ3qb0HlocnJwcnBzeYeYqZZ6c3VscHVndG6EiHBzb194bmiGkXujioB+dXJvc36CcXB8d3F4i5yZkJSRjX9zhZaVkJWAgHl6gniImImBcHRweXh3dHyDgHZ8gJOup5+Pn6ijloZ6dY2MhI6PjYyYmpqZk4+IjpGTm4iChot0eod0cGtqcYSRmamvw62ln4ubwtrWpLy9ubLSu5atmoyBe3qRjXlxhpqRfYCEeW5vXGZsZnRycXludoiRiZSPi6G50bSwrsXUsqeSlJKRipCYlpqQoKSMhpOQkKCsqbW5kpifn5uhm4mRgntgX25qb3Rkamxla3SEl6rIsqajlYeSiYmdjqyhpI2NkpaPj4aIgIKRnZaKjpOLjpWeqLKkoJqGfJWXjoh7jouaq4t/fnJ4fZO025iKgH+JenR/gXp2bnVuc2lXV1ZhYW6Aind5d3Fodmlyg3NtbWdod4d9m4+flH15V2JdWFxjbWxgand5c3l5X2hocWxaY25zcGtnZmhrZ2J4gHVzd3Ryg3R4fHl1dHB1cnR2cV9kbHiMoYuGlKWWg252hoyPhohydHJ6fYF+nZGEenV1enyQkZuXdmyQlbHIqrOTjo+KgoeAg4h4Vl1aYnuYtop2cWFsfJZ2gI2QkJSLenV3f4qIj4OVq5WWfKGRkJOGg3xyZVBIWVNXXWVrdp2sjmRienJobnGBgY6th2JheXBlWU9jcoZ7coV2ampncZGuiqmShYeCfJCZjIOCdod/ZniSjImQjIuIc3eAgYWMfoOCh4mBiJKCd4Z2bGx4goWBg4SAhop1g42VkpaUmpaCcXB0g4uFjo6Wl5WTmJiRfn1+eYaRkISAhH6AdH1zcXhyjKrFu7K/uLqYqr7Y3K2OlJCwwMKklpaOjX5ya2dqcGiPoZ+fe3WLgH5xd3VrZ2l3amxxd3mMopaOnr/ClYeTl66uloF5gYN/fISAhISFqZSCh5WRk6Kcl52LnKqprcu9qaONlX5oa2xwiX9whYB+jqmZptrDnp6glqOnj4mJlJCCgoWJhIB8c21zfo+fnZCKk5GVq6+qpKGJi4yUrZx/hXyJhIGOenZzdnR5gYSQhYmGjJeOgHV/fXJudWxpb1tUYFNacoJwbG1zZV9oYV9lZ2thS2t7hHmIh4N9X2BMVFRYYmZoaGJgent0f29iZGJpcV9WXmpsd2xsZ2VbbG9lenmbn514aWxzd4N6b29+dG1manJvaXWeooeDf3xqWWlxbHBqcFlYYneIiqChoaGCgYV2eoR/hZOKepiXnb60pH2Ji3+AeHyGhmZkXGBwhcGnd3t1bWZ9j4eBm4+OopJ4cWmAi4aVm5uhl5COqpiOkHaNj3ZdYGFRV0tTW2dlcHJ8aGRpbnJ0a3Z5gYBmbXl1ZWJdWlx/m5uKjJOLdGhhjZKOhHZ/hYODk5uknZefl4J1cHp7eo2Qj4lzeHx9jXVzkZmPfnyBgXdscmRzeXqBhYWCenx5fnhyeImSoJmfoXx4e4aVs6aho5uSk46EjYJ6e3R5jqSdkJKEhXZjcXJ8foyYntKjnJ3CooShwODEhoSPkKGYq6qhnYOFg3dydm90ha2hp5+FeX6Gjn6AgHRufIBscX2LhoSfp7ijk5OFfJaEgpSRhXd9fXmTmaKaosLAmpiYo6ORg4+oemx6eoOfpJSKgnp6eGBWYGuBlZSBe4N+koiOo7G1qY+FkJKGiYedjoiBe4F9enhxa4GAiY+VkoiVkYyqucKknpePkIukpImOgImGf318eHWAdGtvdm51a36AiYp6dYeBcG9pZGZxYVBMUltbanxwXWVlYlpkYF9jX1VUdHp6hH5+dWtlXWFbWFZmZ3xmXGhwbHRybGBeanh+Xl9TWnFvdG5oY1Nxe2hsm7esfW1icG1tfG5xdZaAZWxeaHV5mra2sYVxYkw/SU1aWG91cn2JmIqJk5ikkYF7gXR2gIWPiaOPg4aMmJeLeW99jX50cH50ZnJ8dYSIq5F3a29xe4KhlZWjm5Cwhnp2cIN7e4Wdm5eUiJ6mmXt8bYF7dWt5X1BMWGNfW2ZscGpoZmp7dnprX2dvamJ0dGZgamhuZ4ygupCLpZ14XF51cH12bnZ8fniQlZqko62VkX5zkH5zfYOCg3V1dnF7fImZn5mFeHh9dnJsY21/lIWQjIBwf3p2d25ycn+Mh46ghnWEiJukmoeAjJiNgXeDh4F5d3aQpJ6Yh32GZmVtcoKJjpp4gY2CeJF3fY2WsqePlpKNmZO3vq60s5eXfXx7hY6RnZGflYFtaXmCeHSIinp/g4+NhYJ+eIB/m5ONioZ8en52goOPh4ediZWdp621vpSEkJCYmpCBlZ99ZWJgYnpzbW13eoaKgHNvb3yMnHpxfXV3c4qcqqiDcWuBhoaQiYmRlo52fYF6goJ9i3iEl5uenLKzqcjh08qsk5aci56Ul4h6h4KIgXdmd31yW2N6foN2ioufmp6rmpqLg4Bwb3FobmVhaWhwZGlrZ2paXGpPXVtRU3KQiIqIcGx4bWFlX1VLS0tneVtVZWlkaG52fGhUYm5rWVFzeXxydGhlWWNoZnyXqbFUZnh3aXR4e3+NkpyLdXZud3mMopJ7Y1Y0JUdeZHZ/hZaGlZGRgoiNk6COhIuFd3J0cn2Vr6F8iI6ajpmJg3uDcYBsYmh4lqSCjpCIhH6CdoCFkaWnoaGjmJCMgoKCiX+Dg4+KknyErJyEaHJ4gIR3c2tpY1BaYFpkZmZgZmhwaH1/fXVvc3l3dGhcYl5eaGN1iYmlk5e7knRkWl5udHB0bGd1comKiaGohn6Gend3gnFhdX97c3VvcHZ2i4eLioaDf3hvbmhmZn+TjYuQf3h/inBxf3p1goGFgYF3gYV5gImLdnN2fpd7c4GFgYJ/fIWIkJmMgYOCeIB2eXh3eXR2i4eJfnyHhnp9lJ6unoeTl8Xe2r2lmYyAfHGcoZGRgXNtZWNjdXWLeHJ+fYmLoKSejnh1bWl5dIKChHp2hoKJmamplZ+fi4uBi5+UcHZ6en6IgIqVnIh3bmpognB/i6OhlpaSfHN9e3t2fG91eW9lZGSAamVjc4F+gIyEiY2RmHx3c3V4fYGDfoCbj5aqu7O2rMPB0Le3tKmdooyZhHp/eop/eniBeHhpWmx9ipSEnaisrsO6t5eElot9gnJnZ2Zqbn1pcWtiamljaVldVUVXdo6GgnRkZGZfW2tfWVFXR2txYWdtd4FxcYiIcGBva11Td4FugGhydW9nYGJmi4ZhZGJ1dXJ0cnqGk5ejpphrdmRTXGxxWT9MUkRNa3R+iY2NkJKQiYd8eIWFiYCEj4F2fHSGlpGWg2lweoKGkYeIint1XWdxgIq4m2h4hnR2gn6GjISXm6mfm4SFioyEeoqCe311doiQhIyUhIqCdnZ0cGVjYWlrZ15UWmpgXmhqZW5zcX93fYGDlJiHXmByZGhoZXiKgZCLl5+JhYFlYnJ2YWRnaFxrd3F7hoJ6bW1scHB8XVtjb3NwbmxnYnCAgYaSl5aGgHR2Zmh0e4KKkoZ9iXd2eHiMiYJ8iIB0cHWAinZodoZ/c3VxfX91hX95gnN4g4qKioeUoJOFd2dmdHVufIWFhop/hISNfX6FgJKDi5alyMjNt52ciH19fJCBg4V7c4VnfIR9f4eFXWdpc4SWjoykkJSIdXqAfICOhnqJlau4zdGamqGSdYWZpJaOfIiNhIqGlJOin4mRpJqRo5SDjY2HenR3f4GFkYeCgXV/dYJzW2ZreGtjeX+MhHh6jaOHd31vbm6HjoaCkZWVlK3Gyb/v46KzrriquLecp5yQfoGIf4GQj4Z6a1VWZG+LlIyXkpafmIaam46hm5WcgXJkdnuFjH+IdHVvV1heXGBJT1ZmanBqY11xb15faWlrcnx3iYN1aXVxi4Npen52ZWNbcXBxY2ZucnFvZ21sZnF2XFxyb2pwe3x6doqEgYeGcFdKRERcYmRdZ3N4YWR9ZHZ8i5F6hHhzb3V0eoOFgn6Fg3Z0ZICKgXltbnRufICFi3yKfVtnY3iKlKJ4YWd1aHB7d3Z6hJaRm5uUdHh8cmV8jpKIf4WDfISDfXyCipB6fHVlX19lYWNdV1JeXlxmcGpja2V4f2t7fZyOiX5rcnNkempkYmx2fnCBjoaGb2FncmVTT1dYXGprboOLcXN2Z2RlcmtsYmRveX52e3NmdoZ9epCPlY6SkYl6cnl1d3+LgIKFg4WDfYWajn6EgX96foCGfn55bHRxfISEfHWCh3xvaHN/gIiIl7Gie358ZGptfomHi4KMgoWOhIuDiIyFgoeLn6zFqZuqmraekIyJioB5gYGHiXCEiHt1cnhnaHZecHp3k52hnZmHkn92eIaEhH2Fh4qklISZjniCeIKIjI6LlpqGe4CCho2Pi3+JenyHiIZ5e4WAgI6CjJ+alpGEfXNtfXV1aXmDbWdncXd4cHyIhWpxa3RibGNxeomWnJilqKStw97xhXaRpqKfqZuqo4yEkI6Bh5SBbGJNUWF5iIKHiIN0kKiJdH6KiZ2ZppuPeHJ3dXV4YmqDdHBaU1hYWkhYXV9ac3x6eG5mV2poXXV4l4ePfn5lc3COkHh6iYVraG55a3BuYV51amZeY2NhcGNZaIiNjIJ4cGFQRktQUF1TVlxNXWdpYWp1i3tYZGpYcnV1cnBsbnVvc3x8foGOeoVuYmpwcnt/fmhqbnd1c3N9dnhtZYNwZnmLmYBnaGVnamtziYaLlJupmo55d3drcXiEhJOUiXF9jYF3eYeAiHJ3eHJyXVFocmBJUl5PUmJoV2F1bGp0bHR+l4V5eGliZm9vZlhaUmZ4YlxdcHlua2teVUxETFFfaGmIf298dnV5dW1/bmtha3t8dHJ0bXSGh3yCgYeVnYqUo5B5cm5yc4KAe3BxhnxxepCKe3h6dXaBgYCFfX50gHuBjol+f4OKf3FueHh4c4SPiXl4fIJlaG2InIyNeo+HgomKi3WFj4qIjYiWkL+UjKOsu5GVnqicfoF6fHJtdHhuaWlkam51dGxtbXuPg3J0fn6Vb296iYmdjnqKgn6CgoB1en1ufX+Xq6GQk3h0eIaAgYqBc3tvfX53eYSGhICWq5Oho4yKoqiYhnuBf39xdXB0eGtrcGBocmhqampnal51bmVrh4mJioCdnqWpvtWOgI6nu4yAhYB7f4SSioBwfW1qaVBdY4aCdG94eX2NmZePiYqLj4aSjIFnaneGgXNZWmViZFZUUFJSXVtnXWuCgpSYjYNqal5jeomispp+dHFtZn18goWLeneBfXVve2tnamBUaltXU1labG1nan2HXTs7Mz5LWWVhWWp8eFVRYGpjbmRkYGdmWl+AdWFjaGx4gIOFiYJyd39yaFxNXnWDh4eKfHV+em11cWBZZnZ3fXJziI2UgWNsaHJrd3RyhaCwu6KUi396bWKAfnpwf4uLd5CRinloe3x9a3yCc31zaGdzWlJDTUdMXHFoc3VrcWx5gYuVnIVrbGhceHVjVlhNY2pkZ1ldb253ZVdVSlRYX1plhJKFeHd1cnFvbGx5d2dqdpCHdGt3d3qOfomGk4h8g4aSi3xybXBrdYB4bHx6dGdqdId/cG9vb3d7i5WFc36NkZ6YhX9/fH51d311eoB1bHhub212dXN4cXRwZnR8fYJ6hImEeoKDf3eMkIuNk5OJmJKTc42spYZ9g31/eXtteG9vc2RjVm9teHhye1ZbbH2AhZB8d3J1e4p3boFveIB4d3yAenqBiIuWl4WHeHB2jpOWkI55d3d6i2dteoKWjqChnJKYjoqiurGgiIqAd3qDiI19gHFzbWdra3FgXmx1fYF7ZGZkgY+KiKuqoZeUmY2Wk7StenCGfHp7eJV/c3NrT09VY1p6i4V7bHSGiI+il3+McXiHcXx+cWl2c3yImXpgYl9XST9ARVNuYGlkjpKTqqiNeGJmV2J0irDUvI99enlsY1dhdn53iZaWhHSGe2dsXV1fVVRHVlVQV0U+UHFqX1I7Y4F8cmNccYtxXmdnZ2ljY2BecmBeb3+EcWJgcXyAiIyOgWZmbIBxcWNdaHl9eot+bXNjVGVpXFt0h3dwd3WIi35yZWN3dWxzc3GWtciwipKKfW5jdY1/dXdqbIaGhXV2dFxyeHNwgn1ya2VcU15aVlNOSVRdb319dnSBgn6Fmb28gn99anRuXVNQVlRUW1heaGt1a2ZqX19KS1JfXVl0fXNydnZ0e32DcXV1c3FxiIV0d3R1fY2IjY2VjoKGgn95dHFseW51iYJ4dmdmXl9oeHp0a2x1hoSEmJOOkZWZrKWSjn9tbmhtc3Bvg4OAf3BocXZ4d3pva2hib3BvfHiHiI6QfH6ChZGjmZaVnZidiHmGm5ydloOJi3twe3dybYN+dW1sfH5ucHhqVmBoaGpiaXmNhXRkZW5yg36IhIuPkIqUnY99gpGRiqqMi4d6kJicqpx+cIGOdniGipekr6Kpvr7Fr6es0ue2o3+BkJOMfo2Je4GMenJwam5neoF1dGNbWVpwfo+Fi6Kef3mAlqihrZV9fo2Gf2tziXVjXmFPTmJlYH58hXJobHV2d3Jyh4dlbHx1hIiDinqAlKGTemhSQ0w/RkxNW2xrcn2efI+Sj3yBcWhdZ3KAoNCdoqOiiXVsW1tkc3KHg5aHgoqHbl1STk1MWE5hcWuOkY2VqImgh3FefI91Zmllc3FybXZsbm5zdnp6h35sdIdxcGlngIqZfnN+cW52eXNweXBjb3aDfG9kWlZdW2d2b2ZzcntubnSHfHJ4aXFrd3R5comYpJqMjX1yUll7fHFxc3OAlZl3cnRvZnZ1cX5+dHJoYmBTaltZbmRibm52naCDhJCPjpSUrrqbsJKAhGNTUl1bTU1QVl1wg5d3aHJ8a1ZPSVBYVm50amd8cX2IkI1xe4GHjXxvb31/eXqDi4uNkJKQinx5b252fHp4en+IkYpiXF1fYGV0fXJxcYqPi4SPiIyWlpSZl4uFdW5oZ3F+d3F5fYh/dXB2f3qAfYGCdGx0e258foGCiIOAfXiJipqVmJ2SipCGgJGciYmEhICCfXl3fHeAd3qBdHBrf2tscX5xa1pWXVRha4WFm4VxhIuKmKCcqqaSiouAgYhwkK3FpJOjn4aPpJ6gw7qLi418gXuNmrKknLbY2cOhp6nZ7uutgXyLtNiflJCPi4R3c3h5dHF1fGh3bVdIX1lif4aQoJWXkZWxur+6qYx+gIp1ZFhfYVBASV5bZW9rZWNub2FlaGZ3gm9za3F3en6JlqCEfn+GfH9vZGNJRj1Ya3JZWWJpfZ53eGthZHhzYVhXbHaTyKi8trWYdGFWRzpQUV1QfISHfIqbdmd4gIajsZyZrLvly73Ou7CekIOOmYh6f4t5aHlucm90bGNsjoOLiHqSoYd5cniSj7CEX2t4d3dibn99fHZrbGlgYWRkSWRkaHBubmd7i350bHx8fG9uZ2F3dYR7hIqCgYp+b2dQf4Jxbnd0doWnqXVvcW9veoaVk4uEfHhuenx5b2GEfH1rbH+hmnuNpKeaqp6fqq6smqqYa1pbVldOUVRJU1x0kXlcaoaEc2FUUUpfd3doeH6FhIyLfoZ3kaOjjoN7foyLiIRzeY6EgJKCbWtranV7d3V6cnKHglphWlxkcYN+dXJ4lJCFhImGf4SShICHf2hpZml5en91bXRvgIODh5COe3OHiIl3eH94coGBfIB5d3qFfoWQmpegkX6He1qDkZt+f4iEj4WGgX14b3d2dXl3c2xpfoF2dWliYFVWYmdmcX1+iICVi4SNlo6Zk4F6foOGjI+Kgc//qp6umJulqJOoo4aBjoKZeYGUpqSvusTNo7GjlZC3qIl8h5CkrZKHh5SnlH15iJSLh4mTmI6IeGR0bGhugo+UipazvNTQuKWUZGxydWxeUVFMSk5bbFtmgHltX1hgaW1wc3dtc2NkcnJzcXiOh2x3bWRncmNhV1ZAQ2x0i2dWV15bdn5nU05hd2dWVWFcZXqOhYKNe4VwSEQ0IThkhIzg//GtqtK1nZ6cpaSelo6jttzCwKaqlZaIdXiIh4OCiHZ5foV6aWdkUnB7enp4eJiqsIyDgaGRiHR2ZXN7cnWLnJ6XgWtibVJGWmlfb21nZGZkYmxzcmpwb3ZxZGlqZHJ+fnODgX5/iHlgW12EdWNreXGFmqWohnJ2cHKAnq2fo5yKhHiJk4yGbn18fWpnd4SIh4+asJ+pn4yGpZV1k4R0aWNjYlJRS0BKS0JeaWtefX5taFBRPU1rZGiLjI+Kk5SHlombq6ueiI2Pi5CNinhyfIeBbWxwcmZnZnJsaWNnc2ZucWplZmtye2tyfIaRiIF+gYODgYZ7gYh5X2BYbXuIkoZ2dn6HhY6QlYt9d4iVk4V1iX54hYaRkYuBgnV9hJmbg5+RlKd3aoyGi4h9iZSbl4J8amtndXJ8eoZ2fHNyb2hVXVRSYWVwZl5jd4mNgpykjIFyg4eHiXx7ipuopo93a6yEk5aRmHeKjYF7f4eNkKF4h4ybr5yZi6rAuKiTjZR8b3CDen95bYKFjKOvnpWZk4mNipyaiYBvdXxwZW2MgXyDk8jf8ObSvZhldX19cVVdQjs4T1BcW2F+WVteXWBsf390aGBiY3lxaWpxeYZ5c3hwc25tZGJeYVdKen2Ge0lVS0tUW0pLS1dUT09SYlRQZGlygpKEgXFqX295fb3o9uP/0ZuemaCNi5SljoKglZyRm52bl6CYjYR2anF4ipqFcHp5lXtoV0VNamJnbXZ2gXqKkImMmIWDg4mOcW90gpqUnZ2CY09UUl5wfG1ubW9lW1RjaG1hWllhZF9daWVreopydn5vcYiIdl1idX1wcWp+doi9y6eIiZGOh4uZq7Sylo17hJKPkot1dXx5aFxffZGkoaWgo7SXkHN5gnxxaXJ3bW9VUVFGP0pLT1FRXmFwaWFsYUtDSWBxf5WonpegoqelnKaquaWHjJSIiJSXk39/g3lnb29wa2pdYmleaW9zbXZ9bWVtcXt1aXd3fpGFfX99gI6JhYODf4BkTF12b3aQko2OkIqCkqCnkoSEgoWRh3uKj3RweYmYl4aGd3+Kh5KDkIOPgnKNkpeSi4eRmpeYfoFobWppbHt8dmdpamJsY2NlVGtlZHZvYHeAgZqrnaqliIaTk5mdnYZ9e7eDdnllZGtnaV1lc2+JmIWLjJaPe259lYmJk5iToqWhkoaCdXl2c3qBeHl/hoyWnZibnJl+eHt9hIiJjIuHbWNjXmNyb4Svu+Lq4N21lIiRg4dvYFBKTFVhXmN0cG5rVlpSSFZ6h2tsbF9idHV1a1tof3OBeGVobmleZFhWakZvZ4hkOkdIPWRfRUBUU1lscnN0eqe6vrLEuqmZjZOpqq+gscG3kY+FnKadp5qRmaaXpLuqoHp/lIyQmJyIfX1xdYSRmpZ7cnR+aGJXQUdYaHJvcWpufImQfYB3cn+Lj5JtgIWCgmdmcVVNOUpgdoWEeGxlXlpjW2FoZmloXkdeW2VfYXJ6in53c2ldcoKAXnCBhXdpdYOGn7O1mZScqbSdhoaKioyCbXSHiJKLkYmBfJSLamN4o7GsqaCWmY6Mc3h0e2hsc3dUSkxGQk5FQU9IR05KaGVaYVtpXVFNXXubs6qKlKCWqZ6ZoKWvu4l0hIp9jpWQjouAdnR1eYaAcGhybmVsZG5ye3BoaGhud3hucHJ5dnl9eXuEg4KDgYF9fo9ueHZ0hpCFiKGjnIiLqqmYiIeGdXd7dIaSeniAgn+Bc4GBdHV2e4uOenhtjpean6GejoaTmoWDj3xxaFZtioVxaWhUYoJ3gHJ0iXNqfXVud4+Ffouut6KnoqyysZebgnNif3FrcHllZWV3XGNrbYWgiIuIhnVzdXd8h4eJiIqalpKSi3t9hH2CkJaShXqBmqiSeoyTraekkH95dZOcj3VtaGx1dHlyg7msnJufypiKioZxbWpfXGJqc11+iH2Ph315b1tSXXB9dHV0ZXx5e3txd21yc4CAc2N6bVFRSl+Jf4l1j1FTXG5zem52ip20k52fma2Kn7a4p5+Zmqq6u8O2oZiPiH6Ll4exrqGmpJSQoY6grpGNiXp2foF/hm5hcmpshZOfjG9ucGphYlFOUFlbbmhnY2ZmhX12fGppa2dqfnWAf2BkSkpKTjk1WniGgHxlaXhhVXNzam9rcmVeVFVUcGxib4+llWl1fH1xgHZ8h4eaoZOQhJ6lpIp2ko+lo55+h4+KiYZ0hpOdrZaep4eQp4ltYGeXysCqsKualpaFdnh9cHFiVDk+OjYzPUA/Qz1AR09fXVZmaGVpYlpufq/VvH99mIqMiYSFlpGkhWthaHaLlp6koJiKi3yGk5SHeH5+b2dbbnVvZ2ZlZGRse3V6d3dnaXV1f310dnmDiIunm4CLi5GPj4R+n6q7m4uNhIV3goWAhX5wdXh4dn2AdXt6l4N4cXF3hYptcX+RjZ2hm56UjoyTipeXcm5yXnlyenNka2ZueX2BgZWPloF1dYd6in94maLBzKussaeamIqGg3x/eoONi3tpaXlofHyBfnyHdnh/gYJ0gX10gYmHg4aQe4aPiY1/eIictq6TeoKEn4p6mI+Pn8S8ppOFiZOEcXBkg32IkIeFl6ONhIuXfoF9fGJbZWlzcmFfU3mim56amZGKbltgc3d/aF9iY2Fncm1vcWl4jIqCbYJnWFtie5jDmIiHemxrgIByd4N1ipOEj5mKlIiEiZKWoJGjus+3rqONg42KfoaUi52glp+gkpOffoSPnpyQcWpiZm95amNcY3yDkJeMgHt8bmtjUmBSW2luWV5eXWZqYF9udGFoeIF6g3xqU1Y8LzlVWExjfH52eXp1bGt8gINvbYmAb2lnWV+Dg2N2hp+ofnWKi3+BhJeimJepkICLep6RaXeZgZqak5Wim5SdmKWonaaiiomLh5uokndnd2uFpa+0tpufrp6If4F8e2lYTT40KS0jKiY3Oj1FU2BeZneIe3F6al9fh6uLa3iDdnx1gYOMsqqEfXhqkaKloYaSmpWNg4qRlqObgIJ7c2loamhqb2NkX19zbn2Ee2pzgH2BeHh2eYKInZB8kZSSlZKMhYiXoamcjIGCdoF2jYqMiG13foGGgXt+gYmfkIV2aWxycGZ4hI+WoI6Lkpuqp5WBlot3YV1nZGJ2cG56go91goeQop+XjIaEgHeSfo2emIeTmLCfh6CmkpF6d21ycG1+enVqfXR5b25ecoB2b2Vue312gHR0e4V9f4iEioOGlo+LlLLQyqV2c3iQgYaGjpShxNCwtqCDhYqAd2uCk5mXm4Z6i4uFgH13eHJwZllggHRkbVlVaIN9enxwX1pDTGl2dHFuWl1mV2lxeIF/eXqEgoJsbE5NX2qGpqymg3yBhIZ7hH97jn6Hi4iGiXtxc3WDlq6viJaPl46XkIeNi4GNh4iUhHp9k5alqqOVi4+bhXVhc19gWW9zcmJsfn2NlJSpsG17a2BXYGRhaGNhaWBqdGdqXWJmZWmDmIFnVlZPQ1BbY1xiVltkb4KHlZeFiYGEiIuMoJCCfnNobHB3cHd5iJSTgoiSb22JnY+FfYB6eGl1d3BziZWUj6KkqLCoraKds7aklYqKh3l8mZKYeXJ6enKAo7Wqi5aypYaQlJCGgW5YMyojHSEhKjMwOUhlY3SPiI58eIKBgGFNaHpvfX6FjY+dl6S2q5uBiIaUq6angH2Pl4mHh5qps6eVkoBvZlhbZW14hHBeanZ6fYiLfXx7iH15dHt8jIyKgIubmoeChIGAfpSgn6mPjIhzfHZ4hI+He39+goKCjZWjlbOpj3FseWtfco+PpqmZiY2Pi5SNiIV6bWNgXW9qcoCFh5eMint+iZidr7aklYWRi7qCkZSij32NkIyGmZWHeHxuU1ltaX5nbnJ2c3doa29xgHx1cHN/fWdfZ2pzgIZzfIOLiZiNmqO/xbjcfYGCfHt0dnl2fZWcp6usp6yNhYyHeIiShIORg31qZ3d/eXFtbWxpd3t8Z1p0ZUlfZWBgdGtUTVRTZnFcSFZaVG9eZ2uGhnV6dmdaXmFgYW+Hnpyutb+3q4qHlIR0eXV/j5WQiI2BenhlcHOFmZN+iH6Femd4h5SBfY2NgZSMj4KKlLvAvq6QkqOLc3JybllueIB9aXd6gIZ5cnGuaVpOU15bWWhaY3VzaXBxYl5fYG5/b36MclFDQU1Yfm97dXJ5cWV3ioWmp5WVeImSjI6KiGt5cGtmZ2toZXVyeoRxb3BkZHaId3RtZXdwZ3lyboycoaOxprGyx7HCpIy4pp2Oeoqdo6Saf4WEhX6GgXiGpJCNq7ubhIqajJiYflM+LiEdJBgnMTw/TWdni5KVgn+Dip+bjnd5eXqImJuWkJqalpqbjYSMhIirnYiBeX2Cjn+ajqXBk5yqhm1sX2RjX299WF92dop4kJFgeX1+d3RyhHuBiH+MpZ6Vh3h6foF2kZeEj5uJiIOFe3d+fHWDioCCgHyNpsGolYaEZ2hrZ2Caon6Yh3mDh32Bi4SGe3FuaXRYanZ7hoqOmI97iZOXj5SmtsC3jYqb2HaGhpuGeHRtgoOCgIyJdmNXY2xsfYN6hG5rcWxze290gIWGfHt1Z1VaXGJwhHmKhoKTt6i3mqiVe3ZgeHiOd2hpcGppaW1wiaqutrOqq6SIh3N3iHd3c1tjcH13eGhlWHOLgGhfSlRRUVRTWF1zZldUaFtpaFNGSkdnYldtb2h4bGJpW1lXaWqKpaOio6KVp8CSjJKKm4p1g3p8dXh4iIh7Y117inZ4fomHjH14ZHqHd3Z8h5KWh46GgouWs8/JroyIhomDcGl4c3RncnV6f356iHNpU2NLRUVnZFNIV1xmZWpnWl5jV1d1hYd5eXlnXFZVYH2UhHuEfXRwcHyDipV9gpJ4ho98enl1aWJaXVtramZfXGVib2NlT1Nwa3N1jJGNe2x4hY+aoaqtnqapr6mrtaKYdH2GhIx5g6TLvJePk4eDgoKEdHyHi5Khq5F/hZOXlKKdWjs1KSknJSszO0BFVVd1oJuCmZyUt6mUkoV3cY2aopOLkJSQhZGGhYp8gpqRhX96gn2ChI6MnKa7i4pzbXBtdWxRTVtRaIyGlnCOgF5tcHZ6cG2CfHp/eoecmpGJiYKAg3WKjX53gpqWnpmFgYV8c3uEfIt7c3qhzat+hG5mYl1jc5GOeohvc3NnZ3SAmoR9fXuBsJZ3iJGOq5CNm6OjlqCcp7mqsseUoHp3d4Z2dXF3eHh7f4R7hItwY2dcbGtxgH1+f29kaHKCa3J6gHxyamFdYFxYX2ljhqWnla7Gn6F1eXaPiYN3j5muj2p1Z3B0cmp7iIOBj6K8x42QenJeYm1YYWdscW1rW1Rpf3ltYFhhcGNgY1ZWXHNqYmFrf4JxaWJZUV1eYmhhYGJlbGxwbnZwi5emmaGen6aaqpKSpICSlpB/gnBlbHSinoF1Y3KAgn2Fl5qOhoBndYiEgmd1kJ2FdYGGhI+SmpukgZKFgHl5bnR7fWBda3GFbWl+bldWV0RAU2ZVSUlMTFpPU1xoYkxPZZmTi4ZobGxobnN2eXZ9a293a2t2aWZ6iX5/g3t8fG1oWV1UTlFKVVZZWlJfZWhaUUlNXHdzeXaMnqGMgY+So7O7xKWInLOt2LeOmISCfoGDjX2KpdXCipGPf4mJg4SCh4CIcn6Vj3qBjpmJlohjOTguKCk9OzdEMzU2PWGgj22DkI2crKWLgoN6i4qGlZB+j5CCdnd0d3WFlZOGen2BgIV+g4+TpKqDe21mZnJ2dmg+RVxsdKylbW5cXGttfH53dHN+b3CAkZOejYqLhoiIcH17gYZ7fYekn4+Sn490bX6NlnN7eYSYfnh1cmxqY3GAhn1vcW9tb29tdIWSjp2itZjGyIRjeHGVuLGtsK2csaWWrKSdmI6cgGlqfHNudXiCf3+KfnZ0fHdpYnJ2gHJlZnd1c29tbnhvd318bnuGcWpqYmFld3iClsGri4N5boKQfo2ShYibnLOflHJkcXdsZ2RbZnV0iq6rioFrW1xobIFbVG1hWV5YZGthY2NnbXhya2lbUVNWXmNhXXCJjYFxYV5TW29dWmRkeG53gHyBdYKPlpublJKeq5iUopiRkIuIlop+g3pukK2TjHxnVoSJgnmRkoqLf3l0fpGPfI2Rs5aAjo6MjYGJkpSEnpF/cnZof3KLY1hufZh3f3RqVFhNQTBRYVQ/UE5UVlFSV2xlYGZxnI50g2JmcWdogIRsboN6e21qb3hjZW94a3R+dHRvaXRlZVNRTz4/TFpORkZSZFRRV2d2d3iIhoyVnoJ/iY3fsKzqoY+4srinlHSOeoWLkZKCjZrJzKmNin1/h4GCdHWAgZF6coGAg4aIj4d4fHlMRT5FQ05QWWVKPUVQX36NfXBlcnyIlYaLiYiEkY+cioSZmYRteH97gJKhnJR7dH2AfnV2hoWLg4CGfmhpY3Z0Z0ZXdXFpfGZaXGBseXuCi5GCeXdyfIeOi5WTjYCBhox+hnR5fIWGeoqKf4yrpINvbnhpc3Z4c2xpbmZzdmdyk3+Ok3JxcndwfnyDg4WMpa/Cvc3Fr3pyZ5vE8LCMjZiPiYqSnYyQb4GptI18gXRudoR4fIZ7hnJ6d3Buen53coFyaG90gHhrc291en57f4eHcXt8a2V4g4iWvqlzdH9/iHeHjnh8Z3OAk5aWXmBleoBydWZqgoCRprKmj3tpcWp+knVcU1FJWmdwVFdhWWBzanBzXl9PPjxTXmNfX3F4YldcWE9WZF5pcHWPm4Z1fJmMhIGAg5SWm5ecmpSRi4mTmZSXsZyenod1bWducGtrlaSBfo2PlZSEfINudYqAjHh7d3l8go2JkZGHfImZk4FraYBwfX1ccFxdfGdwZGtTSjlMUmdhVlFfWGBWZGJ/eXtsWWJrgXuJioKHfmR6mo6FeImBcXx7dWpzj4d7fn1sfm51fXlkSE1SV0dDUEw6QUlUSF1sdnuDfnmCcHJzeImXruvJkrWunLXSvYWSkomAh4uTioGAs8GqhYKCeol6gIp4Zmx2fG1yjZiWi56smoVnblhVWGBZZmVld1pOU1xwdFRrf2+HhYCCf4uCf4SWgXx5hJaHfXR0bn1+pcetkHNue3Vxc298f4h9dHiGf396aV9YVWVtdoKFdmJmeH2Gm46klYyMfX6FiY6SjZaCgnaFio2Ih3tyg4B9god/doSQcXh1cGVyfnVudHR8d2NeXnl7gHl0bXh/dYWBhIV8i5KUkonK///rooNsgpKDm5qco4yChY2DnppxdH59cWhxbG5jcmZoeoyJfYN1b3d2cmdzfn1pWGR9e3p5cGNxb32Rl52BmJOIhHNtkJWvh4CEd3SLiX91Z2psZm1yaF1cV2x2gmVkaHBwgKDEq6KCb3FpbXVvaFc/VWB5gW9dVFdXZFVTV1VeXU9MUGBSTEZSU1VeZVxSU1ZjaXGAhZyvoHRwjYeGf3qMk5aOiZ+YjYmPkYGVk5SxubKyuo5qX2ZneJWfqXt8hoKIjop/g3ZvgoiGhGxpc4R7c4+irIFviJSLeXBlZ2F3cmZtZFVYWV9gaW1rUVp5c2Vtb2hnZGFpamtgYFNgY2N8jpOivrCNb4yLm5mIhXyMm31+g42HgnZ9d2Z8hXhucWFeV1dgS0JMU05MSk9dcYWIh3V+gHxrXluAuces8segl5OLp8bBmaSrhomLhYl/fHK3jHVpeYGGinV5fmxcc254dXeQqamXpK6Li4WCbGFwf3J1eH6KfXlgW3Z4aVuAe5KLj4uQj319d3d2bWVwfnlxeXJxd3Sb3MaEem1nYWhuaHhzgYh/eYOXkX9iUlVweHx5lbyKi32Ad5CaiY2Nl5F8joZ/fZKZm5SDgpKGiJCIgoeJhXuDg4aDgoF+inpva2x0dIN6fH9oYV5vjnR/d3N1f3eCk5qaiXaHhouRmK/e/+7ZtXJgfX2Jjp2kjoR6gHmRgX2EZXF6a3tyZ3yAaXh0jZ2ZkISGcHNpYWp2fYB5ZHBmaGRbXWVocXuMnbWkcH6EdnWNmIuJh4WAeHx/dnJgWl9YVVpaZmhXW3F/aWV2d3t/hpWLkYhtZF1dZFtNT01saXhsYU1SWGZgWF1ZU11WVks6O0RBOT9FTU1SXmhseXd6fIN/gIRveIx4dYCHhH2Dj4OCjo+Ji4qYi46PpcP11bbarG5fXHOIqZh/gYiUfoODh4iGkHmMlIR/c4yCiHR6iI+Zim2ClYZ4cmpvcmptcG1ga2twZmppX3eGeZqNdnt1bG1daGBnYmZkYmVya5ampbnrrot8h5Ssp5Z9aJqijo2ntKGRhYRwapCQlnJnVl1hVEtQR0BTUUE5RoGJgHaGiX11cW5saI/Iv4iVm5+Xn4+RqbOZqKiFiXd4eHNudYWIe3V1kotzX3FzZmlyYm12hKGmmJiqj4WVlZF0ZXaPimh7mr2kkn1mbntyXnySkImKiJOFfXhqamxtamdoa3R8cnFna3emr3yDfmtWY2JsdXiSl4WCj5+vlFpRa4iXmYGew6qjkYB8lpiEi4d/e4WIiHyGh5SbmIqOl4uPnpCCgYuLfW5zgo6UnpmKe3h0c3t+iot2bW1gc5efiImOhY6JlpajpbmReH6DgY+um5GPra2IdHJpdXuClZF3h4VucnhykI9wYmptbHptcHpoeIJ4coyFhIF2eGtnY2xteYF8a11SY2pnaHV+iJOSu96ZkqJ8gIObk5mlmJCSg3JqenlgV1ZRSU1YW2Jea25uaGddbHd1gJGUnH1YXlRdUkVTaWtcV1tMVVhaXEpTTklWVEdiRS8yQDoyREJiXmhpc3Vxe5OgoZWRg3uRj4KJhI2Ufm5wcXJtf4uDlpShm5Gz4f/XjpSJcWxsd4a5loWdioKHg4ODgoqmmH2He3JefXtoZ25rbXF1fIqFendreHBgXW5zbHZ9e39xen6Hl6OlsZWDb3J4X1VdaGdyak5hb4R0h5Sgsd2FanV3g5athXBljaOTib+yfXCFj3BwtMmyiGpaW19RVVFJS0lPU05qjZR8bnBsXWt1b216iq6jinZ/k5+bjHCCmpObioGAeHRzdXiEjYN3cXNvbV5kc21uc2Z3coCDk5GOkaOQq7eyiX14e4l3XW2Vub63sJOHg3pmhZqkioGEhXp+cW51dmpnbHV3dntqYlVVcnJvdH9wc2hiZn96hZ2XmZ68mKeXYFx/jrCojLLCwLKYhoKUlpaVgXyQjX10foaKioCBiYt6gJedlZSKf4mEcHh2fY+blp+QipOQfXyJpZFuc4m2s6jG0rqXjZabjJebool/d21ydXOJjKenhHaFfXpzfoqFiXp1eoWOgoqLe5eJal5gf6B9bGx6eZF7g4B6dotybW59e3Jyj5h3ZGZiYnSFjICJlHV1qqivy4B1c4WRoa6knp2Kem1lX2JaW0dJPGJobXFzfmx6Z1huand+hoiEjXRTR0xKUGFnYFVUUEhgZFhZQ0NBP1M+TUI5NDY/PkRMWXCCeG5vfYONmpqEe3OPmp2TiHpyg4iAbmhiZ2pld4esuKqcoLOjf21dYW11iIpmdZqTiZx+f42FhICAhZWmiXd1e2h1dW55Y2BiZnyMgoJ8dW6DdXyAfIiGh4Z6lpR6c4qcpK6uk410aGNXT1p0dm9uZGByemx0j3Fqb3p9em1kXXB1bXqRloODj2lZTHJ1Z3qRxsp7aHRqY1pUUFZTTVdYZIBzm3llcFlPU2VzeZWigHd7c3iIj5yNf3qMjH5xbWVZZWZudnx7g3xwcXBufH1/goVqaYB3d4iViI2Mo6m4tK2RfX2EgoBsc4CmsrnSx5p/houKqbCdjYV7anNobHl3cW9nd312f25cWFNgYnN+f3FrcXR/hYyXoKKIl7OjinFegJOPrJ+En7azoZGDgYCLkJmClpmOg3h0eHqEdoOEin59m5mUopyUh4p+iYJ4jaSmubSyn56mjHupv4F/t82+oLbA3/+qh42NhX94dGdrYWp/cY2GnKWbnZ+VjIJ0dXiChIF1hnaNl4V6g6CLU1hSdZZ7cIZ/hIOAgHGOinp9b3Z8gHaCjXdwdX5/iZKNjXxsdXWYptOpgGx8g4GGhoKAhYCDgXJfXWhbZltfcm6ElKOXfH1ya3NtbHWEj4mFd2FNUFNXYWhuVFFVXV1hWFZgV0hCTkdLPUA+QD5UXEhTdIF9eGFsc3ODiYxseIiUkZaZlHuGcWpvfHVtcnKBlKjPzJuOkm97bm94YHKDioqTgISViYZ+jYB5dHuCf4iAdGRxcnFnZ3JscHR4eoqUjoOOg46sqIt/jpmPkIediW11f5qlvreOlYxlVFFYaW12i3Z3Z1dTXlxtZV9vcYZ5d25oaoR4gJCGhIhqYG1qgHNqeW1qcXB9dHR4ZWBdaVhJWmxuinB7bVpbYVRUbHR6oZBka2lzcXp5e3uIgIeKgXFbYWNfY2yDgXl1eHB6gHqBko+xk2pvaXuAi4J8jYibq5ilrJiBhXd1in1+cp2xn8vUqoKMko+rq6SWl4x9Z3BydoJ2c2hpXmJxallRXmhgZmt9f3x9eHqHeIadn3Fxf3RrbX+cg5CYkoqYqamci4mNhYKIe4CVmY1/fn9+fXx4gYV9eH6Hk5mem6WPqJyQe5Oxw7yqjYqKtM6ueXR5bJCokJKdmbSrs4mKkI6Eb3VydnFqeoSCfZWWjo2PtcClem+KgZCahoOJdIaJfHNriIpgZl1icIKKg4KJcn6Bfol7e3ZaWl9pb3x4YoN0gKOilpJ+fH2Mf46w2r2UcXpzfIGBf3h3hZGhjnt7a26Gd2x3iZ2gop+XhXN2d3lqc3Z+gYN3dWtrYFleanRuY2p9aXNwanBkS09bWElJRD5WamxsW0tfbHl8VVBeYmKPrJKMloh7kpqbdXiSiXlyfnt3cHqRmqi+hW5hTmpxf4J/joiDoKqTkZ6niXV+dYGAe4aFgXKHg3d/gHV1fHx3g4SEoKWcnYyIc3+LhHiLmJCOmqaGZnqMhoe+tHWZjnBqaIV+i46Nhn1+aWVsc2h1g3tvY2Z3c36GgWVxe3aBhm5jdId/YWJvc3p1f353fY9/gGx1a2Flc4SlnIZtWFdmXGBicG9+aWxYW3B7eX98g4ePhnWUe2doZlVbX3+MmoJ3bXyDgmx6dp+GdGVva3uPh4SHk52bjouLj5N4d4OokoBuf6CEiKOUjXmDoZ6rs5yEeH97e3N6jIZ0cGdjaGtxdWFse3RwfYt+hpaRg456d3t1bGBwYF54maGEh5qalZCWpaKKjZqNfHh5jYCDhHqAgn+JiIF7hnp0fXuEjZSmrsS5sayDmqKLeniGmKy2xtOXZ1trhZGKl6GTm4Whn5efioeIh3F6fX91hYB8iIyaio7Bw6KZiKCHlJKGhH57gnmAeGhvbHJzaWtnfZOKgYh+h3t9e3Z8e3tzZHqHlIeRoZinv6mfoIeNr7CPj8bY0Y54aG2BfYKEf4ByiI58doaIi7KmhIJ8jJiAjaehgHp3d3Zwa3GCjJqkkXhya2eAcnN4eWtvkG9kdnNdamtiaGJYW15laXBeQjo9RmVdR19ybo2Lf4GTin58e4SLe5qSlnVxeXB7j4d4ZV9tbmJhYXyien6RjIyjno2KkpR/g3t0doCIlp2Vl66ajZaFio2KkZGBjH2Le4mLa3SJj5F+iZSGgn51f3JpgI2MeoOMe5aIgYRzhoWQnIyWmY58b3FwYoWol4Rxb4J5j5duZWtocmh8d3t/fm5ddoKLkJ2lrZqbomthW2qFfXR5nMbKr5F9bmhob3B5d3J4dGpqdXRydn5vdnCBjJx1cnlsW3lleaSxo4B8iHt9dXBvdWxxYXRzkJ2WiX6HioqRmoeAiHB6fod6g3x0dnZ/kJaKdoqOmLm7pod6dXF+dY2flnuAdnRubHd2YmyJjoqOlpGZk6OZk355bmRjWFhWaY+hg3OAho6glYCKm4WCkZSDgYuSi4iHe3V9hIl8g42Ui3dxeI+OqaSwxcW3pId/enNydpK3t6isypdqYo50c3WIloSNfpmpf4F+gYN6cG+HioSBl4F/fpKdnaqsvMSZiWyCi2+DhoONc46Bb3JsgYyFfoV2b3SDhaKptrihoJ+lk6SflImclKWup8ilh4ebj4SrzqCctaqkkZOHg4uLjYZ/gYF9bYyTin+Zv8iciomGiI+LgoyWjIqFmI55bHqo3//LiXyAaGpudJaHYVdyaWd4eX11dHp1emBgWE1RUUVJQUtIRklHVmF1dmpscomPeXeHq72l2bifgHVoanB1cmNcVGlyYFtjf52DjYyPlo6KfHp+ho+Uen+BlKuqpafFu6iVmJqYmpqbjISEiouClJB9b5iglYZ1eIN+hHFbZ5SVf4WBbnyGho2Mi3SFcpKpsqKriWJhXWxsc4GUlZCHfoSSjGlod3WBdHN6fmBoeHmEeJCnvLe0uaKLUVVed5qSkYqBpqSWkoqEgn6Hjo+EfoKFd215cHOEcXV2gJejlIF0dmZfcmp5h5uJeIOBd3d1a29qcYJ5c4ukxbi8kpeOjY6Qf5qZgpSOfICGenp2gHp6fWxrdXBziZKLhIl3bXOBqa2ZgIiMiXtsYmJ0c5ewoJqMlKuVqqaZlI2Og3JqWnKDiolwbn97hpKKjYWMe3B+iXqIk4SOg42GgId8ioODm5uneG+BjqWjkYJwjXqJhY+Fho2Cip+ko42WhHOLempsZm57l4hwcHh7dHiFioRldXyHi4GhkGt2fpGhtpqjiXFtbIh+b259in1/wXNwc3eMj4uQmo6MpamdrMjh1qaxmJmuoKSRjZWRlJuIiHh9iYV3eXqMmpaalZycm5eTgH17foCLj5aGj5KZkpalvpeAdGh2iJWfra2lgYGRhFpnhLbpxpJxeomCamJaY2hZanaAdniAendzeXlwWFlESklJQFhiaGNUUmFlaGZxXn97hoqGh5axxN76saCadWl6d2dgY2hYSlFZVGZlfImCgZCPr7qKg4+XnpaVn7Oxs6+opNDLp5STjJGYj6KTiomQj36CkXp+jZ+PgnaGp5Z/eXKTo4yBeH1zgZGsr6und318qsba05N+YGNpZG14i7ablaCIfHiMgnKCdX1vcnV4cYGChICBpLOvu6++yoRIXWN6kqySiHd7e5OjpqmXjaaoqJx+hZSEcHKGhYZwe3GEnYqBen5rVWRvc4l4lItxXllobGFjaHR1iYmLlIi8t8CYfZSQhoKDhpaFqIN3fpGQiYp6Z2Z2bnZ3f3dsgZKcl4hzcX2PkouGhX+TjHdydIF7n8Wgi4eOlZ2vnIyblJmMfnZ/fJOckHRxeX6Bk42Bg4JxaXaBiJWflJZ2gn+Nh5uzmZCesrl6cnZ7hX5/gKavjXZ2hoeIioqFhoydh3dnipd6b2Z0cHKFeIOFe3dufoScl2dicH+hlot6j4BmhpKWj4x9knVvfX99bXGIknGRcGx5g6Sfh5KlmqCcrp+cnJiJgYKGhZqLin9zdXl5hHtrb315c3F8dISYoZaclpeXhYFxem9/eX6NnpqPgYmVeYZ/dHyShXyIepzD2pmKh4aAWoOXrbOCg3SJl4F4ZldUcHVyhZN7c3yFmHx2e2teWkpTTmFjbHyAhnFtb21+cG14ipCViJOXlM619f+Ea351c4CIf2lbW1tYUlRqe3Jve4J5h4q0qZCRlK63vbWxsqS2uKWfxKyNjYiEg4x8hYKFmI6Bd3yGfYN6hn5+f4aXmHxrpr2deXddenGOzN7Sn5yihYuztd/dm4hzbWZrdYaOrJmKlpV4c2+Emnxnd3OAfnaRiZ2uj6OxtZGrzayRXVNjanuvtp+vlIF8i6zEuamrucaolJOhmo6hjoeOf3iLeZCPdH1ufGxkbGdtfoSUlnRnaWVsW2ZrfXSTmqeSfJelraJ4e3uJhIuNmpWjfIWOlZWWmXVwXVVsd3aLgm6DpJqGgnZteXh3gpOQh4yZlYuDd3SUrJuLiY6TlZqYjp+cjXtxcHmHnYuOfnWGfIKjnYV5bXFqWW2Ema+Mx4V3eoaGssWah4mMcGFqZWV5cYGDl6WVfImCfoSRloN8hYNtV2yLj4VubHV/gGl7hYV2Z2x/cXt4c2xmi5GEn4qLf3uSjoGHjJWnhYN0a15zZWx5bFx4e3mdrZ+mnaWZnYmLi5aPj4J4d4GAgYeEbmdvbnZ3dF5sf29udnNzhoqMgoiMhoR6bGVte3h5haWZjYqJd4WEl32AjpOqhZidutbFlZRiRlR1gWd/gnl7e4V0aXuZg2t3dI+Kk4RybXeMhHp+aG9fVFtcZGZ8nqibgYqDc5iLdYOgmZirnL28/6ntz3RqZ36LiX9ydXZia2xmaXd2dGxwf4qQoKeFmKe9v663yNGVp62wqqShkoiCh4iDeXJxeHyKnIyShH55fXN1Z254iH2LepausZB/dIOBdcT237WSkY+LkJqmyc2Ih251d2hscHZ8fYiThmiBf46kbm15i4ydlKazubSwqp6wiI+6qWZRXmdnitKysNO4uqWZqc3Y39G+vaCNlq2Wrc6vkJeKg4Z2kX5zf32GbXpma21dX3R6YW5zbmtqd3Z8fImUj3x4d4iShnt0fYGOioWNmH57kY2Hn7i0dIB3Xl58gH59h3mDnY1zbXJ1fHCCnKOVhp+qnISCe3d7e3+Oj4mHlJiOkYmHeXttbIqLcnpxeYyGh5+an4x/dGNidGqTrp+seneEe3uLnG91dHRmZV1qaHyQkHh7hZCAgICBjqiqhoJ3VFhogop9d2tlfIWFgGx0eGZsc29eZXh6d3OOfYmbp4iAgpaThH2JobmhloxsR2FeX3l9emp1eZuSl5aPoqSympmGenp5gXp4eYF8f31seXdnZXBvb4B6e3hycWyAenR9jKOCh4t3boJ3gpeQkoqasLidm6OwsLCrnL/T29uxpoR5eH5oeZSMcXiGiXdycnN8iqGihoV6jIuKh4J3g4arl490fmxTcH1xaIeqyah2hX13j6KNlbzSr6es4f3wjZyTfH1tgp6IeIB3cnh6c255iX17eoaDf4/GvpfDpZuUlryvzpWeprasppaYj4B/k5iHiIR5eHp4j5SQiXpuY1hkd3VrWXB5jIGUhoiRn5ST3NuoqaOhnJyjpLbDqYSGdXNyaGduiIyNnJmJdGx1f4NrfX+PrLjFqaeqo5V/jI57eoOLcGdmaGmGu7i1x83epJ6TocD007S/t3+jtqTM3Z6Flo+Vl6KYhH2VjndxdnJuZGZhZmViZ1NmYHOBkKaIeYWGma9/gIJpeXGIgZCHh4GXfnWYi3mMvax8dnd0dXpxant9aWV5bmqCiH95laKxopaJi5qcioSJf2pudIB/fZGRj5iMgZCNjXZ6eX2Bd3FndX94sNS7oIdxZnl6cmxgdWl3hHt2bnJncnl3cWxqbm1ufIh4aXF+iI+DgoiOqqpzgGpSdHZ/enx5h4V1cYZ6bnJxcW1oUlt0eYBxaIWVn5KCc4qAj5aXlY6fmKOrnXNgcHZsaGZ5dYiHhJetj4OcobKixZ10dHSIfnyAg3R0gnJsYGxvenx+en55d3d0cn2Adn+QjHqIg4GBhIefoqOpoI+gprXFp9Lu2+e5wfb/13BkUWh7f4ekrbWVo45za4WFh4+WrKSZf3d5jYuEhH6MjrnIq6yLcG6Lmp2FiKW9wKuLfYp2dYyMgay9pcj//76Ts6ubjn6GkoJ6foOBgIiHh4GHdXeIh4R+h9S9lK6feHyks4ebnJierqekmpJ/eoeIiXaQj4J2Z3BuhYmFfnR6bmx2ZV9sfYqNeZKJiaqvoqSokX5/f5uNn7W+2KWSkIp5cHdubWxxgoqSj4+QaYODgXegoKTF2/+Yh3BhYGFmZWJohYl3gGxfWXSZrrKemKWbmYuEss7DpbSooLqgkaSqiXeKg5OaoraVj6yXempkYmhnYFZkW2JLVWxzkratp4l3joS85W5ein1qYGl3fH6MhYOEh6CXhICkqY+Gf4JxhHaEiHeRa3t0enaDlIWiraqfkIZ3ipKJkZybfHqOi3F4jpeRlImRnIV1i5J+nI1zeWNxfXac8a6wg2xvbnBqaF9ed4CJbXl0bWZ8eYJtZnZ1cV5sfnZyd3x3gnyKl5GPj29xWnSZfGV2lIyMl3FqdV9ufXJzeWNaaXlxe3F4fpeer4hicnmTkIKik5mRjcKoimBVd32Fc36GgJaPkaOShZyZiarKo4F0eX15g3Z7aW98cWpWanNqaG9yanhtZmdhZ3J8ipSLf5GSn6KPi5KOkZOFh4eIqLjl///c3KObyuyxXWJzgYeDmqm7uIh9bGh8lZ+RiJSjp5+ToZGUm5OQnMKe6OP/296MeYqXi5icpKmgqZuDoZtwdnp2i46mu9m0nJnEuq6Gh5COc3qEg4F+gHZ5a31zfo6Xh3WDlHt/gZORg4mJjpaQnJ+gkbSnfHuFeYSHh6ObkoNkcmxueHxyc39xfHRZYXqSmZKhrYmho52Rpo15fmxweX2ZmcvnnoN7goV8hYSAZlp0l6WtlIF5dXiOpKzNtLbY5aqrfWBdYGdaXl95iIJ1a1VXeo+MjIyPkXyNkYyaosGmm4qMs5GSnY17aXSCfYCbpaufnbOOb2d2YWJWS2RlZ05jfYShx6+iZnWBiLjfcFVrdXRtbG1/eIKTiXl+gIh0e5ahp5R9e4B1ZoCKgX1kb3qIcXaRnqufioeBiHyCjIajwbaqjIF2dYCHhYiIeImmf3yZjo+ahnR9gX1kfoCMh5CFjYOJe21wdXdwfH1jbn5yb3l4gIF8f3VoXWt+hYuEb3J7dYCQjHV2Zm5XfYx1ZHaKlZGDcm9qWWdmcXRoZF91gHhpa257f4mggXSBamqBobSNjYiexq2If2B1lL2YhHd+koOKjIN0i5aEmpqXdHBvcn1zb3p9coZub19PW2JvaG5mbG9eUWdkbXONr5COlqCxnoeAgn19e5WYkZSXwv//656tm6GeiGJWg5KQkI6Ln4eQdXiGjpOUiH5xcouQlaWvnH6FlrPS4NnW3+GPuqiNhZGBobqin5qPj5KppJSDi4mWnaWfipOPkZ+ekoV4cGhxiqCTiIiMeXlqYmhtZXh4gbiggISHkpN/bZGOl5OdjZGPlpl4fHx4c3Rxip2LfnFwY1pic4GPjXyFfF9yf46do829g5aYeZrfu4ptY3JqeJicv9Gaf4eYhYmUjH53cIedoZ6Qe3Zsd4OlpKi0mJqLg29qcnVxYWNgWmh1hWVmWGB6haKTf5iPenKNrqWSssWmjHqZjI2Tj3t0ZG90fIiQnpuinoeCbXRrXVdRXmtsbWyYo5KMjXBgcHdzl6uHZmBUd4eLa22Ae4CDfXJzc3qBnLSojXt9fG9zUGBqZWBugYd6iJCrmI50eYB4aHaRhKTP1Lx+eXR/f3x9nIh9h3tseYaNl5KZfWt+eXdodYCBjImElZt0c29lZ2x2dGtpho+LgHeGmZmRe2NbXXKLlY51fYR8ipeEd15HX3x3coVxaXiDinJ4f45WTGFrfmBVaYadgnFeZ2h9iZJzd3p/ZGp9pKChoJXFq3mIgINzc2x0bn2MhJSqinuNl5iul354aWt9cndteYF4h315ZlNTX3J9bXNhXWRsZWxxcYiUjoB/ipKUioSDjJmTo7WrpZqln9bVe5aAdF1CYoGMkJSamYmEZoB7jZuboZKVf3mDiJidoMXjqny/093fpYF3e6O0vrGSiI2hzMKcm5qUoqain7SOnZOOjYJ8kY6QiIFybGNkXXeFnrChl5+FiXp0cWVsfH6Lq5yOhHKAf32GiXqKlpiFgIWGmIt4dXN2a2hvio2CZXB5a2R1gpN4b21pa4x+f6fz/5tugHKApLWigm92bm55gonP1ouDjIiIno6Bhn5wfo2IiH1zfIB6d3OIfXuOgW52hGuAdFZid2thY2t9c2FVUWmcinN6lpyPfXaEkoafwaF9aXWFmpONhIJ+eo+Rd3h+fJeif4uRf3uGb2Zpeol1c4y3gFdSW2lsamVxiHxhU2KlpZ1bbmJ+hXiGhH+Hj4StyrSKa3OAbF1OUlFZXWxvd4OjiIV7dmt6iX1naZiSp8/RsoF8boR6e3uKfXd6anWNipqgmoZ+c3SAemZ4i4qVlXaLiX1sblppeIN6cHWOrZWJgXiEn6yDcnBhZ26Fk5KTkKCTe2lYS054knZ1kmBbamZze5l5l3NXVGFeWV5yfoF5fXdlY3CFm29qd4N3ZHuChafGy7eQgZiOcWp0c3tshnx9gZOGf46ajImFcm1fa2hyeFVrbnqNhnlhVltgXWplbldlbG5uaWt+fI2MeXZ5fYCZrZ2EnIqgusuniYJomJFqaVZPYYeLjG1rfo6UmpSAfX6Hj36VkZiBfIuPm5Gi/v/spOCnrLymlJWpzcajqpKXjKHj+byinbewxKWl5KCehHN5foqSmKGTYWNfXGVpg36BmJiljYCWhG5yfXpscnyCdH2GgX56enyCeX2FhHV3fYKKiHtqYmdoZG9+fXBcb4p0YWR3amRZXmeDlJqXir3OioF1b4OCc2pre3Nrb3Vqj5/Tk4mEhYuai4+Og4BpYn6DfIKLd3BygIhxbHh5jYN/dX+Jd29pY2t3dYN4b2hWe5Sbin+Yjo+Gd254c3uBfWtydomEiYaBdIGKnZV0e21peoqKk4qIlZaJZmd8fH+Cc4FnWWFpb3BtdImIknBBRHidim5fdn+HfpB4fYN7dZKdmoVqdHZzbmZaWV5lc3V1gpd5b21xeXxufHRtfIyMpr2zjHJ4dHNsdHV0amlydYiWk5qfjIFpbHZzen+HfIGJfoiAZFtdXWp9kIdqe5WSioWAdHN1dXx3fG5yZWNxgYGdtYaQfWJNam1maIF0bXJ3d2ePlXicjWFTS1RNVm14dn1yf3JmWX2QgG1scGRng49+g4+4zq6YrpRnWneEd1xmZYSIknFyh4N7dHmGaWl2a2dncmljaXtzZVheTVNkaFxrY2lva3pXcH6Kjoh2cXZpfanZy7ixhJqXjYuKemJVSk9WU1pigpeNenWhkXyMoIqMh46Mkaq2xaOOi6OlkZqrv7/O6IuMi6G8ytDCgZewnJiWsOL118e2tpytmaCtqZqFfHqAipWpnXthaF1ne3V0eXqAm8CcgpCFdYCPgXN4jYV2e218f4eAfnJ3d3VubG5zfn1xeGpdY2loYXSDcmp5f3BrZG9dXWNsfZ2xv7OKhIC7mXyEfG9jbnFvcnBqZHWHeL6Ge4GHg4+QpaCIhXh0dpSMl6aOdH2Sm4SGgYOUglpkaYiLhnBjf4aNgXNzYWiBhpuShqOhnoN8f3l0bXV0b3F5bXuekIB/pJmMfYGFfHJzb4N+ipu+sottc4Z+hY1yXW1qVWdxYmN0inZ0fGZQPkhbWFqFboF8g5N/f4eCiouFf3R2dXhrY19aYHSGbGRuc3iCaW9+gXp5fXVxfYuUlp+YiIRudGN3dW5qanuBjI+Un5uJfHRgbnuFe4CBeWpreXBzamtqaHCJiWt1e3x1eoqKdHh7eGxtdHJ1gIV4eZabg4eFXWpybmRvfnx+c2VqZ253f6GDZV5OUkRaamdwhnuEaGFzfIR+aGtmYWp5e4Oif3mWnZmrk11SW2dzZYGGfp2ZhXV4dHh6bnNvdnVwW2FubWZxWF1lTE5OWWVXVnNWY3V1c2FnbHp7and3cmN5rO3W2aF+e5Z7g4dxUEJPa4dxY3qNp7ithaaYeXWGjI2Um4OPkOH/p4SBl4x/jpCUzfjljo+Am/P/2KaGkp6UpKCquLm+t6Wdjpqalpq0oJWPfnWIj5N6Xm52Y216eIt8iHl1f4SFdWlsgIiMd3J1dnaEanV3b3d4Ymp2d2d5eWFnaGyHgGxoWmxwa3B4foGFdGtjTFNebn2hvbq0lGhrdq+2d3BzblVwZFptfIFweHZiYGxyhoqGl6Stk5iQhJGIl6GNk6Z4d5CdnqmjfG9scGtjf46Kc3R3gYqCgXdfbol3n5KIp62IeoCkkn53e4mMc3lodoOPhpWupI2RkIh4XnF5kIiJm7zQmGeBpZ2foIBqZ2hgZ2VabXJsXFdmYG5bSUtEVnp8gnFoiYuQko6TnXuPfXJzdHhxc2RjYYiJV1NjeoVvcml4f32FgG99nrCmpp2TfHh5ZXVxcHV8gYiVlIyPiYp/eXN4doR4doKBc3Rwh5GBbW1paW2HenRmbWlufZ6Je3x8Z2l8c4iSg3uMm3piX1RyfX2Ic3JyeHVrYl9gZGh8fH19V089QldianiHdnhXaXJzfGFhY11haXFyeYF8homCjo6Ga3JYWmhsZnp3f5OLf3t2gYBqd2tkYmdnZWpidXdYWVtJS1ZjWUNZaG5scW9wcFJbbXZ2foJ5aX2dtL3ijWtZanRqY1tBX4eNinFtdIF/mrrNv5mFjZSVo7KhkbWrg7qBbYKdo4aTl46LiYmRtZ29//++kLCplJ6jopavtaijkKGem5ugnbqkhoR2hIV/aGReZ25jdHhwg36Ih31rd3xrYW90eHh6e3xvaGd3a3aBhHF3cXR1bWZxcWRpdoKHe3prY3R2fnJ8eXlzcVVKY3KZqsm7pIlmYWVhZmtycnd3Z3BwZIuRf3x1c3aGinmOnJ+zv8SsoaOemoB2k4yJjHp9jZCip6Z7aH95gGhkfnBwe3GPn496gnZ1gXR3iol8mI9/iYt8g5CjmZh7gnl2a3OWnKSdppGUl3lug4ifooSLtNapgpOVpLPCs4FtbmhqX1Vpb2xoa2VWYVQ7S1tZcXZyY2ltdZSLbHuBdGp4e3FudXmJf2RcWW1ST2GBf2JuboSNj4FybICOqqOSlHhvgmtkaG5laXl/eIiNiXhye32Ae3d0en97g5OPfXaHlYZoXVhlZ210fXV8eHBwj5N1d4RjbnR2iIJ6fIKQcFdabI6BhISDc29zZWNuYWRXWmJ6i29eTlNVWFNhd4BrZ1hrXmRqcFtaXlppc2dkdIaNhImRtpSCd2JjaWZranx/k4eUiHiEjXx3c2dlZGtpX01xWE1eXV1OT0tlakdDYnF0bG5WYmBgbJqdclhWhYx/iJd0a1tSU0tPYWh4cmx0cHaCfpegocTAi3+Pmpy1ucCmo4VxaYCGi4ehp4aFfYF8fpyxtb66tI2stZt8eHuInLe+tKWLj5mfqK6qs72hf3qJfHFlWmVkZWRgYG19g4uflIB+bndxcXJybnGGpIdpXGVpZIaKc3pzb25sXmduZ3V5hIaJjYxraId/f3Z/loZ6aGGHn6K/47p2cGttWWdiXnFziXl7dW9mjJySkIKMpLO5goCWqq6mkJeRopqOhHyGiX9/eH+SgZzAp452eGdubm6Nent3i5ianIGAeHOTj3KElHB7hZiTjqCun66/nImJi3VvcI2IfZmvn5yZfHGAh5eTi4iywqmel3SEtsvKkoSKhXpwY2toaHR7iWRkd2ZXYGhzeV5sdYKFf3x1ipOCYXNzYHF2hpuOZn98b1FaZmBwbm50gJyMe21qg5KgqpmSd4F/e4Bvcm1vfYR3cneEamh4gXBxjI6Dh4iLko17eYF7jGtdWV5QW3eIgHJxd2dqb2lramlxco2UiXx7cHpiSmiBk5aChX9paWlvbF9fXmJsYWZ2YGl/YlVTV1RbYGFeWVBYWltmaFxebG9zZnltfoCAlpnQm7Kgb2RpanKCc3+NiJ2Zg2+BkpR8fHRcVlpmUVpMQ2JmW1NRT09lZVRgam1rcGdsbW1xfnRaU1FyfmpkbXFyVT5HUnh/i4psY21vfoh1hIijoqKMmqS0pa2tsoaBeY2PhoGGm5uifHx6cXiRpaS0yaWFgoyLg3doe4GYqqSqj3+KgpW03brDy6l+b3FncHJldFlrY2BrcniCf4yVk3tndYR8cXNpf6Ktn3NdWmthZ298bHV3eGVob3lxd36GiImikYlsgXiFf3t2i46Xk7C5nqHQvGtpXWNWZFtqeHl1kpN7eYipvbCejqSinbephHuWqZ6HgpSimpCMeHd/lpR4iJWSlJuXi6FyZomAc3xvho2Tp56ck4iCdYuIdYyIcneAhpq5rLeVi7CWjoKTh399iYaWlq2flZWEg3p2ipyQksK5ppigd3uPrauVlJScj4aBiYqCgXd9amNfWWJUWWNycHp8l5SNdn+LipB8Z2VpV3J6gZ+Kf3qBa3BuYG6Ba2Vzh4N+e3eFm6ykk5OQhnqFpZ+BgYV2cHV7e3tvdX1/f3uIhoydjYiHgXiFfIKOc2xla1tceIx2bmBxZWdlaXlwaG9wf5mPcX1iX1Vme3R4kJCIhHx/Z3WEbmJZWV1jVGRjZYqFZlFWUGBxWFJOT0FSYFBMX1RcaGlpZ1pthJCSmcid1d+LenFjfJ+Yk5CLk7CWeISPnndpYVdaZGFISERJS1FZSktfTVpeU2ZsZXx4d3Btam9rYmxmZWhrY2FfV0NBWGZzgY53aG95anWAcXWDjquVfY608u2QiXeWpq6Yio2LjZGcg3dxb3J9jZGTpt7GnZiHfXyEd3d8en2Ck5KSio2OlLvl5enlw6BydGVuXXFsXmJZX25xf3Z5hZSgkWN3b216cnGYnougiG1qYFtyclpudW5/bm16cmh4g4+MlaZ4eXpyaXVyeXZzhqe2p5mWioV0VlJUS1hmbWpub4WpsI98kqiXubmBe4V1ZoV+d4mMhIqhtsCikX91d4GQgXuMm5uZd5C/1YBgfn97iXWHjpelop6GiYyOmYKLi4RzhpGVlK2iqZ2CfIR4cHV8ioJreZedqY+WloyCdWBxgomTubm8q5eInZujnIuTmJufk5KMkKSQinp0aWBRQkROVW+Cg3aEjIyLg4Fxc19sYV1Xam9+opZyZnh2fXhxa3djWndweH9/hY2gq6GJgpCTn4qEjImmppZ5dICGiYmFdYSHm42On5iRgYqIg3planBybltgYWVrbWNhYG1gX1piX3B3gG50h3xubWFdZ4p9cXF7hJGXi3Z5cmhhWFpZTllbX1hPeI+rcF5RX2dST01QVk5OU0pVUFZXYmRlanGCfYex3sbU//+ef4p1iJSdkoaJhYWGj5KJmnF0eG1eWVpLQENFQUlOWE5GV11ZXFJ1hHB9dHRpd2lOQ2FtVk5bUk9ORW5fam9tdGx2eXt6fINwiYOSnKCasrfWnJSTsceztZaJcoibnJ6Ga354fYOEmZ6zvIpgd292bn6NcHh2eIOTjo+QkpCbqL7U3uHXnGtwZWt1YWJZWE5YU1RobWtndnduboRkaXtve6itk6Oul3VmdHt3al9kcm90ZG1cSWeCg4+aimNid2hsZGh5dWWDoJyZv66WhoNiWVdRZ21fW21siq6ehISIh36VnntzgYFeimZje3qGjqnCuZmFhHh5bXN5c3CEi4piZX9zeHBoc4eFkIV5jp2No5mKhp6Mkp2KgoKJfZOCg42WjYeLiYV0hImBdW1uipeWkY2Qf29fZ3FvjKTHyKiln3yDlpaMkKSZjJCVja+5qJqTfnFxXWFOM0FZjZSWhYmGd4ODcHFeUGVgW2lrgKfMmmx0enyNq5d8e3ttbHCEe4SDiaaomYGFgXyYcHCFlL6UiJ+DeY+bk4xzgX+Xi6CmoKKYkZGQeHlwb3VwWlxbZmVcX1RlZmJnbmBocXpzY2x/bmheVF6Ki5FxdXx1kKWBcXRoZlteVVJaVFJXUVdscYV8jmI5RkVFTElKS0NHSUpITltQXWZhcI54j6qmus7ruf/TqmNld3h9h3+ZjX+PhoeiiIeOdGVsZEVNR0MyPkVKU0lDW2d5XmV6eIVid3hnXT01aHZUS0hNdnVmWE9cXF9da2xvfIeJhYyGh6ezsqWhmYyTyritpKekmqCTo6Cln5B7hX1vbYKeg4eFe2xte4R8h4Z6d2p0g4OEgIaGkJSKq6jVyN2CdXdvXWxbYFlSWUg9TFZzXFtgbXSJk3l7bXWSpq+rrqajjn15emV3VltnX2VYUlRVbnFwfqeEamVrd2dnXWNmio9/iab7wXqEiYl8WGVkal9zdnyYlIKEcnGEenV+eHeHeFpfZmSAhJSbsbG7opWMgGdvZWd0gYqPjXhuaHFvanCAjpWZhHyIlp3Go4WAobC6oI18d352hXd7gomHipWajYmTjHd9hmqAipGJjXZraHJzYnecvdzXqrSjg3GHlpucqqCUlKO6ycKmqamjhHBvZmFVWmqKm5OXkIh7hHRlb1BWVl9oa3uHmL+tfoyKiaGrpZNta3hkeXp8dnOKubGgi4KDdHxtcIyas4aDm4mElIB/iIJ6epCOjKiUl5qTjY6DbmtpanNiYF9qd3BiWVxfXlRed3J6fG1tbnpeU0tZh46PkpaPgXF9hWtkdm1vbGRTUkxWVUxBT1VjYWuPhDwwNTFBSDhAVUE2Qk9OTkxZY3mNn4d/kYqCjJm/0fOfk1tmfot3fIyOmZRxeYhsfZ6UdoJlVFxIPjQwLTA4REJeaWpeiX9sfG1qXlA8PU9cVj1QYm+Hc2dMYGpbZHBpY3d4hZKao5agtJSDeYmRpKGliH+at6WckZqlkZWlmpGAg3aFpKd1fX14aGmOjXuDjqePcHWUmpKChYCMkZKVlrCmkoV1b2dbVFFkaWZMOkdfXWVpbmpobYufj4N1eIGHjZGliImNcHJ9ZmVSSl1XSExJO1doW1ZtiVteZGxmVmlQWG+PgnJ70//Vc2tnZHZwe3pqZW58fZWLhpKCd4SNjYt7cnFobmdqfnx+jpuki5COlZyIiIt+c3Z5bHmEdnpxaWpzcICLlpuTh4idpbumjIqtvcWxjXl+hoh8fIeHiIuQhoyLkKeMiHWBgnV/iZyXdGVoZ3Rnf5+wpaGNiY2Ie4SRmqiurKedm7GzpZiVqrGXkqN1ZIWTc3KXnZGKfWtuZHVyY2BjX2hhi6aerq9+YHqHpqCjo3JhblpoeH9weoqjr6iNfHxzc254jZmojJyWhoSJhJOfk4KFgXqJpqeYlJWMhYVvb25tdG5iYWxyfYVnUFBcU1lubmprdn16bEtdU3+YmpCUhoaHcXJ6XF1hZ3ZzdFtYVkhGQEFKUEVXVGx0RzU2GylAOjxJRWVuXV1qZGdtlpqNb3iDi5uZqca7z86nbXSHjIx/io6fkHx4bGeBeoF4g3l4cU88PyYeIys1OUZIS1WFhFNhWV5YQC8pT3J0UXeWgWpybGVMZlhHW15teXt7dYaotm5oc319h4uwrqqhorisim9+ioiNmpaRhnx+dJe7eml1dXV8gKShl5aZiH14eYmWeXp+jYyQlYdzcnF8fnttbG5cUlhQV11SQGFWcHBwd2l2bniHgW56i5OZm558iHNoa3N9eVFCNTU4OyxCSF9bQ2RaVGxqcl9aYmJcY3Z/Z4bM2cdwaWNaZHOBgmlzbnppdomEkJCPj5iUmnRlZlppen+El5SYnYWQjZOUipqWjIFyd4N8hIGAhHByf3hyg4+Ok5KNoau0v6OQjKTM3L6iiX58hYB8fYKQk5Z8b2Z4g2x3eHJ9bG+DnpSIdXBqaG2LpZWVk5uWhZOId4iGmqaesbKnk5yPio6rspWRkoCLpKJ/iYqOlYB+dnByYllgTk5sX36TqqSko5Z6dIiYlZqchXBgVVRhcHFudn+Umoh4cHd8eHuFjY+Tm4OGjIGPmKSgkpp+eJKdt6iai5GMe3B3e39xdGZYbGJ5mVdNPklKYWJvbmtudHx/TWN8h4GYhZWXk5J4a21lYmZdZ21obJaIUj9JTlFRS0hXWEw/RCsHDCgzP1JdcYWAd4qAZ4SLhIhue4N9paCjnJ+tyo54cnVpfYGBj5aOcW9ybnxxW3Bza29qVUU6MyETGx8xPEZGU2RnVlVQTD0yOzpTl4thf4JmXm9WYGJgSlFkY2hseGxYkcGtYmVsZoaIoMqii5OchnZid2l0hYuWk5KMgH+ZsJhvcXN8fIqcnKGkkoZybHt/jZiPjXuDeXJ9mHZqf4F1c2lgaFdRW11Oa1xna2hqZnZyeHV5iYt1YHB+dH2YmXlzXWl1ZnNsSEsxHygzMD80S0c3SVdod3lsVlFmcVZjgnR/iHOFkZKBhnlqcH+NfH5yWmB2f5WHip2dm4+BWlFnb3eRhIWZlZyOfIaJkoN2jZKbg3d6cnt+hYt5gn5/c3d3eoWPoaC5uL2sjYqRsMzPypd1bYmVjYJ5dYKilqWSb3RmVmFgYGRvcHiQfJmRe3FobZC7nZCFm4uMiGRrg4iSo5Gnn7SnkH2Gka6qiHp7g4iZkZSmsqeglI+Ld2tVWllQQ29ncn2Dl4iMj5COf4CYpI6IcW5cWWppeW5idnd3jYqHhIWFfnV4gIiRfpGOgJaMjIuMhYJ6lrnDtJWQkY9+cHx2cHlxYFtfZHhmZFxDRUhiaGFnbmdlWU9ki49ygYmJhI6GfoN7dWtnYFBEUFhxg21RT2dcWFlNVVtWQDg3GQkBFSw/RFRhg6eCkX96j492hXZ0fnZwdoWTppSNmYp1Z3pmb3yRo41pcIBzdn1ofIxybW1vSTpDIxMgLi0rMkdKQ05fT0Q0JylMaGhnZ2JpZlpgUlhPWlZHVF1VTltSYHWckX9ra2BxfW+EkJOYjoB5cIGaeIFwe4GKkId+m62si2RvZXSLh5aah36JfXh2b5WemYp+c3SFcXeGcHBpaGtvZV1uZXF1aFFoaHVwfG1tamtoZXR7eXFobGZkZYKNb252cHNoY1Y+Pz4vIR8uNTQ5Nz9UTFtXSERVZ3BwaFxZc5mLhnCBeYyPfm14h4GOko98cGp9iYuaqqZ5hX9laHB9g4+JhZKpnX5+c4mPgHuDnaV1e2hqcXd+fXyHfnhuaXJ/jpO4uMjbroaBioqarLC0soFsg31vfnB2c5ahpYeBdWBmVEhkaGB0j4uUlolwZFV3ipmKg194iY2Od21thn6WmpGIgpKAeZKQiYmIf3tygIiCoMHUw5mTnpmCbmRRTUdlb4Z5cnePmKekrJp0do+Fk5SLhXVtc21pZWltbYSanKd0cWx3cFiCh5qdq6J8hoeVhnx6e4OQpqqpnZGTk4V8bGyIhmtkX1lcW1VjV0Y8R1ZdWmp3WFVFQnSSkW16gouPopCAfoR4YW15bVVfZk1URT1ZdHJkX2JoWlFESj4pIxkTJzY5QlR+sa64qI6yr4ODd2B9f3iFc42dgICKe3p9c3V1i5Koknl6h36AkXhwh3VybF9kTj8zJRswMi4qOkxCMT4yPEZPWXR6dXdxXWt9g2JZWk5Vd19kZVNVVFRpa4JyeYV2dXxSUHp9noWCfnJqpKd4dGF+b4GEkoiOnJuKdW9sdXiNjpOGkoB1gYF1e4B6YV9pcH5rc2Recmt0cXVycXJtZ2Vwc4aKcHJubWNeaGJlZmx1cGVxbG5fYm12Z3hkbW1vWFFANikpIC83QDg0P0dVUk1gdW1oU15lSWmSjo2Vb35pepeHhYN8f4ecjYNiW2l3hYyJhoCFfnV3c4JzfYWHm7qamY2Tk416hYGGloNzaGVnc3t+np5/ampibHyNqszAycukiH16goyfsqCVh3x8dnNzaXt9kaaLpph+aGBbV11naIGLg4l9dmJgZXSDmomJioiIjH2LbWt7fHaWmIeCjJCEo52LkLedhICapaC32vS6eo6Rj3pWRVJGYIB+jYR+h5eors69l31wjZCwnYyMiG1ka2NkXWBlirHJlGluZWx2eYmavKahn45/cnuIlJCPl5u4rI6Wi4eSkomCdIJvZnNjT1Zcc1pKUU06Q09LT15mW05fcG98fXJ3fZOjqo11cmp3bHtyYWhZQEtMX3FiWWt6fpBrUUlnZVA6KhwnLipBXI3G1Lqch4qOemdfbJaEgpJrenOGjpWfi450ZWx8gIeEhImFjZaxnnh4dXlsbGZMPzAzKSU1KzQ3Qk1HQk1gTFZsdXZ8iHtweHp4eWdcaGl0bVdYU1pVaGd9h2t6cm5uVk9gZHBxcHyQhHyEfGJbZGtseIVsc4KCiH11b2BveYKFkZSEdXB5fnBlaW1rd2ZeZXCKeF9ma3V1fH19bn18c4OGeXVZYHJ6d2VkXmdub3JqcXKHdVprX3lzcXmLaW9TWT4vLiAlMiwwOCgzOlpGPlp0anRcSVxbXWJiboFmcXWLnJ+Og4SAdX+DfnVhdXF9gYRqaHZ3fox+gYNygI6frIqlpruPfW9qZ2BscW5zZFdhbIeamo5oc3Zuc4iWm5+qhXieqnxoiLK6zJ+Hm5iPgXFzmp+foIellmVnZF5lWF1IZ295bmxrVUplaHyLi4qYg42Fj5ltZ2p9g5WPoKWsxKOaoJKiuLF+fYmaorC7uKaGfHFfVj4/U21/imp5cZafnbfC48OXhYaktrl/h5GIgHtscWtcYmlpk65raWdte3N+fZy2m3iIjYqFhZCJl6KmnsWjeXqDjpKWkHtxbGSPg0s+Q0xhSktHSkJBRkRPWGNKW3uDeXOBbHt0gYJ9i4CJgY2VinxeXmNrdXl3jI9zcYyUn6yPb5RoWktJRzk2FjtSdWZ5mn54doN8ZHiShXyAiHZpgY6ms6+GfHFvbH59hol6gI2llZale3N6f35scmdPR0UxKzo/ODRGZW9gT3BYZpCMlouOk42Ggn6OeGmBe3RpW2ZqdmpgYHOMX1dYaGZfWW1bZ2lxeoV7bVprf29TZ2JjbHNpfHl6bXuGeml6inmSjX14fWt1ZGJwa3Btamdla4h2dXd4gH5/lYhkZ4VrZmhrVl1pbnFqbGZZZG1qeIF+a4R6dX12cW2FnJt/h2ZePjInGxwjJT48ISNAVVFLSF9ial5GWE1WUVpcZmpxgpaMlYuCd319dHaEdV5sYWV6e3tkbIB1hZGJfXJidYWYlp64yoh3d3FVVm5/cHhkZ1pdcoaNlYF+a2Fpf3+Ne4p4dHx6d2KGoa+xnYuWp4uQiWx4d314d3iBX2Rna1U5V01ib2tvZm1mSlNacYaJiI6ChY6WmGprXnGIjZexwtXKsZePnqCdnXBfZ36UnYNweHplUUlLTVltiYF/hICLfX2RpLnJtpN+m7K9mIKOoZuUi3d2dXJvdWpjR1toX3Z3d3+AhoSLcoiNh4yWmYiCgnybuqKDhoSPiqWQgpOFd4FyWEI6Pz1JYUY/TUJDUEtFTGJ3eYOHe3llaXl5hqGciYObm46MYF2Yko+DcndxiIJteH2dvIyIimNFRU1db2gzKlhUYGl1ZmlkbnZzfXNtdXdxbnN+hpmAmaWUhnlgcIeLlZ+KkZWKin9xjIiTnXx7c2FiZlxIUVZBW42Ge31rZWeMmY+lrK+rj5qpjo+Uh4qTkZJ+Y29yb2VmW0tSUlhVdGlpaWBjXmaDc2p0aWxqYlNiYFVrcl1vd21yenVqXmlzbYWCfmlkZGVbXWtyhnlnbnp0enp+f4iKioGEfHNpeXlsfHZzfIpzYnt0bHFpZ3N3lIdunJGAc3mGh5+moJKBbVlWRzIlISMtRjEnL0daRUJYTFRdamdiXFZseGhudHB1iYOTjop7d3R9dGdnZGNja19aZHeBe4R/en5mZHN0fHF1dYWwd3d5eWRebmZ4elljXmxpfGViaHNaVGRvhpiOs6SMZF1kfIWXsLOObHCAfYKBfHVxb36Rn4hycox4WEpRXHBzYVhSX3VfUG9+jpJ3h3R7foiXg2xqZ5ipqKPI/Yl4f5KUcmFscF5aaaKTfXhqVEBEX317Y3OPi46OiaCKenCCsrSvnIeYqKSRkZGgtpWGeHR2ZWdualRJU2hpcHZ1fJGRg4J8iIGFgo6WjISCgZWfpYN6eYqRn4mRnIpscGlhOC8yRFJXOURORFBdT0ZUdXdidYhyaWx8d22aqJ66opt6kbDKkbqgl5ptX2dudIB1cXWFbISBYEg8VV1qs48jUlFPYGJlX2RojI18dYV2g6ByboyGlYNtkJ+TfYBzhYyPiZ2MkIGRmZaFoaKLmY10bXWUmXWDhGVZjZFrRUFFVomKjaSjkpCXpKZ2jYaGiIF5enB0gH1zaGF0cVyEenFvYWFaZ2JvZVtUZ2lvbGVZb2FfWF9tbmV6Z211b2JkW1ZpeHRwZm9dTFJganZzdXpwboKCcX2GmI+YjIaHeHxud3p5f42bp4x7h3x7cXNkYGNwgW6Cinp0gICLioB6b3hfW0s+OjAmKDpBOERIVEdJWFpfd2tkbGFiWXmFfYtwc5OXiJSbmH+ChXJ2bVVSZ2VpXmxqmIVseWtqgWJ1g31+amd4bIhzdGp2aFtka31vXnNnYWtgVlZ9gGhdZIJ+bI+ysoNmd4GCeH2VmH18iISHiotidnh9lK+xiW90jXJcZVhrZWBFZltic2xog4iXiG5vf295dZanknR1gIq0s///jmZvfoFrYnyAX1mEtLiRfVhMVGuNoJlxc4OKk3+UmpB5fX2RpaeXo5ysyaeqpZinkYN5h4toYEpTVG1KYnR8e3F7jnd9aYCUhpCVh4GGjY6OipeklISQgn+HbG90cneecVc4LS4tOUtCPVdYVU44Tl5sfmV8jIB3gIF8Y4+55M////iJqLCCgKeGcnRwXml5l4mBd1Vmip2eW0x3ipOOhU5gUFRUWGxwZWdrkYKAnIV/mHaDi350kquzpKaQhXOEjY6FkZqbtcXMqZKu/8KPk3yelKTBms6vgFJWVFs+JDlfkIKNn5R8eomXqo19bGtgW1RdeIOXdXFeW21nc4F6hHRzY1hxbGtjZllUX1xKV1FXaF1bVl1qam9mZXB4cWJcVXJmaGhuXWBZXlxhcnZwcXtrhpOBfHuGpZaJdX58gX2CjoqYrcO3lpGAcmpzcVFLQ1JgfYN0hISHdmh9cG14goNsVEdSUD8/SFhTY2Jsbmx6b2+Lgn2FjHNZe5Glo3x1qZmOm5uxnJSVlIN2YldQc21adYWUjnNkb3F6c32Jg294hop3f3p6Z1ZfXGtnYGN2kHNiXGtnZG94dHVbZ29qfYGXgWOBgYV1fJyKdIGPkJqBbG19jI+Nj7GSaHSEel5VWFlRbltyd1doXWyRhoiBZ257dYOTw8iSdG5ZX4KKscujZGpfb3VsZnBqaJCfhml/bXyLjo+QhoCCjKGaeZSMj4eSj5KFjIqdpLz71aemmYaHfoGJhnNZV0hUckhbeoRzbldZXmZzhYiKh42bipCWjJOgmrGkgp6VfnNmZF9ZZGpwXEI6NCovNjhGTUNCQEhpbHKFcIKam5OXhnBvf9D88JmHpHGaj5N5n4FweH9zgX5tg4SKfoKbu5psYJOEharBmYRPW1tcW312XHmzs4uRgmiHbI6QgH18paycqaGXg3+LiXp6rrT/ucLAzd2+4KGaiaWn4bPC+bR0X3JwX0U5SmyNe3RzeG19hIWTnaN8aWZnYnKNldG5i2dWQ0dZY3KCgXJdW2BjXF5wdGJjUVJjVk9wYU9aXXRwZ2hyeX6NaF5aZWdacGxsbnBqZHCFfH5lgXZ2dH10i4ejs6mch42GkZydjHSbh4VkaGBoYXB7XkxGXXGNlYNsdnJ2a3V4fIeNjH5yUERQW2hrfVtbg6GpgavRyZOguZ2qineVqNTKl5bQyJ+gnK26t6KbinpkZ2Bsb3F2Y3p+f4GBh4B2hId9iJuanYeJkItybXJ3eWx1fodwVFlseH+KjGpkc2NhU1paXnF5bX+IentoeoeTgYyVgoGCgIusnZdoeHd+fG6QcWxnUldubZmDZ2Nlf4l3enNldnORpcTbxYppTldie36Go4lVXltgdHRXYmpoTW9kaZzA0cGfpKOXjJGmkYmSjpONj5qOmY6JkKGnuNvYqKeSgICJmJSJenRfR0BPW2d8e29WT1hea4h2e5uHcoeVn5WRjbibp6SGmqaNgnlbZkpSTWBeTUEpLigoLU5IKS9CTVJvcXmJh6bFq7vVqXB2ZF1xi5pqmoCOk3p3dHN7dW9qbXtvZ22Pm5mJuLW8kl9Xfbz//7pKSmVxen2AkIGMlp6fiHVzg3yAd4eQmZevnZGKdoGKiIyrtP//+bTWuWFlcXWPrPH/7NTCalhRXXBWOUdrgX9ub290bWmDd355g3xvg3uEnKu03f++j2VPTEJfcYF8cXJVYHBqWHl1ZlpaYmxwe5WYWkxleGdpXW6Jj2pRYGp5alllg35ybWdweICOi4R+b1x2e4uNjKXo/9eXgYF6l5SQe4yAdllNTWNkaHJZSk5LdJagnXNteYGLhYavpL67rIRiTVxqscHak3Kk47SLhNHdqbCwqpF8k6CTnL2ZoK+srZuXuMPPwpmNbmFjZHR/jYlzdoCko4hzi4mEmqHD0rGyka2ZrImPlZumoY5+g4B0YmeGoJykhW+EhW5kVV5haoWAdoVkT1R/i4iEjISImX9/i7CslmJOco6GeId2ZlxMX3yOkWJfV3mQiIB2bWRwgKGw0reNdlRaX1ZzgpWRVk5cUV9xZ2JeXVVCX3GWw+r/zZ+0qpqMps2+kHuAnYmVnpOPnZ+kmLe4sqSdlYyGhIadmIlpW1JPTT9WYnlsU1JUYWhogHiAi4h/c32ejYuR142Mk5utso6Tg3RjUmBfWV5aTD4xMDMsLi0iPEtXVmxzf5mKvNnDytmod2BWbY+s4o6HhZJ5cHVsfHRmdm96foBxbWeSnfD/0sGVcGVxhbn///N3Xm+GfHNqaoiOfIuIYIuDeH6Dh4WlnqagqpWHh5KWpr2z//3NnpeEaXRpgJvH///IpHyQfltKRE5LbH6CeW5sa2RhSWNXaF5kanuFi6C46/nLo6eee1tWTF1ZbG19cWFdZVZhh5WKZGh3foqPeVNFX2aDgINoX3KEeF5SW2NoX1Z7bnBtZmh3d4OFdXJrZn6HmYuitrvk24Vxenl2d3SPl5l/ZXFmZmhrcVFBUj5chpGchnuCtLGIn8XX4t66jnReWVu/7eWXd5WzkpV5f5uBgVZjiZKYo5t1aoWjnJGKfYyvycexppJ/eGZfgJmxq5GLnretfYGOscC0v9bL376kua2fnLmnu822nZaGg4uXfnjB28SWkHmIgWZdfH9xiYWFmIJhWWl4fXaCm5iFfYBxfZuQcn6Jg4JvaXxtRmiFi39wUU1oZ3d0coRca4qgo6ilmWdna21LTVlrfWtdaF9cbFFPPjdNOmaInKrC9f/Cl7+xmpCgs9S8nIuanZqTk4WIiYuir6melZeSjH9wgYGMhmtFUktVSVdYXlBYW2NmaWh1foOMmI+OnKumh5GchZOnqpyjlpuSi4VWVWRaVUtZUD5AJCATFilFU1tbdWmRpqD/4JqXxIt1anSSlZiXlpWapJOAeXRsbXN7en+Hf4V4ZpiO/f//z7ikhn+DhICJ3bGQa2hyd26Bj5+HcHVnnZWhbop8iJmopLDIo4qKko+nvsetp3iNipBvdV+Eptv06LChh6afclBKTll8qJyogXJfTWtTU0tUU212eICkreP4/6F6pHdoaGljWEtPZXVpYmJnZXh4d5WNgXlmZlNON0dhVGZ9fHNqboOGh3VsZmxabmBgb3Z0bnKHfYmEgIGNkY2pnbLDq4GFeYCQjX53eH6HiYZ3bWZmYmN5b1tUREhnhoyUmZnw/+WWz9fb0413ZHNhkv/6/96QfHR9eHOZt4ZgbIaTo7mtlHKIqaqYjW5zgpKtqaShk5uSZmeDs8bHs5mNnZmJcoqpt7itv72/pKiyp5+q1NytmaSZg3B0iKqNZpHQr5adbGaBfXeWi3ubkZy4lnVegaCJjZqmjH56gXx0laWLj3hsaWV3fG5mXF5XWkQ+PlFWak1bYV6HpYp3e3B3eoljYE1JUFt9gV91Zk0+IyoVMkxfl6+rubru25+No6OekajE2raYm5ieopKFkIaJoqGZl5+MlKqQd2yJjYePWDpHTkxORkVMUmVcYGFwd4GDkae5nZGKpZOFhKeXka6YiqKuqKaemltSYmBSRUBBPDAzJyIzP0VbZG93bJyolr+Pho+ms6uJgJOLnKCpmpmUlIWMj4N4eoqBe3Bve3eLjZjM///60bWeopyRoIKGwLpramhshoafq4aEcnKKvKqFfm+Ai5igwO/+xaB7eIGNpJKboISMp5B+c4aa79jJwqyhsn1xWz5GZHiS8a92blRmal5naGtyd2pqi83g07Xdp252f4eMeGJmcl9MX2RYYGdhc2dTX1txdXFiXWBSWmxcW318hn10d4SVj3JcUmJcV2dmcG9aboWfk3iOprauj7ekjZSjeXWFoL2YfnJ3d3BwfIR0aW5jWIKZhVdXa19jdpjD8P///+1/kpqccn9xc4Pc3ff/xLV0cHh3eqCfjHqImKnFso2jgIiIhHxuZn12ioqWlpKml4uAjn+Fw9i4nZyGZ29kZHOKlo6us5WnoIyfn6DV4Zp3e4tkcYSbq5F8XFyEkZZgWV5/dJejmbWprdGjlXR/rKugrJyhm4uKmaK5n5SGcnJycYt9dWdTQyktKzxTYFtLOlBjeoGEWVJOYGh3jmRcQUk4Q2l1SzQsGR0dKDJfe5mwko27vtS3jJOHkZGRlqrOu66Tp6ejn6ajnZqbn5aHhY2LmYp+doCLlJNIRzc4RUtFPkxrbl9udZ6VkqiuyaODhHuLjo99mJWHkn1+eo+sqYSlfnBlb1Q3MicyKT0tOlg+QGt5gXFrVGVWUW6MhaHN/q2Fj5GPjK6bt6yjqbqMkIuZhniGhItlf5uWkK6grebNnp6+iaCke5Wsxb6BU2dyfpCwqIN9bldkcXGGh3yAkJ3I///otXyAeYWVpZ6gfoKDhIaNoIeyiJyUnIqDeFo8JW97e4Pb/+Z3anJ3iI2CgW9zZGqGkeOhb19iZ2NogIyKb2ttUlpaWllZXGt2al5aVoCEcWFgaGVgaFVoZnyLlZFsZnV9i2ldaWdiclZnb2lof5OldLG538yXmIBmdnZ9oJ3Pw5Jze3doUllkdXllY2dzgo6khGN9jWNvqOr//6idjniWcHZveIF9m+GlkpG8049/c4qZkZyYlYat1NGQcYF8aXl8hISFgYaOg5GstMyeiJCzdX6ovLCKlYprXExcaGR/l6erp6yVfaCYnLi8pmxleF1/r7qkc5p7VWRsdXhifYGCoI6ju7iamo+IdYV7qv+gaYmOoKqrqcCnpYtvem9aWld5a08/LSIvR1ZGNTdHUn1yZTovQkpZXGRNRUU1MTg7O0AsERUcN0pZcHiWppd0kLDAvKeOmpGgjpGAgJWwsqqrp6OfoKOrnY2ikoOGh32Fhmt1fnh/gmxGLi5EQ01OSHp6bXR3m6Kkw6uSeXqHeYGQhXuNkYiDcnZrZ4l8fpyCcGhwVj4zIykqMEdckl0uQlFQV2BcT1ZbgJaSvLzIrZaQoLGarK23tbiwsYN1gKGOmZaTjnqCmKGOhJOTwr/DubaQwKyMkYaKycJ4bWJ5mZGSZ3hxcndwZXKLj5OfqMjdzqyqhIF9go6Xo4mNjod8kZmljoCEjImOhnt4Wj9EZ29Zj5KHi3hzg4GCkpqLeFZmeYWFoF9jantrX2pzg4JrYGRhUVVYSURMX2tdZVVkb2RZXGRcZH97YGdTZV+BiWtnf4J/k4uIdH2BYVZ2fmtvd2+L0ffk8MazeHGhna2hpd/FgoqYfFlVXWFtfXFjY3NvZ5W3tLCwcnuSpe+Sknd0l5t1bnNxb4Kh0qSJpNfIln1idZGdoaCpma3w8Z97dHx8i4yFoJiRqKmpyN//956Wk6h5mKydindzh3d/b2xoe3iAlImGioWBwJ2Wj5eXjIR4aYW/z5V7noRlSlJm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aHBsfYWFfYGFlZGWjn52go6Tg2+Xu7ichLyVfXlxinZ6hoeLj6CEgHxhZXVybmJra2eEhISJfW5qg297aFRVYVZSXmdnYGBwgXFmcmZ7d5CIlIl1Zn56b3uDjIyhoZWOhoZ/g5+bkKisoHhlfY2hgm5WdnqLf19XXIB4WElFTVVCTlpGSldLW1Nja083KGiUkHhsVUU9LTFJXW2V0d2NhXFVdXGRoYGAbIB8nKSIeICzy7uXg2tna4vDr39zco6Kspd7g4uLe2yEjKyhkZ2Ncm52e393g3iKl4+Um56SlIaEeGxyZ21vWnKHp4N/got3gm2Ph31/eXKZrIpyi4JxeXdza4mls6KMhYOXm6GGiJiik4J0pa6WmWtoYmtmgp2AnqWPm5F5g5N5g4eFgXKVn5KOj4J4doaIrYKJaZSdi4F8fnuppZd9d6GWm4t9oaJ6foOIiIGFmsvL/6l9hp/U6Mnq58jApaq/oJmOl6OIgXpzjHV6e3x1joOreFVWZ2xgaW5vc3BMRVaOj5OfwNTBsZWCanpza3+DeHR0fIiUiZ2RhXFhZaW1paGFjY2FgZGt8bmVqUk1ST0xOUVZUV14cGxMRERIQGBscIx8i4B4dHyIpLTQ8LXRsYmSopaip2d3i6CQiH2BeYmSbl57g3NsgIRpZXFygoJ6g4OLi3dweICIfHRwfG15iZmljaGJhpaGipaKa5+zs4x4qIxweYmJgn56koNvj6CkiHVlWV1ycnNrX3RwhJWVcmZnY2RgXF1pampbW3NwWGFpempqd4uEhISBkY12ZmN7f4CYmZGNkpKKf3ODh5CcpKSkmY11iaqOdmZ2d393Y2hwjJxgUU1BQVI+OjY+XmtrZ29jXz9bp8S8oJR4bGxgYX2RqamliV1xiXCgmJykfGRkeIR8e4N/m8/bu4N7h2tfhqaaem5+boqPj5eDh4+EeHiMpaWNhZ6KZ3tzb5eHgZWdoaaim5Cei4B9dXRqd2puh32SiIN/eYCAg5CGiIt+gZt4gI2oopCOb316icLroJqPfXt7kpCqubOfjYCIjX9sbndfWmeXqZGIm5GAhXd7jIGJjYyReo6vmay2rYh6enlpTmpuhpWni4N8b4OHoot2fnqAk5HI0Xp+j6OcgXWSmpuQkaGKj6zIrbr////N6r+wxcLKq6SVdpOkkW57iGVikptwVWJ3X1hhYmZjXERFYYZ+d4OQqMDZ1bGCjm5qk4eDb3NsgJSYfISclHx8eXl1bW1paW2FnKC8zISRqX1VVTwoLFxgdIBwfGxQWGRMV19je3OLg3uDbHiAoPj/ibmViYaion5rX2+HrKSAeYF5cW5maoOHb2BwkI11eV1uhpKOl4t7d2t4hJychHB8cICQnZmZnYWJlZaCdoKGjp+Pi3tobICEhXl9hoqKenebp6yojH19dYp+dm9fYGBkeYVyamNXbHRlXWZmendreGBtZWmOinNzj4x8fXWBdkpHe3N4kJShiY6amo+Ph4OAiIyUibGxrY2Omqqakn9rY3d7bGR0bG1JTVVFLh4yOlJmfn97h2dfZ5vL59/YtJCEUHyIoMTAqIx4cFhobIyYnIhse4Nvf3t3g3+Do9fKnp6ylnZ2ZoKGfmp6hmuDm4ODiIBwjIWhpZGCln5jb2uLm4SGnaqan6aQfYOPjHNpa3FvcnN5e596gH2AfXx/j5mhqpuVhI6npZGWjopycHeGvs6omol4cGx3jZmknYuLgot7gXGDdGFhdIV9jImNi5KXdXZ/dYuLkpKKfICZxv/9xoZuip2IjoCIeoqWnouAjX56ZWRsXWiMoZGxfoqXm7zEbWaaj6TQ3aZ3d5ihepOrpMn/w6TF7vrjxMG2s7SNcpOcfW2Gg2hVUlZbYFFRZmtPNFBpeX5yd3+QlLjVuYF9hn6CdoN7g3d/c2hwiJBwcHBoYGxkUFhYcHyEhFhQlLy0/IBgXDQsTHR8yKyDe29nY2NjW1Nng5eTh5uDh6TI/7CAgYGFho5yZndrc3eYlIB5dW1ubmp+i3draHCAhXl9eWZ6kqKnb2d3X3ODkJx4fHBshIiUqMmpjYmRhXVyfpqikoN7c4OAmKSQgYWVuqJ+e5+vs6ighY2pnoqKc2NkXExZZXZqY190dHVZal57o5d4XG1Vbn6Gd3d4eHx5eX5yWluTfHR4gYlueoJ3f4eDgHx8iI2Vpa2xqqKinranf29TX3R0YGhoZVVRXVk6Mj5KXmqOno5vR3Ofs7fHs5+rf2NbiJi00Lu3o6OLb2d3m4d/b2t/d2tzb5eajoqWrpaeura6nmJiippuWmZaf4OXf3uMhISMlbG9noKqildjb3+LkIqalpiiqZOAZWp5em9tbXlycm15iWVxgY2HfJKhsrrBkYZqfY6ReolsTV1rdXassK+DeXJ4c4KIgHhucIGIg4d8iG90cWBfgYF4gJGOjJp/cHd7hpuJfWx8mZ/e/7OtonKNnKjCopGMjoCOfY6eknpndWhzfH6Gdm2Bhn6HlKxxcpKvqMSRcnNreIV+Z1NUcX6XsP/etp+sxa67/51+y7ygeXpzbG1NXk9MWElaRjNEdH11im52e4N0fKCIgYmBZnaGbnabi4t3Z3N7d3Nzb2t8dFhobFhjU1uHh6PHy8z//4hIT1t/c3PL47uXg4uDe3Nrb29ve4Obq4ODsJyEZICBfYV5Zl56d3drY1xocHl5dWZmVoeTb2+EbHiBcYWFem5+lqJzZ1tra297fIh4aGB0gIiMlICMkY1xgYmRprqSgo+Hj5OgxMSkpZ3Vwo5yh7PfvJyQraWZmpJ3d2xkZGlxgmp3e3xsbWlyZmev1Hx4cX1+Ynd7b2x4eWlqemJXX3t4ZI19bV5ycnd/f3yAjIB9hX15jaKuqpKat5eDh39viIRoaGxxZWVpXWpeTmZuco62wpJikraejreno5drc4d7p8fbv7vHy597V2eLg49/ho6CfnpyjpqGerKqqsbaxs7mlnKeqoZydmpzb5OHg5SciKG1zcmOboJzX1SAjJKTjn+OdXyIjYlfXW6Hcm52dWhtXF5kbW6UmZaQnKSnw8GKc2dpaHJwdGRPU2xkd6G0l4Fyd3h5iYWQinh2gp+AfIaEX2xqaGNseXyGgoSJhXyAdnR/jHB6eZSktLq5lqeWhaGqoYx+lKSVjHh3ipmUiIl5dnaEf29ycYGSgotsbGFyksOovHl2g2t0cYKDiHRteoeclXqei4SFlsv/pYa7yKihtpeQkWVaS0xMVUpCR19sgHF1eoZ6d4eHeIycqZ1xcX5+foaGhnaDj4ODf3drd3NzY29vb1dnd4Ov4////8/Xb1tbj69rk7+jt8vbv5ufm4aGamdjb5uLg5+XcHB0eHl5iW1+dm5jZ19kaGRsdWFtWmZ2h4N/a2hkiIWFmZmifn6CfndjZ3tjY2trY2tsYGBwiHRcdHh4gXWJkZWhlo6Cho+bt8fkzLTJlZ2dfmZ+n7/LpJStram2wp+XjHh8jY1ubod3ZGRleWpeV4u8mHmNrZJqd4uIdF1hfYp2W0dnbHR0gXFqZn5zf2+AgIiYmYl9dX2Bmq6ulnqDe29fb3dwiGx0iHV5lYVtjXZqZlZecmqaeoKmqnp2enJ2fmqKiouyut7u3ubmon5SfpJ6mp6qtqaegoKKln56kanp5cnGrv7ygn6eknZqbndbc4ecnJiVqZ3pyn5ec3NrcJCco5eKeIiWfH+CdFdXZIN2YWhmY2haaHqajIuakqGOoLO5qJV+gHdpbmxvgn6EgnuKd4Fscnd4gYKBdop/dYOHnIWEg3x0cmFca2xygoF8hIV+jX+AZoF/cX5+e5Cfo82xpqWghXxyfoqQnH+AgIiYn4eckpV+d3FvenZlcYJ+c2BwfX6Oe3h0eXJ7aHSBfn94cHGGc2BdmpNveHWCj4SNjqePjJ3mx8C0qX5jT1xVPUprf2x4bXF9joJ+h39vgKDMtHV9cXV5fnaCkpKKgop2amJibnt7l4eKaoaO1tbG+uO7m3Njb4OjtpZujpqmotbq1rbCxp5+fpZye4OPm3+IiIx0YXl5dnp2cmNnX1xcbGVtaXVeapJzd19UaISIdYmNiZaWmpJ2bnN7X1Nza2NbZ19rb3N8dHSEfHiAiG2Vla2xsqKaqrPP99uciJiNeXF6enJre6uckHl5hZaGh4eTjJStpVZij6OEaF1hUk5La3R8cYmuknuPo6SEYVlukoJTS4N4eJF5YWp2c3dvZ3SMiJ2ZeW2FmYqKpp6af2dbb2tfZ2xodKSwlY25hXWFeW1KKioyEipShq6qinJWVl6Coq6Kopa63v///+7GgnqWeoaptbXJxbmRhZGdhXmFvfn12c2p3f7WhnqOhpJ6c2N7j5iclKGplaKWgmprX3RoiKuim4uIkHlscYVmWGFogIF1cmd4cml1d42bcXqNpZKVl7SdqoiBdXBwanyIgpeQlZJ1empzhIWFhoB3fomKloB6iINmbHl3coVvcIJ+iZOEhYWQdV5pd39vgoqEmo2knKS/v7OLna60qpCUhG11i42ipqKGkot7anFuaWFtXnJzhHiFjopvcGiFem9scHl+d4B5eX6PjIFyZ4dwbYJvhH1+g4OEgYZ/rNDRpodnWEFJUoabi4R4dX2Binp+f4uPqKyQhHRlhX19hZGilpKKlpZ6anZyhrLqpqp+our+km7KppJeUlZujqaKuo5aYnaS5ubS2t7myrrK1o6Ga293a2tkXGh1bXmCenJmX2dXZGBsdWFZdmJedn+Lb2x8gHhthYmFhpKejm5yhntbV29XX2Njb3uDc3ODlIyQkJCUlJiZwc3huqKippero3twiIh1aXl6elZzh4CMfGl9hnpve3uYsNHFWnKXs6yNYVJKU1tXeIBtcXp6k5OYpIxpXW5qWzNHdJiQjX1qVm53c294iHh8eYWJeYWWlqaijoZ/b2tzh2tfbHCUuLSovaVpdWVpZVElFR01SWVxjZl9hY1pdZW9uaGxnb3J/////6WBlZFtebHBodXJxb2xoaGRjZm5tamttamBqb6ecp6qooqPm3N3kJicma21qnp6c2tviHyTopObi4uLcFuNeXFyXF1neXlweG1kem99kX11iJCYiYmUqoaOg4GKgnR1Yn16iIp4Y3B6e4aFiZGMfY+AhoKEg317eXN1gHuSn3ZlcH2XnZl/hXlydXVnfn5/mHd+kYB+payuoZaVtM7IpK6Ffo+JhZaTh4Wklot1aWllcXFuanOIgHFebn98cW1eV2x8dWprfHWNppuIeYprfJR5gpegnY6ni3h1dmdvlMmiuodcNDlafndvj6iEcYGFdnp2i6evo5ioiGR0hYGVhZWVjYGdva6aem6Kks7//6KOrtKmZrKmXj5Gco6monq6onJejrbiwqK60saGrt7+rqKGa29jW2BkWHFleW5qam9XS1tYYHB5bVV6Wl53e6d/bHiIeHmFjZGJkqKaanJ2dmtnb2dnY3d7g5OTl6Ofj7jEsKiomKjVxd3BmpJ2dmtra3CAeG1ddXpuVm9jcHRgaXGGfnNza4SQtZ1qi6O8sJl9ZlpfY2hYhXV9gnJ/j5B0hWVhZmJDO2N0mKGFeWZmZ2dvcICMhImFhZWVioaCjn52f3Njd4+bf3NofKSYiIychVllYV1VOUlJSVVNWWl9iXF9lXWFma2prb2lscn/////8ZmdhW1ogJyMoJy40NTAsISMoJiVjaW9qYF5iYKSlraeqveHW2x8jJWZpaaifndzd4h8fJycj5SIdYBxa3l5ZHZ3YWJxYXd4dn55e3+CdHF4fHSBkaCvfHiFg4+JgIRrdnGLfXdgeIR9fYiMlod8fHeHc3Judm5odnN9k5ipfFRQZXaYnIN/h3JcfI+9nWl0dnuFjIeWlpKrqJSJkJa/6O94i6F7b3uAlbe1n3RYVmFlZXJ6f4ygdWJ6j4CFfXZfVHF5Zm90dYai85ilmnOgrJGKi3Rpdo+HdKGSc29sxfb/w4g8QVFeXm97jIh0gXl9eoKKj5uTq8OccGxocICFhZGRrbHBwfXpgbW19c3dlZnN/61lbXVdSVmRnZGJpbWJaWl9lZmZnYaKfpLWzsqSmqJ/c1tnbGxYYW1tamZyb1tfZGxwaHF5eXJmamt3f4eAgIRwhZWRfYmOnpZ6dnZybnd7e3+Di5OTm7e/y8vD0+O0qJSk0OC9kZF5gnpub29nc2BobF1hcmZeW09fYFx1eXJ+d3tbZGhpZmaHo8S4pYlqZl9jbFxdcXKGd4N/aGhldVpORjtHaISglYV6am5jW2NogHxsiYGBfYGOdoqKgoJ/b2N7k6+Lh2RomIRwdIBoWWk9NTE1YXVpUUVpbXiEbHyQoJSgkIyQlJig0Nz//9TUpIyEkICIgIicrMS41OC8fIygpLCssLGplX2JjnJ6krrL/4tjYHiAiYWOpoqGg3dzgHh8kIh8hXZqcHBxV19ge35ZZoJ7aGpud4GEdFpmdYaEfICEh5p6bX6AeIONnJSCc358dlhjcG+BgICGf3Ztb3Vpe3p1gnVza4ifx7yIV11dYHF1bHFyg4B9kKKIgoiElJCQo42erL6Rh4KLlL7CwpK3t3dodIOctM3EjWBkZWlpcnJ/nLR9Zm53ZIGObldEUVJmZ2B5goeLwO2qf4SVfW6HYG16d39saWp3a4SZyY6jf1RtbUZaZ3NjXGiAkZWNlq6qkpenr6N7fGx4bGx8kJixubXN///xvZ2ZXVVhldn/jXV5cWVpgZ2RaYG1xZl5cXWJlbmJbXmtvb6iipaafnt7a398gGRRZV1mVnJzY19kZGBdYWFqfm5mV2dja4CAeIB5hZWBhYKKloaCgoqGoouLq6Ojn6/D28Pv//O/x6eIhKjY6MSVeWVycnZyc3dnYFxgYWlpZmZTU1t0ZHlxanKCe2dcbG1qanuXsJSlfWZqd2NwgGFZaoJ7i3x4gXV5emZHN2t4oIl9cYZuZl9bVGR8dGl1aX15gnJ2dnqCmpN7a3Ojq5uHbHCElIyUjGhUYDRFQU1tfGA8UGBgdIBsfJiwtKicnJygoLTE/////9ikjIyki5N3i5ejo5i4wKSgqLCwpJyAnK2RiZF6epaeioODg3RwgIF9fYqKiod/e4B8gXWQdWl5fXZycFtXVVdNTTs+X3SEe2J8cmRwZ3F4eX97jYuLgIV/aHR3h5qVj3dyeXliVGVocoBxYXGEeoCDgYeLj319kIN/k6vNuJpwX1JfXmlyeX2IlrCbiJKbi5WYjX9+hqWnsqaVhoaiq2GCodDGhGZzhnCcl7CGbHBsbV5WX3+kpWlic2tUUWJeW1hZRltvdI1+Y0x0mXaLeIlmamtofXqDa3BVZm+TeHFdYmNXnKiVYU5OT1tcbGBpgYGRptq+opuPo5OLd3h0fIh4hLj////gvP//eEhcaHRwlMR4iImFdXmRoZ15kZmhkYVpeY2huZGFnb21pYaSpp5+iod/f4BwaHltVV5eZmdLW1xQXF1ZZXZyYl9fa2N0fHyEgImZhYGKiqK6vrKimpK6wq+7q6+zx7fPw8/j77+rg5OYuNjkzKWFbX16emZzc3NUZHSFYWl6alNfX1RgbXl2iqKTc3BthWZSa4uclIVtamZfd5SIfXGGdmdvhHhxeYZ+bktXfJS4hYWJhl5PS1dcZGBccXltaWZyZmpmZl6Ch3tja3d7f4N7gGh8dIyccDg8QERMcHBkWFxYTGx0fHyIk7vTq5+bm6Obw6/z////95+Pr6eXh3t7f5eXe3d7h5eUsNC8nIScmY2FfXp6nqJ6e3uDgGxsbWV6en6Lg4eMeHCFdYFlhIR1dGliV09US00+ND9fbWxeanVbZWxnb3Z7dX+JmHh4joJ6aW6Ij4aBcGtoZmtqZmx0dYB7bnB8c4aKkpi3l46Ch6Oo2c+RkHVgXFxlYmRtgIawwKOKnZKsnYl/e3aRj5u7tnFlcpi0kZCdvaG3ool/eX2AeWd7cHRxXlZbb4B5YXqHcHBtZmNvUFVaX1hwgXpzZFFVYnuMfWZ2b3Rxand4eG1yk5d8dXlmT1+g5LVRWlJHY4d4cFxRYYmh3tbKupqTl4Nzm4OAfJS07P/QuKyg1MSIYGxYcGxccGycmIB4dHCRmY2BfYmZjW15dZ3RuX2lrbGpoZ6qsrKqm5ODdFRgeWltZlpSX2tjXFRQXXVlcmZmc1tnb3R0fJydkZ2liYqSvtq2yuKyltrbx8Ovr7PDw//bq8vXs6+bl6C81LSwmYmVlXp+fnt3Z1NUbHVZaWJyYl9bXGBlhY6Sfn9/dF1pYlZnh5SMdX2Ce3eEmJyVjY5mY2eEfHl9joJbR198mKCBhXpqRjtPX1xQYG19cV1hXmpqVlpqXnZ7X19jX3N/e3d7bHRcUFhAICBATHh8YGBoZGBoa3N/e5eXt8Onm5eno6Ozs9//98vPo6e3r6enl39rf4N/b1dzh5OfyKyolJCUhXlthZaKkpqbp5eIfG1hWWZian+Hf3hwhHVpYnFtZmBkV0tEUkk+Qi9ATF9ZZ1Jsa2pzcGxqfZSJh3+Se42CgYF0fYKRh4+DgoFua21sZGd9h6evmJeFeYaemYuQkH2QpMbKrZaGmH1oamlya2t6joSmk5iUk7qFdnprcYCbnKjDgWhpiIiGg5i1mZGol4SMiI2JXHdhfG1+amtkYGV6do+UfYl+Y2hZSVZbYHl5Ylt4jXZmg4x1eoNzeGFmb3RwdY6Hb3xhZU5Pg5CwhWVmaltna3SEdGBpfXWBosbe0qqvu5uPc4+XqJSMeHiAtKiIdIx4aGhoaGRwcIiAbGR4jJSQgJx0eHiJeXlteaWdlbmlhYmVrq6qoqqji4N8aFx9hYWOdmpjV1NsUFxdXWp+anuHX2uEiICEsbXZyc2KiqrS0q7e8tqXl5eXm4+jr7PPx5+Pt6+Tn4uAiLzIpKCZhaGdioZ+WmNbY1BgWVlZTmZWS09caHl5kqaWc5d0WVVaand/gIx1jYaDf3yYmZmacktXX2hodYmijkdXf3x0mXV1XlI/P0dYYGBcaV1VZVVeWlJmSlpubntra2N3g3t3g19DUEQQHCQwWFRYfHBsbGNXY293i5uPk6evp7Onk7u2tqauvr66vqamurKeurqqpoqGhouDa29/e5e7jJSgqJB5gXmCnoaKm6uvpIB8bWFWUlpjd3N0dHh9bV5uX1tcVlxPTkZRQjhHPj1TbWVOSHF7bneGdHyEi4GRn5mMlpKLfYKAi5SXi4aNc319hYmIeHOIucS6soVlf616ZV1oc5eaysWJgoGPin5tW2Nrb46MdnJ5l52NhW+NkXdye4ybo8SPhmtob3R/cXaAdoeQjZSSjI1ya1l0aWp7a3x8ZV57l7iNcn5nWHFeUl9ceXZyX3R9bmNzfHWGe3BsYW5/gHBpemNviHFhToObiHxVgW5aYmtjZ4SEcG1dbWlpboqm3urv/793f3eTi4CAgJisnJCMnIhsZGhwfGhkcFxkbGhwkISIqJB8lISIgWVVaX19qYmBnZ2ZnqKKqqO3o5R0bH2dgXqShntbZHBITVFRbn5+f3+DjICUnJmhve39rnp6qr7exuufi3djZ5eLZ3eDj5+ni7fPo5eXd3ictKywsKGNoaGCknZmW2NXYFBQVV1SUlJDT1BwdYGNmoJfi3hdYWZie2doiImdno9vhJSVhWpiW0dQUGh5iY5uO3+QeFxhaXlaWlNDS1xkYFRZXVlRVV5CTmpmOlpyY2tvg4+Pg3NfQzMjHw8rP2B0TFNra2dbY1tvc5OHkqaiqqaeopaKnqauqq6upqqmno6asp6+vsaqlp6OjoJyd29vl6uPkKjEkIWFeYKOlp6ru6eYgHxpXVpKSlNnY3R4eW19gnJfQT5FQDZIRUI+NUg5OlZsZF9SbH6Cg3h7fHuAcoaMfIR8jY96g4WIg5qxtH2TiIONlZKcgnmGepaOgHB8n2lndVptjqHDt7WgoJWDd2RYU2Nwh56RfImFfneEeHh8gYmBi4iDgoV3e2JyfYKDknl9i46VnpyFoHeHcGFtand/mKWNYn+YlIFug5uMcVZXX1hxeo98cGVeY1xoeYaDeHFldoeIYWFaa4+AXTlag4+kdH2BflZiW2traIBsfGV5bWFiZnKS3v///6d7Y3dza4+klKSUgISIhIRohISEgISUdGBcaFx0bHSEjJSgjKx0XG15eZGZeZ2ViY2y///Gz8fHsICAkaGJip63j2toXFxhUXp+jqufm7CggJypmZWx4f+agnKGlsvbp29ff5d7f2dbb3N7k5+j19+jp6yMiLy8mKCwrZmNiYaOioN7b2NYWFhdZVZuWktPYGR9gYl+amN3ZGxhcpZ7V2iIuZmek2uEcH2BXlZrW1hYiY2JhkZHj5BsWHVpaU5WXz9LUExUUEFRYWVdVko+PkZKXmJSYmd3f5uHN0NHQyMnQ0tje2tTT1dXX2tza2t+koqSusa+mo6ahoqWpq6GgaGVgZGRkZ2epq7Cyqqmqp6ijoqSe2uPn5+QoLCQgYWJioaSjqO3n4yMdW1VUlJLT1NQXFhlcXF6V0xCUklPSEQ8OTtFRko1LEFGX05udnxnaoObfmFsc3NngX6IgICFeGd0gZ6bj4qHeoiqnpN5eWpadnZ/hXJuVGqBb3KFmpilxry1jYV1cVlaZG+GlXSLlZqJgoB9dGJ2dXqGg3efo46McnuYi4eWhZeMipOzxZnKno+XhWZua5C4ud6SX2BhbWp3iHltWmNgaW1+j3xhYXZnaG19cm90cWJeb3BhaV5veFxVUX6Hc5SMhYF2XmZjb2NgbGyIkYFhYXVierry/////59zZ3Nze5OLvIx8hICgmHRwfJSYmLy4bHB0cHh8fIycqMiYqIBgeY2NfWllmaGdpbri/6KXr7ugeICBjXKCjsevgFxgdVVZYl6Ct7uTnJyQlYWNmYaagoqOl5Ofs9une4OTj3NPR1trX29zg8O/n6CkmHyAmJx8lLGtrYWBhoaek4+Hd2RgYF1hWoJWS1NsVGiJjW5mY3N0aFFKemtLaKixdWZnX3iAfYFuYmNjcGR1hYViQmNrbGBgbWFpSlpXO0tUVExcWUlZVWldUj4mNmZOTlpmal5ja0tDMzM7Q2djR1NzU0NLb2d3m4Juam6Ciqa6zaWZkZWVhY2dkX2RlXlxhYF5jYWRrcW9na3CrrKKfpaCb5OPl3dgeICJjZmOgnp2d3efmHxxYVJKPj8/LzQ4RFFZZnJbTFFHUEZGS0UwUF9UTTstOFheZXmAhWJ0fIVcYXh6aoF3iHVzi4x5dYSFkIOEdmhpf5+2fnmBa2h0dYNxY2Juhod/hoigraCLlayajGZrZnBrcXBpa2pyg21vf3pvbnFqgI+FiougopKDf4iJm5WFgp+UqrrFutjMzsO4pndsfKGdvqdrbH2SeouEeXZaY2RlZoKLaHFub2tYYXZqX3RlWmNnVFFeXmdUPEV9hn9/jIh5eYZuamNbZ2RgbISJjYFlfXZ6np6Kopefs5tvd3dvc4OYiJioqIx4aHBccHygzMR4fIBweIiEoJyguJCsjJB9cW1xdYmdsZWGem6GfpePk4h0bXmJfoaDq5d0dJ2BXXpeZn93m5iUgHVxaXlqcmJeeo9/g4+Pl4tvmJiQnHhUXFRQZHyk0MigkJiAaHCUjICBgYmFXVp6eoaTm4OLgGxkbX1WYlZfU1RYXHVlYmprh5BgWVlaU09whKWRZl5ndHiIfYFyZ2NsaFRtdVJSd19gWFhpVU1KWlM/P0NISFBJOU1VbVVRUjouWk5OXlJKSkZGNkpaXmdrf1NHT19bU0d2ipqednZuYmaBna3BpZ2lpaWNjZWRnYmFbYFxgYWJiYmdsamlrbmhoop+foJma4ODa2x4jIGFjZKGfm97d5iAXFlRRkJGOx8sKDhRUVFWZ1RIWFtLN0JJSUljS0VKNTVDR2R3gHaJfnd5b1VsfX+Ke3KLeIeBhYF+eIOBdGVscm51mqB9joSBX1mBbVFvZ26AlIaIj5yln5STm7GOjodwZmdpdnN5aVBZVm5qfXlzZXeLko6PiZqgiZGYf5GQo6uww22Pq8n//9zO59Sqw4BVcXaDj3R9eX6TeHBhZmNkZIWKl3BsgXp3YGhpYmdPfHVaY29cVWJWTzAgUX5yd3d0jHVxdnJqa1tnaGBoYGFhZYWhpo5ycoaOn5Ojr4tjb3t7gHiEiJSUkHhsaGRodJjArISAfHiAfIywoKCcjLysgYGJeYWNmYWFdX6Cio6Xp3N8fHRpeYmGcn+TgIyMyememo5zX1d8dGRlZWlaWmZiYm93i2t3hICAcHSQiISAeGRYUExMgLi8nJC8qGhYgKB1bXFtfWldZn52hpubk5SknHRhYWJqZndfYFhgVVVealdveGxtXUZKY2xcfXWGcm93gIydlZJ6Z3N8eGlham5/a1NEUFlZRUpORkMvLzQ4QDQlNTVRYWFZRT06Pj5GTko6OkZKZo5yYmJuXlpaXmJeUnKKjnpifnltbXmJkaWtpaWlrZyUiJCYmHxoiGx8fHSJjZGJha3FycGpoYp6cm5if3d7hGCIiZGBgoZub393gGhQUUFKOj8rJxgcQE1JTVp7WURsc1FMSltdU0tMZFI4SVdLaIR/douUgnWJdG+Bb5B9f3J1jo98goaDfYWDbXJvb3KUkH+Gf3poZXBtcHdtgYyNjYeIkaCVmqOym32Vi4Vvbm1mb29lXGBqim5zdW9thY2Oi5eZqtWVfomAi6Wys8LbiaubrMX//5nApp/vyIViRltgaHluf390hWJac2hlhlJrjIF+mn98eWlqe3BwZVZjYFhNUkY/KERxYm5vX3SEhX1qamZfW19gYGhYaWFpnbWahn6Ggm9rb3t3d3N7c2RkgIh8iKCYcHyAdHB8hJx8eJCMgHR8mJCYrKCk6LWdoaGVgWV9kXV6foaamoN/c3x8cHV9coqHi3eEkMXh1ca6q3NbTFRcWVFpfmZuemtjc3t0bIiMgHiEbHB0bHh0ZFhccHSEgHiMtODIdVlhaVFxiYmBWXpudnaHi6ejpNTIsI11XVJiV2drYGRZYVJiY2NYWGFVUl5ra2h5aWJmd4eYmK2Zlo6Dh3RwcXmChptzW1hoaGlVVko+Nx8XFxgkLCRBNT1FWVUlJTkxMUJGNk5ebnJ+jmpSTmZiZmZeXmJiXl5uYWVhaW15eXV4jJysrJygmJR8lJiYhJiAfHBwaHRsiIB4kaG1tZ2lkYKCbmJzY2trcIiIhX1qfmp7e3uAUDw5PTIyQzcjDAwkPUVJcnODdGhfYGRogIRfXG1odGNYa3Bzenl8e5adlZaNjJOHgHF0d3Z6gnx3fHR+fnR4fXB3eIaKg36MfmNjUmt7em+Xp7OqlJyclZGXiYZ3h5B7e3x6e2JuY2Rlb3p3gZSEbWaDlZmcn6680Zd/enGTp6W0opSdmYWMeonLpo6fx/zNpqZ3bGCJZmZvaIGJcmtsZHFuW2hwiZ6na2x9hoaHcGVZSlNUYFFOOyc0XWleZmNreICFeXJialtHS1hgeIyBZV2FhX6KfoZyc3Nvf3t7c3t8dGiAgISIjKicfIR4gIx0kIx8iIR8hKispKDAtImFoZ2NnZWBaX2BfoKGgpaje3N4dHB5fXV2io+LmISgtcG2rr/Da2hQQVlhXl5qYnt/g3t0cHRsZGyBcX19eWlhbXVhaWVteW1dWWmp1aVhST1RXXWNnYFmfoKGdnd3g4uMuMjV4bFmSmJnY2doZGlpam5ve1BQWWlybmt3hISBenJ3g5y01cXCrp+bcHRxdbW2imtvaHxobVlRVkoyIxsTDxgQIDAwNTU9LUFVWUE1TVlhfYmJjaWVempybmpudnZiWWFhYW1paXltdYSIbHBwgJiYhICUkICYfIycqHx4aFxkYHiUjIiIpK2tmZmVeW5yYlpXX2NwbGxpdW1idndnZ2hEOCVBMi43RzMcFBA1OU19jo+Of25bfISCnKuXdm9lUGmGipyemZ+Urbawr5iBnZ+GhXJ8eICFdnNoVG2FenyGh3N3jn51bXeFf2Rge3duepGVg4OhwJ+IgX+DiIuLg3uIdW9udHFuhnJxenV+lqVuepiNk7Kws62kk4B0Y25xl5Z+aWpscoWJiWFoj3yR0d6yx8d0XVVaa2xoZXZ/e3Rtem5bdHF1fqOAdHmqm5N4dWZKP0BVXTYvI0htZVJSV1tscHltam5mY1tTYFhgfHl5YXVldoZ2cmZvl4uDi5N7eIBsaGhweICIjJR8fHh4mICAhGyEdIyMuMy9sZ2hiXF5kZV9hYGFcm56goaem4Nnd3hwdH19jpaDh5OglKG11rKai4NgZFFBTWJuZnN3g4eEiHRoRGVlaYF5hXl5cXV5aXFtUW1xXU1NXX3ZeUlNWW15cYWSem5Sdnp3d2d3jIRYgM35oW5iXmtzX2B0cWlubmNva2h1fYKSf4OUoJmZlo+DjPD/1cXSxrOHeIyx5eKyd2d3lJCMbWFVUj4iFw8PBxAQJCRAQEg0XGl1aWmNiYWlsaGtqZWZnY19gX2BcYV5eYWJkY19fIiQjHSMfHiDk3tva397i5ubm5ufg3dvZ2hceISUvJC4pLixtaGJcVpeYmNXa2NcWFlpbWpeamNrZERANTU6MjY7MyskFCQtbYm5po2EeGh0f4Os8dSbg2RFXYqIm6GmrJixxrqkkXqkup2akHyKjo6Ecndsd3t9coVvdIyShHhsc3t2bHCCaXaEgIBydXV8jY2SdICKm5aPnIJwaGl4dIuUoKaTioqCm3xthpmlnYl8g3hlemtwZ2OQendrcm93f5aOeHyQmH6iwqt3xMGJcmNgVGFSYpOIhYmCg1hgiWJjg3R9lbaflIBtdks7QElNMkdPbF1hXmZbT2BcZXlyak5LW1tQWGB0aXVxaWpqZnJqa3OLn5eLq6yIgHyAdGSAdGxwjHCMgISQmIyAeIl5dYW9ybGxiX1xlZmNdXFxbXqCdnaWnqaTh3t8eHx5iZqipp+XkISNjb6ukoN7eGx1WU1KWm5/h4uEdGiIfW1JaWFeYo6OfoqKcmZ6inZaemZmXlpCNkI6Ql5eYn52doJqXl5ne49/d3OEgISgxfnJfnJmb19TUGBleXJubneHlKCdio6bm6icnZl2bpenpNyxpcLCw6N4qLG1vsaKa3evyKSBXVlVQj4aBwcHAw8gLDhAREyQjLigqMipkaX//+nFraWxua2llZGRmZmVoaickIicwKSIqJebj4+Ld3eHi5Ojp7Ofo5+He3t/f2t3n7jYpLSgtLSdraF1Zm5udn97Y1RcUFlZampiY1tXbGxdUUY6LicfHygsIElpZYqWfHBreVtQZZH5/72PZlFWiKGBiqSkrLS+t7SjjLvMn5eUmqmmppeHc29uZnRzcnuAho99d3NyfXV3f3J3hXJ4bHF2cHOAiImJk4+XhqqOjXZ+gZCXi4ux2eGffHh9Zl+LoJmNc4CNgHmHe36FZ2pwemV0bnJ1h62TgZSdlsbXjGCFqdKnb2Bdcl5LXGSZrpdzaGFxfotsfJ1unpOgtZmqa09APTI6V4SoeW1GYm9bSFRFYWJmZmNfY1hkcHR1bXllenpqem5ne4ufr7ugsLSknIychHRwdIyphYGZnYmRtZFtdXFphZ2hucWlfXWhkXVten5ubn5mboKCg3+DnJiIgYGRmqKbk4RweXmNooqTi5iMbWVlVlZbZ2+PrHhcVW15YVpmZm5qdnpyenZeboaWgmZiWlJWVlJGOjI+bnJ2cn6Cfm5iY2tre3N3dHCInHllZWlijoZva2dkcGlxfnKGg5+orK3Nuo+vsJR9cXJWZ39wYGWtrpqLl5CIfH2FkoZza4vc1JhhTVlVQioaChMTIxcDCydYlMzc6NTg6KCw8P//5OTMjKTU4MissMS0oKzA2MiIlMDcs4PLp4+jg4eHp7OXw6Obo6N7g4uDe397Y3fD/8/LtLTE3NStrXFhYmpiepODa2xQZXWBgmp6d4eUfGRdSUI6KicrFygwTFVNanJyendcVVVRZ6vjy5FjampmssR7laqrlaKisJKYuLSYnaaysby9oIZ1a2NlbHRpYG5+iXR/iHhsb3qThnuBcW5wX2F8iZafiYmPmKCVqKGZfZWKuL/B1Jedp31bamxseqymeGdyb4GJgY+Hi3tRaHx0YGxxdHRwaW55lJ2qq/CUhXKGl8OgcWVuc1hceY5ua3hwfX6Tm3yVobbXb3itleK3dFgxDjZzrKihiWJ6h1tUREVBTk5aa29ncHR0cGV1dYWOfpJ2e3OLi3+88P/c1NDMqKSJiYWZudWtiYmxnamhbW11gYF5kZmZmY19fXp6enKGjn52enZqZ29/k5ugoKShkY6Kmn+HiGRpaY6ei4ekqIlpZVpSU1tneJCUeWldXV5WUlJTW19TY3NjY29nd4+Hc19LQ1dXPz9DP1dbc4tvZ2t/d2tja2drbICIcGRsaV1haW6KgoODbGRwdYmSiqqXn7Sckb2qdouYhG1VWl5fa6CspbGuin6no3x8ZV1Wjm5rh5e0tGBhYV1BMjYyMjsvGx8nR3eXr+O/8//snKzAsMy8xKR0jMTUqMjAyLCstNC4uIiUu9Orm6+Ta3N3o7fTw6unf2dfa1qKg3eHj3Nfd5//v5u/pICInISRbVllenp2q6uPgHB4jZFycoKHr6ukmHFhUj42QysfOEREXVVpY3NfXEZGRUY+c5Zyc39Ubpr//5l4goSPqpiZbYCop5yjp6Cdp72fgn9+bm5rY3Z7Zmd9fG2AkHV4eoKKen9vfXdqZXh4nZyMiZ2knKW2xs+RnZTC0bjEimtuc3p/V2yTqqCDfnJSaHVwipO02F9ib2NlZHiEZXl9fYGJh6ff6amWemuPqKF5fnuTbG19am9wbHl6enuooKWurvfUgNnq9pNwlEUmWn+grKV5bn6LX1w8OUFOQkZPY2+ElHx4eXV9gpqaxs6TY4unrNzs/8zQlKG9vY2Nha29oY2BfaWRqY1pgX2CdoaKhoJ2kpqSjnpufn6CfoJ2c4N3f4OLpLCUnZmehoaLi4BsdW1mhnt/nJycfXF2ak9LWICAjXF5eXJmUldTS09fV0xsfHRkZGRcaHh0b1dDY2dLUzdHY2drg3NXV4ODf39zbHB0iIyAaHVxcXV2coKDj5OIfHx9mZ6am6OLkIx5fXpib2hwdWVibn97nLiokXVqbmuHnHBtXU1WYnaPj5+kfISFVUVFSl56oopeW0dDT2eHr7fn//+7j4OHf3x0kIiImKSQsLTMsMDIqJiXl4+bq5d/f2dTVnKq2t7CsqaGampqanp2fpaTe2N7k6+bm7uPiIh4dHhtfYWBZmp2i6ubgHyRkY2SopKrp5SUkHVdOjpCT0tPPEhciHmKmWI9NkFFTURIX1FUf11HZrH/xHN4goiUcXR5mKqnoauUkIqAgn9tjX9kY2dpcGxTZGR9h394aGd9i4yPiomBaWpkZ2OYln+btLG6osa9rpp5fYOmuo+NnZBrgHRrepOcoY2NboFvVGN/iND/fUtbU2NwhXhYeHFjb36DhJWBen5reHR9bY6bk7R1bYZ7f4SBlYJ7d3zF4f+n38xw2ea+f3x9TUpWb2xkaWliZmNzaFxRUVZONkdbZ2yQmImZhYV6dqr//9Nvj5SkrJyslJlxhaWlbXF5hZGqioKeqp7KnmJqbm5yen5+Zn56ioaGbnqKenOHk3drh4t3iKTA0J2dkZKKj4eMjJV1alZ3b3t0fH11dm5nT2hwZF15ZWqOintra0tMTFRMWGxscGxwcHR0cHSEdGxoTExEWFRUU0NPT2dne3tweHBsZISMiH19fYWFhoqKprOfm5S0nIWRfnpja298aHltYn5/dIB9iX56g2+TsKiRZWp6b09cWGBlYWViXnN7Z2d8gIR5ZXl9fc7ewpKGel5OXmNzc3N/s8e3p6drZ2Nvg4ODn5ur2+Ovw7Ofo5ubg4uDh2drWn56jq7i2q62qm5qYm6GbnaKloZ7Z4+nk6+/r5urkHx8dHiJnYVlcm5+o6ukgGhtiam2pouHi3yQjVU9VnKak2tbQFyQkYquglxhZFxXWEdDWlZaTjtFTn99hZOBcY1tc3KXqqygl3t7bGN7ZGd9b2VlXGluaVVqaGuKk3psbX2TmYN8inVsbGZlZ3x9i7K2v72qv5Juc2VfY6OndYaplWpzdniclpaGenhzgWJrYm14n8aKRFFgXFNpal9qV2qKlpt0cn5zd2xscXZ2e3donXWCl4eMmKWeimtweLHC0qOLdH2ZcltrWEFhbmZvbGxdfYpya29kZGVdTkI6S1dbeJS02cmFiYaattfbv3dkZHR0hJGFaZmZjZaKhnp2drqakqKKruaeYlpyeopykqJydm9/g29/i3+Lg4uDc3eLi4SQqMDJmaGimqenm5iUlXVeWndXYGRlZV5yk3+EaGFZVWJqfpObh4CIZFBcVVFpZWFJQU1ddX1xcXlheWxgXFRgWEhUWExcZFxsaGx4gHyAiImNiYWFlYqiqrbj/++siLjVpWlSan9/dISElXmKjouYhIWZopqKc5ussJWBfn5+d2dgZG1haWJiWmdjZ2t0dHSAiZW1ybWaoqKinoZyWlZ+goaLm7+/p3Nzg4OPb3+Xn7Pf06ebg5uvr5OPm29zY46eqo56mrKWqs6ebnJqepZ6mpaGgoZqj5uro6/Dn4+HZGyAgIChmYWCXl6Lg5uEaFlZfbKqgmt7fICMXU1ahra+k09TZHRoeZSNgXaFjHhgWGR0fWBdXFpviIClmXpRX2xzhpKepI99eHNoa25jZG5nYWRjUV9cXGp2ZmdudoR4j5SQkHiEhXZobXNvb3OfsLSel5ejroiGaml3eIOLoKKmcmhjgIN5fI2coYhiZmFTT2J/inxjWFRXXG+DYGxsXG+QhYGOi2+EaG2Gcm9vfH2djo6nhKjJ1u67j4x1aXqGd3hcbWVaU1NMXYGGbmdklH11hn6bd3B8eW1mWkZHXz9cfLjt8f/SiqKuw6eHdHBwcGltgZGNlaamfn6WlnJyfoqru6Ofs4dja3d7j4+no3Nrc3uDe4uHf3N7l5NzfISYmJScnbWNip6Xl8PQpH1lYnJze1hkcXFeaneDfIx9XU5WYnuPl5yMjKSNcWlZVVpmUlZORmZ2cnV9YV2JcWVpWVlJTWRoWGRgbGhwfKCYlZmFmaGVpZ2moqLSzsfDw7SQxOnBiVpel5eYnJmReqank4SQmZWqrp5/o6yciZGVjpZ/d2RwdGlxYVpaYmtve5OYnKCMvf/tpYWNjZaatqZWYpKOjoaOtrqTe5+ze39rf4OXu7+rk5OLl7+vn4uPZ396kr7KinKWonZyloZqWlZyboaWmm52blqCg4uLm4OLf3tjdIyAfKWthWVSXn6Th3iQaElteZKCcntnaGh1gW1yptafW1tjgGR0gKu2jJOxrJRjaJGld4Bfdo6lrbG4iGZzb3iWiZmKhI94Wlxra21tc2BbZVdtXVRldGJOWm5xam6VzcKGhY53c25scH+Sl5SFhXt/fpSPrqRidHxrg46Xrph8aF+Dd2x6iZ6wq4Rua1dQb3d0VlZWTlxobmtobWZebGl+k5+YmKmNdl5fb4CFhaais+ikycHm78OMjHFqmqOnmGBlXmpfQ1SRnY5yb2hsgXV6go9raGBhYWZiXlNTS0BkjOX//2qOnqObk3+UhHBtdXmNnYKKtoZuZlt/b3OLv+vTn497X2drd3+Xe5eje29/g4B8fIyQfIyYiISMkJScua2loZqSi3+LjISZiYKOg4ecfG2JdlJzb3yYfXVaUl93i4x8eKGxmYWGXl5qZk4+Uk5OYnpueop2fp5+ZXF5fVlVaVVRcX19cXmFra29rZWlsa2xrpqanpq/n3t0iKzl3ammgmKDa4ykrZ2muq+jiIyRmaKajoePiIycnZ2OgnN3d2BobXV1cXJ6eo+nq8PIpLDI+OGtfWWFndX//3qCoqKicpq2qpaipq6LY2t/f5ejq59/a3ujv7+jk4eLj4Ke2v/iknJiXlJqVlJKZnZqfn52cnJmdn6eiqurk5N7c397hIiAtMWtaVZufo9zZ5BkaKF5dWZiX2t7jKCVbYGWpppXZ5eTcH2j7rZ1m8jttWxod5t3g2qBl6GhlbiciIp8gpKftZqCd2tqZGpwcnlzbGZtbmpoZWBeaWBnd4CIb2t0ssqJaoSPhZCYiJehlYV5hpB3gIOsn26Id2tymHxedoNeenJrcm52jY1/aXF2ZlhsWV9pZGVSXXR+amlcdHhydousvJyltZ56X2xscYWe1tf09LXJxsaPfHRpcW6ir6SwlV1SUk9PeI2NhnqDdHB5ZWp+e1t4eFltbXZ+c2djTGiI0bmZep6Gg3uHlKSYgXl9dWpyhpaKf39zb3t/n6ubjISQsKxwbHCMnIxscHx4fIR4jHx8mKCYlIiAiISlvbnBzbKejoOHh4iEnZmOqp+LpJiZlbp+Z4eMgKGVilpba3+EgIGJmZGCcnZ2b3djW1dbY19vW2trg5aumnZ2doaSYmJtbWl1cY2FlbXJycGxnYminoKGinaWm6OXf3h8rOmxobayo39feLy9pZ6Ok4uIdI2ViZaKl398hKiVkYJmXm9nZGR8gY2VopaSpqvH26+QvLywxLSNgaGdvf//mZWdnoaChpqCjraacn5qRl9zc29/e3drd4uPk493l59vjsrm4uq+qoJqbmZqdmp6am5qboqSjnZuYnp+nqObb3eHf4N4bHykxKl5eWpqbmtnh1hccGlxfn56i6OzqIxlmbWWgl5/m5+PjMvuj3Wv6//4bnpQaFpld3B9e4RweH6ClYeBfZ27n3d1cHtmaGFTbXhtdHOHbHl0aVpoWGxqcX+AfXx3fY1hc4+s0bmswYmZpq50cm55fHVzbXBueX6DgldwWWeKf3p+hn6AeGFpfnBvgX9tZnaKYklNdYhua2xwiH56i6mdcYJqa4eIcHV9ipb/9P//5erep3NkhXV+houXfHR5WVpKT2yYhZWmhpN3YGlhYmJvd2x0dH11fpaOq3tsYGhxXV2GhoZzf4OkkHB5aW1qdnZ+d2uDg4eDhISQhHhseJS40IRseIiFdXV9fX2FfXmFjYWVlZGRlZGVlbHJwabWvoaLj4uQkKWxurKzk6jExcHG0qODoJyltY5yV2NsYGx9jYp6fpqff3Nne3hwgIBseGxzb2OLl8Ovg4eDfoJ2cnp2hoaGtcG5ybayim56hpqafpKalnuHl5N4eHyVrZ2qtvLjm3OAfImVkpJ/b2h8gY2NlpqPf4eAmImNcoJyW09nZICgvc3Nqpaqpr/bu6e4uKSkrJCIgaGx6fH5zamJfY6Woqa2rqKGhn5mUldnW2d/W39/d3uLh5ejs2+jztrespbKwn6KbnKKgnJiYmaOlq62on5aXm6Sn3dzg39/e3twhJiciYV9XUpeWltHXGBYcXmNpqquw6+UbHiJmYl+hpabn7ezq5iJlLbe6cF5bGRrT2V2aYV+e3+IcnSNlYKEl5WXgGx1bGxvY2ZyeYeWiIyGhXVtXFBheFxTYG9zf4V4ycWyxY2eqqO+mdn2upRqZ3Nwdoh9cnx8gZF9ZklAdIp9Z2eGl4JxYmVuXXV3c4N+eYp6W1hmdVhZa21ZZ5ONcm5+gpuDiHyZhYK7v8Tc//Gmtue/lHyloYpyf4+IeHl5ZkpbkKiJnbaeg3tsbHVtbmZ/c3R4hYGGmrLnq5xsaG1hdYJ+fodvgIB4hXltZmJ6bmdve4uAlJCsjHRoaWmRlbHBnY2RqXmFeXWBgX19dXmBaYmBkZ2dnaWlmra+yv/j/5eYpJitsba2x7uktNXNsrbXs4SRpZqSg2dcXFBZXXWCioOTl4OAgHyEhIiQnJSccIB0fIyEmKN7h3eTq5uXlqaynpKWqr66hopiamJydpKKlpeHe3d/lHh0eIGtrbbK+u/HlIB0jZmSin93eHh5jZmqlnuLq5iYmYGBgm5rZ3uAmLTd7eWdipamvsuno6efpJScjJx0kLCptbnBqZGhoZmeop6WinaGcl5WSltjZ19fb2+Dj5+vq5Obb6u3vrqykpq+hpqWkoJmVm5qip6KqqKKdlJWZqa7k3Nzc293d3yImICAfZlpVlJmU1dfYHSYmaWxwu7Co4tgeJSJeWlqkpaesqqPeIyUoqexqIpxcGhrdWlni4Buf315eIuaho2PlIV7Zldhbnx8eW5qhpeRpaWGdWNjYnWMbFxdZGdlXX/T19W1cmmUkJubpMHisIF7eIB7el5jaHB8fmRWR2VzgH9fX3WLlY9kZWxdcWd3l6CWjn9cWlxYTWRcVWxkaHqDg5KPr5yFjf//s6PMvL2ZcqKLx9iwsaXCloeTnJiUpZ1qXn+nmImVmpqPl3h0iX16bmtvcICNlX2uwvPHv4h4hXVxem5yd4d8eIiNjYJ+Wndvf4OEgJiUmKWFeXVpaaGFjYKCqrq6bpKOfoKWio6CenZynpKaop6uwvLGttL/////mJChka3Csq+vmIytsaKSh5R8iZmqrqOXjHBdZWlicpOfh7iQeICFjXmNpamlqcWdeXV9fHh0fISYsLOvn8fXu6OHgp7Gsqpubl5ycnp+b3ubf3t7e3x4fICFnaGdutbLo5ucoJCJlZqSf3t0cJmNlZaCh6+3yLiEgYV2bl5/j3uEnKzBtY2JfoqirqOjr5efoIiQnJCAeJiwraWdlaGdmaGZjpp+ZnZ6dlJKTl9bV19/j5uru8eXd3drg4uXj3piZn6Lp6uXhnZugpqKfn56amJmWk5Weo+Xg4eHi29Xb4iYhISAkXlVRl5GS2NzlKSwrb2xvraLd2OIjHRlWWmSlpK2p5aLi5ejq5SQd29pd3uHaoCYlouQlJ2WpbOVkJOCdXBiWl5aaoSIdXWMqZGzv5d9cH6Jm52afG1zd3WIj3R0dYWIcniHkIyAW4aEmL2fenVmXG1odnh5cFlgampwbmRadIaajGiJeY18an+TxNH/3lNQX1tWc2xGUnBpepuLt/jYxb2musuzmJiZcV5qo4uEhKXJxeKec3uInKGllnqCo7uUoIWimoenjHB9eYaOf3dzeICBga7W2sfPqJiYgXl6emdfd4B4fX2Bio5aZ293jKykpY2NfW11empuanaKkoKm0rpyg4+Dg5eLm4+Lj4enn4Ozv8vn///jz/////90iYmSrsa3p3yEdXZ+j4uAjIWFutbr58ywcWF6gn9/e5iAgHV5eWWJorbSwqqyuqmZgYV5hYGNlMDo3MygyNPHt4+fv8fXw4Nze3t/j39fa29vb2NshHh0eKW5lX6KoqOHh4ykoY19ioJ/e3BwkYGBhoayr5/g0JB5bX5ygqeje4SEbHWFfaGWor6ikqefm5OHj3RobHh0gLTItJmZjYGVqaWZjoJ2em5+Yk5WU1tTZ5e/r6+3u4Nje1N7h3tvW1tzk5e3s3trg5efl5KCe3dXV1dXX2dng5eTi493d19vgHh0eIideWE1Ok5ig4evrLCsqZGBdnKXf5eUbGhVfZ2OhpJ3bIiDk7rFnYl9e31jaXSCj5Gip6Ojpo6Tn4SdsIJdbmNlamBjcHx5h5OdnaqksW1mnKCXmJieeHqPhohxZGiHiX9yeY6ReneLi3qMepCBaVpcbHNudXFdYnt7c3R0aFpme4GOipmStq14ipWRrZm2fTpMeGBeWlJST2J+oqOo/////66Hc6R8bXGCln97cKCYxd3u3pdvb3iQhZnSzrarv6yohZGelpt/fISBjYqej3uAkIGJkbLKy8OkmLylrbqGa2NfeIBthX5ygmtvb2x4nJWNgXVybnJ6bnpzh4eHf4ujm3eLc3eLi4+bl6uns7ejk7vb////vLCstOD/rZmOfqKjp5x4bW1+gn97gJiZopKbq5S4mXF6aoaPo5SYnGFxaW52cn6qzt6ugpamnqqmloKKnZmx4dnVsISAaHyQf5Ons8ubj2t7b4eXg2t7d3N7eHSAkJCdubWxinKCm5ejjLSxlYF6eot3gHiFeX1yirqrn8jQsIV9dXKSupdrY2xYZG1xiYm6zqaeore3k3uDZ3R4gIyUoKyYmJ2ZeYWBhZl5en6Ohn5iWlpKT2Obv9Ojl6+rf193a4OHa1tfc2+Dl7Oja3+Tp6d/W3d3dztfZ0tbZ3N/f29nh4d7e3dnaGR8gJiBcUE2OmqPm7+ntKSIaV1mepZ/a2dUYHSRpaWNcnaDmpWdscitkpqScGSCcY6krK7Dw6GVgHGBf5aXm3R2gYOKgnFpboKOjJmgnYp7ZGahppGSqq6YfKGXhISOgoB1g4+NaoCCgIuLhYxxb35hVltdZFppYl1md3SCnpJ5ZGyAmp6Om5yHf2ZZYGF8YkVsWERUaFdTW1tTY2+6uMn9uf/yp6+AhHF5gn6Li6CQmLXJ/9Kvj3dwZHx5gZ7Or4ubvLCdoZqmq4dsdIGRmpaPk6CYmJWlkqKvy5uIqKXB2pZza2RoYGWJdnp/h3NggIGBeYmiimpua3d3f4uDfHiAeHR8gHR8iJyInKC8vLTk1Oy4pKT//6CUubWlvf/ajoaTk5OMeH15ZnKLjISZlY6Cc3eAeGFhTmJzo6SIhMXtfVpmcmtzf5e/v5d7g6Oru9veuqbGtrrVrXF1VU18aGR0lLzYs3NfW2tvf6ubf4N3eISEeIyMlam1maqadmt3o7CkpJWNhnJ+g2NwYGVlbXqmrqOns8S0hWVleoquq3NzfHBsdHlljb3qyrK6spuTg3uDb3+LnJy0oIiUiHhxgYWFlZGVdnqCcnJuXlpTZ397g4Nzi4+Db3OPm4dzb29rY4OPs5Nze4eDk39vb19HU2tTP1NbU2dnc3N/f393Z2NgXHBkhIlhTUFOYoKfr7ebhIidgXWajm5rW2d0iKC1uZ2JjZWhiXeEmIuNk4Rzb3yEnrC+taCoqZWMi4OJhXl7fm56jImFkoR/d2+BnaSgooh2c46rt6qvq4pkhYVwlaqUgGx7jHtrboWFfIRzb3B0eXNhX1hWS1tdY3p7e6vHn3VoYHNugI2Dgmdqf3VjYmZ1i45ZWExIUmldcW57aKSdkY5ad8fMwHVtaXJ2f3uIlJCRrcaian+HdHRsXUFVepqPk5ucmK2tor63m3h4jZWNfoKDk5S8lbmanqark6SspZ2ywntzZHBhYXZqgmtraGRtfYmCmpaGi4NrY4yAhISAgIyJiYGdkZGhoZmpocnR+dXB5Z2FcYV5jaWprpa6yoqLg4iEiImFinpjf4SUjX2Ci2dogIF5dm5LZ4iQfHWFrvLCc3Nvb3CEhIB4gJioyNTf///T36uamppuSmllaYGJeXio4NiwfGRkYHR0lISMiISMoKigkJGJocWeppp+b3+LmIR8eY2SinZvZ1hoXXGFhpqqp6fLyLygaWF6fn6Pd39zZHR4iHWt3cGmmrK+ppt/d3t/e5Ojr8SYlKigkJCVlZmZoZ2FfnJyho5qZm9LZ19Pd29ze4N/e5uTj5OHi3t7i5vPl3tvX3eDa5d/U19PU09DX0NXb2Nri4OHf3d7Z2RoYExseHFZTTI6Xn6Hp3d4kKC5oamObm53g3+cxNy9oYF9hZWSf2yHioV+e3Fmd4eKi5ySjIGbqqKDgo97ZnKDjot5gpePo4VvbHJ8kIqakHd0lK68pKmFe3hqcm6BgY2UlIOFh32JhoKDh4lmbHd4bl5qYlZGSmN2joycwc+Ma25zYFJlYltdaW1waI+EaYWRdGBiaGJyf3uEpHtVVlZKWmNjnMDBdW6Ogn+TfHyMqZ2CjnZ3h4eYiGBBQW2Gjpefo5Cgra3C3s+vh3B4gXFqcoubwOSpmZGWpqePiJidqda+e3NoZGFhdmpra3B0XVltkoqek4OThHhsfIGNiYmRjYmBkrKuqqrCtsrKvsaealqGip5mamqKnpaWl5+Li3iMgI2llnZ+f3x0fYWCbnuDbHBpaXpzb298dH2NhnJuc3eHgIR4hIiFeY2duMzY1Nz//LjHq4ebj1ZaWnJqcXF1haXNtIx4aHxwcICMmIyUkJzAyMitkYnJnYKKhm93g4N4fIGJfZaSal9jUGyBgX2iqrqzp9Pc2KhxaW1uZnaLh2dkZGhoeYV5eYWOorKaioJ/a3+Ll6Ovs5OEnLi0oKCRkZmJiYGFgn6OnoJyd29rV1t3f2tve3N/m4Nrf3t7i4OEeHRgcHCMr4+Tq4dnb2NvT0tLY3tzW2+Hd4dzb2tPV1RYcIB8fYFRTVJKZopvZ5u4oLDlsYl6eo5/g8P/4KypgZGVeYmSkoyJh41+f3RwjI1yhpOdloWfn4KHjXx3fnRvgH+QlYF8ZWJvc3V2jIaWkYqhv7uZr4qdk21xgIB9hZqck5uXkId7eX+PiHlyeWZibGdQVEBJdouGhpWIl3h1gnhxYVtbcHh0bHRag4N7gIJ3bG5ob4WOm7qcbVJWal5fX1CEnZlmeo6Lh3hohI2pmpJuf4ubeIR4UUVpioqCj6OfnJilpdH69uuTfIR1cX5ydpuz4LidhYKKn3t8kMHFupJ/f2x0fWV2bmtrjKRxSU52h4eLcGxwdG1xhXmCjpaKmrK+w7vHx9+nl6efd2NXX3ejj3N/g4uXk5eXjJCgjZGJoqqmh498jIV9Wl53cGCBgWpmY290bGl9jqaOg2tvhHycsYmRjX2Rpbm10cG5veXMwNzUjHtrT09PXl5ignl5pbGViXVhbWWAiJCYiJCkvODg1a11qdGalop+d3+HfISAjX19hn5nS1NsfIWNiaKypqObj4iAeIGdjYJydn93b2NQYGRsbXWJjYl2ip6Chn6He4+bm5OHg4Oo0LisoJGJjYWRiZGKgoJ+cpKPi29LV1tjd4N3dIx4gHRseHh4cICAXGR0lLiYoKS4mGxweGhMU197j2NXc3Nzd29rd2dbbFhcdHhscWVtXU5GXl5zo6+knMiplY2GimqDs/Pg1JSMnJh1gZyaeGp2eXl7Z3x8d2OIp7KlkYZzd4KIgZKZi4yKiYJ+iYR5gH9/f3uGf4SKgKXJsXuUj62bcWyQkYmJn7SRjLLMqouVhX9mbIF+h2ZsaV5YUFp/fXRykXaGfoF9ao5+Y1RggYNebXNxbYeAiJF3WnOTpMegkW9dcWJua1dcZIWRhm5rc3+AkGyFiYJ+cm+De3h4fFhRVaGqloKTl4+YgI2h5f/qw4eIdHSFjXqGi5OcnLGZhnJzg4SEnaWSjo+LjJxxZnJvl5CcoXVWSldfW2RgcG1xYWp2fm6Po6Ozp8PDr9TEvJiAiHxwdGh0fIhsfIiQhHyYhIiBfYWRhpKWp5OAkHV1inpbV1hweW1ia2dsaG1xcX6Wm5OMhISRjaG9ws6egpaSqqKajoalrY2Vrax8bHRoTz87P1pedp6qiYV1fWVxgYWRsaWhla21zcWZkYW5uqKCbmtzf3OIiHh1cYFqbltHa4SAcXF1kpqOj5eTcFxolb2ddnZaW2djV1BYYGhogYF9kZWOkpKOlo6Hj5u/u6OHj6DAmJCclI2RmYWBmZp+dnaCjpePd2dLT1N/XFyEgHxscHR4dHx0eIiEgHCkqJB0bGxoXGyAaGBYXGyLZ2t3e2t3f4d7b3eIWFxghHBweW1NQTZSZnJ3d19siIBxdWlqaoajz9fQkLCgmIV1hZqEiHJuiIKIjnpbaYiit6CHe3BzfoJrepCMjbS+iWmCgIqQpb6fgHuMg3B8osaZgXZdZnVsdIyheZOPlINvfburj4d3c3h4cHycc3OQkmVoaHRfY21rdJyMhH5wgm5oaVlqgmdkgnWAhoOelsBab4+evKqtf4iYlnN3VGBlaXJ6c3dnfICRdWl+do6Wj2dvZGRMKVF5paJ+goePg5CokJWxxp6Se4t8dHl5ioqHj6SUlIWFfmpjeHiBoXZ+i4ukrY1mUnOfeGl5emZvR0NUaGl1gZ52aneDd4+guLyMkJykxMGhvZGJfWllbXFxdWl1fX1xcYV5gYV+ko6fl5OggIGdiWp6a2RsZV1eZmNneHxxfXqGi4+TtJidqbm26vLu05dze5uTo49+npqWgpKVhYGBdHRkXFdXY1NqjpJydnJ2dYmFgZWxsaV5ma2VeX2Bydp2amJSa2ODjIyEXFFdWkZCW2+DgGhtcZGmqoaDh6d8YHyFoamSempiW1tnW1BQaIxxeZWlqaGikq6qio6Om6fDs5+np5BwdICMnI2pmY2dloqamp6Si4tvZ1M/SGRIRGRoXFxYfHB4hHR4eH19dYmYlGRwcHxsaIR0aGxwaGCAfG9vd4uPm5OXl3xYXFRYZHRxgVFBUW5OXmZ7Y2OUoHRlaWlyiqLH16+gsIiUeWtyc5J0dIejmZaDbGlseoulr4Z9aWx8dW5zhZaGjLu7cGNwcJCnxN2yi4uNfnSOvLakm3RfY29xcp1uiX91d353hqOThXWDe3Z0c3x9lp6Ka4N5Zm6Bd2R/oJeIfXB6cnCDYGV5dHKOeWVviZan5othfISFsMeqt7Gmk3BgbWliXn9vd3RwgXFlXmpyiqd/Y3hkVDQ1dX2Ron6So5ebkJCYiXmBdo6bl4yAfYF5hoqLp5SEcXleXmtrdH2NbnZ7l5ithWpXX2BYWYGKdmtERFBRaWJiam+Dk3yAlKixmXGFiZGJoZbylpqOeoqKgnZ+fnZyamJ+enJyZoOHl5CUnKF5bYaGd3twaGldTkJfcHh9lX5+g4+ryKit4cm2tp6fm2tjb3SAk6efj4eHf4uGkpqGmZGBgWxobGhnW1dTY2pyhm6OhnqClbGlpWmFpYVxia32/3ZeWn+Db3+EhGhRPUlOTlqDk4iAgG11jbaidmNnY2RkiIiNkYFubmJfW1NbWFhogHiFkZWptbq+sqKajoqms8ffr6Onl5CUnIR4ob25lYmWorK6uqarj3dnV1hURFhMVFhMWGR0dY2VgXVlXW1hXW2FdWlhXW19cHx0eHBwbISEfGh3g5+fe3d7c1hUYFBobGhcRUmBYVl+ZnJzd290dHSghX2Vpta/n5+EiHlQX2ttjGqBpcKxnouEeGZvgY6clXdramddfHyYi3uTkol3aWJto7i1vaaJjZSKiZ+stKeEeWVxanFuhIaGgYtmboBsho18iY+AenR7lIOEklhliodthqumb3SOkY+PfXqKf39yd3l1eJOFhI19gtXKraNjgpuCUmaBoq/LzIVldk5Tc2+AeG1xbXJuZnKLd3dsgGQ4OWV9hX2Kkqart6uPbIyJcYWCmpOLa3B0hX1+fpeXlIR5YVpad290bIV+cmN3gJWlalNnbGFtanqLc1BcRTlaWl9bg7DUoH2JeXl6fnqOmqqaf6eLh5uLj5+fe4eDa29zc39nb1dPdIiUlJmpnXJyZ2twXFFFQkI/Q1hofYm2fne/wND54aW2poabo4dUUGRsZISEpJicnIh/c297o7q2mn6FeXV4cHRYU1tXY09uhoZ+ho66rnqJfYF5gYFypvLqglZjl5OLhHRMUEUxKUJqhpeTgHRweXWJpp6Ka2NXY3h4fIl9cWJOal9bb09IWFRogJWJhbHBrbayqqKalpra//+vm6e3zMSYiISVraF9eaautr62q7Obg2+HiGRAQERQTE1FXWF9iY11bW1hWVFpfXlpcWlpZXlpYXmNfHxweICEeHiUp5NrW1djX2dccHBoYFxQSX2BdXFuho56c19zlKSEkZGhurKzi3tlbX1ib2mDiZ661dWkgpiKbHeFkZKPg3ZxYGZte46DcYaGi3lpY3ujvKqTiomJhoyFjYqSloF4eWVxdnKGloSCgnV1gH6Fioh4gnh2fISZc3N0eWJfe3d5lbiFhI2DhomCdY1/eXuScHt7kLCfsqKOt56y1Whkdnt4ZYKKi6C1sa6qU1drbHB5gW1idm5iY3tnd2R4QDBdkYWJfWpqmsrLx5NkbHRxhZGCYntvcHR4cXmGinuXkGR1Xm5vY2h0cXJia2BkWWJiY3CEhZF6b3t8WFlFWlpfe3h8kZGNhnZ2ipaDe3trj6eHlJxodIykrJiIjHRgcGh8dGhoaGBsjZGRkoJye39sbGA9MTY2NzQ0ZXmanq+TZIi02dm+no6Pj7CQpGxhbWVhfYmZiZmUmIhscH+fz9Oiknp+cXl9eGhkbGNjV3ufm5Z+jsaiYn6iimZqdpamqopqa3+bo4+IbEhdQT1JWmaHk4t4ZHxlWXF+eoKHb297lIB4eXFpZmJmZm97Y1NcRFxsdH2RrampnpqqooaOnq7u/69/i7vw4KCUgG19jYGNkqKqppaTf4N3g4CUhHRMWFVdWU1ZaXl1dWFhXWZeWmZ6eW15dWlhaXVteYWZhISAhIiYhGxzd3drZ1tzh4N7eGhYZGRggHl5hXF9ipJmZ3efqICgranBtr5mb21rdG5zcI6fwrS1u7qfmYZzfYSKjnuFg3tsbXN3jop7g5SXdnZ5d4KnoI2Jh4WEb2JhgIZ5h3Nyc3eEdIyeioSPhXB5jJSHfXxoZHhuanhpZIOBWlNfYohnWFhvgX6Vj4Zmc5yZcYl9Ym+Ak6vUqJWidIyhcWqAkoZ9gnh0cYmirrNrY3BwXV1dWmJ6iq9rW2N0XFxAXI2NmYmRgm56npOnl3uAfHWFgXJuc29nZGx1eYKCb4OEcHltenZraGBtal5fWGxhXm5vdIx5enZzeIBhWUZWW3uIfGlhanaWm6+Tl6hwbHiguIidjVl5nbm9iY2VdW2BfXl5fYV9eXWCbmpvZ2t0hHhlbW5mY09UUFFdhq6bi3BcbbXinq63u6iYsJWxgXl5Zm56io2FgYmViXx4hKTPu4uHinZqiYWFdXhseFxrk4eXt7ubmoZ2jpKCYmZylpqGal9ze3+HmIBYTFVdcW56ZntrY2RcbVVRYWpieodrd2t8jIxpaW1ucnp+j39fY1hMZFyEgZmlhZF9nqKGeo6yvravm3N/4//YkJiEhYl9kZGKipaei4OPj3OMpJx4dG1tcW1daXl9eYGChnp2ampiZnqSkpqahoGNlX19lampqKCcpLCUfHt7a4Nzh5eXf3eDd3RsYGx4dIyNkYF1imp2f4+XiKTM2cGZmmpnd3Z8a3JyfKOkb5Cotq1/eXR6hZWKf4FxaXqDjoSrrH9kiJB9lIt8gISCh3yMk4Zzdnt4Z2NfaXB6fIp2gJKOlJqLeH2NiY17dW9qbnhnWl11h2NCW1hfb3NxaXaCiJmFjX2AgXNpWVNqcI6Mlap5e2FlgHJnaG1ZaHl+cnyBjm5eY2t0jI1ZSUY2ZpKvm29fS1BINFCFjYGdnaWKbo56XmdnX3x8fGltaXp6d3dwYGRdaWJaa3dwYXV+hmtoZGlpcmdgaIWSno9wcWmCh4t4bVVOVltfdHRlYVZWX1dzpKS4wIl9jZWRYXV6Yo5+fnp+loKGjpaCdm52inJ6cndvf2NwfJCRdW5uc298dHFhVkpfX1RIRWWNrqZ3m7zgsIGVmaKCgnpeanaCepKejoGBgXF9lJyQi4d3b2aCfnWBgXiAdIyEe6OTt6uDg4KShnZqZn6WmpNzV2eLc0xcQERtiZ2dnopmX1dTWGBZWWFudmJiX2t/fGhkbGFtYW5qnrqrj29zXExYXIRxeZl9iZmaknqCkpaWjo+fj5ePpISslJCRdYGJhYaGfoaHh4uLmLCovHBpYWFxhY2ZhXqSxoaOloZ6fmqSoqqy0uK2ko6uqaWVocXNvLDIvKygj4eTk4ubm5ubn5uTi2tweHh8hIigjXF1amJafod7q+T81ZWOhoJ6i5CThHttiW9mksPDk2l+e2+OmpGKenl9e4qhmbTFhl6CknyFd5uMa3yJkJKIfn16hHZxaFxxb26Eln5gaHial4qAfYiXhHd5iHh1bUhDTGVoUE5ZU2F5hntcaoSZjHt3eZGbhYy0jG9vj3ZnZW97Vl92aWFdYmhpcnyNhY2mjmd/fHyMiWlRSi5ag2tPW19oWCxMcJiJhZW1tZV+iopqZ3uHe4R4eHWBgoJqe3NwaFlpcnpvc3hkXXWCd2dsaX2Kg4OMqXp3d2xpfaKjiHBdUlZTT1xlZW5ye29jSFiAwfXZmoqSfm56bnuDi39/h4efp4erm3tPW3+LY1tzc3SMgIVxZX6Gko+HiJSRdWJaU1tEOD1FcpKDb3+EiHVlcYqiknN7c3Nrf39/n46Chn6CgXF5YXCcpINfc4aOiqGJdX2InIiAmJB3g6Ofh4ObdmJmhqe7e2Nfe3NcODAwaI21qebapntvd1RIXElJVVZeemJva4t4aGRcWWl5eoKOrqOfk4tkUFhcfHFpbXmBhYZ6gn6KlpaGm5+Xh2NgZOTAeHl1gXl2dpaSl5ufp6PQ7OSsaXVpdYmZoqqaepL67pqmnpp7h7q2vsLa7sq6su7iwm2d4fn/7Ny8rLCHq7efj6uvj7PDr7efi4d/g5CIhJCQjW1paVpacoefz+CwjZGNhnqLkKaaiHJvYYGUvcGFcXF0cXZzgY18h3d3lp2di7J/Zmx5cGxpj5ZxhZGQh4SGdHqDhot6b3NwdWh6ZFdkeqKWeYKCjI1/jI6qkmRTS1dWW1tMWlpgXIaAb2V3dYaPiXFrZmuUssX/5IhgXGVkZ39lZmddUlJOUmlzbnp5enqTc4h8fH1paW5mUkZLS19fY0w4NISIfJmhqZ2ZiW1mjoqGe3Nri4BoaHV9fmqCe29wbHFxdn6Hg3xxdWprZ3B1eZaTg7DNdmNvaHWCnqOAgX1yc2dYUF1+jouLdHRlda2mxq6Wf4+Hg5Nzb4iEdIiUiJjAlKCQZDhYjHxgaHRsgZGViXZ6oqujxLSdnX56a2doXDlFUmaGj2+ImI1daXKGpqt3Y290ZHSIfI+bl5OLi4Z+emVNZYGciHSDo5emtpKJfZ2pdGR0mJyLv69/b4N3d3ufp39rc3eLZEQ8QGSBobG5//+uf4NzdFxUSUVVVlpeXmdff3hoYFhhZXGCepKWn6ejg2Q8SFBgXWVhaYl5anKOeo6Olpqni5OHa2RsbJBsdWl1cYKChpanw8O3tOjsyI11dXF1jpKeho5ykq7Cr5eLi4e3z7+rv9vejt7+3rLKfo3N8fX46My4pJSfv6eHo49/y8vLr5OTf3ubm5ukoKiIaFVlYVJmfoujo5CQmZ2diqqbq5eXgGNrhZCjoYV6gXlsYGlwc3SDe3aBkJmIgWpuc2ZoeIKOmZSRln57fpmFeH91eGloc3t6bWRcZGZ1c3ZxcnF5g52Yi7Gjgmlvb3NhWlJPV1tgXWxkXWVvanZ3a4Z5bW6Qu///tHRXaVtiZFxeXFZaWUNAYmt2dnlqXltrlHB1kXl2eo6CW3NTU0NLSFSAoICQuKWFeXVtXXV+mrKug4uDc2R8fJGJipp7b3t4aHlphod3ZGhhbmpzbGhtfnNzpMWad3tsdYKPs3x1jqKXkHBNYnJ3i5h8dW1iemJ7X4OAgISAiHSEhG1hcYWZ5fWEhIRMOGSNgXlpbU1pdoqGi6PPuKDIyaGWin9rWGhJUVJmh4OEfHyljWpucpuLi2xgcHR0bICEmJikjIuXl4+SemZpYXlwgJirq8PGmppxaYFpXYSQoLjos3d7k397g6efd1dnY1RUVFhgdIWplanetpqTh3eEcGldSUlaVmJab3drZGBcWGWFhWpuanaTm5+bgFhMREBNeXFxcWFmho5mfmJ6ko93c3drXGBYWHF1UUlqhoqCp7vn66y46LSNcW1lbW5ibmpyjnaLi5Ofi39ze6/Hs6OPk5eH0/+2kqJ+gpmlqamcoLjEoHerx4t3c5Obl7Ozs497e4uTi5OXmIR0fHlpZXpmbnt/iIyllY6mmpOffYWEYn59kYt5fnZ9emdeVV5wdJqGiXOElZWQe2xueIaNioGQpaCWiX1+jYB4f4FpaWF+dF5gcm5gaGFjcnJ0coGUuNeBkWF1qJ94cWxnVlRKTltKW2VZT2ZlcWpuhnhpg4+PgZaSyH9XWFJTVUhJUVZTV0hISm52jXqLa3BwWHF9gYaiooqbj1tDIyMwaLj4lIR8hJVxaXl1gXV9gopmfmNrc4yYrLmVjo53Y3h0dXV6cl9raGlpbmdvbHF2Y3+chX6HeHhtfpeQWG2K3++wgWFaW2dcZGVeWmJ7a4SEdHyJgXVlbW1xaWaGhp3NtWVZWTVJcYF1dl5aYoJ/h3urwNjAqbWqnsuzfGxdZUpaa3t3dHh1fYJqantni4B4dGFpYV1ldYGVpaiEgIyLj4ODXmZeeXWMhJyjs7uWkm5eSVFldYikyPyscFtvc3OLm39nW1dMRGh4fHiNlY1pXnJ+i4t3bHh8cVlJPlpWWltrZ1tgaGyAdXVtamJWcn9vc3+MZFRQRDxZUYlhcWp2fmJqXl5ea3Nra2tgWGxoeXFZRXaSnp6rx7eooKjUsYWBcXJmgnZ6TnOHc3d3f393b1xofIh7d3dna4d7x69qcn5+domhva2MdJCQj4eDj4OTq3J2grK6kmp2f6+Ti4t3X3CAeGVlWXKGdnd3kJCMka2KfIV9emdkgoWHhomVjZKEdm9ieH52gIePc4uZkJFueoGYmpOIfKC5saSRa2uChneAhHNyc3ZmXXF2dHJoXWFkZnGCh7O4o2xPWZy1nYFuXVlQXE9UWFBLWmRca296cHt8hmWRhHFejW+eilxeU1xZS01OSVRMSElGYnqNlp+DaGBddXV+dpqSa4ezo1sjK0R4mOCEjGBkfHiJgX1lfW1pem5yXnNzd3SYqKHhgl5ja2yEiYWai3NwZFVuZ2dkeXJye3h9lqOAhFVqe3BlgY6rrHVxdltHWFhNWmJfZ3B0gHFpaW1yamJ6YmpmZoKKcn56YkYeNmZudnJec297e3d8fJStzb2irqaPl6yodVliVm9zaHBldXFeZm93g3x4eH11aWleVl52iY2NiYGAiJCAb3Nfam56kaGFhJSrm2Nqal5OSVVdfaXo/Ix0XFxjb4+Tb1tPXHiEiIiEiYlxaXl2emZ3e3dscIh1VU1KUl5SU1tvV2hsYGlpWUlaanZ6a1NXS1BATEhISE1NYW1tWnKCenJuZmqHh3Nzc2RgcHh5VUFVjoqep5ezg2yUrJidfYVuenqKemdjY2N7f3tvYGxsWGhgaGhoeISLd2dHW29/gnZ+rbGltZyQhIyff4uvo5OaenaChnqGcl6Ctsqni2tDb3R4gG1hbXJuYmuHhIyIhXJzg3RsWnp+ioB3gaOJhZF8d2pqenhseZR8goaPenZ5i62xnJlvc6eaopaEg4KIcYR/dXhxbGdmiH5+cGFnXFRccoKUuoJkWWOCiY+AiYJpblRZSk1QVVtcbmt4bHB1foKPfJqNbHyYotGqc4ReY05MUllbSUlAQFFmbnZ3W2RwfF1pXVZuXoJ3U4N/Sy9Th3hYVGB0aHxwbHR4bGV5YWV1an5yYmNva2R0fdFVYmZna3x0eZaGk4tsYWZub2hpUV5jYGmWm6ideXJ/cHV+a2t0kaJqV1A8TUpKY0NQWGVlZWZeZl5ba2Nba2dfW19ne3dnOyNPc3tzW19/eHh8gIGJjZWCcoaHb1h4mZ1danJrb2hsbWV+bldrb3RseH15cWJqUmZqZm56jmp2kYmBiXhsbHt3an6GgWVxhHxvU2dmYlZSUVFtfZV4cIBgTFhYYGhEREh8kHx8gJGRfX1xfn6GYnd3g4iIjHVpSUpKTk5PX39fcHRcaVVJSVJmdnZfV1tbW0RIUGRcQVFJaXldanJueoJubn+Hh4NvZGBoYG1hPW6Whpa7r5eUjJishXV5fYaCfop3Z2dra3N8fIh8aHBwiHxwiKCcsIxwX0tTf5+LbpaqjY2VpLSkoJ+Xq6urinZmdpKCdoJ+gqK22r6CZ2tvV2iEfHRlXV5qb3OIlIh5fpKPfmVsdY+Sg4iPh4SLlolrZVdWbHZ7g5aUgYV4Y3eQv+DEln15eJKXk5OSn5R+lZSFhXVzfWZ7gHhtYWdiX2Zpeo+Id1FliYVugICEa2JnX2ZrX1tkbXZ9c4B8jYeAg4iLkLd8f5y2vKKOeHh+W01cUVlPREBEXFZSU2traHB1aWFiXnZydoNvOyMnU4ezm3BYXGRkcGRwcGxsfHhlXW1dfYZyemNXV3R4aVlZXmJzc2xpcXZ2b3R5YWpzjHRNUldgZWpfXG12en9kXWpncJSdhntzWEU+OlNDJERRTVpeWmtjY1dcZGBkTEBMVGh0bEQoMFxsfHh8fHRogXl9iYp+ZlZji2RQcIF9cm5fa1xwXWlmYmpzX3BsWGWJfW5mXlNnZ2dra3uGgmp2gnF1eXRogH93b2JqeWlZUFBXa2NPSlo+TmFVUV1cUFRUVEQwPEhwaHRwZICIkXV9cYJ2gnpze4NwkJiJdXlWTk5aW2NXb29whGRhWVFVWmJiXmdrX3dvbGBkaFhhVUlpdV1ianaCdnZ6fnN7h19UWExYVWFtjp6eprufe3B8mJGFYW12inZyd3Nrc29waHx8cHCMdHx1eZjA2KCUdGhcVF9re49+loJ2jY2RnLSwp6ujx5t+enpyeo6WhmaOnpKiim5mcmtrb3R8hJCVeXJ+i5OYkJ2dpYVtenWBk5uJenh+oLepk3dybldujIJ7jI16fXxwc5muyNO1m4xyrLSZqqSlhIeXoX6diX6FcHZwbnFjZGRfaWxbYW5qeY+EfoCIh31ne21tW2B9jI6Gh496hqGplHl6eYl3hGqGf4hXUVRucn1hMzxHS1dSPEFNPzxTb1twdGl5dXJiboZvd0cTADuLo6+7n29bUFBcdIiEfHRsWFxoXW19iYqGUl5nc4SUeFlpdnpvfHh9bWJrdGh9dm9zZGVeU0xhYl9ccW5ud3BpcmdodXWCk4B5SVZPR0QpKT5KSl9XU2BUVFhVSU1NPU1VVW1VLSE1TWl9pZl9cWl1hoaGdmdbZ3CgeIGFjnJib1twWF1VVlJbb2tgVF1RaX56fnNjY29jU1Nzf4d7a25qdmVtfXx0cH9rT25uYWVQUFBbW0tPTj5SZk1FVV1QRFBMUFxoZGxocGhsjIGFdYV9inZ+fod/h3iIkIGBcWpmampfV3ODgHyMbIV1XXFyemJed4N7i3tsdIRYbGllXWVlYWp6fn5+goJ6a2dfW1hkZGVNUYGiprK7q39bXKiwiY11Xmp2dnNva2t3aHBgaHBocXV1cYGVrbW9qZh4VGR8eH9/b2Nycn6NiYWQpLi/s6+vk4p6hn5+cnp6aYF9ZmZeYmJiaoODi5OImMWddXqus3N0camWZXyEcX6Jq7qfmKfF0sGXe3VnXmKIjXV2eHlre3p6lIiglKu0opmgzqTRzqOPfYKFeIpzdIGVhGpVW1tiYGFfZ19Ma5OQgWZ0k4+CXHh+bXqKdI2gp5uz5K+Sg3hvYGhybmJVWFRlY15PTWxaaks9QUY+V0g5OT5DOFhkbHBgcXV9blpiYl5TMw8fZ3uDi3eDf2tnZ2Njd4+PaFRYaHBkYHWJpZliVl5/e3RwWG1pYmtzdGxpamJnZG11YldUVVpTTGVqd3xpTl5baIVuW2Bpan+bjHFaWjswODUuNjs/Ozg4RElVUU1RQkJKSkpSQioOKjpKgo6KfoqOcnp2g393d3h0fLGVjX56Y3N4aF1VUkZOR2NwXFhRUVZiamtna19kZGBQWFh0h3tnb2Z2fnZ1jYB8fF9jXk5maV1gXGRXX19aSkpaTkldVUVEVFh8hIRkcGxwgIyFgZGJjY6WjoZ/k4t/hISAkZmJhoJ+cnODh4eAiJSImZGBjYqCnqqDj5uTk3RwiKC8fU2BkW11amp+foqampqTi2tfWFxQVVVZlcaaqr+Pb1yEsLSZeX1uboJrg3d7b4B4dHBsbGFlZWVRgb29qXlxhWlkfIScmHdfW2Z+goF9hYyYuM/Hs3dygop2em5hdXlxcWFZTU1WYoqippd/g3t0uL15bnZ/Y3RtgmxmgHWEfnOJqJeZkK2wnYl7aGFhZGh7gGdtd2docneMhrKokJuIprnZsb+ksqaOjJF3dGp6gINwZFBHUmReYFFPRT9qoYt7enxikeFtiZ2KuMh8hnWQjKaWp5V8dWx0cXJYWWFzV2NWX1dZTTE+TS83PkFCLycjPzEpSWRkaGxlaV1iVlZaRksjG0dna2tze3d3e3Nja2dzW2d3a2tvaFBkbGR5dWleTmp7b2RkbHVidndrbH1pamdkYHVyZ2hVVk9DWGFmb4BdRmN4hXZrZGFmc4h0gZZrLyg1OTY/OzA0ICE1PUZOPlJKPkZCQj4iEho6TmqGhoqSn5t/g293eJCUiJWVoZJ+d2t7iJSJcXpSP0c7TFRZUUlSVl9rY1NYVFhgUDxcUGRgcG9zc2d+ZnGBbWxoa19vamp1fWloaGNja1NGTlZebXFFTXV8lKR0fJB8iMSFiZWtpY2epqKikoejo5SQiIm1wYpygrqnh5evrKSUrLDFuZ2Vtp628vOvu8efcGyQ4NRhXX15cXV6boaChqaeqot/e3t0YEA5RV1xnn5+b193gJyQfYWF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NS05VERET2uGamZ1eY2cqLO7u6+Wrp6alYmdlYmFlaGVem5qenqHl6fQrI25tq+bhHlteXqDdHNzhXSLuduUT1pQPjAsKzU6OlxaVUVQc3ZkfnyMcHFmbWmPnU5JW4qnpZevmpe9stXxvaerw9nLuLa508m2zMW/hn+kf3uRfXp2cnaAhYNvZ3dxenl5epmp2cOk2aqDg5G5eXRueH2Gbn+PfanG1f3R6tylVkMuFg4hXr6uIlJrc6dzY397d6PDr4+no4+Le3t/l5+brIiEmJyknKR5XW1udnpzc1dUZKGtoqK//P//8mZ7pNG5po+IkbrDrK2KfIV+b3SBcnh5hoOEhY6PoJanxH1mY1RVXm+k1Om2Z0tAKTk6aqujlHB0dYGBcWp+joJaY2tfZ2hofHxxeXmRjqLCzsuvt5uHnMi4gGVxfYGpuZJqamJOVlpCPk4qHgYqJjpFbY2MdFBDO1ZKVWl5dHyfn5qWpc3N//TI77Ojb3NvfnJyWm6GsqaunpKKipOHp6urmKCgrJmNoZaKi8/frLyocV1mcoZnb2tzlKSwvJyJsb2hfXJyZoKipqKXj5OTq6eDdHBgZFhYUGR0lIRUcERIcJ25nYlxeX6CenZ7b3NzcGR4WVlxfXZudm9zb1d0ZGBgYVFZXUEqKj46PjpCWkJGRkY2IiIyNjE1LS1MRDxLY25mZnmBpayoqLu/u7K2no6GgpGFgZmhqpKKfmpmh3uboMChmZaar5iBYnJ/dnBwbnqLhI6lw4tUaVYzHR8wLjFEZWhfUE1faHV+dpGGl4Fzd43g0m9ikMvDjZCKkLK1xNC6vafB2bKchpe7ppa1wNG1laScgXx9f3ducHJ/jm9sbnd4fn2HnsWmfnJlap3EtLuKcm5xbntqbZGDj5Svtrfb9v+eVT0OIVF5ueGGLlJaenpiX2uHl6+ni6Oni3NzZ3ePj6uvh4OYoNDM1MRlYW1uanpjT2hYman6/+P//+Xlem+Mtb26p7C9mrfUpZabiIKDgHl2c3Ryn/TBhqeYaaaXZFZncF1mf5uopY5rSzwdQVKOg6fQ1KhpWVlyfpKSi3N7Z1BQWHSFeW1uioaOkrvfw4+QgHCYsK2NdXFxeXqOinZ+alZaTkZaViYOFiImNUlxhHxkW1M6OlptgYiUr7O2wsapxejcdGtrk6eLh4aCenZqcoaWyuKujoaKk5Obo6uwqJB9dXF2ZpJ7h5CkzL1xZnJeX1tbY4CUzPDxmYm9xal2ZmJupq6fk4t7j4uXhIBsWERgUFBYcIR8bExYMEhxmZGJiYmRnnZybltzd3t4YGRcVVlheoJ6eodva2dgbFxgXFFJPT1BPjY2NkJKPj5SUkpCLi4tQUVRPEREPztrZmpygYWhvKSku8/Tx8Kuoo6anqaqtrqiioqGf3t/e5S0yZmZkqePhHlud4t7XHd9hqGakra3iF5UQS4pGBkbM1JaaFZhWWdlgHVwhYSKiZadj87/h11lg66dhKGLhZutrauvo6aekIiCeZSPn63Lz7TJu8iZcoCCfmp0eXZ3c3OHd3N0foiErHlzcV92lJqUpnZrdHJybGJffIKCnbqvq8jU6MuSa2xsjICl3aVNXXKKmoZidmp+ep6mxr7SsrJiZ4uLr7+Pc4OHsMz//JllZVpaYmtbaGCxze7Kt/v/sY1ye4iYvaq32NVyp8DBln+MhZegmZKLiHGq5M22t5B1doNgWVZbcIWaj3xdUlc7KClVdr6318DAzYlhXnJ+g4uXf3xoaFBJWWF2ZnKCg4+Lu9DAjICEmJV1fX19bnp6ioaKinpmWl5SamJOMiYiKjlFSWWAaG9za15iaXmAlNv//7KWqbG1zLCEe3OHh3N6hpqShn6Cgoq2tqKOan97i5+XpLi8lJWFfXqKe39/eHh9kXlqgntzb3CcmKDs//+5nbmmhnqempavt6N/j3+ThIiUjHh8YFhQWFxgVGSJVT1BbYVpeX2BkZGymnJWWn97j4+AYFhUYWV5knpqbnODc29raGBkXEhNWUVFMTU6Oi4yUlZiXm5lWUlJTUk8RDxPS19eco6ReXmYnKS05/fTz6qWlq6mmq6Wurqymntre3OQnMTFnY6Gk4iEgXp8gWpPbF5ofnqBqraTZlE6NS0VFQsoS0pNUmR6fHtoSmqDmLR5c5i0sqp2b2JudpiKl4WEnbawo6KMjYuBkoh7iJGShqSppLLC07+Di4BvcHpoZ2x0b4iSjY6DeYF8aHl8XmNnbZF9eY9tc21oeHJyhImjoIWQsq/Dh3qDqsvHiKy8dGlheX2VlXmBgXp6cnqerv//8oJqcmJqprN7f5uT2PzstIF1WlJKY2OMnLW9smJ/n8CJhY6DfIiZmqvg/76XqJGmn4yZsru1rs/cobajiI2LdGV2Z1hZTltsjZqfbHFaVkcwPWWu1ruopIBtcXJuXmuDm5yQgHBZQVFOTl5XZ3d7h5ikjHyAiYWRnXmBhoJ+hpKShn52WmJaYmpqWlJGQjY1MUlNUGRjX3eOmu3JfIzI////on2pxdCopLePl4OKinp+ioqKcnZ6fnp6eo5uZ2+Lj6vIwLiRpbmehnpzh4yclHFxgmp6n5eToMSk8NnFsZGJmoJ2jpqeu7ufp5OjkIh8hIR8hHBoVFhZWVldYWk5QWmBZW11fYWBkbqqinpia29ze2tkaGR8bWWFgXp6gn6Dl49/d3yEgIB0YT01OSklKUFVNWF5gXl9ZVFdRDw0QFtXU1qCen1tbXiAkJSzx9ffr46SpqKeioqSe4+fj3NsZHyUsa2ShoN3gIWCioV2dXJ2W2docJSrtKN5Y1Q7Mh8TIUFAREksW2NHUllafpetrqFsgKWkdm56bnRzhY2DkKq4v8Sxm5aetZuIfIWHi4eLgXyTk7zbyJidsZp/dm5ydGl/jqygh3dwZm1gf4JzY21/d3l4g3R9ak5yjXKCi52Pgop9kreaoc3d/uOfb6ywoIRweHmJgX19fZ2NdYW50a52poZyipKKfnuDl6PPsJiQaW1ybmJPU4SceWVico90ZIGuqn+AnZWin5zJup+wjaKfmKm+w8TS//DNeoOEbWpvaGpndGViX2SBlpOAnXJWR0xpnaabi4x8gYGBgmpXY3eEhIh1cVlWXmZzT1NjaGhsfISBgYmBhYmeioqCfoKKio56YlpaZm5uZl5mUkZKUUVBMThEVGeLmrKh///QfJ+z3v+dicnQxKyzp4uHhop+dn6afo52anJiWmaOhnp3h5OX0+TUmHGVuaaGY293gIyVfYF6fo+7g4TM3MXdyaWBeoKSfnqCh6fLx5ufp6SQmIyIjIRsYHB1eWFlXXl5QS1RfYlhdWl9cX2BnZaOlopqb3dvX3NgdHRgYX2NmY6+tpKOs7OTk5OMkJRsPDQ1LRkNJTklSZGNjYmlfHRMTDw/V2deboZ6gXVtXXCAiJCr18+bh3uXk4uXf3+De3uXhHiEfIGNipKPi3iAgZaHiHiAhoF2eYKYutjwu6aIcUIWGxgtOEYvIxI4Sz5VeoGMmKGHk394fXlsiH92ioV6gYaYsbu/uaGao6KpsZqKmY+Be4mGfYGQrb+oq6GzvqaQg4Z8d4iInIx1dmxrdXeFdXx5fXt5inpobG6GgZ2Ca36Kj4WdnY+lxunLscXpvtezn8e7qIxwhJSQjISQtY2VuZV9bXGdlZqCjop6bpOHj6uckIB9gZKahm9naFRdhXZrg3Rkqa6mk3iNnaaHkI2ep6ilzqPI6fLfrKHfxMXGv7yVmq+khXJnZF5vdJGOj6CocVpTWIWVfnuDfHCBdW6GZldnYGR4cWVlVmZ+Y2dnYHBgYFVleXF5gn6CkpqGkoJ2hoeHj2NbUlJeamZaZmJeVlldTVE0MDBLd8aqwdn///+re5K20aGpwLjAx7ejh5aOfnqKipKKhn5qcm5iboaGe4OLh6/8+Mx5aYWeun5ra2R8jH19joqat9eomJDF1bG1rYqCdnaOc3uPr8fPq6igrIiEjJy0oHmFnaGNhX1dVUktNWFxfWV9hWlleYWJdZKypnpqZ2Nva2OEZGyAia3NxbXSxq6irrObm5N3c1Q4SDxASDw9UUUtWVVgbJiolHRQQ1NPb3aamnqNcW1hfJR8dJe3r5OHa3uHg497f2dfZHiAfHiFfaGSnpeXmI2dlpuTi4WYoJSbpLzm9v+an5g/KRohKCwiJR8iKkVeTk1JYGtraFRfaWRdVmR4hYOYin92fZiryNa3jqCdjoWQppidppCDhH9vhIOTu8OMnc3Tt6ywrpyPcVl0cnp3gHmDiox9f2J7cop0cXhcVm+Mp6uMjoSKdrW+u62gfYh9obG+1sqyy6uvm3tzhIyMhKSMgKSokZ2FjaGdnYV6hoZ+i4Ofi3yAkJmJosKji3BgaXF6gn+ffHWNhpePiHF+hpOcmaKnvMXi0/DZtsuMbYqTraqbrKWuv6ytnn98fYaDmJmip6x1bqucfJGOi5eIhIWFfm5zZ3BsUG11TVZSa39jZGRwZFlNTU1aYmJqdoqOjoJ7h4N7c4ODb29XV15ianZ2XmJxhYFpWERISzd2xv3///Tgq/+6gn6NkcTUuJfDr6eeoop+hoJ2ipKShn52bm56iopvd3+b0//0hGFxdY6Oc2dnYIB9hYGOlrvXoIiQabHJuYVyepZuYnNzh6PDq7TA3LiwkHCEqM29jaWVjZWVfV1FOUlpaWlZfY19dX1heYF1mb6+hmpmZ2t3i5uMkKiguOn/5Y2twqKeqqquk29fQztcRFh0fGgkMEBUTGBQfKyMlINjS09Olv+eWXllWWmUpJR8bJOnk4Nze3dzY2NndHyAbHSNkYmdqpKXo6i0pZaqr5ent8rat6up0+3uzHRKOx0mJkBSZWU7LThNNjE0NkhLSktTVVRhUVNiZm2IkodxZG6KjZ+zrZ+Xp52KhoqWp5msqZOPcG54lpSrn4WgnbKworfawZKkjoaFfnSChJGnimuEZm17en52ZFBlhoZ4h5uRcqClwLOogHWDiImkpaG5tsLWorqfl4eHi4OPr8CokJiMlISlzaWRiXmCioqOi4eDnIyYkZ3C/6uLeHBpZV5ue5ycobGSd4B8hXpzk5iNmqOk3f7/2JGm26RxjouEhX6AfaLHyLm2m5ChpqvMsa7DyK3ao6yQraKan6CQnaWSgoeHgIxlYWlWUl9fX2hwZG1dRT1GQkJOWmprh397d3t/f2t3b3dnZ1dvXnJ+foaChYGZkXxwZGdzaq7Cwa1caH9zhqJiXXWMvOivh5uDlp6aknJufnJ2dnJ2joKSimJufn+Dh5vg/6BcdXV+dmpnZ2BghHl9iqqXk3tgUE1xrbGidnJmgnt7a3uPl4uQzKi0sIx8ZX3B0eXFpYmRhW1lVTlRfZWJZV19fYmBcXl5eYGBoapydn5mYpens6OrsLysuP//cV15iamyrtqadlNLY3tve4+MSAg0SEBMTFiEkJ+Lf3NXYk5KooZhdYFhhazEiGx4hJCDd39zc3N7VGiEdIiEdYGJma6up6untLG1mrfPu8PL/eOpt6XL89FyPjMuMjw3TIywu3dCN1JpVkFRVFBHT01ZamhcZmBycW6JiGVXe5F3f5GVkKKjnZN9jJCZiYqPfYZpfJCuiXp6h5B2fIGHqdLQwaivqJ2Fi4Gir7iFdZBrXX1ncmtdgZWGcmh3iqSlrsp3kXpwiJCYoKSliYWNhY2qvoqKmpuLg6O3s7uvrJyciJSEeZGZqYF6kpKfi6uYuMXNtcbig3dwbG1udnODhJihwsKffHh9foeMlJGux7jl5p+EkZqLsKWui4ihpotwlY+QkXJ3iI2iw+jZloeY4f///9DBsq6jwKytyq67s5SUoIFdUlJLW2NgcGRpYV1iSkpSTlNbY29vY1dzf3N/b3t3X09vZ3pyloKOmp2tpdG4kHRvf57W0oFxeFxLX0pOXmFxfIikq6d/Z4KSenpybmpiZnaecnqeorKWenaHi4Nzj9TQfIF9gXZqY2NncHiVhYaGjpdvUGRcWXGJbnaGim53c29rk6OkoLzcuKyIjXlxdZGRnZ2BdZGJbW1JXX1xZXVpYXmJiZGJkYl5hXl9eX6OemZuntO/r8uzn5SozLyMaWFteYmFnoJ+XnaSi2+Hr69LFzdjb19nd6uTg4ODi35+ajo+RkFZaVFheYiQfIBsgHxsbHBwcJCAbHx8gY2FjZKiqr/bz6Co0amml6PDtLz/7p2ks73QtV4sKSE/Py1HlNXNkmtSe6qWd3JnUVRdbXd2bHRoX1tfb4mSYWFve3BweoGaoKaknXd8kXuBgHJnb296lKGEfKargnp0gY+QhKTR1LrPzpeFgHu43q6auJNorHdsbneEeHF4cnSAlJTdqmZ3b3yGmZWgoKSklIF5mcGplYp6ipKKkpuzr8fTq7ysmHyMiaGdfYaSiqe/u8S88fm6jpebgGxtcXaGg4OIhZGip6eAhXGCj5CFnb7H3NWSl5SZhoOQoZ6TeJm2s4SRdmtsgXugsbKjqJWCX0zZ////0P+SkqPE0One0ufTvJytiX6CT1dfXGRdWV1iXlI6P0tDT19bX5NvU29ne3N3h393e4OPim6Skq6xsb3p/8ykq4OGuur5saCYe2dqXmJlbXSAgIeHe2ZqcnZ+dWltcW1hcYFhip6ytp6Cgn9ve3egmJyEfYGNcmZvZ3iIlKGVhnJnc3dYTFVdaWJmZm6Cg2NrY2OUtLSQpKSEeW1tcXl1eY2BbYGlrX1ZVV11iXFhTW1laXmFhYmZiXWFnYmJpaaKamp+wrKjt5uHk6ecdGhofGRdaW1pbXWCqqpiVnq2w3tPS293Z5ufo29bX2+eqp6WenJdTUFVWVVVcIB8gGiEdGx4fIyEjHyEeY2dnam6kqbT8//4zK3NnpqTkKypgsX/x6GorqyNZEI8Kyw4NDx55/mge2NsucCjopZ3VmNvbIB7dHBnY2uAa3BYRFlhaHVvc5ujkqupeFuNiZGWZ2xsbm9xfYOWs6SAdnSKjoqKj6a9uML/966KhX+Ogpyvnqu9u2mIio97eHWOgIWHamhCdnJzeHOdjpGjrKyokJykoY2pnWlxkoqKdp6yr5en2++0hJiklXVtfoKOl7P////55daeg3eIhG1ibnOHiIiFho6ToJBtZnKDuKWup5eYtZa73NHSp5i1cm+AiZajjJF6Z3SNmtP/lneYoXI/gNHhsq/g/7Zqi6Sx0b7Gv7uwiYVudo5bZ0xUYWFlWlpaV0c3R1NPTGh0dGBQZGBocIOPo5/T14d6bqa20dHR7f//xJOjmp7e/9m4vMejinZ1YYWUkICLl5N6anZmaYV9eV1ZVU1tdWWRqra+mnJ+a3Nna4ycoIx9eXZycnNvhKixrY2Gdod/bFBQbW1tdm5edouHc1tYdIycmHiQfG1lYXl9fX2JiYWFja2xdU1VWXWVcU1JSWFlfYV9hY19gaGdnZWdqaVyYkpWanZ2Z29zm3s3UGB0dGxkbGF5la3JqXJilq62hnJid3+bp7+fd2p2cp6ynqamoYltWWVRbVVZcHyIhGhUdHRwgJCEcYGRpbXJ0r6Sw////+jEsZqSj5SMlX+QjqOnj7Wvl4JpSDMrJT9QX3bS/9ykaF58naKkjnh9aFViiYR9fmBUZnN2cltLYWVjbHRnboSFk7KYa4m1jYBudnZka395e36If3dwhYOGjY6HiI+nq53c/9K0e1xwcWRsuKKCb3lsdWRxgJRfZHBja15oZnZ+f3+XjJ6rq7ebkHiYlKyxhXF9dXJygp6Wl7fHq4+MmKCEaX19bnqbv//Q+LG12sazpIh5jX5ub394eYGSg5OsrZWSb3CspaKPiHmBnq/I4f/r4M2Kg3RxfoOMhXJzbI26+/+VbnB5SluYrLGiv+zdlop3hKG9rp7DoIyBhXZma2uIeFVdXWZeTktPT0s8QExgaGxkWEhodHB0iJPLo9///5ZqhrK1lZ3I+NiTi5qSsv//zMC7y6qakY15lKSno7OfnopydmVlYW11ZVFVaX1taZ2xus6+jm5jb39jdLDMoXFhhop+f4ugkH2ZgnaKm3dQRGF5bW6CfmJjW3NzXGx4eIB4hIV1YWVddYFxeWl1cYWVnXlRRVFhdXlZWVlhWV2BgXF9gZWtvbnRmZmlpX1pXmJWWm5mYmuHX0NXY1tYaGhsjKi4xcmRgWF5nn5eZm6WsrKiyrqChoZ6kqayop3FrYl1iWFlYVFddHyAdGBkYHSFlYWRqbHJ6v7/xpPD///QuMHBtq6bmIWCf4SonY6Jm6mZVkxOR1I1Qll7hHWGsrZ1bXWIpJSHe4Z8Y1hse4NwWVtRXntjZ0dPZ3F4bn9zeoiwpItvdoNwenh2dnJ0c32EgXhxbWiAg4iEj5OTmKKkvunhsnp8bWNkb4eWX09neH5fZmJ3cFhWWnyFW2FfcZh5doKLlp+fu8ebp3h0gIB0eWltZW2ShpKOjpOHq6OgpJh1jZVuao+fqNDAiYKKm5uosJGmgoNzcGx1ipabhHiRorrXgGltipucjXqDlKy1ssP/9ZpzbG16d3iJem9omcbT5IFiQ0BRmqeczbq3uI2OinOIiY2iz8uQcIWWfltfeHhxXVleXk8/U0BMUDQoLFhccHxocHx0aIjAwKOj////snaGnY2FoNTct4+XopKp+f/cx6OqpqGdkZiws6+Xzr6ulol5fXV5aXFhbWFtjYltgZGxrp6GXl9ne3+YqKixhXWCkpOfo5BkZXWCkquja0w8WWl9dop6c19PW09UfHx4dHBpeXlVVWF5eW1lWnJ6mpJqRkVZbWl5aWFVTV1VbXF8dGSEtMTAua15fYV9eW2FeWpeampibmpCQ1NbW2dfc4+szMywsHx5gYGNeYF9Yo6qroquuqamppZ6lqqVodHl1ZWNjXVpdXFthX19fWlRaZGFgaGxrr7e4v+3o7vYzMS1vcrWq6OYmYZ6g5RxcXGYtahNbHJoW1lUQ4iGeW9ueIV9f5fktYqLeX5xZm1ob1xeWktLWlhjUGB1dXJzdnF8hpaKj5Bpd3h6dWRkc3RucWx7fHpvc3p8f3aIkpOlqbHEr5qJnrCWdG1oVU9kdYCYnHFYaGBWQ1RzemhaWlp8kpqkkXtyrpKevuf/x4t/hGx4XHVxiZWBgo6Sqpenq6SYrIWhoXpmd4+knHV9fnJ3j5CRsbaGe4CQfYmen5+ghZ2208OEZXZyl5CBkn90fYaWw/jlmm98dXZzbGl2d4CRhoeEVU5XZImeo5ytpqPAsY6Xg3hxqZ6Tk5h9fXZWT1RYWWlxbmJfY0NcTFRQQTE9RWGFlZWNrYx8kJDo////x39mcoKNmZ2swJuTm46ela3E0Murro6Gna2wrL+vs66qnqKRjY2JjYmAiHR0dYmBbWFldYWSqo5KTmdbd6SchJFxja6ek5erlGR5bX6q08twSEBRXWZ6hnJ/e19bYHSAiIx0eXlxgWFhbXFyamZudn6Ocj46QmJtcW1pcVllaXmBhIyQeJismJx0cHBtWX1lgXltaVlhWmJOWkpaWlpqd3eLp8vfv6CkkJCUnKWRqZVhhYmNlrqSmq66qpWdiY2luc29lY2NiX11dYmhkaGVZVFpiaWSlqaaYn6rr4ebsLSsqbXCyuPHsJGdmXeDk4uBblpwYVt0ZG9qXkpzqqSDjZqjZGZ6fZqjeYF7fYKJfGReZmpYTVBfZmdSW2RriaR+bXRze6yRdW2GjIZzbnJ0d31tZHd0fW18kHl7epuCk6Gzkl5XYHuwudKie4NsYIeEiZyYbV9talBFRlxiV1pYbXeAjpeYgZ21ooqWiqbjv6Ojl4iAcHB9mYV9ho6Sd4ebn7zMreXJqm5vk5B0dZGWa3uIpJWSpo+LjJ2NroqXwLyBlpKLjJR1XmeEcHmKg2xhYoewzMGCc3x9dltkbXpziJmWf3BRSm+clY6fnJWWu7ytqqt7fIWqooOAgIVycldfZFhhbXZuY2N0WGhocWldUS1NaZmlpZ3RtbG8oKTQxHNfZ15+foGVsKicj5OWipqRkay8s6Oqjo2NuLjXw6eqmo6ZpaWhiY2wsKSMhIiEZFlRbWVlbXJ+glZKY2NzjHBwgYWZurKTg5SQfHFdZprPw3xQTD1Zam5yg3tPU1BkdIiYgHGBgYVtbXVhZm5iVmZubl42OlZygnFlZXlxdX11hbSMiIigyKSEeHiQfJCAhF1xbW1tYVFVXU1RUmZaVl5qjqK6t7e3n5OboKiwrKyolWl9janFxamhpbXVrZGJnY2htbWNjaWJhYF5jZW1qY1pbWmKjoJ2WmZTZ397hJCUmZWxtrbq68OgmZmWhHd8cm1fRUhkbHxlcn5SVoehjXKKq711Y2yPj3VodH6Hk4JsiX9vXVlEVGVsZ1NbZXmVjIaOemlvfXZ9a4CIioR+d3NzfmxibHB8bXZ7d3iMno+Xc31xgWdld4SMs698amt7gaWeg3BUU1R0Tj4/RlVZWWJpaHt7fIiMdXmJlZmipoKqp6ezo4hgcIylnZF5go5+g4OHrP//8bmKfneHiICVjop3g4iVkXqXl5yEjaK+o6O8lXWKm5+0maJqZ3x9doaDbHled5ylhYp7dHlqV2Rpbmd0jb7blFFWh7SdmqOMgaaflK2il5OknYKGf4SFgX5+e3x8eW1yfntvbHBsgY2JkYJmMjpeeo6Wtc3p9d2klGhoZ393bnpydY2MoKiTk6aapaWYuLOzoradlZC0v8ujkramqaWhnYl4dJy01MiUfIR4dFVdYW19aWpuZl5PX1t4aGiNpb2qlpt3dIyNYVVefpOLXFhlTVladmp7Z1dHSGCIgIR9dYWBiX1ZYnpyZmJKVmJORkZeZnZ6gnmBhZF9fZnJ6KCUnP/swJycmLCojIyAgIh4eHhhWVlZVWVVUVlhZX6evrqqvsKHk6ert8vIuMisdHWhlbnx0dmhpd3ZqXWhtbmprZWtrZ2ZgX2JjZWZjnpygpqWhltLX2drdGR0fJGNjZauqvf/7Jylmoeff3VuUWBwanBvbl5NTjxomIV9fnKMkHyCdouSgoN+eH+hh3mHlI97eWVOU2FmVmV4f3R9jpeUgnd3g5GKjI6Ij4GHcXJ/dXV6i4l1gox5eHuPfHxhbp6KWGt8homOpntncHuoua+NXl1fUEpJOURLT05eZGhnhnJrjpeMfJGReYmxpqKiopuXk3uAkIB5ZYGKopZ7h5vI//+BfpZ7b4R8aXGOe3OMcJWOgp+crJmVnpePhIRxdo6byLid3odndHV6h3+UdW53dIF6gmtoaWJrbHF6X2x5equIdX6bkJmSj4iRjneMpaavm5ypoquHmImJiouLlKWhdoqbh4CUqIGRmZKeVj42PlZOUlZqjv/16Z2IfHBzg4NqZn6FjZCEi5uGinmBlKSrt6KKramsxLSfm6KuxtHJnYV5YFhocIy03LCEfJB4bGl5gWVdZlpeZk9Tb4yAeImVpaKep5ekpIFZWXJuY29gYG1lYV52a2tbU1BMdIB0eW1lYVlhaUpCdl5yakZCTj5Wbn52fnqKlZWxoZmpweDMjKTs//DMmJyEjJSMZHSIjISEeGBUZFhgeWlhaXWVmYWdsrK+lnKSl6Onx7+v2Lh8jKyAXXWBqZmZmaGlmYGlucWxvcmtnZ2JelpOam56joaSjneHe2t7fHB8cIF5hY2Wop6bo8jUoZqKf4eAYmttcXuCjIqGXVU+RnCEen6GcYSHenaEiI+eqpaQl52Uf36RoaOEd21YS0dReoF1coellYaUi3yKlZieqZ6igXF0cXiJdXaSiIucnYd6gYF2eZOEenh7fHd2fnxpc3xtf83euHFJTkZKVHRJP0xUW2FvgWZ6jW+GhpeUjHiFnYVVfYqOmp+ri3dseHRpbZGKboqfn6RwYXWSqpNreIR5emJna3iJqYZ/f4ClpZ6Gf3RseY16e6O4tcn2f2yQlZqDbIx1cmtsbXJyX2RlcnN8iXJfaHFOV2ylsp+UhYqTlH2Cg4yZnsO/tLXW06e0pY6Ol6C4xbmKi5OkwMXNsZqeblo2OzNDN0M+QmbS/82VeXmEhIR3d2JefpmRiIR/g4qCcXV4mLvbppqlvczgx6eurrq1raWRbGhkXGRkdIzAoIyQmIB4gZGFeXVWWm5eT2N/fICUjXGFlrq3w8SgbWFqbnZ3c2x0dWlqemJfU1djYFRoZGldVVlVSVU+PkJOSmZaRjY6RnKWhoqKho6dveG1paGp0JB42P//pIiMaGhgXFxYVGh4eICUcFBcVHiAeICMkJmVgX2ZeXVifqKGhp6zx+//u4CQkJB4gJGBgZWZkZ2hnaW94eXp6dGmlp6OYj5GWlp6s5N7e5OLeHyIgHl1bYF+hpaTk5OQmJ2RlnqLfIBicnBneGObnZ91TjRnb4Nubn92hJaEdH2Rl7PEpamstKyEk6CztoF+eVRFOktka3V4aneWkqCfjpKdpJyfpZaKfm5qdnh0fJHGoX6RgHh4dnKMp5V3bYyKfYF2VWCCe3+lxqNmQDo/QVRfWWhxVVtwV3F4aneZe3NyhrtweHyIdW2ReZaqpqaPl4eorHxxiYZujp+fnJCNeZKKh290iY2Gf490gI2agnt8dG1+coOPeHFtdnd3iKHF/v+rZGlxmrekgX1iZ2xpcnN/fHWWf3yNaltXSCkeX5m+r5SBgouIiYKLgJGKs8y8tcrfvNzNmpOzsL3FnoKLgHihwc3K5qJnY1c3NztDPztrrq6mgnmJeYF8hHdvc256lYl0jIODhop9ZXSPm6qiobm0uLu3s6aurZmFfXxocIBkaHyQdGx4iJiknISAlZGJiWJeXmZbb4OUhHx1bXmSrr/LtJx9bWpmcnNnYGh1bW5yYldLW09IVHBYZT09VVE9RjZGSlI+PjY+PkJimrqukpqalqnZ6bmZgWGIlKjk//+AaHNTV1djZ1tvg2tzd4dvZGxETGB4oKyYjIiMnJGBZU19jYKKlp7u///Dd3R0iJSQfHiNsbG9ybnZubnV5fnSoqKqlpZ2ZlZaS3ejm4N3hJR4eIGNiWluip6Wh3efrJCQnZGKh4OLdHGFd3eGhLfMonBJVmV5c256bnyXoI6Nh4ydtbCoqp+wxK+Wg5OSbWp+hWQ7PU1SX2ZmfY2koKipnoiWhox8eoaNfW9+gIWCjZxygnyAgG92eIWJdnNvdn5pa2ZdeYiJpZN8WkpLR0JXW1k/SGdtZGJYV2Z0kp90lrV2f1tfWHR4kKWFjY2KkpKPg5+wpKWp9aZWg4+cuKFtkm5reJyNmo67nIiJmpKDgIRtYo53g4R4eXKSg3iElZrG56x4XXJ/k4h9bmJjbG16h4OIlZ6bfJF+XjssFUpzfImXlImOi3yVioN8jZqztKSZkq+4rbW+s6yQnY5+b298gKW90saHf3dnc2BMQENLP1uDe2p6hpl5aWx4e3dzdn6FgXyAg46KiX1cbH+Djpq1vayco6OulqadlYWIkHyIjHxwgHeLZHyQmJR8iIB5lYlpanJOUl9re3yEcHmZkZKiu8+0jHFtZm5uV1NoVFFRZlpiS0c/UExcaFBNRUFBRUFSRkY+MiYuNlJeXoKi5tKmmqqWjaHNpXlZVWSw5Nx4jHR/b29fV19/b2d/c2tjY2OHf1NbW3evyMSwuKyooJyIfYWVkYGSsvr//7uHc290iIyEiISgtdX//+2ttcm5rqqmqpaWpnJzb1tfd2+UfFiIiH15eX1ubn6Ohp+Pf5iQgIGVopqHj3BwfpGJkZGggKiSX0prbnxveoeQlJ61k4iItZ2Qg46KhZakoJeMlYV0iYWPdU9UX11Zc2tmfJuTk6W2rpqEgnRzgoaMfXKBfHpyd3F+hod6WHWJgHRxX2V/dVhGXWSAiq+3dk5aPEBFT09hWVtPREhWYGhgdHKLp5dzjoJrW2Nvf3ispH11gYmOont/b2Scmf///05ri7zc0a3Cf390bWWSo7e8saGal5t4jXWKg4eYnJ2KjpebhJWtgouDkJl5ZndsYF1aY1dsaXJ7j6yhqr+skXVWJyhRfm9odYJ7fX6PpK2ii4R5eoeUnYmal5CRstrPoH2BdneHeIyVvaqSg4d/aGBkYFxgYFxYW2Njc352cn1lZHCMh3t6cml5fIePmp6RcWSEh3qSlaGYhHuPqq6moZWRlJyEgHiEdHd7X2ODpJR0dHR0kHmJbW12al5aY3ODkKCIldXJopqnp5iAbXFiZl5PU1hgXVFKTk5LR0NYbFxQSUVBRS01Rk5SVj4uPj5afnZ2cnK6vrq2oq62rZFZOTFloLCcaDxEc59/b2NrY397e2+Hg09ng4uTc2t7i6PH///b07youLykkH2tjZ3R2tK6sndjd3eIlJygpJzR//H/vYWNpZaWmqKekpeHZ3t3Z2t0YHBgZI2RhXludl5qiqNzb4+UiHx1cXaCd3t/XGV1gZSRkqF1X19GcH6Hjn2Nn7uysKyCgHuMj4ybmqGkkoeMlpeQhYyEkoJjSXN9e3V6e2lxkKGapZO7zKyTcoiGgnV/fXp4eXJybHeFgnZgbIJtaHJWXm5bQ1NjaG15jIBnQ1pLQVdKSmFiamFTSFd7bX6KeZKXjHd2bmZma39/d3yYhIiJhY6ajod7aHR4kf//Ym93pKjFtrKfhIBtdZaLdICZppaHlIS5ko5zoMDBtaanp5iYpbKOi4iImYpuc3BxcW5vWFRdam98lKHq78hcPSofVHV+f3RlcmuEmpuowbaXmH1yb4SdrpZ/dIm+w5+AbXqOj5SUjZGaioeHj4RoUGB0aHyMiHhoY2N3e2JaYVltgJiLf25mWWx4j4+WloVxfIOLppJtiYiYh5Oaqp2NkZGotKSUhICHi2tXc3+PgHx0dICMeYVlfYJmfmJHX2eAlLCp1f/Cint/jIB1aV5mWl9fVFRRRUpSSj9TQ0hkVEg9SUFJTUU6PmJ2blYyPnqSdmZaXna61rqmrs65fUU9cZmYmHRcZGeLn49rY2NPW3ODm6KScnZ+foZ3c4ujo7fz//+7t7e3wMCokHhxoam1tpqCcmdfc3+ErMjYtMj/5e2hjX2Gnq6uinZ/c2+Le3t0WFhkeH2VkXludnJaWm+Li3d4hIR8eWlpbm5fc2hVYXiFo6eKg2VbTFqWj5ylkZGcvr+pjHFvd2eLl6SXo5N2foWGloyGlHqni1dHepGdlnBgYnWDmZ+rn+jkv590hIB6dYJ5e3VqdG1vZmyFjn5pbF5uaW9wYUlPZWJmXGZwXFFOS0taX1ddbVFpYYNjZ3x7anJpiGRoZol6cl5qenODi398lJWVmaKGl5NvfJihgV5aY2BsZYmGc29oiI1ia2tsbX2Cl3iAlYaGd2iIqbmqrq+stL291rursJGNloNjXH11gnNgYGFSZ2yMvbJbVDw9Mk9wdXp7dGV+e3h1erTF3rOIgW57eI2ifmd4iX6DdHCNin97mIGFgnJ3e3BwiIhxZWFlga24tIBod4t3amJiZW2EkHtvYnZ1ZGyLi56NgXyIg5OumY2ohIeTkoaGeX2RtKS4oJyck49/Z3d/g4OQmGhYYHiBjX19blJaVlNjW2yAgH2J2aaOb2+QdHVxZlZWR1tYVFFVQjY6S0c/RERQODlBXWlthnJaUmpqckpOen52Ym5mfq7GqqqKgnlhXYGhmWBgZFxkd493c2djg2tKYpaqoqKKgnZ6rtKKeoquvq66/9u7r6u/s7yogHx1cXWBcXZyamNvb5eo0MignKWxmZGBjXqSioZ6a1t3g398gIBsYFlxdW1xYmZ2fltna3+UgIBcYXF9hXJeX1NgdGGAj6fRsnlZRkdUepGtwqeLen12hpJrZlVpc4GPopqXlZJ3g318g4CNlqd/R1WWlJ6khGhrY3OGhpKi1LipnZuGdWxzfG5oX19wcnNxe4Vwfm5jZV5fWFtPWG1nbk5ZZmJiW0deVV1fYWVuUF5mamN2emhylot7dX1eeY2BcXJ6bn6Hd3OIpJ25uZbG56t0aH2RmmpnbHhlZV5bX4SprWZfZFiJcnebiHl9Wm9fZHWVkoqTnIyFmbbWx8jg1baeh3xobWKCh3hpYWJbeIx9VlNHMD1id4Bxdnt0cYJ/hJWmo6CSl4iJcnN4eYpva2x9foOEbYWOl4iAhXmKe197eHR1iXFtbWVZmcHFqISMo3tbal5paYB8Z19ednWIgJOfkoWNkJCPknqBpbSEa3tuZnl9fZmYsLycnJ+rj4+Hb297j5iUiGBYXGVtfXFeUmZub2tveHBobV11gop3e3RkXW1mXlpLS1B4eWlBIiozM0dHUEgwOVWFjYFmUjo2fpaqdkpjW0dXbmKOqpKGjoJeZV2VobWRVDxIYGx7h2dfY2tzemZihrK2rqKOmrLK/7Z6bnqqonp+2vLfs4t7c5CIoIxkWXF5dm5mamdrf5u4pJCcgY2lnZF+cn56dndzb4N7fIyEjHhtXU1temZ6amdfX2NjhIh4cElRZZmCYmpjZ3BxcZOr3NOFXE9LZG2GkJ7Mjl5ZbHZ6gGl4XWJ2cYiOo4N/h398gGx5eIeWg2tJYpiOn7KmfnRrZ4aMh4iHg5WpyJt9c1pvaGBhW2Rwcnh+f354YlxaX1RSUV9yZ1VufUlKUGNeZ3BaZHFjXVhQYlJTcpqXapGYiHSAaW1leWFxbWV+en5/Y2R0kLXd+v/3r3BMkaGSc3dkcHlmal9oiJ2Kd29kXWpWX2R4eZZra1BggYKKm5eMjY2Ofn+fyMnh/vK7hHRhanNTWGVxcnd8dEVKVz8kYYaHhGl2c3h5ho+YkWpzdHmDhKGGc3BxdmtsbImCf3h1dpKLeHV9co6Pc3h0fX1tbWl2ckltlamxpLC8j2tuVnFdZGRXU15uhaCwk5aKfZmkl4OCfpnFxI9vd256gX19kJicmJSXp6eTm5Nbd4OLgIxsVFhMSVFhbVpabmpnf4uIcGB1cV1udndnbGBhZVliWltbTGhlZUEWGiMrQ19kWFBJXYmBbRoWJk6KhoZGP09LR09zgpaGdoZqenKGmbXRwXlwZFhojJN/b2+Hi4ZqcmZ2lqp+koaayr7+0npudnKOqr6yvsa2j3d7f3+kkGxkcWlpfm5ib2Njb3xgbHSNeZGVjWZiboJvc3eDiHh0gICJiWltYmp2bmtjc1NbXFhsbGhNVV1tenp2e2t8hJCMqrrJr2BZdHJ8ZVldTElTUkpKXXNyaWVxYnOTnouFhnJoi3F5aG1of35iS0RdjJuWmI+Pgn11iYyTg3uPq8K8i5aVcmdqZWhXYYCDcHR6ampYXElZVE1dZHFkYV11UVBbVH5uemBhW1RjSlZiUFh1folfXGVqXnFtXV1hcYWJeWlmbnZ7d3yItfH/5s9rmGiNeVpvf3BxgYJzU2h9eYaLoFxZTkNfWHVqbl9cTGVudn+XlIyJlq6bg4ykmc7//9OYjWVqb0dIXWV+l5R8TUozM2B9dnOEiXlyeIGKd3BpVltwiY6InZZ3bG1mV2hlZmZ3dHWGk4t4jYmKj4d8aJWFcXZeam5iYlZ1bX2ltLSLa2dial1cXFtfcoKdqMizmpadtLSXg4KNrbiUf3d2blJtfYl4iJyAhI+Xo7vDn3d3f3uIkHBUWGRVVWFlZnZuWmODq6SAaG1xZV5ec3N0ZGRVTU5KX1NLVFhdNQoaDhc/a4iATFApLSERBh46ZoJaVkdLN0NbW2+PnnpuhoqGhrLFsaGFgYhsbGyAc1tfl5+jrmZieo6Kqq6ejcXdubFxXWlpfYmatraahpaWf5ODf3uAdIyEaWV1Yl5md2dXX2iMjIBddYV5bnaWfm9zg3t4cHSAgZGZgXJmYnJzZ19fUEhsaGhdTWVlhnpiZnN7e4h0ZJTGycqcTVRxpJ5xSi1BREhMQkJTUVRiXGxddIyZjoSTh3iDg3ZyalpsYFdbTHGYkHyLjHyCkYqMh4BtiJGUnJygppB/cHVXSlJofn9kcWtecV9bVUZCYHVvb2tvY19hVFRqenZcYWVQaW1jYlpjX1ZaT0pWUl9qf2pOTkVkdHiNbWV2npaDf5SojY2y/+fcgGFxbmdfdHl5kseAbImGk5uEaVI+U1xdYWZvXERJYXprg5iYkX2eo4eAiJmlrqq3yJSFfmpvV1BlWXqTjHxlWk5fiGl2c3uEfXZzdIZfVFVaV3SFhoeFgmtcWVpraGlaX2xoaZKfnIyhgnZzYGSJfY2aimZaWkpWRlJlbXmEiHSHf3JuYWVgb3uSkpmYnJuSqq2QfH+SjqGFeFhjc2pueXV1gHyAiJB/h4ubu8Ovg3Nve4SYjHhgbWVdYVlmdmpLY3+XnIBscXVxclpnb29oWFFJUlZaV19gWEklEgoaJz9XeHRQJCERFQ0hSlJOWlZKT1c/S19bf4uDfoZ6joam3uK5jX15jXRwYGxjT093l8Oqcoqeloqy0dHh/6GdpYFpaXllhY2twaZycn6Kjn+Hf3d0oJR4hV1pemZ2a193lKykeFltbWpmcoaDd2d3bHiAdIFxbYGGgl5aX1dXY2RQQGBpZVVheYqSenZbb4OPeIiMsKyrtIZoX4+5rnpPNDpCSlNRS0xkZG1uaGBxc5KDfpaKhIWHc3NyVmFcamRWipGSjoiIa3mUgHCAdn2Hh4iam6GampGKi29XYF1nZlBTYlpbYV9AM1psd3JqaldlUkuXl3OIfVxqZ217d3d2b25oW2hgVluAbHVaTUpJSVBsaGyBfYWqiq+TdHRxeaKur6BwWWlmd2tskXqCl3SJnW57hIBZVk9IWG2id19MOUFec2OMnHlxfo6XZGyJlaKqu7uwmYF2cntsXFVqemNkaHmGgquwjZKef5SRlot4eXpscWpvfHF2c3hyc2RdWmNYXV5jaFVddpeQlYVqb2dsaH1pdpKWdl5TVk5WTlZpaWFsfKunhnJpWVhvd5qdiXyHi46poYiEj5qamW1gXG93bnaJdW1seJSQiHeHl5fTu593f390hJiQhFxlZXV9YWp2cldrg39wfGyBZWFSSk5bV1RYYVVdZmZvg2xkUDEZBgYyX08XPDwgMD09SVFqVj5KTkZTX0dPS3Nna2Nvd5aemrruvoZ5cW1hYGBgYGRnY3N/m45icoqWjpq1/dG5WWlpbW11iWl9rcW5zZpuanZ+fmd7h3+MlJhxTV1+empjZ29/kJx0dXVpamJqXmdrZ2xogGxpdYF1joqCWldDW1hcYFBFUWlZXX12hoJ6d2tvd3SMnKixjnN4hGlniqOcdGVpYFZHU15oWl9uaWBmaG+DkpqWi5F/hm9tcmdma2RqZXGrpKKLc2hbb3ttZmZudXmEipmgoquZkIuHdmdiV1luTkNUTFBHQixGYWh3b2hnYFliisecjrGliGNtdnyBlI14YmtxcXZxcYB8elxZbWBoW2dkbGx13dl+gntrgJCRmnZ/iGxlfoJzhIyhjneDgJ2aeoN8kXp6VzhResqfdG1VVnpvZHyBeWJuf4t4hI2OipuXmJyhhYZvd3BkaXp2Y0xgeeL/z9TdzsqvuLWqn6CJkm9xenN8fXp/lI57eHFeX2RtYl9YXWpja3B1cnJfdIhdVWZyiodnb2NXV1pWXnJ9gYicnKuyknl1cGuTkpWZeIOHlq2ZjI+ToqqBaWBzc2p2eoWFcXB4hHx4f4uTl6uPj4dzcHiQiIh4UG2FjYFaZnJqc3dzZ2RkbG1pSUZOUltbWFBkZWlygo6Te2xYOSEtNh4zMwAjQGhsfWlpeXpWSk5WUltTV09PV2trV19/n6Kq3uqydmlleXl1eGxgVGRzb2dfZnpufpKinpn1//8xSVlxfWVxeYGBoaWViWlqcm52dm9/j4d8kIhhbXmGcmJjX290bGhtaXFmenZuW2N7cGhwZV11aXqamnpvY0M8SFxEOUVBTWGKim5yanNzc2tbdJCcpaidl39ySXGBgH54hKCUhnJkX2FNYnJcT1hzgIWXmaailI6LfXd8cmplXEdGhayZdluAZ3VtaW1fXmlWc3aGqaillXuEg3uEhHx4Uk5VQDwwNiUfOzxOV2V2bGVddZ+4z6KUnHh/fYB8doaCfox2cnZ7k355kJJuWWV4c3dfX2t3fJjdpY5iX1eQkHFykp+MbGViem+UnI2Wj6ygqZKPlISVkoNwYElWZ3h8iWZik3xscX12entndJCFfYJ6l4+EmamampN3aF1pZnqHOCh5zur//8X98sfc5d6/vKWaf3Ryi6CFcougjXeIkZpvYF1eb1hddmdUaGlyd2dYVE1dWlZXX2dna19jX2JibomRhYSEl7eqnbWQf3NudZGMh4eirYWIm4eusn1caGtzhn6WgYF5dHh8eGiAg4ePg4eXm3xscHxwiHRpdXF1cWpycmpjb2tbZGhoXE1ZZWZmd3ODfIiFeX2GlrfPv3AwLSk2RiYTP1dsdGRcZX19oXZWYmJya2NTVz87T19nZ3eLo6qykm5yioGRhXWFhGxYSFdrd3NrfoJ2iqqataVtZVFhYXV5iYGNlXV1lY11aXl6fnp2bn+Df2t4kHCBcXKGYm9ne4R4bGFxdV5aem47W29sfGh5eXliknJ2g49rSFRETEElPUlhgo5ybk5ja3d3W1SQlKSglIFyT1hdcYR5iH94lLGnp5l8WkxshF5cZHx/epqtuaCVk46QipN2alheSkB6lm1jdG5mamVhXmBicWpdZImPeZOfgJGNgJ+cfZh8T1A8LSMVFCI1OkxTZWVUUmySlabCs4eBiIiRhoZ3fIeBlKqtpJO6uKy2xKtvknt3fpKDh3+IlNSddW5aW3x8fXZ6e2xsYV56e3B9hX6PlL29upughYaGe4CBXkIzREk5TmOTmH11enaPh3RsbX2Gent7iIyRoaKbo8hwdW1ma1tAbI2O7v//2dXGg4zJvp+opZ6XhG6DjIl2d5R9h5CRjndocWJLVE1WV1BlcW5rW1BNSVpOT193b4ePj293c15mYmltfJCfn5ad2biMf3JtiYiDg4aBgZSPp7KWdWBoi4uOgpKBeXmAeIB8cISEfISMkJCIgHhkbHSAbIF9fYFlZmpuYldXY1dYYGBkZW19hoqWl4+YsKSVkZGqyrfDoDAoNUVOampvb39sVFBUbV1hZWJyfnp6c1dTS09TT193a3+Tk3publ52moWJcX2BeHxoZGtja293dmZ2joaJYVFRcWlhiXltlamZhX2doZWBcXl+anJydm9rZ4SQbHVxcXpyantrY2xkWVFtblJOQ0NrXGBcbW1dYV5qbnNfe2dYWERBNR0pSnp+glJeW1tbR2tYZIiAgHl5YmFha3V/dnuEZnqivbmzgXJgXFpXdXCHdn56h6ankpaMfHdyfXJoaFxSWnhrVGJuaGVya1VgZWlucWNgb3t1eIV3eHt7fXJfdm1UTS0jHh8wJSUsSmFdRklndpWnlYajppmYlpefpqGUdnaLs9Dt9PvMzt3//52alpmlsrrLv2t4iG11al57cGBtaXpvbGBVVltveHF2co+Qob7Ly7iJlquMjXViSzhBQSYzX4iIjZZ+c3todHVhcnJvd3RofYmWssfv0GRxYk4vM1iRiZqTg3BtbXqflIWGl8Ctlod4fZdkXW5nYGmPbGVaX2x9Uk9oTTY3QGFyZmtwYE1iYkZjb3uPqKCEZ3dza1pmcWWEhI+bprbRvKiHgoaNfGuDloWRlKejfm5laHCDq4Z+ipmZeXiEiHyMiISEhHiQhIBoXGR0WGhpgYF1bXpqbnJmX2Nnd2x4eHCFiZWltqq7s6/M3LyZka66sruLTDxEXWWOjoJzl6N8aHB9eWFdZoJ+goZ3Z3ODl4t/V1tvc3OXm5OKamZ6fpWFfYF1dHCEcF9fb297eop+emZZaXV5cVldbWWFpYFZeY2BhYFleXl2Zm5udmNnc2RgbGFdWm5yY09PXEhgTUVOVkZHW19cYFhVUV1eVlZyZ09jYFhQST0tJS5SbmpyXmdPT1NLY2hwbHRlYlZqdn5lYm16jYpojZyvtI+AbF1aYlp9fYpwf4Vrg3R9lqKAa2dwiWZWUkRWcXhZX2VxXnF5WmJ8dXVmdmpjam5rYmtdaFRTWFBKTUo7MCcpOUYtJzteWk5LZYOHjbaYkbesvLaosM7SxtWGe4inyd7d9pHN8//QxsOkeYmGuv//65OAdIl2bpN7ZHlhbn9gWGFeV2tsbXJniHSZmo+gtcG2s4R1cnNPUEE2Hk9QTGF6ioeDfHiBhXZub2+EdHmVkqK3w7hkWVlWQktoeG2Bpo9vdImGjtvIhXqjuJl2h5iFg2SBend0cXt0lYZfbG1ST2hFKi8wRVJmW1RRWWZeY3tvlKygfFhkh19fWoaCaWFwh5u+xq2YpJOKgnl8f4+GoZ2gl3deYmF8gG97eoaKmbGhhYSMmKCYjHh8dIB0cGxoaGBYUWFldWVtcl56enZrc3+Xi5ygmKC1zdne5sqnu7OYiIiVma6ihmtHSHh1ZY2Kem6Pn8OshGxtbYWFfoaakpeLm7u3n4tzZ3Nva3+vo6N6dmZ+dnqFeW1ldIyMeHN/d3uKgn5+YmllbXltbU1taWWBeW1pfYV1gW11eV1mblZqZ2dnYGxsYV1ZXm5vW1dcUEA5TVFaVldnR1hcYFVZXWJGUmtnY1hgXGBBPR0iOkZWXjpDV1djZ09ocHhwXEFKP2Z3aV5jZ4aga2R9bYCMbmNtaVtYbHt5c3N8bHJ5d3JyfX9sdnh1U1FPUoB4bF9VXWZXZoF2coicdXl4dI+Sd2VqfGJZUFJcX1pdVTojI0xZV1A5R1ZVVmhyfZOcmKyszNbY0r/N9fvw152Vhpualm2AgpyguJSMlYGNuMG+tv/////Q/5Zqm5+YsYlmg2hkbWpnYGBtfnuAfYqGl7ChrqOggX2Si1BVTTYnXFRhVUJXW4S4qYl6XnN3gIB9hZWerpuDdHxtUVJjh4RwhYGCh4t4ncbC36B9dod0ZYabiHlzaIGGn5CJb3ydimtoYUpPUDE2O0RRUmNjcG1xamp7e3CEmJBcUJCIZ19bcmZdWXCEk66umZyEf36CcXR/j5qlfYSHc2p2bXBwe3Nvco61raGNjIyIlLCUjHx8fGx8fGxgVVFVWWVtbXZyao6WnqeLg4eXrLzEzOHZzenKfmprd2eAjJWBjY6Ge3NngIBVWXmajna377x4cGCBlY1mXnKOsr/r+7Orh3dvd4N7h5Obr5t7Sk5yanZtfXV1gIBsYF9ja4t6dm5mZmVZWWFxaXFpVXVpdG11fXl5dX2FdWlqcn6Cg397hHBgYWl6alpPb1xMTFVteWZuYmdLaFhgYWVVWl5OU1NfcExMWWFtWTpGMj5iQzdPZ2NfXHB4bGhMPUpPT2ZrXGFdaXt1cnt7eHKCX2FqbVxdbHV8cmpzj3+Ce19te354e3NjXlZqm4FuclphcV1upnhQjryRg2R0fpuPhX6Hb2FVU2BgU1pKNTpHXE5hZUdCWV9jdJaXlZ/A26vM09/PxuvJs6mhqcV9fnFqgXV0el5tZm5+grzc9b6Okq+j5P//8oafz5yt2ubLiGV9cm90iWqGc3RtaougvaGGf3iRko9/ZE02Rz9YVWFKWlNYaHmJkppve4SAcG2BopqLZ2SAgVFWepeHgIydho53f4SVjpKTfGluZ3RxZldsbW9gcYKXkJGPjIF2Y1xlXlNYUVJbcH16d3BwfX12W1dzaGxsXERkdHBnV1dibmFhdIiTipqpuJhnXnpthJeTgoFpeHtzgoZldHh4Z192gpaBeZGFgYiMgHyMeIB0YGhoTWlxUVVdZXF2cm56pprP26uPk6vAyNzY6L29pYZuZm97h5iMmJF9aX6Wl493aExZcaXasq97e2hwhJmJkXl+kqKq1/+/j5t7f3Nzi29/k4N3a1tDUlJiamZxbW11dGxkbGdfc4eCanJ6Zl1FVXVtdWFlYWlsYHF5gY2JhYGJbWaCnqrOo4uUiHR1iYlydl9fZ2BwcXmFhoKCZ194bHxpbWleblpfY1NYPCxFVVFiTk42KkJLM1tfS1N0gFhYZERFVVVWUlVlYW1tenp7jYGBe15QVl+JiG5pcXh5hnyGkKCUg4qHlJGSmoBoXoKdlox4bXdxUnukuDtpeF97cGlkf3xtXWBnWk5XbGNISzg8T2JkWmRWN0p0ZWFkh4iQmcy2jq+oqsLJoJmIipOhrXiDgX2Ym4+PcFqDk4ikuOSpeoJmX5ugrMG6qqOktJGexs+wfbKKg4iNdoeAeH1qe3x9gn90cIF+d3x9WiIjSFFVTkZfW1hldWqWm3dkbHhtZXZ6d2tkcHFVYZrGi2+EhYmChqeQkJmCam98hXJ7eHFaW2xdXoB9cneYnYecmX53fHVyb11eb498aaajiISFinZbU29QVFxMPFBcbFtfT2ZmWW2EmJeilpGwpHdmYnGIe19qaXF8Y19+dmV5gHRrZ2pucnF5cW1xhWllaXVleXlpTUlJVVVtcXl5lqqWZoKqr+f/16Ofr7TA3NTQtY15fX6KiouPk5SMgHmJlbaej3t0XGR9rf//lkdTU2CgrJmpoZ62vqbH59uPb39za3CAeF93e29fV19jW2Zicm5xgX2FiIRsbHNnc3tqeoZ2al1laWFdaXFhZWxkbHl9la2VnamJiaKuwv/7l4+AjJWNlZ5+gmtbcKCckZWemp6Ld5h8iJGNoaJ+Zl9fb1hAJFVtXUpKOh4iIy8rT09XU2BcTEBAXHRdVVlSWGuJlpejqIuPjKGTaXaDkbGokZCEiHqHcnqVqa+ilY+ymp6ttHV34dK9mnV6fm92gVg9TlBTU1d2d2RdVVRTU2pTO01sZURBVWJZb3dXWUtFY4OTeGd/fYyEgYR2doiesqN8fq6YdoGEdHyEhXN0goptgK3FmZiYsbGNal5fg2hwgZbmm9ikVaKzg3yVyqOMpKWWj5Cdkn9viJGel4hxenNnjI1GGyRIOUpWU0dQZG11ZmpPS1hsaWV2XmtzZ2BUOUWawqOThHBleYKam4igkXJ6e3h1iotoXWJvdFVSfImWi3iJk7CZdo+gkaKrlV53wLiFnrukeGmmhmdbaExMWFRIVGxsdGtbamZphZiQl5aGkZSkc2pqdWxob2JVXVhQZ2JqdYF8bGd3b15mXm1VWWVtXWVlfXVleX1lWVFJTWF6ho6qzs6ahrP////Xo3+EmLDQ1KidhXl1gpaKhnt3h5iYpMXd3oaCf3dwYHypxaqiim9jdISssbHFyrqmlq+/z4trc2hsaIB0bICYj3tvf3trd4J2bm6NdXV9eHBkdG9jb3OCio6KjoV9eXmFdXV1eW2NhY2hzdXJnY2purrS3v//u3ykpL3FrpqCb29gjLy9qaqqwpuHpHyEjbXBkop6b19XSEg8SWFZXkYyPiIjMys/Q0NLTEBIUEhkiHx1dXFmcpXBxLWutJKgrLekjIm5usCqo6GOj4lui5eoqaujoamprLK5cIC9yMWheXF7kICDhGhuYmF3c297ZltXVVRjU0VHUFhHQV1qfWJba25LWVpslaWnaml0hHNkZ4KFfJeJi3eTmXmBi21pdIWHdHBtenGLof+ziIiJlYJqYot3aExZUoaT//+tiod4jL3Kq3iFdm6DlLmSg4CNnqOneG12f4iVgj4bNElNTks/TFxRYXJeX1dcWGFhSmpeV2tUNC1Rja6yu7+UeGFpZn5/kJB5an53cImOr5htZmtoWVZ0gZaHfJWKpLmGr8S11se5gmtwiHFyf7C0xcZ+Z2dcbGRgQFhwdGRoX19ucn21pHh7e4qJfXBbenJxfHhnUlJdRFRjY259eXhsbHdnYmZyXlJVVV1xaXV9YW1hgX1lclJeVlZupuLiqq+zv+f7q5t3eIyQmKCggImFfX1+kqKmi39/mLj//fn5loZjX298fIVtga6uk4N7eJi90fXeooqSp5uXj4OgjISEeHiIlJiQiICTi4t/e256io6JjX11eHyQpJuHk8eqlo6uppmZhYF9hX19ga2lqcHZyf/pZXWipr7a9//zeJycycWWhoZ3k4BQbK2Zpr7Gk4eMbHyFycGKinJ3Z09gYFBRLUlqOjJOJjsnLzNPUz9UWGB8UHSknJCPeIyEns/03sjFhZOvs8Gvh5S7vpaOrqCzlmuFiJmlpY6so5WprJpJcJecqbCMfYJ2jIKGjHxzfpeJhXdoUlVYW1dZU0xOQVVdemhqgX6yd0pzgYKSdntza3R6iXN2g5GNh4eXk4KDhJqXhnhydY+MqX6bd2+OpoB8hJSZen52b3OEXWl+g+P/sZpye4CRso6DZHFuZ6C1pYJveHmCk3BRWl9ncHlyRzQ8TUI6T0RQTWlWXldbaGRhXWVGPkc/SCggWYm+tqabj3R4YWliZ2uQeGVicmtslYaDcGlyY2RdXl9pcnd0iYaEpZq7xMnqx72Gd1RATV5neJD//7Zba2h8YGhIXGRsXFxPY2p6udmcjHtnbm19YHN3dnl8dFtmUmFMXFNnenZlcXRoc2trY1ZSWlp2emJifn5ueoKKbqbKin5qUmqa68OTl7+rk4uDeGSMkJSMiIhkZX15aXGKmq6Oh5ODsP///eGqamJfY2xkfImZqr6mp4uczMzFxb2qpqqvs5OXm7S0sMygkJSgzMCQnKCso4+Th4uWspKmnY2dpKCcqMvn/6vaxr66vs2trYmZpY2Noc3F0cWxxelhXXKOpsLDw6N4gJCttaZ6iouLqJxIcZm21s6bj4x4dHGRtZ6SWmdTd6CAcGExTU4mKjpCRjNPU0NnZ1tscIR8dJycjXpzgJatpsDOsaaMiKWdlK+hd5WOjnuFi5WLeG6FmIGBfqmZk4p9alqOo5qVtZmIiHZxdnuYf1yBiXd+dmBeUVVpZ0ZIRTs9bnVtdoWbfNDEc5qsl6iDY31rX4u7fXiCdYKBfZqmcmdohJSCdn5rfXyejdLqYVRuhIyQgY2ako93gIR9bXKDhDg9gpOHlI1+i4NwhYJvkI2Wn3RpZXpzTF1eW1RhXVJXVF05Kj9LRExJZWJSY0tYWFlhYkI2PyccNGmBiZ6in6OMdG1VUkZrb2h0YUpLW2xpVlNwdYqHcGViX11ma3CForCpwvvYub6zoXZ/aFFNSldwrKGuvm9/cHRUVERgYGR4dEdfanqizayQd2NadW1oc2eKhYR0f4ZmXV1cU1teZmF5dHB4g29vX2JicnZ2eoKehoqqtuLa/+a/s59rd5eHb3ujp5+IeGxwbFxYgICIeG1tdWlxjZKOinqDg5f////UqZluZmdzc4CEfX2Vnqqbm7CopJ2ducbu+te/r6u4sLDQ8MiEiPT/8LCssLS0nIuPn3OOlrKymbG52Kyw6P/fp+/28qbK0sKtkanJrZ2dyeHNlZWlqWVedoautquTm5CAgY2poo52h6OgjFx9kbLWqn+bfGBsVVFphnJCP0dneHR4cU1BKiYmKi46W2ODf39/g5SYpIx8kLe1eXd/lrF9b4KUkYeKrMWhoJtrk5ONfHGLhIWCdo6oqIWSqpmrjm5bbYufnZOim6WZkXl9bK5+foNocmpeU15fcHJsXUI3U29oalt+iaqWkJhqlK14z7F/j3NueX9qeoaVe3yJh5CKbGV4blpsdXdtdIq9zP+Lk3lthIBtcXaKe3+0oJmCkmt0aG2Ov7CshXKPiHWKnoNcib63qIF2g2BcVUZfZHFOM19oWT46NzhARU1GXlNXcGBVOTFGJi83R0BwfYF2pqq3v5x8ZTUuUmdjbHxdZldXUE1mc1Rpin90cWJzbXZvbG2arO3it5SFgnNphntoUFFGR2yMbVJic3dgYFA4KGRseHxUV1NOZpmxeHRra2JpXWhrY26NiYSjl35tWVRQU1decnlxcGh8dH+De3+Lm5+fp7O/r7vH8/P/66ufq5OXi2N4lIxsgHRocHBwaFRggHh1fX2BdXWVmp6KhnaH1//ofGRxcXp+enuHjHiElaWmsqufo7TIqcXBuuL/68/XuLjAsNDozJydjeHxsbCYmJiQcIh7X2+byt6usb3diais7P/P06OrcnaOfoKmwbm52d2lya15bWVicnKKorq/t5+kiHSBhZGOioeTl6SkkYmNrt6yc6vQgFQ9OVJKRmZbW19YYHBhWVExMi4qOlp2Z2OHh4ubn6CcjHhkdIiEdGVykF1NRWeEe42UvL6ahnuWk39lhpWdnIV2gp6wpp6hp62Ucld7fZewnqWnvJ6XimxkZoiHd2x7aFZLTVpvjYh/gIiCdW2Hb3uBeV5rYJGqv4yVkKGIgXJhcX99e5h9fHd5g42PeYNvbmlkbXSHlb2rs2h0bXx8bJCFZlZfj9CNdZq3m6xtYXpzfI2BepeElbbLXECxwntoeYJrZF1KM09gUW43REw5NjpDODxBPUpaW19YTD0lHiImFyNscHR5dY6ejpu/uJBlJSY2V2t0eWlWSztQaWp/YHl2g4SNknt9gnt0aYacra5/dHGGh22Ok3RoZVY3UGBNamZfY0hEMBgsVGh4fHBbZ15mcXFkYGdzdmltUEdbUmmFjJN/bmZlYHhnb15uenF9cXyAkKSvq7e7t6+7t+/378/z+//syICAiMTInJiUjHR0bGBkcGhsaGlxWXmNlZ2NdYGaopaCkq/fx6uQnIF5eYaOj5+TfIitwcKqn5ufzOC1ydHOtsu/u6+knKjEvMGxsZ2ZfZGJjYF5aHiEiHiAi6+31qaehnVlbWxYdHCHa29jc3J6mtbu8sLawoKOVl5mbm6GdnqGq5+fn6iEgYmJinqGo6+MmKiVjXWOprevm9yQYV0xPlpyindva3R4gH11YVlGRl5aXk4/N2uvj5Ojr4ycWGh8eIRhWVZKSFtvdm99kYSCipN7bXyGhJujlJSNmIh+h5O0r7epmYpsdp+HpbKUorLJt66Rh4dofHludWltY2Fnb2t3gY+OwujYlnhidH1lSlyCqZiZlZCOkIR7dWuGdW1ycW51b3VvbYSKlpl8aGx3eaCHi35te3eIk4x1dXJ+d3eAhIV9cneHlHVinqO4jX57o4iRlr+IbWJTSEx5bmtoaWpLYEwlVi8kQCUyOzs4NDU2MktvaFhUIREmJhMbP1RsdH2JjpKep7OkeFUpIjJbe2hYUU5TW2RtfoOEoZqPmJmal6G2o4CFdoeJenNweW5zcHlyT2htWkNASGFiYldfSzAwNCxETExsd2dzZkpFRWBgZ1NWbWFUY1NmcYGAhGtqdoF5fHyDk4Z6dnmNmZikrNzo///U5MjUxNj83MDAsLyoiHyQxMi5nZV5eX15aWV9dW1pbXl5naGNgXWJeXZyYmqe0tOno5yclJWhlpqqu5eAkJ2hpop7i5ecpLGhppaKi3eflHyIiJWxsZ2hkYlxdX11fXWFna2wlKSUtNPTe4qCdm5hVVlIOGBoZ3+Ph4urzt7KnpaCanJqZnJiYnp+b3ebj4uMsJBxgYKCanuTo4CAgYGJlpKqn6fAlHhxaVFmcoqLg4ubiKionZVlYV5umoZGMjonJ3NzZ3OHiHxMRH+DZG1yb05ke42GjYV/hJmQgnl2eIiVmbSpopaKhniOgpy4rIqEclugkYOlp6CwucK0oJiSh357gmxvaId3ZXV7cmNulcry1fF9eGhjaV9acHaJi3mKg32UjoNxfZt0bGxxcGlwgXmCh3uHompreoOPmKRqdmSEi4SQjopqeoKHb1yArYp2b4hcXWJfb4CRgneUlYmm05RlSjdIYWZea3Bdbk9MOREOMzgdMSYjGyQhJTIuU4doSEAlGSYyP1tTYGhpeZF+goqLm4xoXT0mQl9nXGRlWmd/hImKj4ih2rO0rarT7P+7iIV+g2Vye4CBcnNoZU5PWFFGN0dEOT1OUk9fWExAODAsVFhvc2dicmVdZFxTP0ZVUWBsY26ChYyIf4uKlqWRmKifv6aGmpKhveX5//////n1xdWxqaGZmZGZrZGJhaW5pYmFhY2VjW1pfY2RfWFxfY2FcXFpbX1tamZaipaup3tnY4C0wbmdstLTo4iAdXV6goaTj4SAfXFqXnqHY4CEZHCBgYmlqY2WjmZ6jpKWorHFramtnXx0hJ9zg5OKemZdcXVlbGyEfHyLi7PHh5+CjnpqWnJqXmdre3trf5+UeGh8iXVdcnZ/h4d0hIBlfXqGio+Lm8C8XGVdeZqeor+zk5essKyRfXV9krq+uo5WTj8bExsnQ1dvcEhMaIiDfICEYmhwbEpkhIGOlIVre3mHm6Gqq6ysmJiLfomOk6iXhnVPgrCQk5+hqqimp6CEi4uXlImQg3h+kpx3VWFUVI3W5sOHk26Th11OW3N/g5iIfXtebYugenCEjYV7aGd3Y25tf3V5dnqZhIuIe4+JemmFZ2V0dYGHioGafm9nYHVxlot3cHVhalN8aWl6d5CFjp6jbGFCRzRRWltkbG16SzghAB47MCUdJi8TKBkdPjpbY0wkFAUZMm5ia2NgaGRleW5ydouLfGRJMTpWb0tUYH1udo+YpbqnmKnq/9y9ksPU2deUhZKzoIZjbHFyV2hVVldMPT42P0RJRUZSN0tXWExMUEBEW3dnUl5mVWVYYFtTRlVZYGxnUmZ1kbCnx9LWnaWVyMi7s6emrsbe6v/////16eXN3c6uinJ+ioqWkoaCioZ+dn6CanaCZmp6emJdYWGBnY2NhXVhbWVuanaainpnX3eHnKy19cm65rOjkHRldXmKopuXmIiJgWZig19fZGRYbXGNgYqmjop+fo6anprG3ubSpY1xZVlQYHiDl5eDZmZ2cXmJlZyMYGx4d5ODX2t7g3N7W1djZ2tXe4+IkJRkcXVtZmpqV2NzfHignWVxfmZqg3NwWFRNQVmq0srGx7OffISMgJV1jZmaxu7CspaKd1NDO0tPa0tUXFRodYiTm4F1a2RlTlx1gpSNcXuCfZCorcGut56NmIqCjZOJg4JxXVqepZWaqaOora+jiZWJj5GYq6eXkH2IipJ4Z3OIn7KOgIByfo+SeWt1hICCiniSk4KGk5BuZ3dvfod8hYFwcGtbYHZ5fGyKmpZvfpGIdYKFUmlwfHmJhY53g3R4fWF2f2dkaXJib3RVapp3jJGOe4RwXUpPNDVOU1RlcWJLMBUGRj8wMREiIwcUBBFGQjcvLxAIITVWcmZfW2RscGVtbmZmY290WElFSlZzW2xwkZKCl5DB6uPMxb6flHlqg6jBq4yJiqOgqY5gaV5jYF1OS1BJSVZjSDQ1KjYmKzdDS1xsb1dXU1tuTlVRXWRoT0pGWWlscGNbZnmVsNj/4//WlbXB1PTQf5O7w9ve6v///6KmurK6qq+fe5uTh39/d4OHh4Z+dmpiYm5uZmZWWmZqeo6OhZmJYWVdZnpyjoaGimt3j5/c0IihpZ6+p5+MiHx1gZa3s5yMjZ19amaDb2xkXG1pfYGCem6Sko6Lh5+/0+rayraKfm5dZWFlbHCkn4ODbm6CmpWVkZF5aGhocHx4b3uLf3trY3tnb2BwgKCEcHFZbT5OYk9TZ2R4fH1ldX6CemNzW0xIWHlpZY6+2v+3j4OAhHx0dXGZva6u6vKeqsrOp29XU19PY1RQZGVlgHyMd3Nzc21lcHF6eIWUfYCEkpicqLSzi32Hi4+Pg4KPgHZOgqagnqappKmwq56blJunoKayq6qJenqAhGmGnaaOfICXe4WHiZyFbo2UgnmEd4uLlHJoWF9nZHFoY4GHf2JgWWBla3RueYaMgG1lZ4J/fIFmf22EcWlqY2N7dHB9in57aFxxfl97bGWSi3uclXp3jH1pTlNIQUZPRFVdVks4FSJWW0AtJSoXDwAAACkyOjs3MEBlcWFygnNfY3R0cXVRamJjY29sYGVdYmtzgICBmqrDqJ2Si3BtbmN4fXqHkJGSpJGCe4SJmodoamNUYW5vT1Rhbmc7MDk1QkozJytDU1uHX1NbQlZOUWFcZF9ralptgYyAa3+Cgn2J5P///+aSppGZqbDgzJzD///rl3+Dh5uTh4N3a3CcnJiQfHd7e5eji3t7c3NvW1dbW2JqZm6Kkm5mXmJiam5qeoaKgpZ+hpuXp9CkcG1xmqaun5eMjJ2VgoeTlIiFhYaGe3tfbHRxZXWmhm5qco+Dn5+Xk5unl3Ofh2t6empmcYmFaWyAhH9zf46mpnp5bZGNkYB0XGRsaFxghKB0cHR4bHx4laGFgWVCSlJjV1tgcHiJgVl6ZnqHa1dcXHSJiYFqfqLK88ubc4R0fHiJrbXJvsbC/8KGuta7k6t/c0tLXEhcaXh8VlJngnd/WmJlYF9yhYuQmIWOjqGooa2yjn18fIR6iYR5WmyXmKGppq+vsJ2iurGNpaGstLC1hH6Qc3pwlsmYfHyGiZWNfXxuaX2BiZaQjpGhjXZnbIBteXhzcWltgHZvalhab1xsaHmOcXqRc19tg2qBlIWWg7ajfmJjb3N0YVFyg3tkUXlyc3xoZaKHfIh5koN0XVZOU1RRRk9cUVF2QzxBaZanbEQtJhYLAAAAERouL094lJRxaYaemnN7eHBsWU1uYl5jZ3iIkZmabnOAlJWhnqugZVpOW2x1f3h1ipt8ZYabjX5fYHmKh3h5dldYZVZnbG12UjNEQDFNNiYmJy83W3tzW15OQlVRXVxQT2dqfpmRnJCHj5aWlaWYtNy/h29ybmp1cb3///jUtJB4gHyMkJiYjIycmJ2hmIiIcHyIjIiIdHh4bHh/a2Nfa3drdoqSbmpmWmp6cmqOdoaanpayy5+Hg3CMnYmdrtazm4SUkZmah4uEhKmVfm6Lh4CAcHFtipaOZluDm5Ofp6icgICEc3dva29/elpyfoGRnYx4iICHp7OimnaGnqWhkZF9ZXFwZGyAhHh0bH1pcWVlibGOdlZTW29XYGhkbZWVenJad3NrWGCEmYVtcnaChpebi3eAaHSEjZ21ub3Cxp6+mn6m0q+bw8eTZ1tkcHBsaGlZUl96dn5pdndub2uGfJOSgJGUk5yTmayijY2QlnyBdoVXppqUk6OZsqKVk46Spp6ysru+utLDl497fpSuoIOLg4iFfn+BgH2GjYyWl52ck6SZcHCTkm5rhHuBc3p+Zmtuc3JzXHxrb25wmol4dXR2b4CUlJKistKRgm9ngIRlXW5fY2hpfmZnYGVlknd4jY2yd1xJXl5PWFVee5hgWWZLQGydstuXfFUpGgAABAwdJR5Wi4ecpIF1jZp6f29nUFxNUVleXmdrhJCpvdaSf3uYmZV+b2xcXVZzbHWGg4WOk4B5enuUmYN8dYqLjIFyX2BZWltghIFeO2dMKDUhJiYqNzs7S1JSUk5GSVlIRFBXc3KOqbWtkIyTt86+sW1MVJiDZ2d7cnqW2tX/zYlpfYmFlaWZkZWVjZmhmbWljZFxeYmJgZWFjWhkgIiIfHSHf2+Dm556bnZ2ZmJmeoZ2ep6qnp6vm3NzeJiNfZGWppePeIiNcYKfh4CIlZWGhndvhJSJbXJ+fpd3b3+ImKikpLCchIRsdHRoe3d7Z19mcpK5tYWImKCoo6ebl7Kqsq6mlZGFcXlxbXV5bXlxfYV9ZVJKZmJKT0tTaGhkeYV5qpaCY19fSFRwgJmZnYpyfn+Th4ODhJCAlIiZpampsqqelq62hoqbk5+jv7ePc2yIm5eDfGxfY0xQc3mBgoNodIt/lYKFiqGgiISYlJScnZyKd3BmV3OynJ+Wm5uio5SJgYCWsrWoq7Gttrq+jXKS3LZ9h5GMlY+KhJCJiJCcr6ChrruUgIV+joxpanR3cGl2cnBpZ4aFmYN5eFx3enaDpYpze7KNi56Tip+bo4FvX2t4eHliVk9sfGmCcm9IdWlea4S5rer/sJVqbmdcSV6fwMCVmk9YoKXGxntgYTkqFhMjIChVTWp2a3ucgGmRhX6OX1NPaFRFTU5aaoePsP///6qHa3BwfZqTi4BpYnt0gY6HgI2flJWSj5CNineAipOYhWJfZGlSVmNcZVpKY1AsKT0xHioqMipWXlpuakVFVVhIXHeLhnaFqcXEuKuz4+LitY2FZGBgZ2uLn8vS0qKCipq2spqejp6mlqKioqeqpq6qompyjp6mopGNdW1paYScoKSQi5Obn4+CipZ6bn6Gjo6iqqqKenZ/h5OYjICBjZKKk5uAgH2FipOvkJSJiZKTe2hogYl1bl5bX2OLkIiItLy5oZmRdXlgcGxkcHhva3N7pqa6oYmVgHyMsJ+rv6Onrp6irpp+empeXlpqam52eo5yXmJma2NnbIBsbVVZcqqucndTU1h4hI2NhYaSdnJvb4uLj4SYjKS0ma2hwdGycnaKqr6urrOfn4+Po7OMdJTL4pubcVNLRVR/h5WgonxziI2ZhZKAnZ+HkpqSpK2omIpuakZfj5+ZpZOdk5WgnpmCfpGnvJ6srbSyjXJ6jLTm85mXg4qhopiIlpWSk4qdl6a7zpeQgXZ/h4qKfG1/fW1QVGhugaKRiXB6dVxtboq9f4B3foGIgoaGg4N0em9rX3BocWZiZ2RweZaTn4yhek5zjL3C////7ZaOh5hZKmO/sO2+T3uYgYFmS0hAQTUyP0tYxMlZXlpqY2tkZIFpeXpWU09sZFhlZVJ+r5fs/+WdboJ7gHyJiqKnwLF2b3iBkpOMpYZziaKjgHF2f4CNioN8aXZjbFliV0Q8RVJGRygoIREZJhouPkZOXmV1WW1sbFBff3NiXm1xkcTYtNPnlqbOybWZiXR8fKSku5ebl4+Lt9vTw6OTk5uLk6SYoIh3k5eHa2uHm5+Gfm5uamFhYY2xuJiMrMO3o5OXnpp+jp6imq6qioqSnp+rs9y0rLmtsoKHe3R4dXGKl6eQjJWmoodzeGBxdX5ma3djfISMjI2ZsbGJdYFtcW1pcX2EeGCEiJOXe5qekpmBcX2crKiwp6ujt4eHppaKcmpuZnpyeoKSjnNnZ29/lHBgWUVRVVpqmsufV1B8jKGZjZWSinJze3Nzg5SchKyopb29jY2t3qpWdpq6vr7b57+Xj4N7l5R8cIS/0rqQdV9UZ2Z4mqCFZH6IjoOMi4KLgYCMo5mjkYB1gXNZUY2TgpCcnJ6ko5+uppuWnJeclp2gnoh6g6ycsK6KmqiRk46UiIaRoJaRlpadk41wc3Z2em5ziYVreoVvX1Rtb4B4j5OVipeVclNyeIRvfH5id3iDgXlqc3CVhndjbHl9bmZvfJ2NorezwOXKYnN4ucami3jJzqK/0MV2P0cwJVZ2n6RpRU4/T0hQWVZui8fc3GlFaoJrX19sgGVlWVpSO0NwfHihaZLSt8eUeHGCjpd/iImdrrfEwZZ3bHWWj5iNint4lZpwcYp7gIl2b3h5aldUUUYyW1A9QSY7LywgLSUtFSVFKTVZfZmBaGxsXFNfY1pufpmdsZiMx8+Xk5q+1tm9ramlnIicqIyMjKTQ7MissLSUjIiNjYV1RXSEkHxoWGSEf3Nvg39aamJOcZGdiXisxK+rp5eXgnaWtq6u0rqmvsK2x9PX18TY0fHeno9zcGyBgn6Pf3iRkaKuh2h0fWVeYlJfb3h8kH2NnaGdinpybnpifoKBhYV1ZXCMlIyXm5d+kpadoZmdjKCcuKyri293m4Nrc4Nvg4OTm5+Tg4eIkIiMZVVNRUY6ZldPa3RohKWdmZmGenJ6a29za3h4lICUxMG9tZmBnoamkmJykrrT7///86+Lg4+MjICMfIDGxbGfgYF4c4eatoZ+eIOJdoudkn2BhYqOg4V/hX5vV1R/jpCVoZegmKOvrrCknZmVnp2UipSLc4GhsqGhgXiZnaSdgn9sf5GZkYuWiIqBeX96f4R+iY5+hH+KdW96bmVvf46kfYWpws/rj2FSd5B/Zm93bHtzfZB7bGpff2+YqZWWb2+AqZ2Ws6TAvdqPa2yFfmp/nOXm0u+8vYpCOxQNKYZ7YFxVZkpjaGx9cXaas5OQaGFtYlp3b3+EaFlldnJiV4dklN2xlrafp6BseaGig2uAhY2ik7i9jouAeX6DfHGSf2x5fmuEfWp8fYJzZGVOTldMRTpHR0A5NjIbExQUGC0pNTkpNUFhkVRkiHxbU2drZoqmwZ2ZqHiMm5OTl36i+urq3r2tfY2djZ25ydnBmZGBoaGtmpKGgl5Kbm2RgWlhZXhseIiYc1tfU1pydnmFiZygnJSHh5OblrrSxtLO3pKa/+Lb8///2OD////ql4NwdGlubm9zdImZjo+HZGhhWVZWZ09seIiFdXWCioqOam6GdmJicpp6fmpddZWZnKCQf4d7jpaanqmRkYGEnKSMfHB0eISLn6ejm6y8zMSgmJSssYl5cVZOVk9bSzxIXImdjX2Ggo6Sg3Nvd2hofJCMnbG1uZWZkY56fnZmcmKL2//////fv5unnJygjKisp77476eElIuDnIWWoqWCj4ZvjJaWfnuPjHeCh319cVY3Z5OUipOrrZ6YnK2pn6+jlI2ckoeBg5KWpKGTqZ2VjY2hq6mYk3l3gp2Vi4+MhYqEhJqVi4+IpKSPg3u2qKqciHhqjO7/qZ6xnammd1t1h4JocHl5c3uLkXN8bmuPlLTVwcqvi2R1hZqnsNDJxndfbHFue5PQ9Z6Op4R1clY7LDBFUl9nbF1ZYoeDpMiNfdaSX2eMhH2FYoJ2f3OAfG2Bgm56p4OQpJmJamqDo3h8kY56g4CEiZaPoIRtYneAbY6TgXZ3dG12Z2xxamd4dXJrWE1WUzhJPVJLUEA1JhYnGwAQGCgoKS0sICgkRICcg1NXW2J2hrK5jWVxYFRseIODk6ujrtr62qJ+jqKmptK6opqaio6mn5ufn4Nza2dbampqcmJuaW2FmaB8ZGRXW3uKhnJ5fZWIjIR3n7vD4tau0v/qqrr//8/bq8iokKXN5t6zj3BoXWZmc3SIeYZ6e2tkYVlKTlNfWFxpeY2Shmpik4d3f3tzb29vd1taampygZmNhXR0jKefi57CupKSgYGZiY2RmJSkrLysnNDUvMT07LmdocHFxo6GgltPW1xUaJmhnammlo6Hg4uTeISAfGh5nbHVtZmBfYqKhn6WgnaTX3+v//Pv+9vjv7CYqJyMrLjPy+HNlG6EhJKlm4yjlnuMkICDdneIgYaChYNubXNZOFaAmJaMkKWumoGLkpmara6Si3uBhIOEpKWino6enY+Je5uvrKeljnJ2koaBgomQhH2TnZWInZmmpJqShra/sKOXg32KtJTIlZCIlM6/qoFaXmRniY9zoaaUnaKYgpOIrO3J1pNTVH16iqvAtaVyW2xkYW6fp8CdZmpjYHF5VkM0UFlacmNYaGl2bqvb8LiVqbZ2i5OIlKGBfo56q4uUmMnBmpqes6NkTFVNem5faHyNmY6Df4itnqangGl6d2xxipeAgXpvUGJvbG1mZ3RxbmdgYU06N0RFWmJfUDgpIhYPCwcAGCwwJBggKFRYX29bN09OYnqWypldTV1laHyIpJybj3uTr7urn5efl4+r57Ofl6OXj4eEfHh0fHyEeGBXV2dvX3d2ipqhgWlteHxsX2uSkpZ5dYGYmJTT39/b4+b//7aijqaXj7+TdHR0hZ3GppeHbGVZcl9vgIB5bmZrZGBlbVpvV2BscV1lkpqGY19zZ4t3dHR0X2NLV2tza2qKio6BfYGowKyPj6u/nqaOjoaKlZmpscnV0bmtwe355enNyaGSoqqWf3uHa1hYZImdod7Cop6Xe4+HmIyAiHmFcXmhsdWtkoqSYnZ2epqLg4N3k4On48/Dz9CkgHRweIyc2eLcrox9iJSij4GQl5R4c4GXkHluaHaFhYGQkIV6ck1NZXOLlJWOmZWMdYWTko+SkJebcGV6hp22pqemqZ6gi4GFn7CsnIeLhnWIhYORi3p/i62blaW0kJOLlqKhmJuRfmqBbIGuy5Fkeo+TqeHf0I9vcV95fXyZsojW78+Ci6R8kbqKS2R4cYKCl5SZhXJ3hHRldoOPiH1eYktoaWE6K2doQV1mZ1tYdXWKts/LyJyx0baeg3+AmKGlpr6ei4+4tNWRbo67u6d0YW1ebmt3gJylnpqPjK2NmqOUfXJvaG16X2yRjndgXW53bGVyb2yBentkWV5TX2htbmprVDwtEQAAAAAHCxc3R1dDZ19PS0M/Ul52boKmjXlpZXF5aJSYnHx4fIyEiIywrKSYnKCgkJiUhIBocXl1eWlxaVVZTVlsZGhoc3OPj5aWiomVhXRsY2trhoaFfYWYvPDvy+f////WtqKCd5eXm4+IcG11cXqap3xwaWlea3dwhZV+V1NkWU1aZmtfWGxlVW5yh3NnY3SAhHxscGhUUFxQWGxba3t3ioJ+oa2lpJSQnKeXq7O3qqKqqqrO2vramp66zvbmtpqWlpKWq3tjTExgjJmVmbqmyv/fx79okJCckImJlYFhboaanq6ainZqbnN3d2uDc2tjh2OLk5/AwJyAdHyEhJXNxr2bkJGir6WigX2KkX1rhpiRhXx7h4mUmo6dn5xQWo+Cf3aZrKeQfm+Dh4OOhH2Jj4RsaXiio6ipp5+ZipOBg4OVlKGNfoaIhIeUio6TfYOQjYV2c29XVmh0hIybq8TWnZ93bryPTm+hppd8gZOGmZKrd2tub424oq+piI6nkHBhSnZ/iIBxiotvZHGJmpuYhHlmd3eEgWZif3RUPSpTi2RRWVJmZ2Bgea22vquYwMGNya6Og4OMlKGp////0///9HVhkqK3m4x8bVl2eoeQoK2hto+gpImGg4yJen98bWJjhHWKd2hxbl9gaWpzdH1me3t4lZJ3cIyJfnJbNCwRAQAAAAcnO0trf3dzc2tXSmp2eoJqXm1xkZ2BeYl1iaSMfHRwfICMiKTAtLCYgXWBnZlxaWmCdl5uYlpSOkZWXmFpbWlsfHRzc3tyhq6RgWxoZGuHgpqOncXU0NjE28vjy8/Pq4eXq6uziHiEaX1ydoOneHBtdnpzdGhtamJbVFxdSVJTW1hkdV1OXldna2hwdIyNdWFdbWVRVVVYZHBgbHN7c4aOioWVnb2srKCwvLvLs9Pns7fC0tK+mnaGqs6nj4+Lb2eDfHRkcanBtYp6nq+fu6PArGyMqbWpraWOalZ2fop+ep6Oh3trc2tfV29ja19/g3R8lKyYiIh4fISAaa3Y1Kams5OXfZ+CjJWTioCQkpaUlpaVm5+kqKGskU2FqYd2aZK6qX55hoN+goWDiY17eXB4mqCZj5ykmIySkYmNjYePkoiNe3pxipOYvNXUjm1rcmpVRmJlVmmAbXONrMX//41wdlh4kphwe3ZtYmuZor6AiZF4fXN2ZXKfhmtgTFlqioOEiX1yh2+IiYaCh5iNdYJ7b2R1ZmJbUEBFPmaHhGhlZlJnb3yQpZ6is9PYkGV1bYqWi6O4qK3////2u5dweGVheoZzb3xocWp+i5OUscm6l5uUkYqXk4B9jpN0bX5vZHFyZ2hdXmNscXqTjHVeg6DV4d7DrIhxdl43NEAdAQAGHjJKXmJigp6Gjn6CjpKGinp1gX2NlZ2VlZWFlXlxdW2FfYWdxb2lmZmVcoqKho5yXmdzY2NnT0c/S19rYl5Wam11YVxUaIuLmoZuXV1sdHeDhpauvZ25mJiUo9/Pv7Onf5Obq8ukgIR1ZW5uZ290iHF6gouEeG1iWmt0VF0+RjdEXHl5ak5nZ2tgdHhhWWlpdX15YWVRUV1hYWhwgISXg4OPkqrCzdXJsamwqLi0tL+Xe4eTp5+rs4+jy5+blJCEcGhkfZGlusq6nqOnp8SMcHCBfYWZud7CpppuWnKHm4+jl5+bb1tjY1tnZ2BoXHighIh8jISYkGx8hWF5mdTHobDHsp+KhJOfvLSilYKlvbe2t7a5raGJeFlDb297fICFqsKzeIeDg56Lc3iEcml8e4yfjZ6QlqGNhJSFkY2ZpKKWmZWnspp8f4W6tM/fmodbUHZocGBbZWVugIOUhX+JW3NucIaDkKCQfnOOkqW1r5uToKNtUFtogXxTW0hRbXp7f4iBZXaLmIxxbnaDfI2NfnNfUGlaUk9ANDV2hp+DbG15cmpzoKC1iY6Wp8fAfIWdnnZ+o8/EuP+1frqvi4SgdWl9cnqHdFhdZW6Xr7DIzbqih5yNhZKDgImGg3x9kpOMXWJbZGlad4yRgq+0cG16j7zZuf//wJSpckY3U0g0LT05OUZWXm5+ppaSzq6epY2JgXmRlamhoZ2hlZGFdW15eXV1gZmijoqGcoqGd3t7d1tvYGxgZGREPExcaGBzd2Nranp1gXVwgHRfd3JqbW1kfJenk5KaiY2RgHiUv8PHu6+Hi5+3rKR4aXVtdnJ3a2iFiYJ/f3xxaWZjZ4B9ZVpXV1xccV5aR1tzjGBVhYFhWmqCinJqckpaWlZVZWFxmKi4rJePs8r2/+K2mYWJkaGIjIyYiHiQpJzErLickJyEcHF5mZ2Rlsbi57Ob08yMoKh5cWl9jpKqpr6fi2dbc3ubo6+Tg49/Z0tjcGxseJSIcHSElHh0eIyEeYl9YZGKprHBzNHbvqKuvLSytKGQaYiouca8xdfZsIJcN1p+eHt/oqCbfX17lIJ3iINzaWVtb3mJlZOUl5KIkoWIhn6RiYmRp6ywlrrBe2ltcX2Hk8C4mpJwfXV0eW9YZlxuhJOOl4N7fpyRfI1xfoGNiqCUmbvW5aCemI+ChmxXXEpfcGlZYmtzeGVignt8fIFyen+IkZWil3NQRUE2PxcsbZGGs6d8iH1+iqOXpJR9kZaez8u4wMXBdoKXp5Ok4GWhmoaHh5xoaYWShnt7dGhhZoKLpLDB3cKTiISRnp+EkYqPiJGah3iFhmNsaXGKj6zJ8v+YkZqay7xx1v//jHxNbmZ7T1xoUCwlNUFdcY2dlbW12bW9nY2NdYmdsamdkZFlgZ2BiZZ+ZmqCin5qiouDe3eLhGRgZHBlcWVVRTVFYXVhVGBsZFdfb3aKgmFpcHB3b3p6dW2AfHNzh3Z2iY11iJi0qMO3n3+Pn5B8fHRxaV5mf4+IiIWNipOLgH1qbndocH1ydm9obHllXlpfc3SEZTlVWmpiZn57a3+LY25mUlpORmWNrenMtKynv8vzwqKeipaOmY2BjZWVjZGpvbWduaGVeWVdea66ppKiu7undIS4uJVtaWVmYn6OzruHp6efX1trY5eXn6SckJBsbGhkdIBsfIRsbJiciHiAhZmVhY2RhZqbm6Dz//zfrbbLu7ulim12an+lq6moycqfYl9njXlvf468vKSYgHeOgWpVZVxFWGuPl5GIiYuFhpGSh4mGkJqJlaSenJ2Uu6p/Zl9lcYhpcYmUvsysjoyHd2p5Wl93kZuVk5WFppZnf3lwfJONobue0K+Ykp6WhJq+yFNRTlt0dW1WV2NsdXZmX3RwfW5vd4SNmba7n0A5LT4rE0R5hXJ2h4x8aV1upq+vhICRmaLCy8PU//mlmnZ/l3dgfJl1eo5zZ2RofX1ygpOUcGVham+DnKW5uqN/bIGSl4yNko+PmJWSe5ipfm9wbYqrtMHq4neIqaZ/c2iBYj5PaHSNmaZyV2NsSBw8VGRkaXmd9f/hobmxqZ15dZ21pY2NpZmhro6inoZmboKXo4N7e3BwiJSMdW1taWViYl4uLl52ZlJZVUlRWFxce4t2ZmFZdYB0g4t6bnFwRGuHZ1ZqiYGFmJyQnKCEf4SMeHCEfWlpZmqDd4iYiaKao6SMcX56g4CFjYp/h4iElXJ6W2NkYGFVRkpOWldbc3NXX1tXT2NnV1daanay2cWtpIygpIuvn6uzqp6Wqq6GcpKusqqtsamiknp2hprCrqaPi5OrxKR8eXmBdWqKfnZyh5e/o5d/ZFhcWGhomLCglJygoHiAgIiEdGSEbHBshJSIdYmVjZmNhZmuyZ66prD//8OxoK2Pmp+egXlzfJCRdm13cVsxWXx8aWF7l62XlpWFb3RwYmNnTElcfY+Jgn52foV9foKMhZSWmpKTi3aCfYOvwKqcZVRbanGGk5mdxKqMqK2jmqRwbWt9iJSNgYnIwn94homImp/TyKqXm26YgXGDodX3t29pZ2RxaWJrdGB5dmaHcGhtbndzhHV9io9vUD0xJjNLWHhxcnJne2hsbYGiooOgsJ2Nmr7q7///1KG1xrLz56yIhXFyin93cGhxcXaGd4uEeXFub2+UnJmiv4uIeYJ7iJSRjpekobq3sPnWq6R1ipuHgFVao6CNbXp7VExBRl5TZJy5yZ5aUmdfM0hcbGxgYMj//7iYrNDAuIGFmZmRfYmNmaqqhrK2lnN7d4uTkICEdHyVkYl9gnJialdPT0NTa29fVlpiTlFNSWB8cHNXTlZtbYCMg2teVl1odFNXW1JabXGRmIh8fJychIyMhJSFgXpiYndrgKWlrpKrrG1tbmt7hHlxeo+4tK2hbkcrVGBZZVpmZlNXS1tgREBYXExMXGdvb393Y26aipGFqdGYkKy0rJ+nr6+jp496gpKOln6Sjn5ufqOzq5+Xp4N8kJikiYmFgXpyVnp3a3+Tt5yUgHhQWGRcbISglLCwsKS0mIycpKCUhJGBbWGBcXGBiaGFnZ2ZkbrZoqbJuJr9uYyXrK60oZ6Hfn96hIR8kHBUQUt7fWJsdoaPiGtxf3N0fXpgZXBdY2N2e3VbY3+ChHl/foyQnJCEhIt6h5eJiYeOp7yJRklgcXpwipGLfniHoa+a1K2SbG6BeImCra6Fk4makqHNrIyQjniQf3NvfpTDzcCzqnFrYGFhgo98bHl6goOIeG1qd2d4aXWKX09MNTUqan9QcFlVYnKXnIh5qZaSk4vU//2Rqvbz/7echIGV1v/7+9yUkZmaioODaHBtco5vZ3BpcX5ye4CIkZqmj4x5gm+DeIV+m5yxtrPI+cbiv4hxXldQTWnO/4xliYqHjHxhUlqDj5ylqV1uen5PV2tzc2eTtKSIhITA///clJSRgYl9fXmSnpqCmpd/c3t/iKSQdIGBkY2KZnZrc1tvV0RIUHB0cGxbW09LVl5eTYFwUE9fXmqZkXR0X09OWnWEYE9LX1pWcX19fGh8gIB8jJSUiYmRfm5rd3CknZ2am6+keXJqb3x0YWZ6o9C0oX5WP0xIXWVqWlJfZ1NYYFRMUFBUXFhsfGRgeGtjU1N2npbi/6mVgYmIhJScoJCPg5eTb2Nra29nd5+/s6+kjIyQeHiFeYGFgn6Ccltjb194hLC4mHh0bGF1dWVxfaWdzc3Btb2NmbnRsZ1lVVFdWXF9iXV1fXWRgYqOtta2iKrcd4e4nK23xb6Zk4V2Wn2AlpGPbFBseHuGeYWOkotxaWZmcHWIeFpYYnKBmoBiV1ZmZXh0anqLmIqYnJCWnYWXoqm5fXbDwE0/WXt+cnaJcWp/mW+CsY+ql6V+ZXCBh4SebmqJqsS5utOHnaiVkpmXfnuJn6CR3P+mjXdoXW1yi3x8kY5ul6iBbWZrc4SFcX5jX1BAOVZiX1tMTVliTn+TvKjdnc7mk9Pg/82Vprqbl5yMfXl+sv/n09C9maqii5uQjI1xbnNzZGRpgn53eICNnpqLlIV6an9ocYKnvMXazsfE6bKbgHFmW1dgmY5LZ3x9io6foJB5jq6Pn4yEeY2ZpnpudoOPc4t/a4OPl6CwxMzIwMSNgX2BZnqOepKHa2ODiISIgXl9eX52ent7g39sYFhIVGFxiZmAcGRkbFtbc3J6fX1lTGRfm55xZXRQU0tWZWlUREtPX2JuaWVxeXBwbHR8nYWRlYZqc3uHgH19gpKrkIiBhmJrdGVpboOjkKGhiod3YEhRYl5iU1dcRGBcWUlJSWFpaXVtZWxwVFyIh3+Pp+bSupKGoZGNnY2NmICEhJSEUDxkaJS81MywnLCskX1xdYF6hpJ6i4N7a2uIgHSYrJWFaXF5hY2RgXGBscXdva2pkYWl0fGxeW1tTUVJZY2NeXlpcnpefpq+vqeXi52SeZekqKadlaGWk4BueIGFcGdTiJiFboN+hImVlHdpYGxub3JmWlNld5Pce09STVNSamxrgY6Kg4+YjqGXlaKksaufo5yOkH93foJ2dX5+iYmFl7avhYJiXG1YeoaAhHyElp6stJmiysHAtbLHqqOTk4qVuKGbrJSSmohxdXJXcIiZemqPfGhlam+DgIlxWmZPUDxNcVpzX0RETVlacnurwOz////q47uImJ2hkpant5iMiaminpebwMzBva6Sn6CcjZWSind8YGVuXmuAiH2GiotwfX5+d3iNiqPAyLmWi5S9wptwdHFqa3BhVWJrbHSFlqaPuKCpppqrh3iQpKWtmX6erqZ+eoOPk6eji4uEpKDQxI2JgYFeanpea19niIB0fG1dgY6ChoeDk5B0hHBhTUFpfYmRsZWheX15aGxzf4+SgnVxkIyXk2ptbWRcX3uScXFYUF9vdn5uaYF9cYF1dYmNdY2akn6Hf5SEiaG6v8OQmY16X2dMXXJuf5CotcKil5CEVU1SXl9DUFhIUWFdXWlxfXlxWV1daWFdaYCQjHx7l6/H2pZqgnqCiY2RbY19aVE9aXF1la3NyamZpZGZgXJ2joKHj4+jj5B4cIB8dXmFfXl9iZ2inrqqdoahrZ2FdZGRmaXN4bmNeXFdUVF5hZF1eqKKcmKOnp+Hi6qnsK2Oh5aamaCSoaCbhYByYFhKR4nAqYR8d3iDeXJzeGxtbGFaWkxDS1leapdwXF9dUVtqbm+Kd4SHg4iQnpuPh5OJeHSFgsuVcHd2foCMlJB2kn6myZp+g25ZWFuFgYaGiqmvo31vgYKDpaGir7LFxKr2nnXNondshXuLjIGVnnNkZGViUltcWHFuhod0eHFOOjs7XHFxam5TYGhpeX5yi5/ExP///96bi5yQgYWNipann5x0iaWGhod4rNW9knaPm6S9wb66m4hodXJmf4SEgXJ6g4R9fYJ7gJWWk3dcUVZXaJnCln90bXp3c1xhcnZvhIilooaH2P//wYZyg4uQoMzFocWljoaShpaav6uPh4uMjIx8jYGJdWZecmtnV2h0YGl1bXKCdmd3g4iYrJmFfV0+Vp6mnpaqpppyemllaXich4+GfoGppLSvi4KFdVxUm762eXmEgIeXioJ+nXmNgX2NiYF5ipaeo3tskIF9hpKfvIyJjmZfYD1xfoeLoKGZko+XrKWJalZHR1BMSFVdSUVWYpJ2ZlZWVjZOUmVVXVV0fHR8pMfje29zf4J+fm52cmZSTXWFaX2ZqbG5pp6OioaCjod/e4OPoMiUiGh5cX15YWWKoqKSrtLSyo5qgo6SkqKumqqtscmxuap2ZnJmYnJmYnJacpqGhoaXk3+fw9rVp4mOk4uWpJRybItpZF1INTBgsK+YkHF3dHBqamhkZ2hpZ1FPPkNGU1pdU2JnX210cW6KenF7gX1/mY6ViYeVfm1iZ2qappaHeHiNnImCgnSTgJStfICCknxfaHZ0Z2uAlZ2VfHB2dIJ8gnWOnb3V+f+We46fj9K5dJeooZWys3BkTVpOS1hYbYJyY4x8aUUyG1+MhHFqanN7pJjNoZaew7ewmKXBoo6Lo5CIgYmOno+TfHyJjaq2r6+ErG2Sjn+DnJSBlq6zkHx9empzeHCBen6DiH2Nan+Ejaqfp4B1bl9kiIl+h3x9cWJjaFxlbnuTiJl9eobj///ZaXaCl5eLcGyMpX2RkZGeoqLC0qeXg3+MhISMjZF+clZfY19kYGRpcW1ycmtra2iItK3FyZp2YmJ3o5Onh5uXj3JqZm5pWXBsc1+GjpV1YICHcmZdaWSXk66OdaWkuLe3vpKSjpmNfYWRhn56ksPLl3iIbXGGl4+ggXV+W09UZXqSg4SUgY52i5ywrZJ6X0c8UFBNUVFWWmZ6qqJybmY6KjZWZlpWVWlldWhwYGBUcFNja1NPV3Nujo6OkoZqdo6elpaOio6Lc4OLk4N8mKCIuJFtaWVtenZufqaupqa+xrKmjn5ydoamrqKKkoqi1tbGxpZmcm5uYnJqfmpygoeHh5ejnLvL/cqNi5qcm6KDhXp5eFZIPCcjT4qappiKdXltV2V4dW11cF5PRzI5QklfYWhpcnNuaHOBc2xve5iAgouakpKFiHdiZHeIkaSbkJSShJKFh4Z8b3iBem5vaH56h397l4BWUmGEbXdwX3OPj22CmIyjo5Ru4P+R0+COlYt8bHSVibbHgJRdSlJXYFh5gnp3mJSBSTpTg4B4aW1ydoub4P//vc7Wq3uAjJWZqqavi3x8faGOgntvcHSJob7Lw5y0aZWWd2NYWGVqcnd0hHVuand0cH1uhoOQoZl2h4iBxranqKmeg4N0fYaDg3hpXl9fXHFlUnuHiIVxhsa3kIR5hYp+h4drX3CEhJCZjZnB0tbWpqOvp6ewpKCVkYZ+ZmNfU1xYdXl9fnZbg3+YhI2Fmd7WmmdPX4uYiIiIlISDh3drYmJiQW2AXGdnYk01OFRXZo55UVxzd3aWtZ2cyNvXu7q2vraKjopyZnKPy+OgmIlteoKDjIhtZl5fYFRlbo+LiJWVlqOboJ2FkpJvVDw8MT02OmZaW3Nnd2tvSyszL0c+WkZCVkVpaVFRZWBUaHRUSFd7i5evp5Ojg2t/f4eLi4ubn4uLgISYhIiMjZmtlXlmbn5+foKPt6+jr7eno6eDc3dvh5uWkoqOkqre6urSjnJmfpJ+fnJuZ2d3l5+nk6S029OziW+ftqabo4iAjntTRjAiEz5qgo2JlnyCcHBuVm1fbmlnYFBHQz1IT11ddG6BhnSGho6Ef3eVppCHlauYfIiBanCAjaGfl6OSgIKGgniJkohuaGp4eXh0d3R7f4K7q+WTRmpqdHN7f4qGfIWBhqmVinV2i5tcd39ug5N0bHV9kouomFlSUl9MYF1aboO/rIlNkqqfg4ydcXJ6f7v07OGpotLeo5uEoKWVko5/f4iMlYV6bod8bGlxjpKvy+CtYX6Ga1hkZWJac2NoZVpmb2SAhYKKh7ShoXaDiI2ahoeIocqal5SVkop/gH11Xld4hGVaant8gHGNnnNjZGR1dXqKkouLl6OgkJiQkaHt///aqq+ry9jIuJ25lop6Z1dQWE19hXp+g4OUoJCNmX6CjotvP2R0hIR8fHh8hIyAbFtPZ3punZ1gWFM7Mj1VNFNzpnZZYGyDl8760bHItKebn56eqp6Kgnp3f3treGx1aXp2W1dUdXliY19kXXZ2a4h4kZaGo5SQmZJ+Z19cPDk9Oi42S1dHQzMrKz9bV0MfHyMrM0Y+SlJaWXVpWVVVYWRoeHyAjJiUlIR0gHyIjISEkJSQkIyQmJWRfYWBgnKCanJ+g4uTj3tzh5+rl6ywo4NvY3Ojp4+fd2eXr7+2yr+Hf4OHj3+Lh29bb3eDe5igmJSUhHGUmoyotIyHhId3ZlMxGRw6aHN+l56OeX2Bfntqa2VqX2J1dktGQVBeaFhrdnqKhKOUtraOcoCOd25xeHZodYGKf42bqZqSmpGKenqEgod/Z4t+dHJxbnR5bHqSl6Oq4JRSa3JuY21wgn2Ji4N4mpaQlX5+kIpebXKHlHRsaXFye5xwZWZWa2BYVVFqk4dMRIWWtsfX7NShjX6i4990jJ29vr6fo5iolY2Klod/jIyBjZKWr5OcbGl1doOn/7hxXm5bZGhdaWJfY1RhXmJjaISFgqqj2Lmlemt4iXZyh4iBppqnmJmNenuYmJmOc1dkZVVabmNofH11bmdfeHR5eX2anq7H08unoJiEodHV///arqO/9Py4rcWmkoN/eGRQTXWOjmt7mJiphXF2hm9bS0RgcGl5eXVtYW11eW1MUFhvk56OcUlAODc3Uk1JYH+XfllhcJjP3v+5nZV8iIeDj4uHj6Onq4trdFxkdWFSaltLVHSNdl5nTF1pemtfbHWhmpejlJWFdmtnVEg1JS4qLjcrIx8fICQ0KEBUQDwgHx8nP0dHOlZiVk5SSWmFkZl9gWVxiHhwfGx0hJSIiISAgIGFgZGZnZGGcn5iYndnd5ejf3x8lHyUoLCUvKCYlHhgmKyri3dzf4ODq6evm4d/g4eXi5OXg3NzdHSIhJSJhY2RlK24qpmpo46HiX5EMhwhUVZhYGZ5iZFzcnpqXGJlY1ZNU09sYzk6TVBaYmJoe5yWm6Wtqo57cHBrVFBGTlZzjpyGipqSiIuRiXtod298jXpii4GJh4KNfHd9lIN/e3ZmiGiTgGdTWFpgd2tpZ3OWkJGTfnxud2x2hGh2aIBxgXp3YGBtamp3e1xRUVJDFzyUrY2eosf///Wxsp6fh5+srLGtuqKTl5SYhY12go+TnLSVkZaam5R8aYWGjoN4fH16dndfXHFxbmtjWGVmbnd4dJWiqqesoXp2Z4CBdnp/kLHCmpeUgX12e4ygub6ib1hcWVlOZ1tsbG1mZnt3eIiQfZmauub6+8vDpIyguZWxmrK2m6OwqKCdpZaCm4N8nK2Nhnp7Z1xofX1qYlpLW0hAXH2FbXZ+Zl5eSkpJTUlZbHR/i7KOSUU4MCs+SmmFaF9jToWZ2MSv4radkYV4eHiHf4eLl7fTu3RkaGFtblZTX2RgaXlua2RQWWJ6W1hoaYKSp6SYoZZmW0dMQDklEhYTHycrGBgYNCQYOEgwKBgoLCwbM0MvP1tWal5eenaGhnmBcWltYXVtfX2BeXWdhYF9gX2BhpqacoaCg193W3d0hKx0aIislKWNmYWhfZmJbHCAkISQkHCAi4eTk5OTh3d3k6+Lm6+geHh8eIiQjYF9kY2woaKmr6WQiXFteTowPVliUEVHTmJudXF1cWNmYV1gXEJJWl5aO0dJS19saVp2kpOYmYGDpoZ9fXdeWkxUXoCRfn2AgoyGjYp8i3N2YF55eYOGeXeTvJJniZGJanVbZYisnqlsc0lKT1pmcG5vfYJxgnxrZmBSc4KHamRrZG19dmNseG1eanuDWEVdVjY7jKilobq6p9///+3dmoqnn4ysnKmxrpavo6SUeX2OkpO3xMSdioKfi2hkaX52h3dsbXmOo2dodXluc3NscX56e3R0taKPf2BlZnZreHV+foeQqbWeq5yEeXJ/i4ydwbafh0hNXV5SW3NsZXF2eoN/hIiUnZnF3ubqu8vHsJB4lZGJpoqLi4NwiImdgo6TfIityd66l3NsXGVxXlJXU0hASG19hX6SenZuVlZGRlpaamV1cFR8n3I+NTkwRENeUnVYdGt2pq3tzHuLmqKujYWEjHx8lJygrMzMgGxpZWZ2e29kWHFRTnN7fF1dTltHWGVdhoeLhH2Bdm5LQEglJTIKCgcPEyggKCwsPERINSwsFCQgGBwkMFuDg2d7g1tqcn6KgnJyamJSXlJecopydoKGbm5qbn5uen9rh3OPfHh0eIhsdWl9maWprZ2NcYGVnZ2FfX2BfGSMjISEpKCgjISEhJCcjIyYpKSQhJSVfXmFhn6KfoqKo6yPlIN/XEQ5O1tudVxMTkA6SFdkbGxkWFVJTUZLUUFKVFZGVGNvcGhkaYWBdnZuf4qAcmRISmB7cnaCgoV8dH1/dn2Cg353ZmBqbXBscmdrhZnV3o+Gb2J3h25sf4OFbYuZdUtWVVppZXd7dGx6Zm9ramhzcmRkZXRcXVZeb3yIbYaKg1NMQT1OboeboPXx8trf97Ck0bGGiqKrk5yUocnSmquvp6yccZGajo/AqN3VmpKLYGRdbW53c2x5aX5rZ3SBiYabv4iJtnqfiHilmmdncGlyb29sgXqCf4iVnaLDlIh9doOLkJyhsoZvVExVWVpma3h4gYWWno+LmKSkpbWtuuL/58+nhIiUhYl+ent3f3yIhYKGq7OEnI2NstLPqKiZfWZONzMwREh9lZKKho93d3dfY1NjW2JmXm1JaWRMS0pWSU1IT3diYmmMmJuqkrWhdH+PjoKGkZ2NbGyMmKyIcHRpXWlqfod/dGxpYV5KZ3B8cWZGS1hwbWJ2c3iAdY16b3NkTDktIg4bMx8gODA0QEhlbYlZMSkJFSAsQDxMgJRkd393W19rY3+HdmZWVkpOSk5yeoZqYl5ma2Nzd3dnZ4R0cJiElJlpfXFhbZK2vraqgmZqeoqOioJlcWVhfXV9gYiMhIiMiIyMrJR0kJSsrK2hsa2VeYaejoKRhpKxpYhzYVIwLUZbcHxpYmdQMjlLTV1bT2FXUUVQTUJLPD5XWVpdco17V2l+fmhzc290ZlRYRFBwkaaOmJSCjoRze3Z0ioh4dIN4ZWZpZnJ4Y2p2ob+6qXBmfId0fntoaFqKkKqMamZhaGlnaWFdYGNnd2hvd2F1dXN1bGRZXmJfbHB1epKjm3BRRWaOb5vo/72JoqK/t7CcjYmCiqebj6CgqbGirrOfsJx1hZqOh5ugsJ2NcoN7bGRxcm57XGRdVmJreJSlxrv/6Kn/npuIdHV+h3d0bXprb2hxdoN7fJ2VpreklJF+fo+EiKGqimtjVFRNXn6Lm4B0eZ2yopeXoKCgpZ2hyvLiu5N/lHSNeXJuXmdvdIWRfpqno4yRiYqqv9O8weW6Yk8zOChJWX2SlouTg3uEaFhUWGNnc2NaVlZtWUhch3ZWWWF4g2tmZW2Iq7+qjn2AfG+Df5qyqaF1bY2ZjYl5fW1mamaDh3xsZV1ablNjaFlBTkdPWHVxZneToKShqsa3i4BdTUIqMiczKzhMXFhhbXWBlZmJSTE9QVFRUEx0bGiAbHBgZ19Xh3tzV1dfU0szO19zk1tvY3NjY1dkYGR8cGiBlZGVoYaSloqaosLGqp6LY2uHdn6Ghm5eTjpleXF5iXl1lYl5iZ2ljX2lrcXJram1qaaKhouyk4Nzc4+PgmFMLSRKdXZfbmJqV0w4NEhMWGNWdm9ZTUhMSEZAUFdTWVBeeWpTa3Jtdn9qaVxWTU9pgX2Uk4GWf4uRfW10dHV4iYd6gYx+XGN4b2xtgY2Pdm1mZ2B8iXuAgoZ9f4R3j4R9YmRhYGFkXWNfV1NnYGFmaYhsaXFxeFFmZm90bHViZn/L0LXtnpp3e7TMiXF6fqOnhICNiYaKnqOboKBphYGqnpunnIh5iX56o4d4jZGShndkdHVqcodsbGVWZnN4kKnC////uf/Cj4SNbXqDgGxxcn9rcGVud4t8jZGSk5yYhW5yk4iQlZWCk39sdHFxjqq7u5CMlYWalo+jmJSgsb3dwqqeg4+AhJiBfYpye3+QqaGGgqOklHV5cpOPpMzF2d6nezw0NWFiWlZ7f49wZHxcYGBgbHh0Z19rZmZJWYSrn4ZqeaCgc2tygXmYw7emnY2MeH+Ln66enpVlaYGJmZWGcoJ2e3+AZGFhVlJjU0hgYU5CS2BwcVqCe6S82enq3v/cnIV1RjY3R2NYZIyMdWmBjZ21pa1pMT1VaW1lTUBEXFxYYFxkbGBkYHBjU1tTQy9HU2NgVHhoSFxoYGBseXVpfX2Jmq6mepqbk6erv6Onl4+Hb3t3d3Nne1dKPi5ucmp6fYGBZYmBjZmFhbHV6eWxjp6ehoKGn6vKunBOX29aQjEtV3+BfWhydHBVUz83RFJeZWl2dFRES0lFOUNkWlFiT1BRW1xzYWd/iGpSTFdlcoqTen6BhXyJkXVwc3R5bnaIjpSVrJdcXGFTXI2del1hYllfdH13e4B/dYSOeYeYnYGHgG5jXGReXlpGP2BcXFZlalFdaHiMeWpqf3x8bWJiY0+k/////69zfISBiY6ak3d4dICJmZKKn5OTcHCFgY6Sk4uIkIWFfoKHh4yQfZKKa2dsXWV2e3NsYWFuf4SUqbr///+VyraLnJ2FipN4jJF6f4SEaX5vg4SFiYaDmIBxbm5/g5iVlY6Oi5OcjGmqzsPDrJiZgZqSpquroJiUkZWptq6fj3OEfIWNkop/d4C5uYp7l5yQhW5yc2yYuc3aqoNYRFldWlJXX394kHhgYV1dWWVpYGBoT1tLRlZ9obCnn3pueYB0c2ZmeWyMl5uKfZGEiIybh3pueoJyio5+gnp+a19/gGRdYWZWY1tsVFluZmt7gH15ho9zkLj9///z+9SsgX1OQkt/f1xoxMWhfWFlbXVlZU1BRWWBoYFZTUE9MUxIREhUZHBocGhMTEg4JEBMYDhggHBcaWVVVV1lZY6Sfo6Ok3tzn5ODoLC8qKSgkIyQfHR4bF9fU1NDS2tqdoJ+fn5yeoKGjpaezvr21p6Szsqan5vYh8fadEdEPjUkQV6DhYV3W2VsYl4+PTVgVFNjZFxlPjc+NTo9VWNdTFptYGNyaHRicntzWU5qfoaKeH5+h5iOdISfiZGdjYFyd5mWtb7EuJBfYmJlc3pjYGFjXFRkbG5rdGRcd4SYqqzLxqyMdWBdW19RRkNFPkxYa21ba2hgbICJamZzkKR5gVpLi/j//////+ekpIl5iqKfj3OElJmlhpKGc3dwfIR5eYJ6e3uAhHV5enaHpJBxfXJjZ2RcZXaDb3yBaWaDnLjJ2sJ/ZGGCooOEsYF+g5ikmYqTiIB5end3hIV9goeEbGVmYnOHhIixvr6jn8TcuYGahou7pKylpZqeo5+LjIyQiZGmkop/f3hscZGuqo93gJGNgoOLiJGZbmtzhJiBip6DQ0RhbV5eU1s3YGBsbWFhXV1RXU1JUVRUUFNHWoqp1MCPe2pVcWh/d2JNXXB0c3KSkYmMiJx7d4uWioaKhoqKf39zf4B4cXF9amdnaIB9dXaHk5SQkZaih4uUpfX/8sevlKlpZlZDc7OYfIykybGJhXFVXmJOKk5GPmV5dW1lXUE1LTFRVVFdcWlgXEw4OBw9RUlVNV1dcXlhZU5mXl5ufn+Dg39/c3SQfICUoJSNiYV9eX15ZWhIWGxMODN/Z2dvW29uYnZuepKWpsrerraqip+zn5u3v/htXpWGVy06K1l3f399b3ZkU19OUUwzJFNcTEE3RzwvJiwyOkBDQlZPWGhYYX9tZV5gTUVcgZKDfI6JfoKVsqyMeYmUlJego4+BpJmloq3CoYl7cV5kboFnZ2hmUFlneGRzcXFrgYeYwtS1qpCJhGdQWUM+Oz4vUUVOYmJ2W2tYWG1SVmNwoLGBboPDyODJ0sb3++z8/72Sjoqfe3yUtZlxgnZjf3dgbHFpdnZzb3BwbWludouHeIBdYlJnYGBxeoKHjKyNdpufpK2ipmdoeZKio2x9ZXZvjJ2dtruQeHVyg3N4fXpyf4h4aXFqZ3d0fKnJxp6z9+i1iXJ2X2uQ4OShnZ6el5eXmISFiYWKlot/cHiFgZquk3NoZWV6h4OEdXliY3uAgXluYz94hGV+fmtbTzw8OVl1bVJeUkI6OTE1NUxAQEtripW5sHhXVmJhXWRza05RXWxnY2JqdYWdrKSbq6ejl4uHk4OPj4SIhIGFjp6Gc3yQkY2WhpewtLW1sserjJSdmm5ba3i0zYFiSluDr7i0rIVpgX11XWZiVkJGbj46coKaoYl9WT05UWFlfXl9fWlhTTEhIUlFQUFFTU1eXlJWTmZig3+Hi4N8iISAiIWBhY2VhX1xeXF5cWlxdUlJVTUYMFx8lHNfa3dvd4eHi3ePz+Ozo6ufp4ujv9DwwFlDVVoxT2Vcb3hteHRrcFFFS0M8QSUrKDBXQTo5NCc0NjZPXj88Tk40R1dOVlJOWmd6f3OTqZ6fh5uHc4+dqpqCkJaHjoGpdmd9ho98kZCJpqJqY4yOkHVrb3lqa2VvaWFhb2h/e4TEkpaRnJeaYUM+OUZOQjg0OkpgcWtUd2BsmWZia3iAYX2yj5usoJ2aepe3zP//6ZqmgouTnKysmYlucoKDb2hgXGVtcnJjX3BwYXVqcnuAfF1VVmdjYGFliruw8O3Gs5OQgYaSd3R1em6HjIlZbndwfZm+37yJgXZzd3h1dm5zhHB5bXZzh4CAgZ2Kptv/wLSZhXJmd4+QpJm1tp6mk5eYjICBiYaCfm97jIl9bmJfXGhhZn5zfHhxcmZvaGxhXk5faKyhhY6Wd2dYUCkxOS5GQjo2Oh4eIiUxPShIW2tudnV1YENPXmJdXGA7PlJZXGBjV3aKlaGtrKy8t7Oru5ePh6S4qIyNlaaiq5+HkJWVtrant8jdzca2q6iAjYFmZmd3sMyxloJic3usvLSxeXGJlZJ6dm5+Smp+Wk5qcn6WrrJ+TkVFdYWtwamJcXmFbTUtQkJaTk5OQlJOVktTa4eHn5R4cGhpaX2FfYWKioqGcmZqWm56ZnJ6YkItHSFFUWB4hJCYlIx0a3d7b3Ofv7/Du6ecdJSYtNRhTkNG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g3R0iJiQjJx8fHiEhIiMkJiEoJiIlJyUqLSRqYmBgXlhXW1qZpKqtqubf29ofIh0bWldQTYqKis/T1NjZGh0jIRwVFBEIBQkSFRLV2tXU1paZk5KRTUxOTE5TGhofIh8ZHR4gHyEdJRshHFydnpveoqPdG5ZVk00O1hRYXaPhm1pZ52+ysa5qZuKfHqHiJO6bGyGkJZ6a4V0a3xwa4qepJWPeY+CXYNsdJWXhYSAnY9wW291e4iZkoeQj3+Ul4SHgYuSnZmRnIZ/hIWHe5K5vpqSgH92cX1ybElpZX5jP1KWsndJWYCSe8OYjXaGh2xkaV5ad19UWWluVlNfcFBUWVlGVlZ3j2t0cGRpfaFyUkpba2hkZIF1ZnZ7e4yMmZ52d5SQgX56h2htgnqLmJGSj3+AYWJvWFliZkdMbWZrc2xxfneAhIGSlo+gpI2CjtvHvMS11c6+q6eYxKCFjZqimpufkIBxbXpqcnNriKS9qYWSlpebiJF5fmJXZFxNSkI/VHWBlpOIcWZmY4BlaV5bWGRtcWJXY0xcZVleUlZiS0c/Q0tXR3fD4pZecl09PCw/QzI2RUFEYFtbbpJ5kaB0eIODi4KCiqaVma2ZgYl1jZ2CgnZrc3d0YGhtdXJeY294fHFteY6qx7uolJmNiYKSl5+UhGB5bYl2cop/g09Lb5SQkHyIiJB4fGyAeIiIeHiQmKSgnYWZoYmZxd21dWltYW56fnJudoufj4ufgHB8eHl5aVpCNjIrLztIYIB0QEhhUXFpXSkJESEwPExkZEdHQzczKio2OlJpfX1dcXV5dHB8gHyAdICAfHVxgYWRio6hm6GTeXdjWk9XcnWBlJehfIOCv9ny4K60t8Czm66JjIhoiX6DkYWDinlkaH2An6yutKSGgGFdb2yQkYyovKamioh5b2Z0l6WxrKmfm7G0goWcqad7ebDJmXyQmYp6kJmxh5eIjI+Ch5aKeV19xsuxXYnDqWxRWWaKl4SRfXpnb1htfWZ7b2BYcW12Z3d/aGSFWVJeXktbV0xUVGiBmW1aYnuLe3B4hXmOiqOffHiFlX5Te5ihjpJ/eHVhdoeUkbavl6y1koN8bWZ2d2RhVnNrcHmOk4SIeX6Xl6jUrYael5uQkKHtvpqLl6DQ0H2Rlpaen5uMcG1pdWp6h4eUiIyBiZKKb3OUpJV6VktQRDkaHj90mZmWh4yNcVpPaFxdTltXZG1tdmpvc4h4bX1+fn5ua1dLa5PLp9aiopahqWVIRD87TlJRQUxYX4emroZxjWBgiJ+Pj6Kywp6uwq6qooaCpqaPd4N4ZHB9ZWqKZnNrZGyBeXJ+t7OvoHiFkZaKgpuflKCYYVVKTk5jZ39vW1yEjHyMjKWViW1tdXl1dYGViX2Buc3BmZmpnX1trfmOXmpyfoqGZm97d3d/jIx8bH15cWVqTj4zIyMwTFRgmXEpMUFFTUFBIQkVMTkZNVA8KCQnKy87S2pujqaKfoV1XWVpaWl5hYFtaHB9iYmVnKyonaHDupmCgndsYmmEnIeTiJaYkpnHztvgsaelraqz3qaZioycf3F7e32Ad3V3epGVprC+jXZrYm98lJSToZ+olotziox0aXyUiayvuK6Sy8KSgn+2pWl8jaN3iol8fXuHhpOIhpGhjZqQ0q+Zodb5vcJka4adjEpaYnJXjGhZenOTYHF5dpJzZGB1dXJud3d0hJWJYWJmZk9XR1BUZH2BaVZmbn+HhJideZKut5eAdHF9ln+PhIV1dn94bXWCh5CdrqqbsN3e37BtZnp3fIV+e3N8mYqfqJh9enuHuMGhjnpfX2x8ydGimpOnoKCccYGKlpqTo5B8cHl1bn6Ln4N0hI2Ffnpjd4iIlYZiOz88OS1Ga2yAhYZzdGhtXl9fVEFWWldoZH2Kmm+PrJyEjZWhnn52Zl5+nvL6vnpmbZWtiGhbT09SanlpZEhXj9Panm1xbXR0iJObu8vPxsKqopqScourn4N8hHh1cXl+fn9blGxkaWlmjqOziIyMgYGGgnePo6CIhJV9amJaZ397Z2RgYHiMdXWJoZ2RfXF9eW11fZGRkZWZrb2dgYl+nnpWXmZaZm5uj5+DX29rZICQiHltfXFOUko/TzMrLDxMXVlJJQUtLjoiHiYOAgYOIRENESUcJDQ8Z2tvg3tymo5ubnJpXU1laX19iXlxbYGZlaW4u8eQq9LGknxtYF5kb56ZfotqepWgpL7f4LmUno6dpMbd08qzrpqMfHF1dnp+d3p3dpCoj4p4cHWGkJGooKG0uaCMkXqOrIWHgY+Pl4+Mlo3H2KCGdo2ojZCBhHuPgn+Ki4uJhJ2dmIm60KjK/+Ob2uOQiGp8aldUWnFmX0NIXF2KvtuQfH12jq90aGltbm5ra1SApaldQk5qj3dXQFxsdXltTlZWf4uYzPGtbZaif3NwdXmGd3+UmYmGd3x0eYKTmImegnOUqaqruHV6gnt0dZaLdJCVgp+EjHVqd3+kuZWKcmdcdJGxmZKSh3N8cHB1gY6GmpOTgHSAlYmGhnNvd5CMiX16fm9XaHx9bVpTTzxJWXZrb3hpanNnWFVeUks4TV1eb2d4iZGmqre/tKyIiaWhdmJiZqqyprqWfWlhYWx8iIuHal5JTV1kYIevn5KWgZmRlZSMqLi/07+rl5OHd393n6eQeICRfWVibnd3e4CckV1KRmuTx8BwcY15fp6Lb4CYjJGdoXJqc2tfY3BscFhxeYGVlYl5dXZqanpybm6Cioaamoaimo6KhnJyamJeWmZjV3ubo3NkgGxofJmNbVFmcl5iQ0dDNCgkLEFZUR0aGiouKhYSEgAAAAAAAAAZOUVpWEhkdG9za29jYlpibl5iUnGJpaWNlXl1hYl9hY6dt5mcv6GKfnh6cWp4iYeEcmlqepSYnqORhIxmfaKRjKSruL++l32Gf3R4cIF6e3ySn62Gh4t7mrXV3rGKfZetn6CZkYSiqI19kYB4e21sksDKb26CoZqYo4+LnK2cipySkoudubauqdjTorTz07+1ioCKd4iQf2d9c2djS1B4gZaim6CIjXKWp3tcUWluXmNPWGhkZV1KPmpvW09MWFhgdWFidm5nd6zM7PG1kmpnb2hxdX6Od4yViYpziHh5hn+AgZqKk4R9epuYiXZeY2hpdodwfHF6q5x9gXJ7d4yBhXpyb3iIlY2SnopzW0RcYHl9fnp+h4uEgIilkZ6Oe39vlHiFbWJmc1dYbFVRVltvfGBNXl9zeHFucm9cYXV2Z2R4hXqKY4Scpb3WwrOLfICIdWlZXWmd3dmdaV1pSUFUZISft7+OcllVTWSks6uDfoaSrZ2ZpaS4xKSUfGN7j3t3fIScqLCVgYFuXlZbY3SEbYGNXjpDf4yUmFVdbmKGj49oXGR1jYpydmt7c3hkcIh9eXGBkZmGmoJybnZ2cn56bn6KjpqWlp6ShoqWcmpvZ2dnW2eDc2NcRIB0ZGVZXWFOQmJyd19jV0hUVDk1VWlGMi4yPkI3Jw8DFxcWGhICJkZVVVlVXFhocHxjb3tve4J6en6OorratamJdYWNeWpmU2N+kcbSu5CNkoZ1bX+BeZGJcHhvlZyJaF1xdYKdkqavm3KDfnGCkpGCgoKBeH2Ji5agp5WahIetrKu8opqTkJOrnIV/kouQlJaokYNweXSKrJpdfpifn5SjoIuPf4WOhIypmqO2z+TD2Of02HebmZCn0Zt3obCxhJeVzntXX3R5cnZvfHSVkY6Dk3BYVVpab0tbXFRpZWFOUkZDO0tQZGBxgXF+jo+Tj4iMlZWSbmtraHRtko5zgGlpeoN8gHVqd2h9jpq35MGGi3xlUmpbXG1+o4hxcXZ/bHVpfn9fZHGBenNfcISBlYp+ZmtfZGhgYWlmanZ3i6TEwMm1gnZyc2d4iIVtXUpKV2NsRSlKfpecaFlaZmN4cXmWh4SYkYaPi7zNlaJPe7jEzamCmm+LkHBEQFFlhcHJxZVxaVlcUGB0l7/Pzsq2jXl4bHiPj5eamq6ukZWxxbTImIR4aIyIgHyUiJV9fYF+bm57a2RoZGVhWlJTQ1+QeF1FRVZye4NvdHRpWXGGfnJ3g4CMfIR9cX2NZW6SknqWkoJ6f4OHg2trg5+Xm4tnc4ODh5Nzb2NfY1tbU3BwVGRkaFlpcWVVYmZeaouTe49wUFxtZU1NYlpKPl9nZ2dbV0tre19HPyo2WkpOcXFxdWSIgHhrd5enq8OWkqrO3taqrpKFeXl6WlpeX2+Gt+Tcro2DfFxfd3SBcnd1fpCRiIFjb2WMqYyIqMKahot9cHmvtqKUh4uGi52Oja+8paeBh52UkpmYmKatiop/iIGNn5CSioaKiHZ4hpOYg4OLg4ekn5eOk4iFfoV8fo+ysdfx//+72//jvMyJj9ntwHN4homaqcX//+NHWFlhYnd7hHl9irvblFRRVUZSS0tYVGFlYUo+NjsnO0BogG2FmcLCc397bGiFmZZ6k5uciGl2ZmOEiH12f3CAWV5zXIV+hn+YrW5zgIlWZltcZW5/pIGBfnOEnXWCY1hcbXFyb3uEjJ2hcn5/d1tkXGx1XV52amt7gIjg7c2Cbk5HU1x8WU1ZSkJbV0w8TWKOl5eMWVFeY3SIgYqfr8Stnpqj4Pj//0Jrd3ydwXVacpd3U1RIVGCMudG5oXh8ZHRwgHebv+be5vXFmXRwbId/i4uStqaKiZWpqamJeYWEkIF9fYGdmYF6cnZzb3twbGlNWlZKPztITF1pRU5ecn+LgHyAjYlqeoqHj4+IjJiNjYV1dnp6fop+h3Nnb3t7h397g1t7e4ejj2d/f4t/h3tza2NUZGBcSExQXGlleYGJmpZ6cnuTy9PEqHR4dW2FnnqCmo93h3uPn3NXg5+LY1tbV1ZaWnJyXXVtkZSQoIyIn5+z7/ejts62opaOjnJucm5man6Cg5240r6qjGNrZXV9gZhwYHaVrZR0fHqBaXJxco+OjIaTip6aj7uekKKmjIiguMSxnZOJfYGJjIyPioiOr7mpipGLfYGPmpKUhJebl5KJgoWYkn2Dk6WZnZmLhI6gkJSksNi1usnv0v/B////+Mm82O7bnpaJf3R6geD/u2twZVlmd4eEYWWCrtOAXF1RQkZDQ0RIRFE1MkYuP0dPaHigcaXhnoZaZ19gdJ2dno6fp7CMWV5iX2hwcWJzaFxZWm9wdXVyb2RRWoeEdW56e3Rhcm+EhYGCg4yxhW5XYGBtVl5rd4yUnY1ijndjZ2BkbGVZXnZqb398jJSVeWpeWks/RFBgQUFCRkNHaGxxal5bU1hRXW57g5iVmp678O3dvtv3/+mdZlJHcJSNZXWWhnNvb1twgJCQqIiAeHxobHx7e5+7tp6uydn12LSIe4N/e5qumnqKsZF5hYV9dYmBfXl5cYKWinJnb4d8cG1lZWpeU09TUGRpaWJecoePg7DEsZmZjpqSl5OgpKStqZ2VknZ6do6nm5N7b29bb5OTfHh0bH97h497eHyImIR4cHhwaFxgbGBgYWVthaWpsqqOrrqnm9fv9P/cjH19kZqqupafm2Nzg3tPKFiMfGxfU3d/f3t+fnJykYmVrbGQhJCcnKO736OXi4Z+fmZugnKCopJ+iZG4tJWHkIV7Xm12dXBjTm5rjbDCg3yAhIR1ZXZ5jaCQj6SPi6Wtj4KFk5mko73D3ty4joVxfY2DkY6YiKKlk4mTloOCiYeMgn+MlYe4zqmWkIeZh4qNnqGYon6CgZGlm7TS4ayHk62tks3//86hncnhyLvHssGuiaSlscnjs4x5WV5zX2RtbXqOc2R8SUVCPkNPSzQ8QSk5WjpCS19boOjAjaWCYkpLX3h8nY2Beo+PmIRdZmZbYGhlWnNnWG1ye3B5eWZjbGlyd2hpcoqTdHlqa2xlYXqDkIFOYmtwaGlecnN3fHSNgXaCd397aGRxaXV+dmp3c2BcWFlFQkpSQzM8QFRJKR4aP3eAfGVpamtniGRZcoKbpKmxsqv7//3iwp+YdFltgn+LkHSFiX2GfmJnd5Ofi3hwZGh0XGdrf4N7d56iop2xwb3I5NSrm4+Pn6aehpqKgo6JgYVtfXlybmp2dnZjb4t0dHR9bXpmaltreHBxiWlabnuXs6CYyPn/ysK2q7PDmJS0oZ2JjoaCUneXp6uzz5tkdGR0dHBodGRweIB8dHyIlJh4fGB4bGRseGxxdYGNobGt0eLe1qqju9Ozp8Dg/8yNgX2evt7Of3uPf3OEiDw0YGBgXFBIZ3uDi5+umn5+jpWZoYmEqJCQhJCbj3tfa4NuZm5uiqq6zcS0qL+SlXt+fnNkfmtvd1Jae4CEqNKZbX6BhXNVdo2FnY+Um5B0i5BzfoyNnr3K4trAsrWrm6GLcoqfn7Gglp2JipN1lZ57b350d4J7kKejq7Sli5SMiIqUoaKaiI2Onaudnr/W052hjnWa//+/P26kvMLXzcSlx7GC08DF0f/rzMFlWmNPgHxtamJbZ1xAQTI6SlNPUFhVVWFyVlJnf3OkzJB5WUlybmNvcHyQlWlufodwaGl5ZmNzaGVeZ2NsaXJveIV1Xm98eXpnXH1+iqt8eV5ncHFxcnuImYJ6Z4CYeYqOd4N8dHV1cm53c3tofIGJhYZ+intnWFhUUUVOUjpDJztILCEhNkZre3h0eXmKnsPYhH2JkrO4xLneyp+UrbmWg2OEiIWaqqeXjJx8hZV2dm56o7+zi2tja3dzd2+Hf3Z2dmaCnaGNmJCw4PzHi4+bl5aSnpaOko5ucmZWXlpibmZzc3d8cHyFcX2ClotzV3SAfY2qinKPj6vUvL3BvcKyp6/PvNSwhXl1koqOdmNrf5erwLyYcFRohHhsdHxkXGCAfHBwgIiMfHCEYGVtdYGJkZGRrdHx/9Lm///2p4uHj5zApKSllX11grb//9OHZ2+IiHhcNFhkdIBocHx0jJuvx8ujipKKenVhaXmZoKxwiKCjk4drb3NzjoqGkqLB/6l3fm+CjouBZGNqdoR/e3l7foyMlIGEi4F8d22EhoSbj4aKh356hI6RopedqbPG1My2t7izsK17goWEu8CQooqei4KAhHh6goGEkpePlZWnr5WPoZV+foOLmqqfo5Wiqqi2qMK3nISQn7utYHuQi7ivqdu1rrqCc5WUhJ2u//f0rWlSa1tYZG1qXmdjVFQ5PTY+S0tEYFhRbZGCSmqfd2NsVGRpZX52e29rYHh5aXp6h3dscXl2a2dkWWpWX1xlYn+IcE1Oa4B9bntkaW2Kq5hxYmtsfYWCb3B5dn53eJCdzq6Le3R8jYF2Ym9ba2B4iamtro6Cc1tUTEg5QT02KhsnMxgUOUlZVmJnf4CMrdLW0+vgzbGin7u8naG+o3+AjZGal5OwoK2apsfToJCgjXV5doq6vq6fi1tfZ3tzf5Z+dnpyamV1hYmEbIys2P+/q6ODh4qCkpqiinJmbmpiYmtvd3d3hISIkX1udpKvn4BobIWZlr7Hq5d0dKy9raaGem93l+DUxLWRepamko+He3uUnJSEgGRkaXWBgX1xbWl1XXGJeW11dWVtfXl5oYmFnaW1ubW24v/////W79Nzg4OcvLyIeW2JnXKayv//74NgZGR8eFRYWGx9dHSQoLC84P//45eLmqqmimlhfam9uXCAkKSke3Nnb3uXu7KenoKGeoZrcoKbiH52bmdeZHaJjX6Dgop7eI+alJmDhJF0eIOJhIB+aXZumIB+mJCaur/T1bypopK+yJJvg5anhHyWpJZwjHh+k4yHh4iejHVzlZB4iI6YmIl+foiNnKaqrZamrqucwJidkZaUjneFr6SYpZahxqu2uqK4q4B5kZ7zw8RVhWJ2d1BoZW1SR0tQVDlFRjo7MzdMUF1trcZ6fn9bT1RokIl9goZ+d3NciH19dnpvb3BxaXZ/f3BhYlJvdGVmZ1tQNV5jbHlyd3x1cYJzgJFyc2RdgYp3cGFebm94eJmqlq9/XGRpdW5iY2tzaHh5naGmfmpnV0xMRDU5KTY2HyM7RGRwcW1eamt7mLCl1fb//9DExa52c3x8lYZ+a3yIkaKOn7Oova2Sps+nt6CYdX15hbKuloZ+dmpSZn6GmoZ+jnaFiZl9gHB0fJSkt8Orl3+Ti4eToqaWcnNrc3eDj5OXlKCgkZGRfnJ/n6uYlH11cnKGl4uUrIhdYYGajouXg4iQgI2NjY6aqpt7f4RobKCkhImRcXltbWlxcXFZZWVtdX2JfYmVhY2dkZXFwaWiwuLGxtry7v/m/59bX2t4eJSssZmJjZF6kr77+9/jmISIeGhpbX19cXV5qc21wMz4///fj4uX09aehnp5lYV5jYyElJSEfHNne4ufx6OjknadpJmKmpGBhHZ/dF5ddGJ1hod0fo2PlJGbm4eTjomQhYFzc35ugoude359fKC628asxqydqr+Tk4aFhnlxiIiIdnehqJSJkouBgZCSkYqIkXGBjYR8eYCHiYyUo663qK2mmb7NuJyPkn2IjZCbnqOYqZ6fo7C2zsqYn6CVjqeTcGWZbp6zbGBhXU5GV1BQRUlGQkJHQ1BMUHHVzXJmcleDf4SUnZWVroJ3W3iYdHV9ZndzfGhxepKfhFllZldYZXJmY1BFYldkbWJvXGh5amucsXpvdG1hbndcWWpqa4CIiZKWk39sbFVhUmpvc394dH2VlXp2cmtXUEgsLTk1VlJKV3eQkIRteV5ul598eKnh///Xs8S1lW5ng5CJbWqLj4yllZqup7SssY2qlpenm3xsiJWJlZGJen6CenJugpKWioJ9cZWVlYyQgHx4mJCPn5+Pf4ePi4eXk3uLe3eHl5ukmLzAsa2ljpaSb3+IjICJeXZmX19rlMCdkYVWWm5zj5x8oJ2RoZKChqevn3h0ZHSZkZWFgYF5cmZ6bm52gn5yanJ+lp6qrqauprKuztK6rq7O1rKy4v/Hp6OXf3NwbGiEiJW5zaWCbpK+4//TmJCIgJyFcX2NlZGFhZ21//+1wbjEwLCQc3ufz8qahoaGfX2FmYWIhIiAiHd/m6+fj49/bqGcjYWBgJCJjHdwcG2FdnuCjXBfcImmn5eXlJCKjYuPioJxe4mdjXiSlIeNnJ62jX6zx4+fn5qwk4yDe4yMamRyfJGgi3eBjIJ8hZCQk46QgI6reXeDiIiXmYaVqJOZt6O10KWcrracf32Lko6Wl6qemJuNo9O/yKaqpYaOe3eIoa2WmrOsfGllVk5zc3xoTVlKUmNXY1x4ZIFxdYqGe4uDeHyMiaGWbl5nj5yIbXlubnN0cHGGlot8aVVaP1xhfXJnWFFaT2xZTl5PVFVyg6zFjn94YX16Z1xZal5rZHCFqp5zZ3RwXVVSZnN7h3SUgYF5dmpuV09LQDhFTUlmdoaTq5N4jIWJiWpiZ3Os1LW5im+jwJyBem53jJyRfpaTnKSlnZ6jr7Ccham6jo+Tc5iosKiFgYF5gXlpcXGNnY2FfXVxlY2loJSEeHiIbGt/h3uHd3+Pm6+ji49/e6O0uMCgxN29tY5yZmNLUFxldZF2ZnNnZICklXFuYmpzd2eEqK2tpaqqknuPo5CggJWZiYGNcXZ2am5ybnJ2cnZ2gn6GhqrO1sra3tLS0tbOtpaeqqKTk7PD96d7c3t8iIiAgH2htbWurpp6o9P//+ygfIBxeXmVrZWtvraWosXRqZW1ra2olISIeIufu7PCvq6afo15fYGBgJCQgIyjk3t/e3N7ko6Cent5ioh5enNkd4F2jHWCZX1vkYyCk5WbnaSVeHtzbGl7eIp9d4KDgX+ixaqbjpiMfZioxKimj3qClIh8dH6AhoNpcIeCknuFiXyHlaKWpr6Ngo2GhqCmj4mLfoyuvs3CoJPLzeKzbIuNmI+XmZifnqGyrK2+m5udhoJ7kJB9iZqGm6B4dXFedoeDhJB1ZW6GfmtncGRcgXVlcoKCd4eDhHyZlYFuXnNzdICFeWpeZ1dsbYGik2hUWVJPSEhZZkNAVVZfWFVxaltQQVpzkLGik2hkgXJfYFVaWltkWH16bmNjXGRhXWJOR2NveIBlcXVucmpjW1NITExlhaaikqvXx5x8gGVNSnaro7isjXlqbn+gjHl5dnd7eHmFjpuvuK21npKXe3CIjYVudoKDi4+YmJiMeXV1fWlpeYGFeXVxdW1tbYh0fGhsYHB0a29nY297g4+To+Pjt3CErLDw2LGl3cKqXlNbX1xERWluak5fa2RgdWlVWnZvd5eouKyZkZKmqrebf4SMgJmRlaV2WoJ2cm5ib3Nzg29zi4Onn6ebi8P7//PPw9vv87ene3+nl5N7i5OXm5CAiJCcjIWdkZW2up6GqqvD4//8lISJeXFtjdrusrK6sp6qvoqavunFlZ2RfIhomIunm6/fyq56lpFxcX1tkISAhJCff3tvg2+OlpqNeXJsbmhvSlV/hZ+llX+Ah3mXfpOfk4iBfIV/lGxoeH18d3mDfG17goqfmKGHfYGBp7OpmMGUbn1zfXB5iYl/f32Ad36Lfo6Nn5qdqsfIzsyPlIuhm5+LjoaHiKGrlpybnqrGrnZvd4uQlZm4o52hpKKgvLaYnJmGjoOghJF5dn6DhHy1wZqaq5+AhIGBdW62o5fDqIB0ZX1ddnZ3c3eMjIB5eW5yV2dbZGhdampva3hdgaKXY1RdUk8/SC0+N0RdQldPZHlqW1xZZl9sfZ6yc2xVRldkRU1qY2BwdW5Wa1tQSGFhXlpLU3N0aHB5ZW2KZoeTV1BgbMXF6caCkpOLdFhgYWV6pqN3aGx5ZXJ6b4t8kYl+hntoeH2KpsO8qJF9ZlZbV3x4YVlyenaTl5uAgHR0dGxhYXmBcXV5cWVxgXyEVGBgbHx4hIR0Z3Nvb5eHi5+UnP//kGyIoKmViYGWhm5LO0RURE1dZlpDS2hsaGFNMlpmd4+QrKi5oY1miqOjr5CQlImBhYFyZmpqcnt/f3t7e4eXi6CogJzA17ubo/v/85eXk5uzu6+Tf4uLj5y0eHCMoJyYhY2RkbW+zrqakqefr+/s5KyIkYWBfm6i1s6ypq6WosKqkrrK2raZpYV1gYicmKCvp9P/z35yenptaWVpgYSIjIhgf4OPh4d7jpaMeXNhZ2VXd3aBg2l+cnR8jZyUq51/doZ6fYyNf4R1cYN1aXR+dXdxZ26Ml3uEgJKUhp/AoIqHkZOXeXN2cG5zcW51c3SGjJSonKy92sTDqpCJiKCksKKOhnmMkJ6hlJeFip9nbn1zbYeWoraMl6eqp6yx0KaQnZ6in5R8lZF6gqegnIm90s7f69yQlLnlvuLT09vMoICZfVF+dnqDj3uUkHVxbl4+X2dsXGlpYmJzdHh9ioJrYFFKSjc4PTozQDw1Vl9gYWZvbFlmX3B0ia5vZFFWO0xIUU5PSFBhWk5jR0BIYWVeXlJrb2BsbIWRjY5yeoeXlJigwcXxtnpiSz8nSHCZlYl2Uk9LTFhxfWpaa5ywhYWOe2+EcZGqu49gdGldVm9/iGRcaYWKgpKbp4t3aFxscGx8iHSEgHl1dIR8hIBwcISImJSIkJSkoIygsMS4nJycpIhsUFlVSUleYl5na1NIRFFFUUpCQ1dUkH1ZRU46Y297nJSpramulnJ7h5CgqJmVjY6Cfl5jd4eHm6eviISUkLC0vKyAlMzw2Ly0sKSclIx8nJSYkJCAfHyElJiIbHyVjZGFhZWiurq+loOfv7/c/9zgwZmdmpKSirbGu6efp7PDz6OTn6K+wsKahoF9eZGcnKy47/+/f5aWmoqKjZWRhYCAgGyMiHeHk6ahkY59Yllob4aJY1dPVlpcY2l+hn16lICFhJN6ZIN/dXR6hYVseXVufG5ld4GSj4OSlpmTlKeag4mruYdnZ2dubWN+eHV+f4eAjJeYps3TwpaHmpOdmqyho5+TgJGisZZ/f4eBjZV8d4KGmZqhh4SSlquoprW/no2FlqePhIyJnpKjs8jk3dmyysuvlIygse2i/9Jz+///3MzRhZKOhpOPi6SQkYWNclZfW3BsWV1ybnd7dF1pinNgXVlaV1BVSj5HQFFaS1hlam9YWWFqc3B1bmdYSUpHLzRROjc3MDE5Pj9PWERRWWpWWndzl6RcvcGJusLCy8ujiKionaGpgk46Pz9YdJB1YXZmc19YZGFlamZ7k5SNkYp+b3xwkYp2g2twYU1Wbnd7aGRsiaGFgoaSh2tnZ2dweIyUmLiUhHyAeICUmJyYqKywwLTMxPDcpLzEzJyIbJh0NEFNLUE9OjpeU1tXVFRJUUYuMjdHaGSddV5OUlNbTICwqZ2prqKDe3uEkJWlmZKOfn6Dg4+LlKi42OTEsKS1ta3NpW19sb2hhYVsZGx8lLywfHhwbHR4cIyNbXWJYWmFgaKOnqaym6ebi6Os2PD/1c2hlYqKjpLDu7url6enw8vDk4ufs6+nvpKSen6FlaWxjIScgHODi5OWipKKiZWBgYSAgIiEcGijxbialYpXSl1jjq5xV1BYTmdsZ4KXgXePiZJxjIJlfYB5c3R9dHF8cnuYgm5yZmt8hZqVk4p9ip2bhpaYh5R5YWJsbIaDh4SCgHmJjpOWp6m6tZSXlIacq6iahJiBgZarm46OgmJngnJ+gYSajJiSe32RoaCTqqqglZGSk4icoaGivp+3zOjl4bqqh2tkmKTZ8cLqrrfni9j//+WpmZqem5erqLCwjbWOYnNzf4B0bYFqj5OMaXGWY2twYWp7cGhpbk84aXJrYGlhXk9cYWJnZHFqZ1xNNS43MDkqKicsLTEmLkdHQFhZYWpqZ5vH/7CcpWnV/+aif2t8kJiNXVlqcoaHb2tsUE1BYXZ6d3dwaHV1anaPtKiFiXZzW4CFiYaOf2hgZUlWWmNPbGxkaW11en56fouDh5efl6SoyNionJBscKjIwMDM9PDk0Nzo////4OiwhJiMsJVtQUlZTko+SlNbW1Q8RU1CNjI/T2hcWX1mVkc7N1hshXlpgpJ+f39weICNjY6iqqubl4uQnIygyNz///HFpaGFfWl9dX11fXVdcXFlXWmVxcGFjYVhVWV1fY2hdXl1aoJ+ko6iw8ubh5uQnLzk+f/5vY5+cnefq7ufvLCImLjQzKB8gKSvo4d3i4uCjpq2tbWlhZCIjISHe4OfloqChnmJlY2UjHx4c3OZmZmlnH9kV15df1ZKV0E+XGZ6bX+WjH2JeXKEj2Nze25oYl5uhoBtZ3R0ZG5neoiJi5CKgoGDgXhzdXJ2nHFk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gISAhHBwfXWNiXGdmYpqeo5+e4+7v5B0lJ2hgm5jb2dgYG2VkoqDb1g4OUlaRlpTa5OksKnByrKXj5+42OTlraWOjo6Lm7fHx4NzfIyIbFRAVGxseIRYVHiQfHSElHuff4d3c4ODe2t7h4+MjLScdFhUeHWBiYmKipp6orfDp5tsVHCZfX2Zko6OjoZ6aop6jnKGkoZueYmFeXF8fIh8q3+HhpaOgXWNkXCAdHNvZ3aCenGFgXWFbXtza2drZ0tPRE5VamR2eXR1eHt0bImIi4iNenVaY2FpY2VydnybgoGSg355n7fAnIugl7HBr4+UmY6efXNhd29ka312fol2in5/gYp0g4aBfoCLip2ZqqOThXeIlKaJgIKGi4+LmJOWhniVe2tpZ2tqgoiBiXGBcnKHhoWGjoePfIyckXmGlpujuLCQpYGOenaLe3uYkGRtjZWShoaWh3uXqIiInb21qrqPd2NQYHGRnqanl4yRhaa7v7jF4rqX2OW6i1tYaW6XxOH26+uE0bK3lG1CIwwJAQADDA0pJjdbTDFFOlZ/f2RQTWFRXkpOTzM7MCAZLU1eXmp3b4d8hHhpcXJmUldTVFBYTVVmhp+HfISJiZaWn7CkkXV6Z29gfHlhepKXk2xgcWV+hpKDe4CAfHhdcX2RgpKOgnt3b39/c2+AxNC4eGx4eHBsbGltfY2FjYKGdm6Kg3eLf4yYhHGRmZ6GcmtrcHBxeb7C0+eYVHFlTkpyZ1tUcKjp/fL/45uImJidrZ2ChoKnn4+XuMy8rKCQfGxpcVVZWVVlXVFpdGx0jIiMkJR8fHBsdHx8dISElJykpIh9dXmFgYWKjoail4d3c3ygkFiBnYlpbn6CZnaDi4N/g3uTa4d2eoKGdmpxbW2NnHx0e2d7mpqKjn2ZlWRsa2tvbnKSjY2xmY2DipWee3lzUmFhbHaSmqKfhIeKmZCKjp6bmJOPh359dnqAfZCTgZ2Bg5CQjGVwhZKCfomLraKfj3x+jZOJg3dtY2JtdnuNr5mWcYCLkZCeinx6g4eKsYqKfYR1eICIiIiQjYSHh4COl4h/hHl1gGhdbnFuZ3mBZ3Zrb3h/gpaLf4iQlIl9gpJ7i5ewsJmNjnpyh4dvbIiUgXmJbm56hoePi5iskI2lrbKy2suTf1xYfX2ikp+bkKB9orqfnMHVwresoZFqa2xxepuUpMXWv4B5dmtgVTEmCxwlDgMbGBkeNld0SEU5NjpPNzxcYGFpWlpmU0dTQDxUZWlmWm53g5eslHhdUVVaVltfYGBgfY16gmeLiICRiY6Dd6CsiXp2e4uQjHFpkrrbh1xobX2CYmJ3Z1t0bGRhhamNen6GgoN/n6ejk5i0nKR8cHRsZFhxcXV9jYp6dnZyjpN3c2t0aHCBhYWCinpza2BwdXV+kq/j7PStXVpWY6OXcGhlgdH//9+vdGB9ibm+koePh6+oqKywtamlhX1tWWFxZV1VUVlZUWVpZW2FeYF5bXFtaW1pgISInZmRhYl1gY2NkZqilpqXl5efk2hwbHRhcYF9hoKKgm9bd5Nvc3t/e29re2dfa25uam5qcXFtdGB0cGd/d46amp2lnHx8e3+TipqRpam1lJygpbSun5aEcHGLsL28zc7ApKCpnKm0rbSrmbCDgpV9hYaGp5ePiHiQiopxW2Vuh4R9iIiSk46bgG9+amSAdGVubWRud3uHgZWHi5murJl9fniBi6OkiW9wgnR7d36DgHt9eW2Eg4CMi4d4eoB1Xmlme2xuZ2VsZFxfaoKDk7OghJR9aXp+d3eboJR5nY6Oio+Dc3xwiI2JYXJuaoqTl5uMhKCRmZm1noqj27eQcFh9gYJua3u85NWWenucnZmSg3yEjXJ3aIGZnouMgWJjZGBhZldQYVI7UGBVJhMAGCU+ZlM8JCExMkY7Q1tEYHVtcXqKmrtrbGB8gWFhanJ6i3t0YGBhUXVqWmdfYGyJgWFiVntzcHB9hn6Pm4yYjYaSq7eocGV1ptrbd2hodYF2gnJrX3t4dHCNnZV9gpaOkqenl5OPjIyYnJCQfHBhZWVxdXF+dmaShn+Pi29baFhUZWF1gnZ6e3tsVFlhdp7bt6TI1YVaTleLw7iEcXF6bmZrZ1x4fYGSnrefn5CEdIFpgZmxiXp2eop2bl5WXlpmXk5KXn5aZnZuZlJlbXFxiY19iY2RqY2FeX6CkoqCmrKnm5efmLSUYHBVWYGFgpKOg49/Z3eHeHCAgHh8ZGB0X1dXb29uZlZ2aVVlYXR4dH+Tj6a2qbXVuKB8k8vOqp6dfZV4j6GNs8XToYCXjXukraG8yrmsvpyZq5efnKmto2Z9kHqKpK2upq+Kc357a2JgZXhvc3uEg3+FhHNobnJodnR2bXdubmRvcHuBj5yFirC6gGVudXuKlHh+foOAgoN/b3RsdGZkb32BfYiJgHtzf3d1b3SEd3Z3bWxgXGdnbHCLnHB9fYV6ent/d5R8aYGKopafp3OEcHSNfXFydmpvl6uXiJSAiImdmYp2mqeXo7CAYWmFamZzg9TYvYJ2j5SQqaZ7d4iZhntjiKGOg3h9hYJ3cG12d3RsYWqHnJmNgnckJE0+Ji8jODw5QS5KT1MwPFCBpdK+3puTb6CEdXlpXnpuY1tLYHR1cXGKeltfaFRReWVebmtwfIGFfoqTi5SVnZKa6+NccXGCin9zb2iEoZmCcmZvZ2tofICFlYWSrrq6w597e3eQjJCwpJCEaWVpYWlicnp+fpd/h4+HbFBIWG11YWJqd2tzeGhdZYKOl7vDsJCZcmZ7d5SkrKWBTj5Le4SEYWVydpqLj5iMkIFhbXKWppKSgo5ze3dfV2dnZ3djV0tfb2d2km5WYmpufnqGhpqmpqauko5eZmaKh4OXp5ufqJiIgH1xXVmJjo5+e3eHj4RgaIB0cHxsbGhwaHBsZISHY19bXm5mVl1xhZSgqLuzusbS0cXtzJCTi8qeen1pgHCHh1+Jo6KDeIp3l4NoYZmagYOBgI2PfYiHjaGDaX6Nl5LE07GYkXmBfXN5YFxfbXR0dl9qanV4aGVjb2VXa4aIfmlnb2h8k4CIn256gIN7h4J1f4iQboZ9gX6MhYhxd3x9ZGx4eXp5g3+KenuLg4J5mp2uiHp3folza2hwdJCAaXlhbn5va5CEhIF9ho6Sk5N0dIRpZW1xcnJub3+fm6CQhICdlYl+dpqbe3+kuIhtaXWGfpejqIyBinJvgKDBoo6HhIGCjoOUmYafn1xpdnOAcIWKh3x9gr7n3MGmzstkOD06PisvRFRROUY6M0NTdJSUnbXmeoKf/9ygfGlxcWJeV09PXHSFhYl+WlNTWFxZZYKGj4N0hJF5eoaPmLTFjXqOb2R0YVlyYl97eKSYfXlycnpvb2x4jKiZoa3Kvr6ni3tjg4iIiJichIWNgWlhclpqfoaLl3NXg4RYUElpcXFuamtrc3SEfX2eqpKbk5SUjbWuk4NkeJmRfWZmT0NccG1lamJXZ3RweFlpeWpygouHg39ze393gFxcUFRkcHBUVG9fc3ebf39/f3t7i4uvtqKqyqKGf19ba3uHj6OklKSgjG15bU1idnZ6i3t/c4RoXGBocGGFeWVpbXFlaHRcfIBMX2dvV1ZehomlubC4x+/X4ubWvbmMcINvi352jXWBnJNnZ2uFb2JfboakhIpvjJ5jYmN/kp6/q5uHfGqBm5m1r7LGxIh5jZSRiG9jYV50gHNsZHFgfHdnc2peYGFhbmZUYG9obKOObn16dIZ3eHqKhXZwkrJ7f3psg4uCfYZ8cHhwbnKMaX2Xn41phZGTiYmHk5p2dYCCjn+HbHB1iHmBbm56b3NwfHCBdXZ2lp+PfIBscWVhVmJydm93i5OIjJiBhZWFgoKCj39ze5CstIWJho6am5+MiXVihoOosI2OjpeIhYV+h5ixqY6HdIVteneIiY6Tl5Sl+u/DuHmayteojI1OKhczWExFOTVaepejk5ScrWVdcpa7v5uIbHB5gYJuZldTXGxkUUVCUlNLWFhljbq6k2+EhH15fouTjKjBjV5PY3RodZV+XnN7fISchXFuYmNzg3iQrLG1xcKmkoJ/g2t3eJSMmJCViZmBcWZebmpzc4N/c2B4VFA5WYGFbnZ3e3uIjI2dobqWm5v4/8mttqqLaEhtjZl6cndrUEhJVV5Wb29gaHFlblZOX3Nnb3hsWGRwkIx0hIRZZWloZGhYYFRohJiUoIyAjJeHm6uny8/Dr5N/Y1dbYGx0vMSgpYWBcWl2boaCg3uLb3CIfFREXWlxbZV1dWlZZWFlYXFcVFxYb4t/b36Oqt3h7cDA//vTsraxoWlwiINjVlJthZSrk2d7XGtnYldifaKWq5BrYmx6hXqKs7mMe3yEiKDCz7eQnJufr5uZiaWdjm1oeG9lWFuCZmZybWFrbW9mZmtxZ09fe3J2fl5xhWqAmpB4gIx8e2iOnXxraXaAhHyMjId+f3lraHxsiY2VfXZ5lJ2PdnRwa3Fib297eH2MkZW5tbJ6c3tzhICMgYl2fn6Lk3CIlIVxdXZeYmZra398dIR8nZ2ZiXaGhoaLg2uAkIBthZ3K6qNjeHyBeXJ2h4B8eZKWk4BwiW6Dg4h1douDdHF6g6CgrbbPsOj//ruIeJF+eq/U2K2FakpHR0hQdX2GiqK/r5SEZIl1cm56h3dgeICFhZGSood3V1hUUU1KRlNvdGSBobaSg394dIVxdm9/kKSJamJnU1BciZV6altrjJhxbWlyjpeTd4ioqK21rZ6Kbmtvd2R0dJCUlJ2VmYmCYlJee39fW2xwaEwwNU1tjopue4eXkKS1raGmmoOPpP///5aWf08wNWl9coKTo6CIYUlGUltweG1lbWpyb1dTXFhkdHBhWXl9fXF1gW11cWVhYWFlaYGFiamtjJCEeJSouLS8sKiskISIbGh0eISlqaGRcYqKfn6an3d/d4BwVEhBUVVRYX2RkX1qeWVpZVVpaWV8cHyUn4+Tk5KWyv///8TUu5OKhoqRdYyYi3teaoF5fYhod3dgb19lXlV8pbSifWV1dm2Tn5WfhoCFd4yswLCWkX2XuK/Gw6WPjIGXjHx7XmliapKCcG1zYV5ha2JwcGNzcnF0cmBhdYZ8eYeIgICChoqSmoOAfnJwcXKAeY2MjJiSgHZ9enCIenxwdYCOnHdzbGFVUlpZa1laanlqYnKunpuPf4SMeZW1koabg4N4fIShlX16bmJPa3d/gIB4hG2FcZmeenaGh4OHeIB4aGV9pr7Gs3t4dH15foJ7bGh1hY6HfHSJdoKDiHFqend8hZ2iq7jB1tLf/P//qoN4oLmymrvgvH2Fin6Ti3h4fImJlp6ai5OQlIBtaWZmX2eDhHyEnbXKto93h4iEdWVWZodrhIhxbXJ+h39YhHFubn+PdGVhZmZfW1xghYFeUm93dFxpZXaapru3nHR0kZmVmop2b3N3bGx0iJidmYmRkop6amdfd3eMbGBkaU1VdYqWfoOTn7CQnLGhmsK/u7DI0aGSdn9fRCwxQVp6i6O8yK11QktbTHB5fYZ2V2t7aFxUbWFxcXFufn6Chn6KampqXm5uaoaappWVlZ2ZlX15gZnFqKC0vKSAiJl9eW1xcYWZkn56hoafn6OPf3h0XFBJRUlJZWVmdpqynnJugnp+Zl1lfZmEkKCYh4t/ko6KnaGhtHxbc3t+cm19lJCLl456gmlhbGRvcm5udGdUSm10bX6DjJqUi3KRe2lng4+Em8Sog3J1iKmThZWaooJjhZigj4FwZXBlcHtyYWBRUk1OZ3BoZnB4fZ6WfXKBfXWHb2Zob3NwaIuNcoF7c3B1dHd6iYODipB8fHlzb3BzfXp4iYxzcXV4YV5VT1dWUWJub15ealpfg3SglHl9pbJ2e3djdGBogYl1empiY1dTY2xsfKh1ZXFhio5ufnt/l4iAeGx9fYmGioqXe2h0aWmChod8dHF9jn9zdIF6XoeAcGVue5SMqcbb5/TVsqP///1yeneAlJmOzpdrgIzh6erSt5uIiJWFiYaGe4t/hGxhXVFucnuTi5Sgva2ahpavw8ismY2ClnNzUEhNWW56Z1toeWlmcmtsZHVhYmJjh3R1ZVpec290dGRlkY66x8OrfHR9gYV2cm5rc2d0cHh0gZmZiX5ucnZ3b29odIB8YF1paXWOnpqXq6OgoJSJhZLe9//YuJl5XkpTV0w0LSEiRl97oMzdrYpuX1RghZF+YldTbHBwcV1lbmZycnqOkn+Lk6t3a2tjd3+PjqKyqoZyfpqWnpZ9cYGJlaGhmYF5iYGFgXFydl5mZlp/n6uri3hwbGxVRUFFRT5aXmqGoqKqhnaKbnZmVll1hYmRqJCIe3ODgn52bYlsbGhzg5ZmfYF4eIyLi3p+iXRgXGN6fYCVj2ZtYVZyjJKnqMC0Z01meoeZmZSNhH2KfYmWfnh4kpSYkImWiY99hX9ldnBnVVpbUkpUWkdTY21wZGpyho+fZWhseXFseHZ4eG17gmpsf396f2lwjZSGkJWJhn1+c3Z9cXN+fIJ7anWCa3ddVEhUZl5PXl9MSz9LQ0NgcIRxfY6ael97Z1h4iYltamZqbmNba2xcbHB9iXlxdmJmZmJ3e3t8eHCIiZWFjoKis3NjeIBxaXKCj4SMfX2Gf2dsbXFik2xobW6Ol6S54er3zJmVsv//mHl+c3doWF1GLken8PzR4ebSz7+jjHyBkYZ+fndnaFBweYFqdoZ/d4yQkbW91r7P5/Tg1cG+qo+DeGRZYV5KU1NgXWVyamtYbGlpWldfgJh9VWJuX19kaHWVjpKCl8ekfG15dYZ2Ym97cHBseG11fX2GipaOZ2tbZGhUWG1xdYmdipKSq6u7tIB0bWmOyurT66yYmY1WRj9USDEhGjJTa3iU4fXOroNgWFVhZm5rV0xkbX19Ykpeb29/g4ePd4uYqGBkdHB/g4eft6t7W2t7m6OutoZaeoqGno52goqKkn6GeoqOcltDY5evnIx0dHxtdWVVSUZOWmJSVoaSipKennZiYmZmUmV5pYF0dHRwV0tndo5taV1saHdzZ152fYGEhHt7gn6RgIBXY259h6exiHN8g5XEx8TGw5hzdXuGiIqnl4BrcYOKqpqWp5WUjYyNjYFwfXlzbXaJdG9hXmJiT11fVlFXXWdgV2V1aW9QYmRnanJ0cGxpYmV0aWpyfIR/foKEl5Oem5KDenR7fndveXV/fXtxfWtjZVVEP1lmTFxPUVFLT1NUSEhhTW2Cam5XZ29gWGV1aVp2fnJzX2t0gGx0iXVpeX5+ZlpjY29/e3h0gKGVhbWyqsrfh3+YmH19ioKXiIB9iZqvf2x5cXp7e4CFeYqbsNDRto97fJW66q+QbWlue1c4REFmore3oKTF4cmuyq+jlJiJfXlydm9bW3BsdXWFfn6Tm5CcuJ39vsbX67i81am2wsOzmIR9ZWZiV0BAUWVmd1dITFlyVjdjdJB9dWZWX2dcZImVgm6fm6B0cHVtcnpre3dkVEhYcWGBgn6WnotzZ1RYTEBVWX2Vtq6aspubl5B0aGFpfaKyx7OYlJmRjoZjOzw0NTIuP2eYfJm95v/Lo3xVSWZSV1BYUVFxdnZiW19ra3yAbHBwjJiMbISQmJCQiHyEcFh8hHuPl7Onb1dnf2p6en6Gjo6Gcl9be4drU1uAkJCclJCBeXV5YT4yRkZiSktbY3N/h5Onh2taYnJqgnWJYU1gcGBLS3N+gnZlgYB0aHNvdm5xjaCgg4t+gpV5hGNTdouDhYCLaYSll5Welp2QdmqAc3iJhomAi4WFiZOomZigrq2XhHJ0doqKd3pydW1jVGBfZ11XbGdeWWNfYWxqX2liYmhxZ290bmBjYmFsZHRngHeJoYl9gI2uoZmRjIN1eH92Z3R8dXNpgHl2gJx4aVVKX1ZJTUlMTExEVFxcbWVhVkpWb2NvdHR1dW2Cbop+h3NncISkgHWJeXF6Zl5aV2+He4+YjICUsbGJsa7W////fLC0mZGajouHhImVtr6bgHx5qrKXlHyFpq+bsJ2ZbnN4iJ2Wk5dwdWVWY2t8hI2Blqe3x9S4tcG6qpOTk3x0eW1ucnJ3d4R0jKm1jq6r27/QxOXh4tKzj4iouameosfLxKi5nYZvW0RUYU5CSz84QVFKQmtLUGl1gn5jZ1hUdXF6cpd/lJx8YWVedmtnY1hQTF1laXWCfn6Db2doVEBESVlpjXqu3sara2t0aFRtcXGGlo+fmJBwdXFue3dUPFFFMjpHhLiVlcrq7+fAhV06VmNQRF1ZTlpeY1dTWGh4cHB9jXWJmX2JkZmhiXl9YV1pfHyIjIiQpIhod4d7i4d/g4ODh4NjS29XT1h0hICImJSZhXldbVZOSjZCRkc7P2tbV2Nvi5eXW1Njdn6KemllYU1cTFBzd3N2gnmBeZyMY3dyfnV1hHx3g3qOgWl/c1t8inOEipCNjKCOd21zdH9yeYuOiHx2fImKe4SSqquJjqW8s6GSiIGOp4OOkG9lYGVcZVlkXFJlamBybGFfaXBjV2Vyf3ZjVWJiX19eW1d4dXh2fIulmYKGjJSAe354c3tvb3ZvcH5ycHFqd3lttJJzck5qZ1VYVUlFUEhIVE1VUWJidn+Dj4yQeH2dla6SlqOjb2xsnKiNcYGNcm5yYmtbf5ejwLSwmJ3RzYmyxqLr/790qKidfYqah3OMgYGWmp+gpJm94perpJ2ijoeMdH12dnd8hYGas1dAQW3Kk5OgoIGRlpKfr5ycmY2Wjn5/d3BoXG11dnJzg5OcxLGx0v/3t7eQhJ2Ren6Lc3SYiYWmyp+bpMjZzraTf4R9QSZGSzxINUVWQ0dYXGFtio6HbGRtYWpqdpennIBldWZqX1dPVFhQbWlxYnZ6b2dXVIBgVEE5RVWSrrKOd3dzZ2xYcGlhZn6Oo6eMfHlpUkpXW2RkWU5WU1dwpJmNqvr//MiJZkI/XGhZQTpSW1NXVFhgWV1laWmFhYqOfnJ2jn5qZmVpeXVtdY2RfY2UeHCUpIycqKiEZ3uQeGxcVEhggISAjY2JgZGFeVZOSk5SVlNHRztPd2dPd2tnb3dPS2N3enp+enllXVRwgJeTg26Cin19iIBne1JmaXFoYHuDfn59bXCChZOshXiGmKmmqJOLjHlTX2l5fIubg4eEin6FhXqKf5iVpa+nlJaXrKeXipeCcnlydmtqaWNkaGNcampoZl5zbWtpYml3amxjZ2hddWxVZ3iDiGmOiIyBfYx7en97YWJogYV9bm1yb25wd2dia3eTfmViV19laHReRl1VXGlpUTlaen6Xs9PUxNS9na2Ouqqjk2dccHCEhYFtjYJ2hpJmf2OLo4C82LyVoc2ploaiioNnc5CAhZGVorabe3yQjZqen7/I2dHqt7uUlaWet5OIgYF6b2OEpX5mP1RwsdGmi6ewqImBinp7f4icjHFxdnJzZ2N4jHmBioqPd4PAxOWtwoJrc29wfH1xenaTg3xwfZV2ervErJWtxravrKSRVU4/Szw9XWJeW1dgWWlimruLcGBtXXJ6h5OEfGFxRk5bU1NUSFVtaWpiZm57c394hGRJOUVBSoZ2TjtLT2tgdGRxcXVyfn+XoICAeV1SWltYWGFdVmZ7hJSdlZ6Sm8PY/4lmSz9AQUU2Nj9LVFhYXVlRYYKKdoqGlpJyXnJyXmpyYmpmcm6Sknp9dYF9gYmZoKCQhGxseGRwaFBogIyReWGNeW1xeX5eWlZeVmtfW1NHR1tTWFRkS1NjV19jZ2tyhnZuWU1ZeYi41Kt/eoZeZXFcWG9zX2JabWR0e3OKfn59cI6VrqGFdYeig6e8pIR7WmlyeoiOiJeMlYeRiYmUf3uDgIyNk5yKjI+hm5GNfGlubWuKj4KDeG5nZ2VpXGBkWGxrcHVxbYWQf2VXW2FycGdzepCuhpF3cG54e3uIk4x1c3d/g29gX2tucGt3a3BwfWVmY0VVYV1vg3FqfICBdX12fnqWr3+X///0/fG5snaOg29jWGhsZFFteXWGrr6mmneLh5O4mIiUfZmZrb2CbnJ6c3+XhISRhZGasqebeIiNoqq339D8///Ws4h8lZqms5SQdYaei3yIVVZuh5CkpaGmv5uciJGZhn56k2dYaHV1ZoKCb4+wnI2Ztr6Ge7O8kGVhal5rb1uAgIWNco6Ld4yUiXaKm5OMeJmRqqu/sKmdgmJfaFBRUWJXZ3B4dV12f3t4YF1Zam5bX2h0XV06NktXU1BIUVVhXlpWa2d/fIB0eUkxHSZKRkY/Q1dPUFBseWlxfoJ2Z2+IfIl5YmZPW2RsaVZud5OgoK2ZipefnLTFdkY/VERBSj5DNzhERUlJSVJObp6qq5+Tj1tbX1trf39zc2Nvdop+dnqGjnJ9iZmVkXVtcYV1eXVpgamVoaVlYWFZdnpucmpSWl9Xa4trU1NQRGBYUHBYWFRDS1NfZ292dmpaZV1peLzEn09fdl5tdWhoYG9XYmplcXR4h4OCiol/gn2Tb2KEh5SDnodye4ZnbXF9jK21moqPi4yNkJSNiod4eYKSj4+AgYyKjZSGcnpqanmEj6qhjGdcS2JqamBscm+BfHV6jax+YV9gY2dmbGqEt6x+d2xtc259kpGLeHd4dHFlaWRgZGRkVmxlZnB8amlqT05dXnFwiJCg2LW9un6Gip/Lj4yQiNHpqWpuZl9re3NoaHRxZXlxYnLKwsavb29zhNCwdIB5pZ2Znopydod/g4xwlIl9iaaeh4+MjJWlqsf////RwaKXf4SBeZaWi3hgZWJKm7SIiXZue4ikqZ2mmodvdHhtfX52b3d4eIF1jZKSw7eopKXN2b6Kf29cWGFtam5za294mJWhoodzfHx1hYqOh3N0mJWWpsPElI2BgoeHfHyNem6Df4BpVVJeg2d4dGFqZl9fbFhZYUpOW2NbUExVTUVWbm6Dg3dwjIxpQSEeNkJCP1tDT1RQWGxdUV1+hnNXX3R0dYluWldXXHGFVmaDh4ShoZ6Ce5eElYFyV0tMQVFSS0tINDk5PTY6WkZHX5/ru3dvU0tEYGdnc2dvd2tfg2tXc4p2aoKaln1pZU1ldX2JlZ2ZnYmhoXVmYmpielJaWktfZ2+Hn2NkWDhMVGhkZGBESEQ7S2dva2pOUnp1gXWMtJxvS0dKUl1thXhYa1tecoGBjHxre4aGeX+WeW13fHCKm4qQfXRzeXNueX+hj42EioaSmI+WiXqEhHpriJ+RgIeDeJCRjol7hJSAj5GToKGZfV1eWlhabnxzdG5mfICPkXJzZ1tsbnJ/g4SAYmx1ZnSAen6Xm455cnhmeoeCYnBiWmRJXU1YfHh1bmNOVV9JX2FyhJHk////so+LU390fHRxtXVmalZfT2N3dIBwiY1tmaJmhqKmt8OTg3B0rHRgaYmpqY6WsoZ6j4trlJSIjYmOinqbl5yopaWixv/o/6nFuqqDfHh9emJva2RFUWKHu4iBaW56c4yUqY2CdoN7aHCFrZaCm5+ToKilmabm/9O3lJyZtaqOi29seH2BeoJ3Z4SgjYmajnN/fIR9fYKCe3ygrbmql4NkbIWinp+EcLHFoqujeFhRXWJvV0xkVV12hndgaH19am5zc2tYWFlVUVJ+kqOfxJxkRUU9LmJOUlI/P0dTYGhcYWFtcmpub1tQXGhxgWZmY3RwYVFKZmdcgJ2NnpKjmGx1fnJ3YERRXlJDUEwpLTlORkZXT1Nrf2RwZExESFxoXGRkZHBwgG93c29rg2d3hoqCalJWUlZtib2xpY2SjpaWempqalpmS0M/S1tfY5OUeGxMSEhAOEBcVEBERCxTY2tfW1pSfo3JqYmMiIBXU1ZiXVllkGRLV2Z2mamghHN/foKFiIeRjHx2b318iYd4gX54c4GJpaKKgHiCeICQk5GEkIp6dHqPl5uCiXBtfoiNf4eYkZmYyI12cYdlenFxXF5xeXVlZGNwh39/eXmPXXGDjoiLgGhvbWpycnl3gJKQfIR4enCDhXhre3xwWExWTFlaYV1lQkBgYkxYX1daWmKi1qazj4NTVFxYTX2Fam5ye29Xa2B4fI2tvaGGvraCdn+Pn2+ksHRcWF1liYGCirK+inN7j5eYiHx9eZqKipu7rNjN3cq2i4N0nb3CnntvWGFpYk5DUGyRlnZra3R5eYJ3i4SQiXV6enOXlKDdycG6uqebmJyFlcr62q9vYHB9iX6Cb2+EjKmNgnZff5SQmXWKio+DhHyBhn5/a3h0kZJyc1x0kZmiq7us0NFuyseXcGFRPkZPMEyFkYrC17Oc1L2CiouHd2xgaXWFeoKDm7vswGxNOT1+lnpuZ09HZ3SEhIRxZX12Yk5PU1hcXWVmYmdbYGxpWWJ7Z2R8iXlyd6OUeHlub3NkWWFKPzMsMCEhHkJeW2tXN0xMTFRoSDw8WFhYYGhwfHB0fFxkeGtzh3Nrb1dWWlZKaoqmqp6ekpKCnoJ2enZvZ1tTX09DP2dsfKikeFBEOExUQFhcTEw8MFRfg2tDXo6intnJsZRwdEt/kn52eW1cUE9bYnqhoZSIk4dyjn15aYOYgldWg3uBfXRaXoF7fpqVdYuaeYmXk5aOfo2ljIeNhIeMjXxvaGpheHF0hJCGon6ReHOGb2yIdGtlY1dXY2F5ZnFwe4ySqOVsbImHf3mOfGViYHl9cmBygm16foSCdnaLkIOJhGs8UUtMW0tUTE1DVWxjblhjhXKCdm5ja4dzbGBUVGFpbWJiZmp3Y2d0eICFlbXx6q7/5qpvh3t/gHiAcGRlVW2JeoaGqqqff3uTiHh4eHV1ipaOu8PU9M25wrKDh6iwsaGWg39oWFFZVn+vpIFxcnJ3ZHB5fXqDf5CklZmCbpuns/+0vdHGkotjSHSRpZl6eoN/aGBdYVJif5/AqH1lan6Lm5yIeY2WlntwfIV9jpprYHxtXX5rV2B1eXZ6k+D/4XGOh398aGlqYldLXIGd5tbD7///0cbCs5uLeHiFmaqqsrvDp4yIbGlJTXaCjn6HU3ObkJycpKmZjWZiYlNHUFhNWU5eX3t0fGFlXneLdGhxbnJvY3BxeXp3d2hxdlorJBgNCRYeQl9XY2Q0PEhUQExRRUFJSU1dYX11aHB8fGxobGxoc2dnU0NDYnaSjqaaopZ2hpKqfodrV19XU09rW1tMUGR8cIygdEg0QEhQZGREPDw0VFNPY1NuosK6wbG5tIyAX4+Kfn5tVThQX2NyipWVlJiTk5KugW15d4SGZm93b11eYFpuiYCKm3RnXmdtgZSXiomBfY1+jJKBemRzXmdnWW10YmJ7k4yLaXBiem1fam5zbXVrR1NXWGZraGh8jX3YwXNxem99fXuIiVRfdmZoYGFmaHFvi5GDcZWMfJKwl29pZldIUVFTVmBvaX6Ub2N+oopgc3N7c3BscGBdYXFycn6Oc2NnZIiMiZmhpaqWyubnj3Nzc2x8fGhpYVVpgXpudm56q5N/f4eEeHx5kX2KnprL3+TMpY2WloOPnHyBdYpiU0dAUXmKpqeLmHF1enpzkIh5cXJ7p7CkpYl2eoLD77SokXFuXlNPYHiAdYGKmqeHZGRhSWaOm6ucfHGBgoKPc2R9oZ6Od3docHVueodraGRlXlJHUGBlZkpbZ2zRhUZSZ3B0mZl2c2dwgHXO///D0P//yp6fl4B4kI2Vsrq+x6OPiGRRTW12fnJ2a2N/r8PEyKycobXp2pJqP0tkWFFdUmJXY2hcYWFaT1dcWGFiVldjUFlpdnN4eF1iQjMYIAkRGiZLUztAWERMSEk5OT1FQTU9RV1xdWFpVVllZFhQTFBgTFdHU2t3f5+fl5OLf4eLg3t3c1tbX09nY2RcVGBgcHRoWHx0UEVFPTxcZFRUTEhcWGNve4+qrr6haV1sgICDh4N6dnVhUFx0Y0tmkpWZkJy/y76phXiCfXhzi4J1SVtiaXWIlaCTZWxfYFhjhI6MnZSmiI2Vhoh0VltcbXZrc3VkbXOBfmxncWdramNeVXaHe3NdVV1TamhxdYWcutafc3hzcY+JhrencGZeaWVlZWJwaXGHkoiCmIVYhZ1/ZWeDhH5oVE1jlYh3h5OniYaEcG9vb2RgZHyFcXl1cnJ2kpeLd3iAkIGtxd2imqKqm3dzb3dweGhkWXVVSX1+hoZqcm+Hc3eTjJR8gJGxnaa2r7/j0JSJkW52a2twcGmFbjYzT3SMlZ2Wc4uwiI2JeoODgIyFcXKro6S4fHl1dnp7W2hcYW1qXmNjd4iMgZmispN/cGxlhYKCh3R8jYF2anN7dIiViXpyf3NscXFuenN0cGlhNj9LWE1RTm93bHBVYnaLl6i1zYabl5SYjaqSv5uAbHF6eodzcIh5ia261rq7j3hcRDV1fXJWXnZ7f4uzzLS03LCJkaXa/9pfW1hQTWVhWlJjWFBZbXpnV2xwTWFyW1NUYW1uc2hkUUo2MxwcERkOLjs/Jzw4KDw1PT1BPTk1RVFJWVVJcWVVST1BRUBQVDhMVGh3f3Nnd4unm4drc3d7d2tjT1tTTHSIgGBUWGBoXGRYPUVRSVFNVVlMWGxMRFBod5OPn7qSdmFpcWxsUGtza2ZybUlhYGxzT1aOgX2UlMvnnpKBgI+KcnGktnNRbHhtdnOAiW5maXloWmB3hpe7u7uhk6WhlH9tYGNsdX56aHJ2d3Z/d29rZnJwhoZyf6SdoYFdXV1pYXuAfpCJqHBvcXJ5g3ywwp91dGp5alxhX3FgZnqVhpDIsndza1lcW1pfgYBpU22Wd5mLiZJ7a3Nwb2t4eGR0fZ2FeXpeaoeri4eEhIiRgbnFyr7qrrOjk394ZHBoUGVROUFZdnpucm5/c3OXk398kJCkscXRwr6fq7eMhHl1gnJaX0dMTD0xUn57h4iJjYqCo6OImJWeioOTlJR9dX5+n6uckKGNampXV2R4gYV6cnqPh4iIhZmWfot7aIWJcoJ7Y3R0bYl+cnN/iJiVknZ3X1hgZWZqa3N8ZVFOVktASE1OantcdJGRmrvHzP//uqaDkJyRmn5bc3BVYXaGi3t8oImZtcK+l5dzVDwwbbGZenJeW4enx9OYjJSAoWmZka6qnoNjaGRwYU1eamNjeG1xemJzeGhpeXpvb4CJeWJvaGhZQj4nGBANFQIqPy8rKDA8RD1VTT1FRT09QT1ZXVFpYVVFQTE9NTlMVHBcVFRrb39vY3t/c2djW2tvX19DSFBkaGxcVGRUWGBkXVldTUVNWWFtXUE8PEBQZHSDg4u3zqpaTX2BaWhUSEdjamJKVW1kUDdDdq6NZYCQo597doV9VmZndYOFYVBneWx1dWFgW1djVl5aeH9xiaKskJSptrSkm4yEhYeSkpOBfYOQkIN3h6mRd4KJh2+InLSlgW19cV9whZR9em9ZZmVqcJGZfJyghXiCd3F6cGFkd2V3gXF0kYt5jXx0gnBUPVFjRj5UgJWan2JbZHJyc3B0YGx8ZXl9maKSbmJzm8+jkLCkfYWVwY5yosrL19OzkIB0dGFlXUk9elpWVnJ6X29va3t/iJyUmKm58eL6ypOLj3iIhX1pYmpPOzxIXX2WkmuPhIyNjZaqt7ewpY2Ogo9/eGRhZWaOv8ugjIF1gpJ7e4RwdX19nrars4xwdXmOk3t4eHV1jnp3Z2B0dWlygod4mJmFel5jYFBVaVpab2xoVXZeX2RwdW2Gg4ewxbWy1uvw//XSyp+MfIF6ZmNfWF1tfo6Xo6i8oYmOnqqPa2RIKF2dkX6Kimprc5e3qIx8ZFRtYZ15fmZSb29vcGxtYWpma2d4nKGukpengI2NmqKrrJx1bndbUEU6OhcIBA0JFi4vHys0LDxcWWFRQU1RPUFFPUlNWVVRSTk5NTU5UV1kaFhIWGhfa39bY2tnW1tfW1dTXEQ4UGBQcGREUFxYWU1dWVlVWVFJZVldTVVEPGBgVH9jg5+WdmJmeV1lbGRoc29yck5ZUUhAM2OThnJ1iZSAb29qgo1xcnR2akdnT1JzfmtvaG9jXXd0bXKGk5yvw76Qo8XJtby+n42Nory+qqOKh5usr4+MwsOFkIuFeISCk5GRpat+ZnGUn455dIBuVWJ2mLCPfn94eo5qZ2doYW1zfop7i4NyZ3JqeHB1ZVdNTk5HOl2Egm1wan2NhGJjbGxwbV1hiZWSsp6Cb2uftKiIqKmNqZp+epZ3m8enqLSgjIx5bWFhWWKOYk5aW2Nrd2d3jHCMjJCcsd3duraKk3d/hIx9eXmOTjdHYIidoaGWgo+PjJSZqaaqo6SslZF6dm9nVFRpdX6Ol4eQhHlxmoJ7i4RwbHW1trKri4B8iYqGc390dGmBcm5jcHBdXXZ2b3uAYG16anNXWGBtTmZ/c3B5fYqDn8ChdYKTm9DYyb7C09S8ra7K07h8ZWpec1dgbX1+kqPX2KBtbW5qV19TZCRUiYllcop2c4t7j4t8fHxsaG1ZbWVqZlJfc3t8jIGNjop7h6SovcWup6+ooJWuytfU1K2CkmtMNSkuHwwEDRkqKi83OzRATFhtiWVFRV1FYVVFRVFNRUVBQUVNRUFNXVxwWFBwdHRbW3N3e2tHQ0tTVFhoTFBcVExUVExIUUk9PUFRaVlhXU1VVW1ZWXxENEBAaJN3T2pyfnZpXWloYGhzf3aCWmFpaGg4X5N+boWlnHRvW1tuaV1lcndpZFJYb4x/enRyeXp4hZ6BiYyKms7/zIOTtMqqrK+VlZiip6GWlqjAs4udn62tg5aXlJN2d458gZC/0aNzZHaapLCRhoVvbG6FkYyLkJuFd4qOb2psdHSBd299dHRgd25qaXtvUEtXUE9KibuWYHuLkpqDhGdrZG15kXmCfoaOp5t3a4iwvI2BdamyjnqWk5e3w6CctMCpiXVxYWpihq6eWmd3f2Nfd4B4lHyEeJHJ1b22lpKfc2twZHl9fZaeg2+LoKShpaqSk4eUjKGZcn6Pl4SUgXVqcmtXRGRphW6Cc4eEaGVlXnqPc0xkbYGVnpp3dICRgXZye3dsZXVydmt3WFxhYXJ6e2hobXF2cltQYGVtcnuLmJSZup6j//+9tp5/vMStwrqfiLipmo6vvKCFXkZLV1RhkZaKj6iUbU1WXlY/T0s8WIVtcXZudnuPf39zcGBYaFx0eV1pdWKGgnd/j5ygobmptp6nxMDF+daqm6igpbnOw///xZGeZ0hJNS4nExghPTYqOjM7R1xseGRxeVFRWUlRPU1ZbWFlbX11ZVVdTWl5fHxcYHRshHB3j5OTh2dTWFBwiIhkdHxsbFhEWFlVbVldVWFxdV1dWUVRaWF5mEw8QDhUc3dbe4aCcmlxgXRgdHNfa25KZWVpaFhbe36GfXVwZHdXU15ieYSNhXN/dGCbz7Wfj3p0gJbAppGjln5zstFwi4mKjIeThqa1o6OjiIWRtNbnlHOQr5VljJ2OmZWWnY9zkqfIt4FobYeTmJuQhHV4dH6UloeOemxzlIh2gn2EhI+RgW51b3FkYmJWcXpuXGpOPWis0HWHeYyMZoCgdWpiZn2ienKCdn+Xn4NgeJB1ZXV1lpqOp6+jl7TMoJisoaGFkXJuWl6G3q9fX4N/b1iIjJDIyKCJlYWBstrKvsOba2RkYXGV1v7mh4OQlJmZjYKSg7N4ZGlpYnJra4BwbXGOimdPZHhpXYZ+Z2N4ZGVlcoJnR1xseX16fpeHdISBcWp3d3B0fXVybmtgXGFtaoKXf3h5eaK6g2dwiYWOoquksLnGvuf///++modzZFVxpp9/hHV+iouMjKF6XlNjXG15gnNfZGxlXU5SJzs7PGCQjXVdZnqeg2tzc0tgYGRgWFhpdXFxfpaWj6OfvMTI0dn/zqvXsKi5spafg4yhtdKmr6ihfW5PNFBNLi4vREg5JTJOJysvPFxkRFQ5PU1FTVVVaXmZnaGJnZmFfXF1hZWklGhoeHyAlKS/u7OneHBsXJy8xJiMqKyYgGhpUVlpbW19iZGVlX1pTUlRYY2deFRAPEBDR1djanpeYXF9ZFhgX1tfTj5pYXV0aHeHfn6BgWRUWFNbX36QkJyNg4+HX4ujpae1hWpfsP+8rrynhnVxYGaLeIODhpGXnJidnaecj5OKhYyEZ2hwZWVjc32fqKK3tH+Ml66lnYt3i42Sh3t4foiCe3iIdnFcXXt8a2pxdYiGjIZzhHhmYmx2e2RfVmJxa0VYjKWkZnpycmtmbnJeX2OOZmpybmN7k4N4aGBgZWFlaoaKkpOrq5OcsLicsZ2NjYZ6enZebpt3S1NTa3RoaIyAoLj0sYWJgW1yoq7Xq4NoWGxxmdXeto5ve5B8gHV1bn6Lt29QWGFJRl5vb3BsgaWidmdrbGxldWpib3eAeGlhemJPS1x0bX12bm93mHhpYnpvd4iJgW5eb3NkcHFqfoerpKyphdarj5Csna6yu9PAzd2S08/YzaWum4t4eVVmg4dwXW12g4CAeXp+Y1x4dXlmV1t0dHVtXjIzKx9UiJWJiXJubpeDe3dnWFxYYGBwaXmJdXWuqq6uq8u43PT////et7uEfHVicnt3gJSdkoZ/cGBtao97aD0yJkNrfJFlRlYuDx8vNExQXEBQaWl9fXVRcaGx0cWtpYGpqZWhsbyogHh8jJSsuLSsmJiEmIholNjQqJzMzLSdfXFlYWV5ja290dnRqW1BTWV5oZWQdGRAQDdDU1dydlZpYVlFSExPV19eWnV1dXx8n5OOboGRbVRUR0d6kay6spp4eWx2Vk1BXIJqX1SYt29rf3+NkIBoVGttfp+6va+IkJmOkISQhm97f3p0b32Cg3Z9coR+iaSNlYZ8h46fkY+gj4uDf4+PeH1ziJd8Z290hWxfZW1xhYaBf4WCcX10fZWkfmNhanZUVXaTiW5/cWxqdHRsaV5qeoZufmd3g5eLiHh0fV1dZVpeeoOPj5uImKisramVlYmGjnpucmuDh3djW1RoYGh8iHysscV9aV1xWlpaTjdLN1BwrLWxwXp6foN3b3BsbYWZrqJjPzBMUGFlcnZvZ3SAscGSZl9fbHCBfXp2f3tkYGl1blZXZ3B4cWFmdnOIZHlxbneHdFx5kXJzg4B8eY2em7+w7P/5ypN/jMTh0bKn09TluZaTm5ydnY5zb4ShsaaLj5hxdV5zh4iJhqLDqHhJVmZjY3x4fW1WOisfTHyEcXlpYmp2g3Nvd2RgYFxweICJia2tjb7e6ubf57/A4MXJuqqzy5RsZV16e3N4kJFxYmdfbImappOQdUk6P1uAwKWdljoKHys7RFBkfGBofYGtiVmNsdn1zbWpgZ2Nob28qKikeGBshJyEaICkpISgsICMnKykiKS1mYVpaYGBdXmdren5/e21eVVRZXmhtaB8aFRkRz9LU3Z2bmVRYVFQWFtvX26CjoVxYJCfk4JycmlhbFxrf46apLuShn+xoZFqS15EMFZZYIRqallSXWl5eHR6f5eqoqCXmZSVjYyQkoh8eYqEhn10fHdwbn2LgnVve3aGgHKOn4l+nqJ+comOiYNuc3WKhoGDg4p7dXVucXqBd3qCdntiZWp7c4J1c1FadmGAmKWrj3aEdnV8ZGhiZm5yin9zc3uPcJioeHWFaWpqXlp/h4+AjIiUmZ2dmZGann5yb4d/W3N7d3BwdIBodHS1mYVxbXFpQUZSPjYqEzNPcJCUmamdqa66j29raGhkeaW2kmpbX0xcaW15dnZjb4S4xX1eXldndHCVlXKCh4NsWGFpZmJzd4RcaW12b3+AdHVucndwYHV9bnp/lKStwarO48Dw//X//4eEpMW9qpuzsJ3B4rePeImJcnpncHCButrHqIF1bn9jdIGGnsvo3J1aVk9nfIR1TlJSF094YHBVZVJqdndva290bHBgdICIpdG5nanJ0ubu2r+3n5ykqZWunoabhHyBbXpqf394ZYViYneImcHS97R4XUJie3uQfJ1tPh4aIzs7O1iQaJikjNx9SXF1ldW1hXVtfZGxrZyYpHRQXGBsZFyAhIB8gJCknKyEbGhobW1dcWVpgZmNdc3/8bWdvd2JbVVxdZ3BvIxkeHhPR0dHXlZSXWFZVEhMV3d3enJycXmAoIt/empebW1gdIdvhpKwuI5+qtnezKFqXWlMTlptjYF3a3NralhlZm59oK+XfGeAgoieoYNxeXqKj453d3VqX3Rxf5WFfXKCiYyAiKOdkJimkXiLkpudjW17fH2YkJGlmYufoIyWlYN1enhuZXpxYWFiaGFiVFxWaYmWi3Zqc4R3bHhoaWh3dmd/e2dze3h0oGyJmWVqZmZfZ3uToICEiIl9jYGGmo6Wh3dvh4trhIBgdJh0fH2ZfYmNaVVNZVVWZlJGNjtPX2tseHx5hZnBrrqmi3NrYGSVmZGOelpna3xwcW2BhoaLf5ycYWleWldnbHR9dXqal3NwRD1NSnJrZ2RldXZyd3x4eXKSj5eMfYWCtquUpOH/+v//tMj98cLDk4SAhYWOf3OkkZGyn3eIlXmKep90cHmSssuwgWVyh2N4dXqiy8iwmW5KU2t8hV1KOidDZ1BYZV1VZnaOg3+Di5R0ZHCMpLHJ4enVtaLKxpKSj4eXoJiNnbGWgmtzbHSFemp3e2xoiW6Gj4iwqfr/i3BlVX6Hi6ywlVlBNkZSV1+Dg6y0nIh8gDg4OEBxfWFZVX2BpaF8cGhwWGBgeHBEXHiEcICQgJy4mHxcVGlxUVldbYmplYmZvdnlmWWNpYF5bXWNpbm0nICEjHdrc2NKRkZBRTlgUEhfd3NycmlpXXiYf1teanKFgXCgV1dzfo6ShYiYvcunemA/SExXeJ6kd4JrW1ZKYX9nbmufeV9tbHmIiqONgmRkaXBygHdtcHJte4KIgpKSjYuViJaWjZKSiI6BfYuGjIWIcX+Og4yAmbiUi5CtnLe4mHpwbW1xjoRiZXFwa2JsXWmGeoOGbHGDe4FmlHR5iHh7d2+Pd2hoeJSUmanZfpKCe29rcKjwlJmRhZGOipKWf29ng4N0dIiQpKyUtZmFnZVxWWFhUU1KPjI+Tm6Oj39jY2R8eHFpfZWifoZnW2NsdJCRlZWKglZnd4R8aHWFmpabh3x0eWFmbnNvbHBxeYp2c19IQFlJYl9jbGhlfoqLg4CNla6/m7TR5eb/76is0cXC///MwKGNhpObjHx1eYKHk7ChhYp/b3yFcYp+k4yYgYKGp6xtZXp3bHB1oqKTpHx5kn5XYGRZWTISU2tQXExhZU6ChouPk6OssJBshHylvdn//+XRtp6OiouLl7+8nJGFkXKGb2N8fI2FbndvaIh5cXZ3k8jFeVZriIhtZmaHt8ywWU1dbpqaf3ebx6eMkEA0MCw0UGBUXGVlmaWNgGxkdFh8wJSAcGRkgLC00LCAoKiYiGRdYV1daWWFmaGJZXmljWVleX15kYGJhZWNoZR0jLjMl3+HgnZWQj09RUhcaHtvbn56bW1hXFBTX3qGjpWJfJBTa3d7d3aMiImfi2hjXWRbXXuKsaV5imRpWlaIcmZqa3tUaHNtioVpZWd7XGBcVm1yY3Z7cnV2fX15hI5+mLakrLazpqyaf3F+eHB9gIh9daGLfYCfkXB3anOLsZeHgYBvYnF/enF7eXKDcnJXiZJ+i4x5i5ihoY2okoOWl5OHg6vIgICoxa2Vyf/OroeDd1RYlJWdlXmCgo6Cj4Nva2dsdHxsfIB9xcnVgWWRlWlJQVJadlqGOlJ+lpuPq59nXFhgdGV5eXqCYlZne3d0mLCllY1+XmJra2RkcHGZkpaLe4R0eWFuam9zfICBcWJWT0tYXGlqWmtfaG2JjqurrKmxwu+7oLH1////8KydkYaPe4SgqY6Kl4OEZHV2em+TmJF5en+HbH19goKHoLCdcop3gGFplouEaHmOjmNYbX1+f3NYTDklGkJjV1BUTVltdpaXk5OXzNjEsHx9jZmhndXhuaKWkpaSo3efs8CcmY2Rfn53Y3B0kXVqbmNrbHR9fop/YGxdXnd7eH2Rcna/u5R0hX2V2sK2q6d3a19rSDg8MDhQZICQeIiotJyEeHiIdGx4gIhwcHx4iKDgyICovKiUfWVdUV1xiZ2dlYlpfYmBWWWFiY2lnZF9fYGEfHCMpKd3c4+SlnphVVVIRDxTX1NaVlZRWVBQUHN/mqqhkZGEbHNjV1txhYqYp6abe3l4enlni6qvhXNyXGpbZn1zY2NZWmZxcntra2h8bl9jZFtriXJfcX+NhXh6c4VycXl5eJiiuKyhx6+MmqygnHl2iHBxfXJvi6aWdGl/goqHfHmaqZl9b219cYGRb3J3X32jmJ6Ml5yvxLa7ndTdnpl+i5ejuMCEcJHZzbGeen57i5OolGCBUX1mWm5qe3Nza2xcbHB8jHVxfWm5qWltbWlaQjo2MjZKqtKKcnZ+j5ODd2dUXFhcUWlpaWpSWoebl2+ErLSNbXVmXl5nY2RodIV5boZ7j4RwaW1udnt3eHhlYVpOT1dQcW1yY2N0gH2avs/o2eH//+fApaXix+e0oJGGfmtzZHShsraLe3BtfW6Kk5eIiXGCZ3NwfZWCgoegrJl+im+EZWF+c2h0dV5mT0hRUVpfW0hMNSpWW1NcYFBJZYKmztfjx6S01NCcdX15lb2RhZmWpqKWin6Dd6efiIiRkZWekotnXGhtYVZWZ2twiH2hkltPUHGCdn+QoMmStseXjKCMnbXdytLakltnW1tPR1M8NFR0oJh8mJyAjIR4fIB4aGyMqISUhHh8gJSQfIignJSNcXFtbX2loZGdjXmBgYF1hYmVjZWhlYl5cHyAmJx/c3djho6eoY1hSUhISENXUlpqRT1NUFRvk6OmlpGRmHx4g3dLW26CgYWRnImAgIx1b5mVp5qSdGpdY2lvYGlrWEZccGh9ZFZhZXuBc19XWWt5cW5ugYN6e2xwc3Z0dnqMioiAi6a5hZGVr8KPa2ttZm1fbIyRgG9leGN2cnRze4eRfnN3gJF6enhuZFh5t6WswpC10pC96OGVu6yopcjli3SseKCFoa2+mmZqg3uLvP+0WV1ZYlpaa1dbY2BcUFh0cY2pkXV5lYltamJSSj4qLi46Xp6uhoJidnN3W2OHgFRQTFRZWWV1em5mgrefb4uUlJCNiWliXmJjZ294ZGVRVnqPk3xocYFyfn+TfHBtZVpvc1xYYXp+f6S0paq6v//4+f+3r7hxgZaLi3B5ZWp6c3+EfZWmpo98dHl1go6PiIyBhYZvb3R9gYZzh5x8ZWZaV2RhfXpfaGBRXkc7WFFRPltTVF1dbn5zb2RQSU1piq7Tx9P/xLyoqaGBgW2BhXWKlo6aqnZef2+Po5x0jJWVlaKei4OMdGVZRkpaa2d8fY1aaouMnZWGs7/E0aXK///rsHyMkZ2hlnZianaHe19LS0tLWGyAfHCAdGBcXHB4hIB8dHyYpMSsgGyEgIyUeHiIfH1peXWRmZGtqYF9hY2JiYGJkZWtkZGFhXB4eHiEh3+Ld2J2hq2poYVgSEBHP09KUllJRTxgYHuLgm5mcWGQaICn6mKGfYFya312dXqAjoJwgZCckJ+KaG9tboJxYWRTUmNmbHBOY2RpcnmDcV9kW253V3GCcIB6d3BpeWxyfoJybHCAjYxpdoCMkXBzdWRoZ1logXRqbGNsdXJmdXJvamZkb394dW1vY2BXWKS1sNLq8Oz/xY7Hj3iRpLnv7Na7gJhxbZ2RknZqX2dzeKDYoW1tQlpWbmtjV1RUTExEWWVxjZmxgnJuVmZiTjY+QipCWoKOonpufm5/f29rc3NsZFBQZGVtVVllbnKauodje29ofHCNeWleWmpnc29UYGVhcnpvc4BseX2Oho9rcHRpXmpvb2xleZ6jw/j57drP/OzJvqOTfHFtamdrcHF9ioqHeHiBpZp/b3h0ZXmChn94eIGChnd7iH1tcnZ7cHRpWk5PXFGBkn9kYGVqa3d8eWo2Y4BkdZGSlouEfGxlUVpue5ObrLScpKmpsX1paXFqdp6WioqecmeDh4+HjHh4naGhnp6bg2dwaFVFVkJTY3RsYYKmp6i04aK+3+S8rb3///+niIycfXV1cWZefp6OX1NXU1NXY1NgeICIiIhwZHR4cHB0iMDM0MiYeICgpJSMlIiEZYGBbZWxoZGNhZWVkYWNkY2FfZGRgYx4cHiAfHd3c29ebnKRramtmGRcQzMzQjo2RU1MTGxPT1taWmFVUWxsi9//W42RcmaFen98fIaNc3KFo5GgnpCLkIOGlImBdFdhaGqHWWFuaG95c4xxb3NYbG1ibWhobXp+Xm1obXZ7doBudoJsaFprc25zfWdlal1ZX1xUVGdmaXVmanRza2pjcHNpaWJhVWhdTU+Am5ii2P/n5f+zamtne22h2+Tlr8O8//+teWJyXmdjW1SAqHlpZXp2TkNXX0dQUEg8JTlpWW2KlpJqXl5eQjIuQkJWWnZudo6mlppzd3tvb4dzg2xoZGxwcHllUV1ldoqqem93X1dkVGxlVVllem5rd1dgWGFpbnaDf2h0iYWWfnN/dH11gnZncIihyr6z/OG96seIcImKl4t8hXJ+f3RscXmGu598gI2JeouDfIRxjYJ7g4yMiX5+f3dwaW1qcmtkWGVaaltgZYWei2R4bX6Xo6SNfm53TGy5rqKTm5ygiX1ORk5Tc3SIjISJqZ15dWJaYmp2cnpymrKbf3t/g4uQfHCJpamemot7e2BkTVFSRmeDgICNqer/67zJpaqzq5iIla26mpefkJiAmaGtoYGSjl5WVlZnT1Nfb3+Hg4iIjHBghHh0bICbz8vXyLiYfJicjHh8gJCEjXF9mZGdpY2RoXmNmYmFcW2JkZyQiGR4cHx/g3tjWm52ZXmdrKyYXD87KyYuOj1BPURQT0dPTkptcWlcWGBjU1NrhZB1fYVoh3h2d4eCd32NjcGtjp2Uh5OMkpCEbnV8motiZHuXkJOrpml1cnBpWlNcXmN1gnNpbWdygW5wcmZ6XmNkXm9yeG11b2dsXk1cbW9nYGRtdHSBem50d2ZcTlRVVldQZEM5c4qHlZaamcP/wmN3hoKTl6Ogp8aAcbz5/5VyYmpnX2NYZIyNWWludmIzR19UTEhAOTExQWVWUl5eTk46Oj4uI0dfd3Nng29vc2t7m49zT1NbX2uTkHxscGBsZVllYV1aZnJientjT1dQZFhIXW19bmJaT0dQYF19gn5vd4SQjYF+ipOsuJ2p3ptgZIHa3rv05Z2Se2x8gXp3iJCBcoZ/hHhtbmpfa3yAfXp6d3d8jJ2akoNzhJCVgpJ7b3hpcX52f3x0gXJyf4CNmY5/jJR5pr/L1LGWjmdUgIl2eoOfpIyVqXZGO0NjaGyEjYmNeXJyampual5ibn6Xf2d/o5eDiHx0eIWVkZKSa3d7dFxZXXKClpuTnKXF2v7/2GiFhn53cGh1hX6Gio9/lJSovNGxscGdgmpqbmpufmt7c4tzf3uTa19zn597h4u3+9vDq3yAdISQgHiMjIx4aX2VkXmBeXlxeYWBkXl9jICAkJR4ZGh3e4eDcoJuanVtdaCsjHtPMycaEholJTAoKD9XY1JWVnV9cGBgU1tOblpukKOgkWuQlZOHhY5/bYGWhl1qdlVjektaa3xyfXZ/cGZxmrKBiLKmbXSBf2RlYGldbo2He2lxd32CZmxsbHBmXlJhXml2XVtaZHtzTU9oc29iam1weXVdXWh7i2VPY1NDSk5IIl2AgYWQf2pyjZZtb3twfZufnJORnIigqZV5YmJaU1NbSFRkeXlmWm6Laz9QTDw0MSkVGUVaZloyFi42IyMbJzc3c3+Lh1drb2dnX2Nna1tfU19Hb390WFxkaGxkWW1paWliVmJ2nodTX1NUSExocWVpXmJeS09MWHV1fm57i4yIkZW239f/9P///6uIjaGOa2yAiYaLlIB5dnOAgHWKjoOEfGlialdbaGFpbmZvd3B9laaig4N8cJmOgnd7gImFgo6blJixkp6/uLm1vp+0sI2Kq6y0qY5HV5ytnX6Dh5Cgnb2yhmdPT2BseX2VeXpyfqJqclZaYmNnb3Njc3eTn6ighGxxgYGJfn5jb19kdIGBmaKu79OotMHawqd3bH1tYmtraFxleXpydneLo7i0uMTp1bmNfYVyZoqKhmpmj4dXQ19fa3unr5+Tg5efi3uDi3dwjICQiIyIhHx0fIGJjXVVYU1pcYCcgHR4gIiYmIR7i4ePg3J2amJhZW14jIBvY09KJhodGRkwODAnN1dyflpJdWxcfF9XS5qKdoGRqLKRf4aNkJOKdWtvbWZrWVFRS2JLZm5lgIN8cn1pU3aZk3NoZVJZd4B0aGxucm2EnJiPc4KSj4t4g35yam5fVFtlZltbSlRkeHNZQVZha2x2c2lmV2tgaGRzXldXTE1QUjpYfHp1d3J6cJeJWnaMj297mI+FkoaVo6SZmoZ2dmNnX1xUXGFlXlpOX2dPSDw0ICEVCQUOFjpWWiIPDxcDGz9PW2tzY39ra2dXW09TV1NPS1dTY2drY1NMWFRcXFxccWllaV1aZnaCcltbS1dPeHRsZWFRXmJiQ09cVGlpdnaXr6y03er////k////n6SVhV5PUGhpgpu4vI1ud4SAfYKHg4yJdWpuZ2xcXWVqYmdkcHl1io6Ph3hodX56d4eMiZ2ijqOs2Mni7vfw8eHar6ipmW53ZFRlQkeHeNHJorunmJChlXZua2tYVHF1hYFuboaGfmpfX29vV0tXZ2tre398jJCUfH15hXJmYm97b4CUjYmR0v////DApZGqi2t4jHmCZmtrXFhhcX56fn+Xn6e4yNjkvbGxlX19jY6Gdm5OXkY3S0tPU3OPl5+Xk2tvg6OHb2dzZIR4fJigjHyQfHSAeGBoWGxkeHyElISMkIefg4ebn5pqenJtcWlgWHBjY3daUk46ITEpRGB8c0M+TkJdQTFoWGBjb1N6upqKdo6kkIF/a2h4dHJ2i4JcXHNzaGNZaHeHl5WGb3VdZ21hjJ14gWxfYYSQZ2Z0bXNqdXWjuZp/ma+sopCXg3hqUmdiWWhnYk9LR1dvZ1xMUmxuX1pbQDxMc2VqXGNdTFhJRTlSdnxnZnJta3l9nXZ7jJCRkpGaop+YnKezoZ2ehtqLZ3dwbHxxbY16WmdrW0AwLCwJEQ0ACgAAFioiEwAAEytTa2t7b3d3c2NbX1NPR09fZ1tPR1NbX1NTS0xMVFRQWFhkaW1pVV1xhlpKWlJzZ19naHh0YFltZmJeZ2dccH2FcoKXt9T//////9D1/8KjoKiNal9jZGl2l6yojY6LjIFxcoN3fIF1en93YFRpYmJjU2x4dXF2joNvXF15fnqDmKCpraqaq8T/7d7e68Td0r6rsL2dYjs0IS1Ke4yI0YaKk5CQlaWecnOTnIhwWW2Zfm5ubmNjZ2tvc2t3W3NnW1dkdIx4bGhoaXVpbnZmb4enxLSooaXm//bf2+DMeXaGa3eIbWluenNfaGhtbYl6anqHo5+3yLC00MipmaG1zZ1tXkJOVl46Qk5Oan6Wln6ad3+jh3t7Z29rb2R4kKCYhHh4aFhsaFhgXHR0cHiUg4eHf4OLe466sm5paW1kZHhrd29yWl5iVUk1LFSYp3+LglpGPUVBUFRAP0NjdprBgn6NlXp5iXN1cYJwd4qXcmNnd3loe12IkouUjoJnYGBma2hZWlRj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XGlePjdcdTofS1xdhrezvNWyln93eFVZdmaHg3x0XV1qYlpia19na2N3iIxwVFRsYGhUYFBUZFxskX21qa3GkmZ6q5+bZFBYaYGVnpp/k3+IfHFuak9PbHBxcVZqfm9jV1xwcIF9dXl5eoaalrbKz8evj498gIB4dGxwfF1FXVVhaXFlcVldYlpOXmpicndfd293f29jb2djS19TUlZSVmJ+fomNeYF0gICgv9PPztLKxb21yJigw7OfemqGoc3VmWBcdJN/e8Pe8v//2bGRkaDDx5uXiIJtaF1dYGN/hm9ed4CEbXeXfn2Dq6KkrbqSfbr7zIiSpKSIprW1l5SKiIebkH+qz+qdlcqtu6yhm6WTjZlscWpud3B+pJ6bZ19hUU1BQUBAHSopMxkZLy4uR21wW1JjXWBqf5mYemlvbnp/i5OPjIeLeHmXoKChz7WGfoOXh5CIrJV1aV5CW1s7SFA4QSkNAQUKCkJWUmKTe4OLo5/Do3u/t3d/n4+Le2tuZmKC0trK0t7i7r5eQiIWKycvPzM3L0NUVFBQUFhgXV1hbXVxfoq63t+zv9T/9dm6///ntMitqp6PkJy1uoJ7eGVifneMiZKSp6yhfmNwiZKTcGhtWldYXFVObmdgXF2Fkn6Tm6SYlZ7Kzsu/rH1lcmpjY2xsbXqCh3+IgY1yd2toZU5KT1gZQmtvXFWGv6ecqb6Gc2xcYW1yZmNrWFRlYU4+TlN3X1dnaHR4dHhYRFBQSFRQYGRwgJCdncW5wc6KZnp7i3dcYGyFlZGxto6fk4iAdW1uVk9PbHB1ZWWCdmZTU190dHyIfYGBkaW11ta6xr6rj4OLi3eAcIB8gHyMcFRNWWVhYV1dXVJWXmZ2bmpqanZmU2NvbnpaWlpqWmZueYmZuaGUiISUj6PD2/L23tGtqJi0i6ubppp6mqnJ2eCoeHB3u4dfjqqusv//6d285N/iuqKIeWpVWXRfUVtRVHyOg2pucIB7e6vJzM2soIF7jJSojn+DnYekoaKaiHVxfpeAcYq9yH+Psd7s1rmqrJOCh4iMhn99lcCohn2IbGNWV0tEPSEVJiowGRkWG0FbalFYXlhTUWVldm9ybWVufoeMnZKPsZqUb4GQoJW8lneGf3uTkJiYmW1OWl5fV2NMVEhBJSk1ZXI2Wmo+Vm53i5evx+vDd6Ojl3N7c3JSWl5WZnqCbm6Klpq2yppaOiYeFhMjIycnLz9fXEBUcGR8hHGVnXF5frKitq9fcKDhpaLm37O8qImuuo9/fIV2am94ZV5qc5SRlpe71MGSc2x9jn98aUlaY2RlcVp3X4R8iaGah6fMyLmlsq6bg2RMSWFeRldjbHBxeoKPg3iBhXpvY1w1MkY7KEHKu4d4XW57b4SRnnZvYFxdZV5nW1RIXF1hZlZqb1dTU1RQYFBcYFRQQDRAWGSEhIicpJ3N9fHVjmZyipObf2dklKy9tbW6loaPg5SYfXFubltnYHh8gX11YlpaV2dnb4CMkJyYscnBtb3Gzq6empeXh39zk4dkdICQdGRQUFRZYWFpcWFNUmJ2bmJqZlJecmZWbmpmdn59gYWJgY2soJyMh4+Tl5rGzt3x2aC4vKOflnKWlp2prbzMyLiPm4d7ho6OclV9yeXN1PT//67FzaqPeGB5gl1eaWBqeXaBdnhvfm+Mu8fItpN2fol2gbCon5eOlJORk5SJeHN+hnx2bYCMgc+5wKmWkpaclYuCiYeXiIymro14ndCnaG1sVEQ0Gg0LFRsKFCI1W01BU1haW1pdaWZhZWtmaGR4iIWkmpy/w5+BfYmUlaGOgpKPg4uUjICNbV5iWl9LV1RcaEVNWX2BjmJmbk5qgoqTr7On269rh4dzbn5mamZadmJ2dmpqcXlxbYFubjYmOhoiDhonKycvLzdPc3iIhJC0pMGtbX11ho5+e4/bcISVuZ6Sj5B8mbmqg2dofYJ+e3h1bnaLfHGCn7y4jY53XHWSb2RNVmJrYFFhipePhJWlsq6Pi5iUmbGSjod/UEhJXVZOV1t0iYWCdl93aGltdntnNDlCFj9sicbSt5RxXltjdHWKim9caGlxcmNjVFxRSVVmVmNrW1tfWERIUEg8TDhAPEhskKC8vMD/8amhsZF1gnZ6puvjp4SgyOjhpX2ShpKDg4CIiX2Cdl9vb2RwiGVtXWp+gmtna3N/mJy8pIyRlbnNraKCjpJ2a4eXg2+Lc4dvgGRIUFRUUFlZZU1haVVuZmpeZmZeYopyeo2ZpaGVmYmMeJS4p4OTm46WkqmtscionLufl56WhrnFzaSs9P/Xs5ubrpqKglVNbZmppKzI3Lva1s3ItZGZiY+EdoFyW21rVnR+bXV7hJmeoqCKf4l8h4eOnqCdmpCHgH6CgoN/ipWRs51udoSlxZZ/iZCPkJKSf4V6g49+k5iGdWSKxcCCcH1hWUo7JyQaIC0yOUVLQ0tRSl1aXmNUXFlndWlsaXR6gZScv9TFqIyAkJiNjop+dnuHm5iEfVlZXmJGOz9UUFBYVVFNfY16Vl5mVm6Gnpqmn5+Tc356YlpmYmJ2hnaacnZ9eW1tnYVtdXU1KToyJhYKAh4WEyc7P1Nzd5+ckLiUjHVZUWFlcnqao6uUmJmhnpqPiJi1rZJzX3SFfnJjaG1yhot0aX6HsLmWe3dweYpvWGGCc2dweZp+l7iciXmSkm93cHh1dV5qk4tgeGlpYmZzX3RwcYZmV2dgbFVKXk9ARUJae3CNntqzeHVqX1tcaYqGY1BkaWViZ19oaHFhUUJCY2dXR0RgUEA4WFhURFRMYJiQkODs////3bWxrZWufoqSo++Pl8z/9NilhX12hpJ7Z4BwcYWGgl5XZ1xQYHF5kY1+bm5yY4uPi4N0dHykuLyheXGNfnJ2foaKfpeXi2t3W2toXFxUUGhdUWlpdX1xiW2BkYWFjX2NtcXdzbSkgISEu9tzg66SmoqRhY2QlJi707eCgpWNsen/sLz///+/iqKyjmpteXmhydjUnKyod3+anqKlicrLfXepvYiBeoBkZnF9fHR4cHmMmo6Fem95hpWTmImapIOBdnZ2jouPlZrG0n+Pg4F1dXGBnaGWjI5thnZwdX+Uin1zaoGFiGxxcWRqX1BDRUxNa11LTVlZY1VVVVNZUVFhYWVsZ3J8dXKGkp+ptbeThJCBioh7i4eCg5ODgIxtZXlecmdHN0hUTDg5NU1lgYJqYlpafoqSlp62lnKCio6CZm5qZm6GhqqNiZGRkYm9sZV5fU1dQTktFhYAAAASIjM3U3OTn4+IhIB8aFldVVlyapKbz6B0mZmypoeHpK2djmtndIVydnd4ZXKHf3BpanuYqZJ7fHF+g4d0hZ6LdIS9zsOvuIxpYUJTT2BwcW1hVnJva1yAjYWaloODiHx1enpnW0xgQUpCMyAlZZ6blIF1goeUbWpKS0hdeVpTTFhZVUJXW2hseWVBRk5XV0s7PGBcYGBUaGhobGyImJysyPT////94dXBoZ5+jpKGe3ej1+CoiICVoY2Cjnpva3CUnY12UmJnU1NccISUlYlxYnKOknaLi5t7a3+crIhwYV1pdWl6oop6eoqefmtHX19fU1hgcGyAjIWFgYWdoZGVoa2hkaXN+PzgrKSIe3OTj3OiqsathYl9gJCMk6fivn6Nsa207Li01+f/+6qCiqadhY2dsdDI5PTQrId3b3eOraWKh4pcb9LHl6ytk22EYGBtf2xhaH1tfJJ/aHF9eYVyjZumj3x2hYaPkZ6jl66ehJyQjIF9hoyQlop0enJ7dnZ/jYB+dYB2bV9ha39yanF5aGh1hYednYKFh4x5c3hrX11hZXRwfWyGgIqBa3mTko2Cgnt3fX6Kgn+aknqXn3dwfG11jZaWj18/QDg0MD1VaY2VZWpaVoKSdmpydpKCfnqCjn5qZmZ6enl9haGRjZmdncHJgXWNbWVZWU09LSYeFgomGjpjh4uDc2+DaISsiHFxfX1mhpN3d3iEjZ6Kf4u0rZWGa19kcYpud3xlcn93aH2Kl6ChloN8iYJzeGFtkpOIjaXS/7eUiXluZnNzWHBhYWZKU09XYGSNscKmi6eokI2FhmtfXFQ5Uko3OGWZro98ZFVKW2yFfkY3WE1BQj9XTFU5Ok9jZGhhVWJycl9TS19geJykjIiQiHCUqKy44MSEuPTxwaGNpamxqZ6KjnpvZ4uTm6SYsLylqa2igm5vb4CchW1dbkZeX2drhIiIjH1xWV1mcnaGrpJzd3uLf3BgZGBZbY2dcXFyenpyVmJya2tra4OQkJSsqKiMjKzRxamdsa2QhLzcxPD/v5ejj4OCkp6ytYGBdIiMnJOTenKGhaXVxMDYqL/799LGkn5+pa2ZmbXw/8S0tLSnd4N/c3OepZSCZltUcpCCnreiZGtbZYp+ZF5KXFJohX1tdYKAhm13f3yBc3BwhI2bhISTjo6Qm52Vi4WTnrKSd2pycHWJhXh+kI+GhndudHl7iJmCpauQmZKur6TCoIO2sqWdkJ6Ce4xyapaUgp6P2cVzhZCGdWxgcHtncGt2iZqWfouHg3x4ZWWNmop7Y0cwNDxEWWl5kaGFenpiep6SeoaShn6CkoJ6dpJ+XnmNjYl9hYGJgIiomJSAgHhYXWFdcXFdTVVOOkYqTlpaS2djW2+DrMTEmJWNpY6Oal93cHR5fYKDl6CJkXpvZ1xxgnJ3bGl2e4CEobabwNXOv5zFimdgVWZjc3x90tqrdGx9fXqGi39oZE1JXlIrP0BMYKWpnraXl5iYiZV6bmdkXEVVRlNgiLGqUyREaV5TZFVZWjdMLUE+M0dYSUU6UmNshJWdjpKer4d/f4CwzMzAqKS0jLDIzNCstJygpYm5ma2ReZWVknJ2Zl5ni5PDw8DU3MC1vbWWalZbd4h0dIFZWWpmand7g3OAfHRcZWFlhZGiim5uamdrZ2eAdGRsfG1hbXltaW12go6Orrq3k6Ozw+jQyKiItNTAqIiMfGyEmKy0x9/Lm6eeloaamp2FcYSMnIeLc25qeoGNneiwfJu3u8v//86Gbom9rY19kLy8kJCIj5d3f2NnT2tudp2Bh5ZCR2GeqI9pZmWFmnxhV006V2hqeXlzfX6FfXmDe3V7fYqbkZKRmpCOkZKfm4SAiJGcxL95bIByeoeBg4KPn5OBeoV7hJSZhJWwtMOsmbKuqLSqapqYn6+yjoCZvtLm5JNye3qiz6agnqqUa4Jye21ga4GFpX6Oj3t/gHhxbYqGbnt3Y0xYSFR9fYWVrbmCenp6dn6WlqqemqqiqqKirrVVWYGRiZ19iISIoLSsoJSMeICccHyNlYFtZYG5zqZujmouZntbX3ujrLzIwKm9eW5ya3NweHV9inuDgHV5bndzVFladntwbXpviKHZ8r/A1f/LeH1iT0hRWjdMcJ2yh2tcYG2WnqeflIBoVV1SUktfWGBkjXl2gouDdHiJeWpiW1NURWlyj4+UbT4/MyA1PkdURC1WY0hEVU5TX2htbWJ6h5SotcHBvr6zu7vQqLjg6OzYwLhwYHR9idXZmYGdpaWZjYWdmXV2YmJiTmKLl7PDu9j80KyZmZ1yXo6rm3R4eF1tdXF6fm53f4d7dGhccGR5bY2BaWZqWlZqf29zb3B8iIiQlJmhmY2Voa7C3v/637unx9fMmHicsIRwYGRYYGxkb4efp5t/kpaKipF5cX10fKCQh39XXmp1gcGIrHyHk5ebkqrGspGBiaGVjYCIlISAfIiLh4d7a2tISGBgZG2MdUpHREBbdWVwd4mmp31/cGJYZ3p+hG93g29ze4R1cnOIjo2MjpOamZaYj5GjmJCEko2ikG5wdnx6go6dmp6YkZafk4qappl8prHSspSLgYqSeoV4YWd9eIN2foGbnbr33XRieX9whZaWqbWvknlvbWl6iYmpjpqfh5SYmLldurJ+f7eHaIiQoLmtrZ2luaHCro6aoq6iur6yprKypt3//611dX2dtYiYiISoqMCopKyssNCwiJjEoVldma3Nndb/3q56dl9nZ4OLkKy43L15gn5qb3xkdYV+b3dobHVma19MZWpzd3x9moeYmcr/17ClnodsUUZPNClKT2hteX6HZ0xNbY6Ko6+opH1ZRUZWX2N8gHBtdXp+g3dgYG1hYjpHRzxQjaKPi3BNWlI3NDE6VldYTWJrc3hxdoKTmKmNlsLTw8zVzdni7t+ns+TEpNDYzKygfF1FVV11paV5YXGVtZVtgZmJeX1iTlJqYnqLn7u3t6CMkHiFjYVuisrDj4twZHh5bXmBbm6CdoN/b29wXGhocFhdXWllWoKCco+fm5+nwKC42NTE3dXN3f//+ubuk3+rk4uDY2NoYGBYTGBfc3+Hg3eDlpqCipKVfXF1fHyQhGN3f26GlqWtxYRsfKevi3aCgoqioXWFnYWMfIB4jIB0Z4ODf4N/ektAZGlbXmlCSVpmVUBPdqN0Z4uOgKOhe2hqeH13eY15anN0gXFzYmRsYHGHh5GLi4eCdIOXmZmbkottfICEk4mltr/NzamYl459e3t/hp2/6deVoKCvpIV/h411aHRoY4V7fol+ZnmWdYSIg4OHepJ9hZaUgYRxZnJpfZ2ip7u7wMDI+eme/+Lb+5RkqLi5/enFten/yvLOqr6ijoaeln6Ckp65/f31uYlpbZWIlKCgmKiwqKy4xLzs///w7MCEdZGFqalldabO3tr/yod7h4+LkLTAoZ2lqqJvf3hxfWpuc2xkbVpTW1xtcoOTnJmqf7SxysuYhYqLcGlqT1xVRjpPYGl2cl9kVFl9bn5/d5i8jWliXmZfZ4iMlIV5enKDg0xYUVFOLkM/UHChnoZvZEE9Rk9YYWlyj3xxeod7gJGiqre80KWq+v/n4OX/0r62v59/YGCIoIyEdGlVXWFleYl1cWVZaY2JbXV5bWlxYV5KSk5iboaHi5eLd2twXGR5dWF2jqKLc0todGx0bXFtUVZSbmprb29zc2tgWHhocXmBjaKyura+v9ffu5fA////yL3F7fX60qJ2fo9rh4dbX09bV1tjW2+Hg4t3d3J2mpKGiXWBhXiEgGhXV2t6mqqxybmMkICTh4+Hdm5uipV9bY2dgJCIgJSklHt/h4uDh3trY1NnX2BdSUV9Z36ljlBgbVpMWniRd3SMjJGDf2l6hHl6fYp8fmtrYWmBhoCCioiCeYN3i4emu6eWlJCXk5Cnm62w0vbhspSVeW94cHaLobqbmLO9qauZoKDQ47psa3hvcmqPfJaBal10hoqWrZyYkHOSloFraWViTmmBhoKr0+Po/+G95ar/7///lIywuLHNwaGdnd7a0rqqspqSfpqCcmZ+irXx4dGdoVlxdISYsJi8xLy/z8/H2////+DcvHyMobXNvYFleZaikr7u2se7q6OcpKiVxdHe1pNvcHR1XmpvfHBtfm9zaIlub4SgqbqrqLGaj4h9mqeMaV5baG1yZ194aW6Da2hcZX5mb3t0hIB1cXZ2cmdveHiVoX1yfoNnSEA5PTUyOl+EiIVtcl9cYGFuh4iMnZK3xKmavoOInba24+C4qaK+7//oueHWsq6nt3uMjHB0WGFlXWmVuY15gW1tbUldeYl5aXFlZWlJUlZOVlpKgpKLh4+Dc3N4eHBtdXVhbl5KU2tnZ2BcZFxZVUFRbl5WXmOLe4d/jJiUlKSxzcXa5t7K//u3m4+TwJx0eKjp//2NeoZyamNnb2dvX1tTV29ne2dXb3KCinp2gnFlTYWIiJB4U19rZoKu1tXJlYiEd4t/f5aKem6FZW11iZSMlIh8lNysf4N3h3uDi39vZ2RhX2JofJFNdbG4dVQ6ODFKZItwWXGVmZ6HaF1qgI6MloZ2fHtpdYyCgoeKj4h/jYeHi6zEtsjJp8GYpK2KhpqJnKCOno+UkJZ8f4yHi4SWvdmkloyJmcLDo219eH2Rg3+GsJJrbXdxgn6GnKiVkp2CZW9maWFLanJqppu3vNz/////5tb/06B4lKjVpbWlkaWKlrK+pqKmgo6Okop6dnZufbFtjdXxqXmAjISkxND089//3/PL3P/IhJyAeIi8wa3RrYF9hpa2vraqo6ujp5Ss4PDh4dbG18eQcGVeYmtsfG1ie6OUlXp7hIytnsewrYaPkIWim5CFbnt8dX6DgIR1dn9zaGl1bnJ3b3x4gYmNnp5/h4NgcHBlXYKGa2NQIDgpHSpeh594aV1qe4iUnZaz28zlysvo8f7iz4RtiqrDzNi1jpqnn4yhsY6Oq5+XkIiEdHiFiXV5kd3/6aGNbWlhSVVpbWFdWV1tUUldTk5yWlpOXnZyc3NvX1t4bHR0YVlZUlJSWl9nV19sYGhcWV1JVWpifoKGn6ezs7O4yMjQvcn/5br2yoKDb29/e3C4rMjp3cl9dmpiVmZzc3NjV1dfd3NrY1tmUnKOin5ZVVVNXXSQgGtnb2tqdqrFwc2InICDk3eGioJ+enFlfYGRkJiknIyEqJ+Xe2tva3t3fmt3Z2WIl5COf0pRan56b29QMSlCXW6IhoqRn5SLcGRrfHpzc216YXB0aICAgn+Cgo2Vf4errpCz1Ly2p4uSipSuk4+WkrOqla3JlJWIdHl2g6DE8qOTmKS7rGp1rYqJfH57fqONhXd+b3mHd4GSnJWRmnt0cmh1gG5ednOfs6eonKGdns6yk7+IkJS05dGpmZnCqp6eopZ2ipKGoqaagnp2foJqZVl9iZGBeYyYuKzcwPz////z55PAhHiQWGSEmNDFoamhlWmKmra+qrrLr6uzhJjAwO3///b759CYdV5aU2RweYZ7o7zNjm+IlamWp5ipipeAjZ6fiIV6d2yFmnNgfYlyh5R4dXWCem9vfHh9kaWSkqOfh4B0YE1halJPYzMcMAktWnKLj5CBiYaPk7z////////668y1lZKTRDVijq+clHVyhoN4ZIGBipaTa2NobIx8iYWFhZG92d3dzbmBcVlZUUlFVVlNUWlpXVFdUl5CbmpWWnpqWktfV2dvZFRoVT1NWVJicnKDc3eHc2xsfIB9eXGJipamztrXy8Pf2OjQncG1naaKhnJ2h4Nzf7SIkJypnZmNbmZKYmpubl9jT1Njc5OOclpOWnJubVlVVV1UXHBsY293b3Z+mpmRiXCMfH9/h4aOdoaBdXmFgYSAkKiYgICDe4uPh3N7d3drZ2tnhaSOcXREREJaWFVfdHxZQjY5UI6jf211ZYF2bmZwbXJ3gV1edX95fpKSkoWKoZWNmo+pqKqLgIyDl46MpZl9kqKiqZifudS5nKR8cmiUqsrpxp2Zo66kgaG1la1naIiKgHeEg3RpepGKjYCPm4V8dX5nhYiUfYnNtvavdIShwa1ubm+Pe4CUnen/9cGKtr62spaWinqCeoKWjo5+eoaGhopqaZmFXXGNlZTQ2P//6Pzj4+fXiHyIhIyQlJjA1dGVjaF5aXqChpqqutevp9OwlMCYiYW65terxLWJgmpXYFlpcpPEsIVeY3B5loKnrKWSl5yVnpt0eXJ3hJ2Oa2hpbmJ/iGBlbnJrc3eIdH11eX6So4OLgHBgWV1SNj8jGxwsUXWGko+LsKyZorufvP////////KrnJVZRjtQWWZif3RgbXaSh5SMmYWCjoN/aGBggJF9gYWZucG9pa2tpY19YWlVSUFNST1FSU1pbVlFWkJKRkJaclpibndjW3NfYGxcTFVpdYWGrraKipebt5uglICEfY2RlZmunra+u7/Px6B8iHFpjZGWhpKCf5t3X3CEnJyVoZmBalZqYmpyZmpmbnpuhoZ2anJiZnFxYVlZUFxgWHt/c29eYmp+gXlpbGBoc29/foZyhpGJjYV9lJyYgICgkHdvZ39XX3trd2tzcoGqrmxmakxWWXVjW11qfnpyZVQnXHBjUWNzdWxxk5F6cnReWnJ3iIuatqKqvZGipquurMGlmYFvdHWMfniLfIiBkpizwJSQj4SFe4Z8hqKrsruvtJ6ChH2cqarAuHV8gHh/hYZ8b3F6hZCdc4OXenuBiIWWwdy+kpv///+cjHGZnlpzk6uAhIWhye36zpaWorKKfnqCgoN7inqCiop+doqako6GpbmdjcGtsLzo9P/84KiwwKSYnJiImKCQsLnNoX2NcWlyZnp2oo6bj6Or8+isnJGhkY5SV5OoiW1yX2NQSWF2i5yVjX5jWGV2h3yVrYKPnKGag22Cc3yVinZ/bE1if3tcaWlqdnOHfHBsbXV+gn5vg39cZGBNQT46Lx8vQGiNmaq+4+fw8O3Gy7/A/97i++zNjoeUdWJGT1hZWlpndH2Zio+TqJB5hoJ+f29gbHB9iXmJocHhpaGBcWlteWllZWVhUUFBRVldWW1hXWFRTkpKZnZ2eo6Sdn6Dg4eLh4BwgIFxbZHB0raysq63u8fPkGhsgJCdkYWJjo6Ompujl5B8aHCJiZGVkp6ipod/g5SQlJiViYFlbm5uZm5mdmZudnqGbnqGgoqJfWlZaWVQUFhof4OHh35qWl1lXWh8gF9TZ3t6hnqGiYl9jYSgrKSAiJijc3dzU1tPV29jdnZ1mdnVkoJNa3p0c3RZWmlqgIOWkGdEOENze3ducIiCbXp6eHl/gZKTj6nDvZ6Qna6zx9Oym294fIKEeHR8jo2NnpKVos2MiH+BkHx3gIGEjZycp5mffmuGhpiXmMWtl4J0dHmUpaqci3hykYN6foqAkZyQ0LW60ep3i7OM2MiJdYJ+a3t/eJSFiaXB/9K+up6Xh3N7c39vc3uHe4N3d492coqKisbq//3B+emtxdjQxLTYyLC0rLjEnJygkJidyeXNYW1ldnZyeoqWi4N/p7//2KSMjX2CdmJ7eFxRXWZbX1xVXmZjaIGJhntscYKHiK2ee4yRjoeEgXqDkJWGj2BMUWJrS1RdaWZqc398gFlVZX5+bl9jV1xoZVlNUl47Q2eUjJmhrtr///////rzz7TFqp+zpI2Km5yBZlZTWGFeb3OMrbGeh4t8bXl+gm97cHBwZIF9gZmltcWdgWlVVWFNUVVhXWFpZV1pgX15fYWJfWl1fY2atrayqqqeipqap6+zn5yQkHx1jZmtua2urubOu7+TS1BweKSIdV1dZXJ6hnd/g5yEgJCZmY2htrKakp+Tn5SUeHR5dX19bnZufm5yZn5+bmJikpampb3BdVFhSEA8aJSPl4djZmJOSUVFWHBwY19nbn56in1tbXWBcIiMhISsi5drc2djb1dbbm92Z36swoKJb12RnZF6dW9waWJxgKSmk4dfNT1aXl5vclNed4eQh5Sqtpt0hZSampXYyZmOkY2Rh35+h4+OlpaQkJiIlqWigm2BeHN5gHZ2io6Tjomgz56Cb3+mmpmfm62+b3p9Z3eavrGEgWd8c4eDmZeuzeL/zbTpmXuTjISAnYGKandzZ2RkeY2lrrquqq+be4+Hc3dzc2trf3Nzd2tvb3t3lqK2rtr/4tHd/+m5qcS8zOjYpLywtKCotJydtZ2pwaVtdoKGcnp2eoOPp7er09iwmIGJhYZ+f5N4VGVqYmN7hIGClmNYZXJqb2h5mpukhYJ/gH12Y2hteoN4eX5rXF1VVldcaFFVVlZfY2RkWWFxenZuY19HTEhZYUlSXnuTo8Cwta2W1v/////5+uujjK2Wl6eskZ6flIFaU2t0cXabm6ShppJzfGxteXZ+Z2dcaGhxeWFxhZGhoo56YlpSUlJlfX2BkXmBjZ2hnZ2pubnReYGhscnJ2c2+5tqqpqayv8+zn498ZGBoWGF5icXx/76edls/S290gGiAaGVZYW56YmZ3k4OEkKCttbXZzp6uppOrk6i4kHl5gXllblpufnZmgmpWZnKWnq2t3dGNZTk0ODRsn7/Hl3ZSPkI9OUlcbGh/e29+fnqGfXFhbWlsgHhkgIyHi4ePd3NfZ2tiZmZnf5R/a41YcqS7jIJyhHhmgHFyg4Z+goeLTThCXFFUYnqLsqh+hpyVf2Zjb3t3sKakkaaQiZKOgoKQioqSqJKYgIqVlH9pf4eBf3B9fYmIjJCOkZ2kf3eJiJSVi5OJs+eejYRucYyDeGJqdnOGipCYtcrc1+H//7B2knh5gH15jo6Cd1dUXGVxjaampouTn4ePi4t/fICEZGRwX2ODX1dLX3dvn6+exqpyorrFuZGhsbGd2P/MsKyUnbmtxcnlqYWpfl52jn5+gneDj4unn5CkqKyIfYWJnpJzf2xslYJqa5SkobLDh1BBXlNYZG12f3xpeoeEhXpraGlyd2BdWlNUSVZGR1BcVT5eU1dwWEBVXVlWdm9vY0hAbHVxZYKmt6vD9PD5zY66y9/UwfHyp4+wwZ6rqKSdrqegcXJ7gJCdoqO4sK2Sbnt0bH1qYmdjcFRkbWFNUXV+jp6Kbnp6cmpyfoaSnanRuam5xeXZwbW1udl5ZW2dpbHxsaHJupqenq7C67ufe1NISGB8jJCVzc3BdVpGQjpLW19rbHhsdG1tZXFueoJ/h4uUnLDE1cnBrsKujpdzf6x0eHmBfW1ZUV5qcnqCWk5aepqNgZWhfWlJQEg4PHB/s8OTXkZORj1BTWBoaIeLg4Z+fn6BfW1pcXx0aHR4W3+Lf4t7c09janZXWnJ6d2ZzgHaTfIx4all0anZyeWVxX32kkJugbj5CZHiCiaLMwYqDZmtlX2t3cXJ8fo+XtZCAf3d7hoiKnrjKuJaRsItxhoSOio17f4+DjZGRlZKNkItheJaknZ+KjqjDvbOvrKZ5coGBb29tcHx0iaCquceukIiZaGSDhZF9fYqampdveGx9gYZ+eoN3a4eLeHhscHR0cHhsXHBwaKBkYJR3d2uPh4tzZoZ+hpqOjomdkZ25uZWVnZWloaWt6f/2iopiXmJqa3+Hd4ePk498iLCwpJF9eX5+b3N8YIGdjn53dHmJpp+olH1id2BZZWZvfHVee4yNgnd0dXJrYEVCV0xJRk5LSEE9Uk5TU1RQVD1FWkZmX2NDPGCQjY2d8trrx8/w1LnBmpqbr7i5sbqnrMS9truMoZWGi4x5fpesuc26t7ShlX6Lm4yBgXJmY2NsYFBFQUE1Xnp2ZnJ2fo6ijpKSnp664f/hybmZxenpqZWdhYFhZXV9iZVlfXVpioqKlrqmh2dfa09TmLz//9icbU1NRUZaTk5jY2d3d4CEhHxxbWVeamprl5+owNTUwa2htrKSfnt3d2xwYHFhcXFRXWGBloZWSlZ5mYFtYV1pOTRYaFRka2eHe1JGXkZFOUVhXGh8k6OTmnJudpGJfXFsjJCEmHRni5+vk2eHZ156amZmcqh+SFhmaH51bltfVmJjgnl7fWxwlJaVpayVimpNbYd+m7+zmpGKeWp0eXJudXeHfXh9e2ZofoOLj5OiysyonJ2uhoWChYmIgnR9iYqXk5ipoJWFY3Z9hKOZhXyGrpGaqaG/x5Nya2NudnqEhImPqImctq6Ff3JzeIh2iV1uho6De2x0eY2uondvZ394dGxkYGhocIRwfFxweHx8mKSIxMy8hGeHc2tzf4OKjo6ain6SrZ2JqZGJnaGSorrOypZ2Ym5/c2tjX2trd4yIZHCMoKWplXl6cmZjc3BwjaGKZ2NokZWKi1xNYX6PeF1KS2xoaWJjcH1yb2BpbmRRMjZDNEE+PzdARUFKNjs3ODg5QU1STlpXU0+AmIitwfLizuPnyJyUrZ2iknufxOXV2sfAsZ2ir5ylgoJ3aHWSo8Dh8tK3kIVpaouUiI19fnJrX1xYXTUtQj5Wam5+YnqGir6+xsLOrrru5tXZ3bGBlZWBfYmNiWlpTVFdUVVpZXGJlo6CkopmQ1drf4uTl/j//7h4gW1ZXU1ibnpyc3d3e4CMgHhtcXFmanKXo7fc1LzUqY2VqqaGb1tzfHhwaFldUWFlhZ2RXVlpcW1ZbX1dWUk4ZHCUjGRri59rVmZWSlVdXVVkcHh7n5+ino6OlY2NdXB8dISgf39zZ4t7i49eVmJKRm59iWdOWVFoYXKDWmRiiHqHkH+VdZy6x52Dk6Crs6FIPXWUtqiXnJ+XgIV0dI97dn9zeH1zZoF5e3t5j6ywnI6anYyKn4h+eoGCdHp7goOOmIuMh2d2gHWAh4qKhpyTd4KPk6/BnHtfdo58h5qfp5GDhJakiH98eHiEcWlxZnqHh4eckImdgr7Pk2tYfHRoWFVdXW2RhXV5eWlhWWm1tWFUeKyAeIxwb3uTi3OPn6qmjqaikqKmjpaimqa2xrqyo5+Di4Nzf4djeGh0aFhkbGF5gY2Jcnp2a1tYcHWJhl5XYFx5bmJnYFlqgntscWZbcFFGW2Bpbm9kaU5TVFE+JzgkLUZHLzw1LUIzLzswJDFBRU5GTmNrZ2ikzf//6tqyj5egpK2dqaqah6S4tba+z9S9jZaXlKGWj4CVkX6v2Mm6u5eEeWZub4B8hXpub29YTEE1KTZSZmpqeoJubo6qzq6eupqesq6WotLCmX1dSXGVnYWBcXFhZWFheWl1hX2GbnaCblJOf4OHq5Ovv8/EmHyIZFVVSW2Cjo5+fo+jp6ekmICBdWV+dpKnp7vcwLSghZWlloJWY19jaGRkXFU9UXWRoY1hbXl9fXGBhWVhWGR8iLS0W2+/t25qelpecX15dHBsc1tjf36ChpGBcXl9cIR8ZIxrb29jb2tvel5SVlJGYnmJak9ZYkxKXHJ+d4CSoMu/0696or7lyH5ogJCahWo+RWB9c3WDh6GsqJ6Kdm92em1wfGZrdnNzd3+MyqOTmI2LdoOHhXWAi3uBi4aIj6KFgIVtcY+HfoF9mIl5gIRwZmxwf5V3eXp8go+ZwqCaoJqOcG6DfHB1cW15dXJma3eUmKF9pa5yh6NoZGh0bVVhYWFdeZFtdZGJaU1RWaV1UW1xOVWAgGxoeJCAa5ern6OHr6qinqKalpqbq8PLu7eTk4uHjIx0fHyAaHh0aG1xdX15dm5qdm9rY2hwaWVeY1dcWF1Sa1NQZXZ/g0hBWldYUUJPXGlmc2RlUlNQRTozKEUlLjs8KCEqHicnLDRERTVCRj5fb3uUoNjd+fnGppOHh7jEkY2+1ueLeIydrsurqKGaj5ewtaqbqLGWf6PQpYp7cGRhdn9raG2BdmpvZ1xcQSUhPj5GZn56g49zf397d292doqelp62lnaGdm5ueoqWbnaCdmptXWltYXGJiYZyYlZKSlqCf6vTq6+ng4eMjGxgZGFhgXmyxrqWipeLe4OoqJyJbXFygoKfs6+sjHyIgZ2dgmJyX1drXFBQSD1ReZWtjWFpVXV5eXFlcHh8jJysoINbj5t/amJ+en2BfXWAdHBrb2dqgnp2dWVZYWxkbHSAZ1NXW197e3pmVmJWTkJliJh4SlZZWYKIgIuXpLPg//HSpH2zu6CZjouEbGdkdW9bPztWaHGEmaaltNykg4B2emdcZF14d3p/f4msm5WWk3p7iISDf4OFg4yPi4GAf3mFe2txd4N5cH6ajnVwdXNqa3pwb3iEoHmJrpGJh4uNlJuOZoRnYmRqcm5zaF9vbHCBjX7S44trcFxgbY1hXVpealp2fmqKipaWYlJWWj5iYWVZfX2NcW2MmGx4qLSos3eLk4uDh4+Ph5ens8ezoJSUnJB8iJCgjHl5dWVpdX19jYJ2ioqDj3+EmG19gn5ze3hlXVZjY0RBOi88OE1SRzw9PktcXWZvcGVOT1w9TjssJRUmKxgQCRoiLyckMDElPVpqYluLn9Dw5NG1vYpye4OkwLC1zeL//5+IcZ2mr5iEiZqLoJiNsrPE4bqHjJF5cm94ZWV6Z29kVW12c2NoZEUtQTZKSmJOW2d3Z1tra2NTY3ODj6qqnpKGbnJ6coaCdmpebmpiYmp6anVtdYF+fmJaWlJefoaSp5d/e2t7o6uAaGhIXGVhaYGuzrqmyruHh6ystKVxYWpqhnp/f4OAaIB9kYV+fnJjZ1NYPEA8QFx9kaGVjXVhYXmBaWRkfJycxMiPc19zh2ZeVnaCcYl9fXBwYGNnb2JyfmpVWVllYFxgYHx7W1d/f19nhnpqYlZWQn1peXxobGd2mKimvsjE7PXuwrKYd6G9qZ2OeHJ6gnB6fIh5VDhBXnuHrcK4rK2YjomLcHRsbGx9f3Z7c3V3j6uTfn2PhJmbm4Z9lZWJh4N9eGlmbXJ3g2Rmc3d6aWlaY2FdfXd1fpy3lY+tkml1jYCWnY+Bo2VcWmVvbHVmZHxscXFyep+jaGh8bVlddl5eYmpmVnJyco6StrJqSk5aVmZqWmKGjZGZoZ2dbWCEuIiIfHiElIh4eHSEnKiYnHyAiJScjXmJnaWZfXVpcYmGenqCjqazr6+/sIjA0Z2eopOMqLW2jnd8YE06NzRMVUo/PEVKO1BRVlNUUV5XcE1CNyQhFSYPGAAFAg4nJzA8KSlRWlZif8ejlMC10amOgoqjq5ikpbm58v//zMiFlaKPjI1xgpeYpYKCo7jZzod4ZWZ6c3B1ZnZnbGR5bnJnb2hwQUlhZmp2g1dLV0tLS2NjU2NTY4+bt59uWnKKcoKGfop+dm5mUlpSYmJyenp6cmZiVlpibn6qvpZ7V1tfd4uLg4dsTEhcUVltZX1KWo6qrnubt6C4uIl1XXZ+cnuDf4eAcIB1fW1yen5fS1dUSERgUISFeXV1cW1VbW1kXGh4oMDAf1trd3NvVk5SZm2RkYGMcGh4h19ndnp6fmldXV1YYExMT1dbX1dnY2pmimZeQk5OdXltcYOFjZu0v9z14+vpx8G2tZGPgqOtnJGSeYaJgHZ6g5mOc0wuY6GsqYZ2fHmFg6CaiYWNi21tdGplY1uLn4V3goeLr5GGeYSLe3yIgH6BWnN5bHyHh25iVmZ0YVVoWW9/h3WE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k4ujp49mbmZSWkpqXoKGkqKuuq6mjoaGbm5rb29rX2drf3+PhISMgHllcYWRUVp+ioJzb3NsZHx1cWleWmpvX19fbExgaYFVVk46Lz8zKzg0RDhQTFxgVFBQYHSElI9/a3ODo5d+aoqmtrXF//H/vMiQiJvv/7rCysKxpY2ddGRglNufn6OHn6aisop2doZ10ciU///vnpOoqJmMdZilhoSAmKmYgHx1hod9cXN1d3eEgGt0bHV/gHSFhXtKRmuJqqmWnZ2FcpaRkJ+DbWxzZXyOlpZzfnyRpYuDjpyOg350j31xiX52amZoa2BqZ3GRl5qElo5ubneGhpSSm6KVlnR/i5OQoJuYk6eZve2EoYZXY3R0hYmOcmtzW1hQUE1VVV1VWWV1gZmRma2RgZGJiX1tfKScjJSklIycw/+7p5ubh3t3c2NjX2t7f3+Ln3OLj3+HlJSsrMCgvLCIgGiMjKS4qHRxeX2RhZKGYoNzdIx5hX5ud2+EfXGGf5es/f///6iVmoOcmYKfsJmKo6htPiYnDAkCBgsUEB1KUjMvMFBRRVJKXmdXYGBcWW1ygn53Z3BoZW1Wbot/fIx9ampvWD1acmNwgXJWY2RlamtoTGleR2BpbWZvb1xRWVZyVywoPU1ZXk5KY1M7OztLT1tXT0dARERDPzdHU29vV2ufv7uvj4uDe39zYlZKTmZqgp62qsausrKCbmZaa29vc29fa2d/a2+MlJCYcGWFcVlhbnJOYnNrZ4BkYHGBdWVSUmZfU19UTFhdPUFGOioyPzMzJy8/PFhoeIiMcGh4lKO3t7ezq5e7yrKiqtL/2eH///+guHB0f7vfurK+sb25iYVwXGCw16OXy4djcnZ+cm52ut3//3ST+P+en8/JrYFijYV/iXqEjI1wd3+SjJSFjYBtgYNycHh8hIJ7iI6Bkn1kUGh/pJiclp93kqKSl5CGlodzerP2qXSGeJmfdIaWjYVmUGuZmoe8q3Z+gXV1ZmVqc4mLlnyMj4Fue4Z/lJKTk4l5cIKChXx6ipKfw7H4+s//5n9kUHF5cnJnZ2hYRE1JTVllXmJWbnqGlrK+vcm9vcXBkWlpiaWRlYmImKzYxMjIqJyfo4uPa1tXZ2+DgJS0nJDMrJicuKyQjJ2lqYV9dY2VkYmFfYGFhpKWjnN3i5BwiH1xhoeDiHhxco6PhHhp2t/QtKFqZ3hpZoeAhX5nRzA5Qjc4KS1Wf4h8cYmWm2dUgHhxdWpqc29vWGBhdXJ+Ymt3cFxxYWJ2e3uImYF6g3tYZW5aU4RxaldHUH2Kh2hZYVJLWG1dYl9TQE1RWmJjWCg8NUUmLlZ/j09DQ1dXa2tfW0A0NEdDR1Nvb4Nzh5Ofw6Nvb2dfW19nX05aYn6auqKitramhmZuWltrY2dzb2trZ2tvh4SEfHxYbWFJRWFiVlp+U2Nna2hgZGlxYWJeXmdPc19cYEw1SUVCNjozNzs/V1dfd4ufu7yEd3+nz/Pr39enm/r+wsby0u3///X5iHiEbGR3k4eeorrGyaV9bWx4jKjnx4fLf0dGXnZykq7m/+HEkG94l3+MnaSOg3F3jIx/hYp5kISDeYZ/hId4cGVyc3pzeH6HiZqNlpV8kJZ3TTFMeYh4kHaKj4N4fKOifnl2iquClI6KmImChXuGiFhhdXOEqczk35eUjo+LgHl+hXpoZnBxc3J7iJaPiot/cXt2dX1seH2AgJSXrLDq+/3umF1VamprZ1xYTFE5PU5GTk5GXlpeboKOssrC1rbCyoqKjn6OkX2VjaWVgY2VoKSciIB8lJBoXGBkdHyAjKS8od2xjYmBiYmtrZ2NhYFpiZWRfYaKio6CepKDd4OglJSVfX6ig2eEgYl+goOAgZW2r2SMoYJ7aGlmc4h0VT47TF1iV2h0haqrf4S1///u26u4sLGhmpaKm4eUhHWRiXJ+c29obGVhcnZ/f4yNfX6Lj2hlal97hHWOZ0tcbYKDcGFZZl9gTEE+R09EXWVyZksvMDwxKTpOVlJfQy9PT197e3NrTztAOzdfb297f19/i4eDd19vZ19fW09fc3dyeo6esrqiln5qZnpvb3Nra2trX1dfd4N3bGBUWFRhQUVVPTliVlZOa19jdHB0bWVxfX5+Zmd/Z2xsWExFSUk+NkZHR2d/a4ubm9vfy6d7a6vr/9PDs3+u9rJ+pr6+///RpbVkcHxsYHuPm4qiwsKtgX1tUHiMrNCPP19fZ1Zugpbq/ubVtX14bGhaWXx6hntydH2TlpOQh3yAh4l+dXpxcHl1am1ocneLjYaUloyKnop+c3hiRTJIVlhgd3Z+emN2rJOAdHKLkJaRg3uFeo2ThZeFcGJfZ3KEjYN9jJGFl62irqmiiWpqal5uZW57kX5weXl8ioqEgG6DhYGJb4ObjayT2nhdVVpOa29sWFlBRkpaVkNHPz8zS1t3h4urw7Ozu8O6nsqmeoqWkpqinpZ1bXF5cZF5fZmFhYmFbWl5gXGZjY2ViYGWblZulr6WipaafmZydpKSlpaWlpOPl6OQfJiRoc26rq+DbGx5hX5/f2x5bW57iLSlnm9sbWpqb1RZXldseXp7f7DN+vq7aIDh4d6ee5/AzMG9qrq/u8zEuNH1wqKHb2BcWWF6gmd7hIF9houMfIFua4t8fXJ3Z1xtZlNoRV12Y2hcQU5fY2BYXVJeN1NgaDExVWZaWlc/S19Tb2tza2dnPz8vR3N3d3tjY2Nvf29zW2dva2NjV2OHk4d7eoamgopyYmZve4dzd2tra2trZ2dva1tMSEhIVFE5TVVNaWpubm5/f6eUfHSMmZWRpraajqeff4B0dHFVXV5SVmJ3f6OHo6e///OLl3ODh5vjy5uDi7K+mnaSqr7dkU1RfVFsgHx4e4+jn7Kuln5xfW1tcICEdFRTY2tzn7qm3tqmlrqdhXlxaXFuem2OdG1jeYCcpJSIgXFjWGh4bXx+eYhwdX5sjJR6e3iAiY6ll3ZVZ19qWTkySV2CfZOFdI2ehoJwdICRm3dre3x1h3OPmn9qW05cc5Kce3B4eoSVrKeuu7vDzaF3d4BwWGF0XmxoaXhugnt0iYB0gXJtkKCgjqOQYWJqS09kbGVZQlJGR09XU0dESDg4UHSUh5unp7fPi5/L26+Lf3ePmpaWno6OjpJyjoGVrbG9rZF5YXl2XnZuYlpumnJicnOTk4+Ll5eLd3OHo5t/e3ePj5OgxKCQoaG5ysKvv5x8eWluamdoaIF6Zn+cpJ2GZ2hhcnZfZGFib4SFora72P///7eHsNmBoqZ3h8TAmZWKqrrH09Tc8f///tOngIyRgXaSa3B8YW12f4xgdWJzgHRpUltYaIFyT0BRZWJjVFhNSmZnbFBRUlY/T2RYMVF1dkpOQkdLU2tbS1tLV1dHJzdHZ4tzU2NfY2NjZ3NXb3dnW2N3f3uDX2ODk39fe2tra3dnc3dzh3Nna19nc19PW1BEQFxkWV1peYWFpqKakrPHy7+MhLjNyaG6/uq+x8e/vIyQmIWRkWZSSmKHl5Ont7//o3ePe5+Pn7Pjw5fDyqqCepa+0rmFgX1xXYiIfHx4i5Onp46CenZRYVlxZFRcdJOLp8vn39qyrpKCxoKKfmpZWVp1bYSEdWJyjLWejYWAd3dsaGiBh3h8fXuEc39/gmlscYCGkqSNZ2mGeHdjUTcrS11tfnSBj4x2fn6Gnrq0hIKFhaOBfH1cW19cW11pi4+HgIGauKnAc42im7DGsrvTo61yWm1dbWZjZ2ZlZV1xiXJ/Ym6DjYKIgWZuZmdfUFVdWkpKX19TUGBESEhQTEhgcHR8gHyImJyMkJyUo5trf4OPj4OTj5uKkqK6tsrCtt720qaGZlZeW19jV397a3+Tj49/g4eTo49/f4evl3eEeHBgeJCknZmprqqig4OYgGxtbWpzb2xsbXqCf4CVZXZncG1ldmdocX6TpKnV4vP////eyqOcmJ2hpoODqOCMgZWmxsfbtMDh8f7qy6ucsNnVspN/cHR1fmp7iHFpXm9oWHFGW0xobVpDTGhNWlc0NElOWk9gXFVFSkZfV0g4UXV5dlpGUlpXX0tXU0tDMzM3Sz9DW0czS09TX19jY1tna1djX293b2NHT19rd5N7c3drY2NbY3eDd2dfX2d3b2NcXFxkeHx5jYG1rbHK2say///7/8Cs0PHdsdHq2tbDt7PDoIyEpbGxvo4mOlJPY29/d293Z2uXn2d7m9u3m9veooaWsr7Ono2ZkX11iXx8hICMh4OHgn5qUl2FaXltdIycxOPf///Ds66meoq2enpucXh8ZUdmdHNrbH6bjn6ilox3c3+DbG9xfHVlamhbaHBkaXCJipegj3yFi5eihV1WYUUyN0hIWnV2d3+KbnyUnI+AmYqNhoWefmhwd3xfU253cnl9iJygn61mcYN9i5+rw/Pw/5t5fndqdmNlZlJhbGV1YFlcbYB2ZHFmdm6DhHhhUWZiX1dYYGhobXF5bVlVZWl9dX2FcXF5fHx4hIiIhHRwhHyMgIObn3+ft9Pj+/fj+//jv9+HV1tXU2BwfIiImJyYmIiMhJSslJSUjJysmJyciJ2BeWWFmqaepoNngHRkbW16codzbG1lcneHiHVZdmtobXl+g4SNosPAwN3qz8j//9rGm4SEnammjn93jIB5kba+29uwkJ3Jzp6fh4Scvd7Wu5uEfH1uYm94gXluX2BZWUZbUGxlLk9MSDE6Nzc0QUU+T2dsUT02RlNLJExkZWVZUkpSUlZqb3d3b2NTV2NjW1dHP1NLS09fY1tXX1dLW3Nva2tfY09TY2Nzi5eHZ1dTc2tjd3tzX2NnZ2t/mIB4gJCgramtye3l3uL/8sb3////nJDA1c3NmpaWjpurl4+IcIC5xcnWej5SYktLU0dLX2tjb5OTa3OHm5unz9OOhqqukq6Ghn2BiXV1hZiEgISIc2NzalZefoKFkZWRzNj/wKTLt6fHm3JqmoKCio2JfHx4XWVwe4iMgqmIrcyfhIqEfGBnX11sZmFobYJ5coJ9j6eNl46EiI9jaoZsa2NwakUiFTtkXmiAf31wbG5le4mNjX97jJCBcnB8gWxeZmZ3f4+XhXqSinZueHt0dH6CrLC1rr2FfIWHdltjWVlgallWT1lYbniMeZGeg6yssXpKV290XFxlbWlZbnZmemZ2gnpuZW2BdWl9dYGFdXF9cXlxdHx4fIh4jJikwOj03//Hz6zQ6NR8bGhQUGB5iXmhlZWVfYGJkYmhiXl5kc2hmZGFwZFyen6arqeXf4iIcGl9ho6Tj4yAgX5yc3OAaXFqc3B1eZKXvM3O78e83cKXs9jd3b6nk4ylmZ6Gg3N0iImJksa/o5yYkYl2gp+bkHmBmop3b4CZbXJra3x9am5XYGlJSk9YXE0+T0hEPS4rPzQ5VVJXX1BIQTlKYjc3UFhVYWVlZnZ6bnp+lpuPn6Obn6OXd19va1dbW1tbX2NnW19vc3NrV1tPS0tTY2eLu4NrW19re3eDk5+Tf4NwiLzInKCwzNnFwbW1yebq7u7m39v/+9iUdKWtqaVqbnqKj4NvfGhoiMX9vZJeWmJud19jU1NXS297l5Nze4Obo6erl6uemo6SinpyfnKFeXmFjYV8eHxsY3ufhnqKkp6pqf////9saICPn4NrZ36OdnJ+lZGNcHFxeIulsJmhpJXPwYiOo5CKdXtyY3BnYG6AkZGinpGSo5+hm5SYnXJkY2FmZWVsWTscLFFbX15wh4VwaG1/fX+Ib4GBip1vZ4ONfVZca3Z2hYeSdX9hcm5iWmFrcH+KWmNqaEZWenFTdHFoaG1gYVxWVGdzbYl6rqugsa2Sel9LYHxtZW2GZmJiMk5uZnaSio5uam5+en6CloZ2gomBeXV1eY2JgXl9jbHE3LiorKScuOTFwbm5hWFlZYF2gpKGip6SgpKShoKWem6Won6KjoKejnKCj6unn5yQoJWJhZaWn6ecjHVtlop/dHiBgn6HiI2hwrfM5f//07ClepK/5NnFupt7pKylmpqPg4yAhaGyvpuHkIyViYKTi5SMfXl6bltkbIV1hoNneGFWZmdYdU0+R1hMRU5XZFhZSkZbYGRlZmpbWGBdYVpeY2NnbHiJjaWdkZqmoqrO4uLDy8uz5/ern6+vm5ubg4eHb3N7d393d3NjR09bU1dbf5Ojj3d/h4+foKjAwLisrKjE7Pi4wNT5/82lna6iopaeuquvs6uIcGyEkaG1woZadnuPh2NceHyN5cF1dlpWYmNza19vc2tXZ2uHb2N/i7OTk5ebx697dqaSemZ6dnJtjZmBeXVwcHx4g4+Tn7bCzsbh////3LhseGhrd2t3h35+ZmpyiqWQjH2JmZihnLSCa3yBc2RzeoNycWNybHlqg56hmrSRgKq7sbu5mpKBdXZjY2JqaHZjSEBONjJaUGh7dmpsd3h3c35yjHeIlHxxg5WAVlthZmx7d3VybG1eS2xYV3FzgXtYXEpiXVJhU2FudXR0YmV7hmVYWGhtkK2fhImGenuLdFhReW5iVndfTztTc09Xd2uDi29bc4ODf4aednZ+mqqGknJ2goaKkpGlla3RsZmdeXWVpb26koZ+enZ2hoKLh3OXf3+Tk6eHq7ODem5yboKHf6ere2+Lo6SUpKCRnZGOprOvp4yEfWl6f3dwhI2KpqvIxb3q58jB1uq3lImGmrvAqLWmgneUlJF9hp+LkJyhnZKip5uQhIVymqOHfGR5eXZTU1xsYV5qW2hcVUJPU1xZRlpbTFh9end7iHl6eoOMiImJfoODhISdkYqen5uclJi4sbG9scG+yt7e5tbCo7fv96+zv8PPy6vLz7+nk4d4hJCIlJSAXFNrc2d/j6ejm6C03ODc2NTQyMTYvNj//9i9mcX5yaaSfnp2fo+fm5OPlIRweXGJpda6gnJrd397fICEnJW5gW5iRlpSf5ObY4uDc4t/Y3NvZ3+Pl4ubh7Pbp2uDc2JubnZ+fn6KnY1xcXFseIics7/b5/7/vsrKsaGJkXhwdGhka4eTe39za3N/ioyQlJSNfn+QnW1cZkxFXWqChYN8aYJ7qJadnX+HhXGFp5elqriWgoaThGdmamZnb1FLW2NPHzJNYm1kfHV2gJtqZW10g25nbW9+f2VeYmRpfoB7ZGlvalpLbllRW2+KcVNRWmlhV1BbY1hub3t6mryhc5FaXlhzio91fn6TpJCZXU5iWmtjU0Q0WGxgYFhofIBkVGhsY2dvj6OPg5Ons4trd39ri4qWpqaapr6ahq6eepaGdmtrZ2dzd6urf4eIgIxkcHiMoKyzu4t3b3d/f4eXf3N4hHCIjJSVjYl+bm6fl5eYjHF9dnaDc4SFgZ7Cv+z/////1NHGsoN8cYqip6igsZaCi5CUjXF+m4OQsKWJjoZzc3x1gXqSg2d4eH1yZk9XUGBZYmJneGRdYl9jeG1uipuclJGGo7PIsa3K28fU3em+ur/ItMXBps7au7u4uMi81aGhubW2xuriupqawrOLf5Onu8PTu9/X//+bdHxwcGiAiHRsaICEgISgwLi4qJzY////6NSsgKSozP//3bmpqZ6epnKGfpOPd4ujuJyMbG11dY2utoKae19rd6SwoLCtmZV5hl5SWluDi39fX2uDi3dbT2Nra2tfb6OXr8OXf3dfa396ho6Ofn6Cam2BcW2BjLDY4PfT5++2trKadX2NhYiAaFR0o7uHg3t/ppZ+laeWhIiCdW9uaWRuMzlte5WWlI55iYmmlZuZjX1rlZF7foiWiXp8g4mBdW5ZX1xWQ1ZjS0ZBLy5FUmJ2aHR5jm1rbGR6ZVpjcGxUYpVwZ2N9cG5+enFpV1tjbFNMcnpaXGNbVlNOTFdYVmNyeoaa7f/mzGZTY29wZWaGg5yQiY1+XlNLUEg8JEVtWWFleXl9gY2AjHxcbHSMlIh8lKSYeGCMe2+Dk4uPj5Orl4dzl5t/h4N3d3BgVFxwkLCknJSJdXVtcX15hLS8lHx0gIB4fIB4dHyIeZGJeYF+hn56f6OTlHR1cXV2dn94fImdxt/z+P36//PAobaen4h5doqXjJSFhoqHiIyNhZqLj5iokYl+cnuEfHmJgoaPe2CFaWJ6X1tobYF6c3uMhY2eo6i0sZaqt9D////f5+itqd7////w/fau38+UuMGVtvLfp4uYuMSUhZGVma3N4s6egnaOcnN/h5+zv8vXq6vLv4CAfFxIPFxgbICAiJygsMDY1My0nKy0tLzQyaFthb35///NpaKaal52aouTm3dngICElIBZXXWFbqKyjod/X3OAgJi82ZVxgX6Oal47U1NDT19nW2OLi19PV1tPT3eDk4+Lm5dvY19zf3N3i49+lnZqbnZ5iamtscy4rJyDe5enkoKKcm1xgX1oaISkp5OHj4Oepoean4OMjG5XX2NlSDA9aoWLrbaykXiAjJmkq6Sre4CHeHeMpKSFcZOEf3h9YVpca1dUYGhiWlRHPUBBWnBgYGNWWmxvb2dRZmhnWl18lmdlbn5xbYZ5Y2FlYllYXWFtZGlwZFpZV1Zdam95bH+MeWy8oHZlQklUZGVXeq+YmZmKkptjTExIPRlFYVZebnKOemmFjYmRtZV5yamRoZWRgX1taHycYIigmJygkIh0XICIeHRwcGBYWVVNWXGFjZmJjYp+dnp2bXV9nX15fXVtdXVxbW11eW19gZKGen6Gh3eXm6ioiX11bnpzh4iMnbHGz/f4/ca6u5iVmo6flH2JkpOQlHWKint4gHmBgoensLytoY6Dg3SEiXVqa2d4aHFtiod/iISVtbqzo8yxnp7L2Oz/trK/lJHN/////8GZqs////z1zZ6jr7SUlY2qwpJrY2OIjGxMaYGh0eHJnoJ2bmJym6Ofk6Ozo5uPj5uEaGRwYFBgYGyIqLS8zMi42P//1Lywsa2JcZmJcYGNudn99Z6Onq52Z3d7h3d/hIR8gHRlUVFRXmp2foN7g39fcHSErMmpfV12fn5iWjdnZ09PT2tbP2OMcGRsdHB0dISEdHyAf3Nvd3+Df3trd3uLi5KGjo52jZWdkYiQjIRzf4d7dnJmfol1hXV4jJisrI+nk7afkJSSeHx0XmZiRzg4UXKImq/h/+KOen2FiaqNhpOJeHZ4hHyKjoeBhnx3hoV/aVlUUWZzcnRnVGRjUTY0VmJaYm5rXFlycmZscGxxgZaTtmhseH6NgoF2aWVYXltgZWVfY2pZZlZfd29wippxrMearM+gYkRCP05eTmeLtJ12kpOvvMiFRTkuSl5KSkpiYnKCbnpygpJ+lorqyqayvsaVhZlxtd1peaWFmY2FjXltjXltdWlhXVZOVmJ2cnqKqqqGk6t7d2pygn6CfnZ+enZ+hnZqdn5ycnp6fo6Hh4t/d5SUoJGNdX5+k3dspKGxtr6zxOy1rp6HgHV+lo98jZWms6ishY6Ke3CAbXV+k5eEoKWmhpeLgIyRenJ3b4SAfY6ms8OwnbHW1tfU+PW+09PMye26f4N4eYGq58+sqZGim4uc5JlZXn63sJyIjYleWm9nV2hQTGB0hZm1tZl9cnZ2dn6Ok3+Hg4eLc3t3e4BkXFxgZJy8mKTQ1Nz49LCYyMiltc2xjXlxdWl1jaKytqqSlpams4uTj398eHhwfIBxbXFNTkZOcn6He3NzbGBofLjVrZGZjXpuampHR1dDf2dPS09YgIBscIBchICIeHiIcHRocHiEiH+Pk3eHh5uXm4+LclZugomVkZmMcICQd2t7b2qSmn6BbY2hwLiglIiHn4uYmYJ6cnB0fG07PWJ7gpey1unFlnR1gIuHhm93fHNpcXhsc5GRhJF7h4KTgGlzbVdnhn93enVwWmRpX1w+T2Baa1ZadpJ6g3mBkKOqktP/0214l4+Cj4d3a21kb39zbWJZYX2BeH+Wio6pzLWN2b23rL6xgoV9bmZXY4yRdpJ7fHx50WEqHlJrR0NHU1drd3N3a2+Ln49/m7fHlobG0rqqws7+/+JWcmZWVoqSZpaCdm52bl5KU19nT1NXZ3uLq5ebrIR7a2t7c3eDf3t7d3+GhnaGenp7f3tvc4ODh4iYnJCNgZGKmq6jb5CslamuxrukjJV2k4OIeXaGf3iFhpKntLiRgn5/fISJiZanj4CMfXp2f5OYiYl2foecwL2lvtff6PS1sd7Py8Td8dL7//y5mmZXZFxVZm6Ln4iZfY6Ti3RUSU16oqNvZGhtUVpOemdHX0xYbICUoZmVmYVtanZyfoqGg3tne3t/e2tkcIB0fISs0MCsyNzQwdHduZmNmampybGVhX5ydn6SnqqWmpqnp6uPb4N4fHhscIFtYXFdUkpKRk5/g4eHgGRoVGSQzf/Rmb6ycmp2X0tTU1tnR2N0dIiYlIB4kIBcaJiciIh0fHhggIRoaIiciKikm6OLi4d3a2pqdo6JmX2BeHRohGtvh4pqfn5ppcXRnJiEiJCLl5aQjYRpXWhlS05udX6ZsJ6Fd3Fsc4KAloyAlJJ2doeAcG+GnJiGfX+RraeOeJqIc4+TkoBzgYZjcG11hVBGUV9gSmmFhnaNkouUqbqz0+zff42qi4uDjoFydnp0mpuSlYGMo6a0qN3WnqrP94iomoOEkIyWg5WJfn+PgXJ/i2h4ZWFCFidXa1RETERgWGBkYIBwfJTAlICwl3uDb5+bi7Pj/+P3i1dnZ1NTV1ODk3dzf4t7c0twcGBIUExYYICQkICEhHhwZGxUcISAnIhzY3d7f3+Lf397d3NwfIR8lKSRjYmZnsbO3+vc6NHJmpqLg5iRgXqDg4R9dnd/dIV6eoucpJGGfnNwbGGOioODiIGJfnaPnIyZkn6Dl7jx9cLK4+DIxbmmw9vIlKWil7/QnZFuV190YFVmfneEiI2Rln9jZFBhdXqCg2d0cGlpbWJqZmNTY3h0hJSUlJ2xhW1temp2el5fa2dnX2tjc3iYqKSk0P/////J2cG5yc29oZmxrZ2ejp52hnZyioqWn6erl5Ojk4CUeGyEcXFxeX1xdmZyelJDX2N3e4RoVHh0bYmt8cmSopZqbndbZ1NjW0RohKy4xLzwtHyUmHyAYGx0hIB8gHB4dHyIoLS80KyMhHRze2tzf4eSen56bXFxgXSIZHd3c1d2eo6lwamVpJRwaHR7d3ZbZnBlVkFgfpWHe4aOamFiYGuAeJCShH+ah29obnx+hZibo5aYj5WbjoF5YGGMo5Odm4qBdX1+kMvGdExWUTxMbW9zhJmTjJy7pKOnu5t6j4F+koWQlnl7dnmMmqalo5eXtbSY1r+gn8b82oRramdviZt6ioqPs8DNypSUdW1qYi8nZGRQXUVJUV1laW1hbWVtmaGBlJh0hIR0dKiAmODwxJi8dFRcZFRQgIyUeGiEcHBwaX15YV1JOU1dcX19fYWJeXVlXWl1dZWQeHx0eHCEcICAjIR0eHB4hIWRobGxpr6u5uf7///w///OwpuLgIGBhn+QdHFqe3t8fXZ6g4SAiZaKc1xYWYJ+a3R0gXqCj6OUrbGef2eQsO3qtqu30KF1jparvKSNfnqPmJR5gnJ/nLiZfXp3f3B4hYl2a3d4gJmllmZvY2dofIV1eW5ybm93Z3OInHyUpJl9eVVNZnJSRm5nX2dre4uYsMjY9Pj//////+HNvcHh5dmpoZaSoqaOhoZyb4eHj6uzq6ubjIBwgIyBeZGBfXF2jqaagm9fU1NjfGhgWGxpcXVteYWSmrKyjm5ba29zc1xUfJjc/9z///+sgIBktLhFRXWFiXGBgXmIlKS0sMDAiGxsbGBkXF9nf4N6cl5iZWldcWhcfGtnY4+GjqKloZmJbHBoZGxgWGxvTzQgX5Gfo3l0flJIVWRgaoN1fIuOiYJ2Ym1xdYB3eJCOdGl1b2dsam5ldJOxvLurjnh6dn2ev5uKal9KOj5WXF96jKmRn6+NkJCRdnJ1enV3fI+cf4mLlrKoq7Hi0aOsppOTkKGXlnuHoZ+JipaMkpOM1NmGzf/HkaWSfntTUGyJaWlZTmJWUmJyal5qfn6SlY2dtY2dqaWp2dWJkZGt1dmlXVlROXmBjZV9eXl1gXFyipZiWkJGPkJeepJ6eoKGel5ain5qcXGFaWlxdXlpZXmBbW11eXl5jZWNqrq20u/74/z/vLXh4urP39SUhYqCi3R1fWpvaHR9inJzeH2Jjo97cG1pamdzgHmRho630Kilsq6DeHyRnZqDm6CUhW56k5OcnZVyb2tcVWmCi7fM4Mmiqp+ffHCJenZfZ3R8laF+Ym5jT2SAcIF1Xlp6alt7g4uIgHx4dHF9XVVeZlJSamNjg5vD49zk1P/s6P//3eXBpYWhyd3O4r6yloaGlo+Pk3dzj39/gIScsLCQeIWNfYl9kZqeioaaspdrV1NXVGx0aHhpeYFtdWV6goaGloJ7g3t/i5C4mGio4P//0P//zIWliX3RmU1phX1xbYWNgaW1xdWRiWlxbVRYWFRUYGRjc3dfWl5aYnVtaXh0aGhvh3eOsp6ZgVlZaXxkXFVVVEgrNU96jYmijI52b29gX2RwZ29+h5uBeoZsbntvcHqIoIlvanNsdXR8eoC24Lapp5yRen9uZmRteHJuYmF6QTRJXWpzkn6goH6Il52LdXFzbmh2mp+co5yyyMmqpsznx6+pkpuOiYiBbm+CfImUvK+33+H//3TKu3mGepeTcGiNjYVialJmW0tfc3trZ2+Hi56mlp6iqpqelqKyxnpqfp6qzq5qSjpufoaCbn56enqCcmuHg2NfW087Q1N7j5uPf3NbZ3t3i3NqbnJqZmZqaXFdaVVlYV1mZnaGioqKore3x/v05LydwcGustPX3KWFdoODdGltbnNwcXFyb2dwcWWKj4+MiXZ6e5yIlZ6Ki9D89dK6f3B4eYV6b4eYmHViYneHgH19doOLYFlVcm57oLDJvabO37iYfXlaZmt3hHSQdXFaYmdLT1xkdW1dXnJeZmN3h3+AcGBoYGFVWWlmZmpyboen0+v///jc0MSxkcnZnXlhan6ers7uzr6mk4t7e4+Lg4SQjIBwjJyQlZGNgXmGfpKSmoqPm7u/d29YVFhcbHVxbWV9bVpqfnJygoeHe3eHh5ispKjEhJSk+P/NvbmJgX2FjbmdbXl5eWlpla2Jpd3pvZVxbW1ZVV1lXUxsXFiEf29PX2aCcm1lcYV8fGB7h5fGknapbU1NZFhcXEU1HChIW3qDlZyqmHdxaF5WXmRlcICQjGx4Z2Bham9wcoOhjW91d4GKeoKNyv/osZOXjHuEa4hzYnFxblpio7pWPjhIW3J8lLuUg5ielo1+e4yFaoGYobCzn5y0rouWqbGappOGhWqDcYiimX93eYOWq5jx///DfW1qdmt3eGSZrY6Gjnt7W0toZGx8eHB8dHuTc2tvg3+Pj8erl39fX3eHd4OPd0snY4t/f3tzh4N7d3N8dHhscGxcQERYUFx0fHRsVFRocHSQh3+Da3dvY2pqcmJiYmJaXl5ifoZ6m4+Ti6egtMC0maGxtqK3w7S0nYqCe3RsXW5eY1xdaWpzYHB1bnZ7hIiVno+bqImZmo9/lLXNzq+PkI2RnotnZHRxXlJzc2xpXWJfj5BsdX6Ck4RwfYmejqvTyLSNiXJug3OIiHyBgWo6Qj8vYHBwaWFlZlZicmtfe3NbZGBgZFlxgYGGkpaWp8/z/////9CYmZGVhYGCdlpecnqezubr27ubg3OEeHh4oJiIiXl1kY2BkY6KioqWj5uji4ODg4hwXFREVWllhX15ZlZWXmJua3t3h2t7k6TAsMCwnKSFjZ2l5cGdpY1hZXmNtaV5hX6Cdn6irn6eus2xiW15YVlFUWFJVYVQVFBUi1NTZ6KamnlhaW14cISHm59qcnZxYU1dSVA9MTYyQkdObZeqmJ2Ia1pXUFJcW2pmbIdyY2xgXmJgZWVxbWZud3qIiXx2n+jzwJ2IeJGAd4F7kXNvhYFwSnu0fUxcTUdFXoKurI+gr6CWnZ2UnryKiqGjvMymobKWmqKulISXnoOKj42BfYqOgoB1kYqPaZKadHRiY2NnY2RZZZ6mo49/dGhkVGBwdXF9dYSYfIR8ZFxcdHSgzJx4UEhUfHB4gHRkPFBwaGhocGx4hGyAcHmFfWlpVVFZUUlaZmFdVVlRUV1pdXmMkKCkgGd3a2NjV1trb2tjZ3ePk5uTc5ScmJyYlY2Jrpqmu6+oqKGdioZ7dGVVTkNIZF1ibl9MWXl2e390hZWum8jcxaqGg3yMiaKPh4yZxcanl4xkWVZSU1tkWW1ug3+coImSiod3eHl5eoKLn5OUqI2BdnJ/h5SQjI2BZkY+NzNzZGxsdW1tamJmamNnZ29fbHR8hJmhrbK2qqrT8//////EkIl9ZXFxXlpiVlZeb4ury9/rv6iEcHRwgJ25nYWJeV1ieoqWjoaXj4+Lj5N4gHxweGBRTVVdaYmCXn5iVldTa2d3h4N3cHyYuNS0sKGFaVVxeYWJkZmtjW1qfpqqjnp6am6GimpyeqKirr6KfmpSRkZKRUFVcV1BSGhwTFd/n86ibmltZYmEdGyPb2dmUk5NTTovMz5RWEVJSVRXZGhpf29hZFxYUlFrfGZrW1VUZ15mYFVeXmtrd3yUh4p4f5SboJB9h3uBcoV5gol6bHuShGJmioRdW2xoZU9DWoGSmaDFx5yr0tfF1ZmNkbLJrJ6prKe4wNPFt46Dg5CQgo2PlId/k4eOnpCJhnh3dGFpZGhcQXKSg4ODfHRhaXFxeYF9bW1xhX1tWW1haWWFda2hdVlVXWGBZW2FfWl5eXVlaXF1fW1ZaW1xfn5qUlpqZk5iX1dPWmZCSk5WUmJycW11fYl4dGxoaGxgcIiEdIyAjKikrJB4hIyYhY19daaenpuTkJCwxa5+g4dsWTo2OzxRTUpXW1hhbX6LiJzRwqubiKHVpq/EkIl2hn+YgXWOo6PQrWVORktcVFVdamt7gJCtupaHf2xcZV1iYneLhHyJiW56hp+fi5yMfZVpRj4uW297eGhsdW11Uk5qalpfc3uLlLC80dXF4f/ewrvPy7+ojHB8gXFZaWZibk5OV2t7f4ufrLC0oHxsfZ2dpb2xin5+Ynp6e3tvj5eHiICEhIh4ZWVpZWlNUmJ6dnJaX1dbX1t/k4SIiHh8dJykqZV9fWllRU1hgYmClop2dl56opZ6empeYlp2amJ6kqKWhn6CVmJKUjYuTlZJUU1dYFBQXHujo2pKVllldVxsZHNna1JmUkU9NjpWc29lUlFkfWpWYlBjX2hsbmZWZHd7eXBYYF9tXl9eUlliaoSMqJyBiHqGfYBvcYxygXlzb3yLdGBvnJ5scId1ZmR2cnd7hWdZb6CnturUkKrq06KlrqyWsLyrnqC0r7zJvMGzqZF/g4SHgIN/iYOSp7CUfG5rcG9vfWVlXVVuvrNziHx1bWlybmp6fp6CamqCamZigmpqeoKOopaKcmqSYmaSjqKmxsaunoqCco6edmpuYmdjU1dLUzdTX19gREBTV09TU0tHU2NiXmZuYmF5dW1ZXV1UaHiQrKSUoKisiHmBfYV1fXZ+jn+Pf4CIfJWZfnuTiHlVNjM7RF1WRkdgdHl+k6+ooa3a37yAea6ru7CtpoqPmJhtXltvnLWlcmpjRDxNTU5rg3iIjaaaf3tkUElFQkZjc3x0aHWFcm6aq5+fpIB0bU06KkJnc4OPjISIgYlhVVZaan6Pp7fH2Oj//9H1//K2hpejn5yAlImFcVVeXl5iP0dLV2t7fJCIjJiZgYGJnaKqwrJ2fn97c2tnc2RkeISQhH2BcW11ZVZqcmJSanZvb1trZ3OIgLzIsLCcfHh5jXl1jYl5aWJCUmZycnpqampybn6OopZ+al9rg3d7b2uPf2d/g3NXZlJGPkY6Pj5JYV01MEhUWGdfX1JWUlVRPUxYaG9fW1pCQl1tanKOiox6eXqKhHN9ZmhlZ3qKcm55fHJ8b3xzfHFeVFJXa3N8iJKOfYOAfV92dnx0e3uMc3h1gIV8Z26Ef4CgfGB0iIqBhpiqfn+LbICftJyblM+mptDQspiUkqGep5utu72dpJueo4mEi3WCg3x/iouunHdqgXdzY3yEWlJCeoOzpIiJfW5qanJ3h4OHf4OXj5+bh5Oni4uHm5OCkqa6opuvY5ubd9P/97ero3uDn5+Td29rZ1hIYDhEMEhcTEhISFBISFRYZGBcb3Nve3N+clp6alZRYVFxhW2FdXWVraGVjX2NfoJ6bm5/l4+IdIiZnXaOn4x8iW5ONzhEYWprc4SlpY6zuKChjqermHV+vseYsamSi3SUiW5TT2R1gYZrc3RkUVpeW1+IhX2CfneLZFldaWJqU1uAnJyNeXFuWoKnh4uYhHRVQTUmVl57W3N/fJCYiXVxaXKWlqrX1+v////s1cGxppp+i4uLgJCgnXFNVlZmSk9fV09YWHB0cHyBfXl1dn6OipKPe3+Pe2dobFhgZHiJeX2JgXFmhnZmenJyW2d3c2tfTHiImLDA7NjEqXVteXl1hXVpfnJybl5aZmpiXl5ual5mjpeHb19vg3+bl5Nre4tfY3Nza1NPV1dPQioyOkZKUTEpQThIRE9bU1ZGRk1ZPUxUZG9jVlJWlcGFiKSspJyljrLghrO3nJx/q7KlpZyrpJV/n62ceXZyWltrhoZ7hIeKg4NzYnJieWxkfptzdXNzc3l1bXNqlpJgaHuDg5WdmLGAcr1oUWNdbpl/l5ShvMqkj5KUpaSVmKKpsqyOoJOPfo1+dImFeXWFj6WCeHOLdG11cbBbP3t/kJCBhXqCbnN3a3uMjJSUnJiovNC8qMOno4eXl5+nu8un//9ja09nk4ysmJS8jHyEhIhsWHRkTVVJNTU5RU09MT09TUlBWVVNUWV8fHyMg4e3t7OCRkJSboJ+cnZ+jpKWjpKGjpaipn9re4eUqKiEfYGChqujmIGRdmM/RGFWcneUtNnu58fQqZ6e17y9oXantKChgm9wgIF6U1NgaXFyZ190eW12anOQhJFxZnJnfHBhXVJWYmdreGyYoWl1hoZul59/a2hoZElJJT1KPl5XW1d7fJCImJml4cWuvur//////MyxlaWyrpKDg3OEiJiNaU5CUnJbW1tMWGRYdGVpdWlpdn5ydnePe39zj6iAdGxwXVllfYGBgnaCcn6Kf3N7c19LV4CIaGh8lKy01dH94aWZeX15bWpumpaKfnJ2cnJyXoJuY29nX3OXk2Nfc4eHi3t/k29/a1tnU29XS1tPR0NLNyseLj4+LS05MTg4MENXTzoyNjk5VHBka2t3knLKun+4vMa3mI+S9//k28itqIaat7q6vrXAqHjF6rmlinJ/bXmYk56qm5+Ye4F3YFZsYFtqh4V+b3B+gXWHZGyUemhweYx4j46Op5aaz7JtXEprjYGLf5CciX+gnJihmJOcmqKpoqCfkouBjYuEjYyMg5GcgouKdXR1dWZvbzFzi3yUiXmKknNzb4B8hHyEoLDEzKSs5JiMoISIkISAoKCg0Nz/5ERETKR4aHCMuKCBaV11gZV1YW1pSkoyJjI+OjYiOkZKPj5GXk5KZXl1gZyosMD/v//DVzNLb292Yl6Smq6mjoKHc4ufi3uEiIyUjY19eoJ7h5yYiY52a1xYWV5va3yt6u6/oKCFhpu8wMHGg4OgnX5vj4yVbltfVFVeYmNgZHVlYoeHkLCxubKfd3R0YWliSk5TS2xocIVlXXGCgn6Xm5dzaFRINBkVQUUyTlZed4eLpKywrKXJ3c2yzvLT89PAoICFlbKujpuXb1xwgWVRUkpmV0s/SFBETGVlYVldTmZuYm9/h4t8kIykrIWFcXV1aW5+lp6Oh5+Hm5eXe2NkXExgbHSIiam5ub3d1eGNfYJqfmZqYkpqfoZyWnuTi4N3b2NjV09zh497Z2tvc4B8aHh8dHBoZGhMTFBTX0NLQz8zHxcWFjouKTUlNUhAUE9TVlpCOWWBfHB8g7PGoopyqvepiJOAhKPp/8+2uKaNn63VzLCjrKeGru7dssCCdWxRhJuhoryprK6TondeZ2ZdZ2N4dWxiboR3dn5qjJKQiG1th5aClJOJjrbMunV6dFZdbXFwf3l/jaCQhYuOjJ2UlJ+jmpeSj4uMjY2Ujoagp5KCtpBkbWBaVzZGZXxwjY2SgpeHf5yotK19hZ2hobGtna2thZl5bW1leXmBmbG1yY0dQTmBlZ2BfaWdZYl5XVpiWm52glpaUkM3Iy8jGw83RycnT0tfRkpabm55lam53f/c7KyUaF9zZ2NjU3drg5OLf3dvg4h0dIB8jYGFhYJ6g3uIeHV5Znd7YGViZl9sgYGih4eIeWqHi6zBlnqDiIWGd29wcXp3b1hJWmZHaIB1coKDl5yNocKqk4OYgIFlQjY7W1NMZHCBdX2FenJmepeLc09jTEAsHFVFPTlSgnqKn8fP29TYoKzRybmSmqKjq5d4aHF5hYJqg3tsYFhFOUJKUl87O1BENEFFRUlebmJWaltjc4N4gIygqbHRrYF+enZybn6Pj5Ofo4yctKCIeFxYZGlZiaGx2dm5knZmYmJ2Zl52empaZn53a3t3f4tvb29HQ2NTX2t7m5N0YFRkfGRobGRsaFRQXFA8NDRYSEw7NyMbHxsKBhoyJS1NVFRgZ19TZkZynaXM8KSPu6t2nn7I94FtiICFreP1jX6rvcbHpayehHqKlJKlxNXClnZ1dXqCl4iAm5CLpsSzaV1odnNwfHJfbnZ1d3p8dpClk452cnqQooCWiniYvqR4e5OIa0tZWlpubIOGg3Z/gYF6kJiWnKWVjn2GjYmJgoiVjIqbhqG+mXldZ2M4PWiAdWFpgoZ/f5icrMnx/62aqqKioo6GinqKlnZZYWlxfZGdnXmZdS42YnZ6goKCppp6oqZuVkZKY2NbT2c/X084KCAQCBAwKDg0O0tPS1NbUmaCioF1walViMiQbGiEdGhsdGhwdGiIeISIZGBoaYF9eYqKdl9rfIB5eW6Ch3R9dW5nW2yBopZ/fHVtdo+MqZ12j4iBhoJ/gHFyXltcTVpaX2CEiYqSr8DEwa2ahod/lIBxaVJOQ0dXaFxgbVVhhX1iamJ+h2NbV0M/PCAsdG1ZSXWRdpa+3+vj99i0rIh5iYWKmpqje2hobXWVhnpra2BQSCE1PjZKMzNMTFxVRUFZVkpOWldrb2BsiHR1fZmRmbaebn6Ga2N3i4eUqJiMgGyIlYV1WUlZgZmlutr+2oJ6gn6KmpJ+f29nY2t/h3Nzh4N3f39bU0dbUztUcHyAfGhcYFRcXGRgbHR0ZFxQUDwwGCwwPDwkLCMbEwMSJjJGWXV9dGh0l1tPesLt/+3/yGB7b2aaVn6dW2J1aovR07l6YnGW3XxqanRzfIyNfm6EgZycgYOsjJCRhnZuaHiMpJpmY2dqeouNiICBeGtqfWFok4lpZm6DgoOIh6mclKSstqyeoaedem5dVl9ifXpugoJ4gn57jIeHjo+Pj3p1fIF5dpSZdX91hpZ8cF9uS0pzg3h1gm53f5SElKGtqaayloqioo6uspZ2dnJuamJmdm56ipqGgoIyKmZqalpubnN7j4Obm39jR1NXX1RMUEhURCgoDAgUEBwgJDBAPFBQREs/U2NyfnpaQXW5yZWBcXx0bHx8eGRoYHCAcHRZZW1tdWpqdmZvZ2xohG1iWnd8hKG2on9sWVVqf4RkdXJ3jJSRjoeIiH1ye3xxcWpnWEliXj9YZVl6f4+4vOHutn9rgKCZbWZeSldTX2hgcG1ZWVlhXlpaam5eX1tHOycfJGCIcGhpocnBrrqurrfTw5+cfJSJjYWOnp+bh2hwhaWiso9/YEw8LUU6RkdLW1RUaVlpZm5WUltbU1dgWJCRkYl1epKamndrh49/Y2CIjJCQgX2NgXF1eXFmbnK2ws7e2t7206e7r7vPx7u3q3uLg4OLm5+Lh4iIfFxURExcUExkdHx8dHBwbHhgYWl5hYR8ZGRYSEBEPDxUWExAPCsrNzcmLlp2fZWJVKDEJ2vK3srp1eB8UGdbi25aV4ViXmVndZajfn91h5RwS3dsdWmIeHBhZmV1g3Jup7FykYZ1Yl91fX6Dh21heXWJlpesn4eMfWJdUW+KcWFphINtbXV5jpaUmaG8s5OirpyRenVdVllpdXB+enN+gHuChoiRk46Rh316dGdxeHdqdXJueWuLXD1ZlpKAiIV+g3OMnH1teYaWfmZ7f3uDh3ujw6N3d2uPc2NXX3dvZ1NjZydXf29rZ3t/e293i4d/d1BQUExEUEhMQDUVLRUAAAUNGS0xKU09RFA4TFQ7T1dPalJmor6loY2NlYGZkZmNdV1xZW1ZXV1xbV5iZm53T3NocGxlUVJXT2yBocbHr3xZUnJfVG1ygoN8gXqGY3BldmtwZHVqc1xVRU5fVEFFUmtviH2NoqqLa6CgpY1yfmZXY1tsgGSBfXF1ZWliZm5mXlZeR0M/Nztjj4DQzKTc+cmhpaaGnq6ng5usrKCBeXFyep93ZHR5iZ6aj6OTYFBNXW5mY2d4aGB9eWpiWmZjX1NUXGh9dYGdknpuhodzg3uQkJBwaHGJnXVpZWpmhpayppKelrK30+PX3//j4+evv8vb19PQsIR8mLTQyKioqJyUfGxgaGhgYHSEkJyYhYWVnYVxeaW5naWRcVlVTX19gJSIZExMNCtnV1dKTkY5TW18wJAfk5eipn15dWB0jId3c2NnlXpjX2Z0fJWAkn+cfVFce3iCi5N7eVpoZoeKiWt6bXd6Yk5VaHd7dXV4b3OFh6yWp7e0p5SBYUtYeHhnZ3eEiGlwd36RlpSbqZOalq+oj4+Rn35fWlJgbW57g2Zye3R4f5aNh5SdjXt0dHBqdIeEe31zj7mMY4aVooGZmo+TZHyhiXJ6cl9zg393d3uDc4fDo3uXh5ujf1tXX0dHV0MnY3NfY29fg3x0cICMhHx4cFRcUFlNLT1RLRklEQAAAAYKGTk1SUUxaVlQVEhwd2Nze4Oeora2noJ+ioWBcXmFcXV5fXlNTlZqYm5yc3djbHCAfV1iYk9cYIGGqrOIiWFKU2BYZWp3hICVfndobVJiU1hZXmdoZFlOS1RRWUZXX3SFlZqCh29wlJWhimZrX2NYfJyMhYGVnYGBaW5mZl5aVlJCSktbd5ODp/v4xLCotJ2ViX2ejrKbl5+7mHiFaW5uclNzYGh9dWp2f29gXHFxempnW3yYdWVpcnJjZ2dbYFBobWl9hm52j4N/j5R8hHSAhXV1YXmKmm5ibo6ms8vnv6uvu8Pbv8PUtMTYzKiwwMy0qJScjICQqNzYxMS0wMyUkJCIfJSRma25vdG5qb29pYGx2fHRvamZeWF5kcXl////eDg0SFdfd1tOPj5NZYVoJFx/h3Z+in11kMTIw4d3Z29+d2NjWIibgaGjlZB3cHB8i6qoj3xxYmOCkqmnbFlnfX1xSmJzgHiIf3R9f3yWm3qgo56liolYRXF7aGJ5gXdnh4CMmaepj5yYk6imsIeJja28mG9iSEJKXGRzdXxzenuMgo6Gh3Z+fHKFi4GMpJWEbHedzf//e4eXhIqTk3BkYVleal5fX2d3cHyIeHRohKSQmKSwuNzYe1dzU09bL1hwUFxQWFhoYFxYZHCEhHSEaUlZTUU1SV02Jg4CAAAAAAIaLi5GUlFdbV1haHSQjGiPk5+zr6aiboZ6anJucnJ+enZuemJaVlJjc2tra2BscHl9VmZXS1RVeYZ3e4x9alZTWFVeZnd0cW5fa3BVYk9UWVVSX1xlcl9geGlqX294mZWWfpOXlHyBhYKOc1tbVFxsdJWFgY2FfX12amJOVnJaXmpeaoaqs6fPz3NjZ1hkhIiJiaWhnoqas7OLgICVgXpya3toeHF1cnpvT2x0fY6il4NobHBZVW5uZmNXW2RwaGFtcp5+bn+Tg4SQoGR5gX1tbmJqWmp6f4+Ts9vfw+/YtKzAzLSwvLCclIyBmZmFkXGZmaXFrZ2RqcG5xbHh0Z29raG1qYnR5dHNyc3Rzamyfp7KydnlvZGFgYWN4fH//+lZNDRIVH9zc1tWak5JLT2UgGubf3qGgYXV/9C4g3tvd3ZyWFp2fZd+nJ6FoolzfHNzn6yAaHlmZ4CRjn5xeIZxfWV2eICbj4t+e3+BdH+Mg4OBi4Z3ckhheXJwhoV9c3ODgqSFgH2AdnefpZ+WmaifrK3Nnnp+U0FlZGaMh4KdpY+IkI+CbHZsan98kajRv3xgVGSmyLptfYWNl4uMbGlpUlJbT1NTdHhscHRocHRweHiMjKTEqJigeHCAaExwlHRYbFhcVGBUUFhVYVVpaYVdUWFJTUZSXjIyHgAAAAAAFiIaTj5SbnqCZVFZXWxkXIiMm7+vm8OTe3d2eo5+enZ2coKKeltLU1dXV2BkaGx1dWpeU09MVElmamtYaFliT09YYWJLXGhdVldUZWpyb3R5alNkWVqGa3x5bnuDmKnBwpZzjJiVjXl6goNjZ2hscHR5jX15cW1hWV1mblZmdmJucnp6tta2koKLZ1tLV2NkaGR8lbGZhoaOl6OTfIiNhX5+e3N0bXmCemtTZHRxkp6Xl4RkWVVhWlpTT1dkYGRlXWqGfmt3f4h4YFxhVX1ubmJiZmdnf4uftMjE/P///+DAtL3RsbnFlY2BgX2FmZFpeY2ltbXBhYGdtbm9ucmplZ2dmaGRidrS2trWqpqOjpZ6mqaiur6Wmo6Cfp7d3d2pYTU1OExorKujl4JeRjElaaRwZH93inp+rf/9tIBvc2+KjnNbXHx2l4+ge2p9e3VrYmlxfWZ4hH9/hqGNfHZ0f3qQdnBxm6qgk4Bxb25yfImNe4CGiWpZZXV5aIiAi4+RmoeUj29ygIuMjJ22xZ29rKCdkqeNhKaRWXRkUnZ1hrGqoLykqoBubHJyhm+TnYlpYUxPgqGWdX1zfo6mkKCFZXpuV09DUFRscHR1eXFtfW1ldIyQtKycsMCYeGhAfJiUhHh8jGhNWV1ZYVlRTWVteV1RRT5GSlZGPj4mDw8AAAAHFyc7KkZ6dmZqWllhUVFgdJR8jI+fp5+De2t7d3d/c3tvh5ODb0tPQ1BQXFhoWWVxYl5HS0hFPV5TT1RRUVJHVFldXk9kXV5yg4yJoqeglYaSi3yNipNwdVlGV0xcbYquq4yQgX1uXoqjn3dQVFBhcYF9cWVZSVVhZW1udn6KbmJyYm6uon5iampOSl9XW2drZGBsdXVtfXJyh39wbGxpenpzY2RwfXViTzdQSE11gpOPeHx1UU5CT1tLTFhgZV1mbnZ3d3NohIBlTVFyfnpma3uHg2x8lNTQxLXNybXdxa2hnam5rqaWjpKKeoZ6foaWprLKusqOhp6qwr6akpJ+ipqmmqKywp6yupaCin5uc3OLnq6ippqyknZqlpqmllk9SV1ZaYTExLuzv5JCOnl9XWh4d2+DjorCrZmMdHB/a2t7Z1dkaGaaiIB4aXuCdX5bfImBhI51fXeByciFe3eElpySdnF/maJ/d3V1b3Vzfnp6d3yKU1F0hnRognmHf4uLj4lscXF9fISgpsq8urOblpSLnq2nu+O2qrlsTmF+gniLs5mMfmtteo+SfIx5Q0E8UH6clIeMjYZ3eHx9gWlWVnNXQ1BQRGR1dWlpbXV5dX15jaWViYmUoHxUGFyMgGx1eZ3BaUlVVWVxXVVZWVFZUU5KOkZSUlZWT1NHPy8nIy9LNw8PHzdCSkZWXlFRZWV5kHBsfIiAgG9zd2dna4Nrc4efi3uHYFREUExgWV1hWV5WR0dEUEVBTktHQElaSk9gaV5aY4x9houcvLG23/+xireweY6it4hZSkdARGl6dmdncHV5gn56e7ObcExUSV1lcWlpcWVlhZ2lqZ2tqbWtgYVljXFpbWlhXmZmZk5qc09TZ2x0cGF1bXaCa3eAfHF9dnpvY3B5bWJaNzAkOUVaj4OAiIFZTj5bV09IZFVdTWJib2djaHhtYWVWXn5ye4OLqJSsiISBkaGFkZ2ulpaWlo6WqrLCtpOTo4tve39ze4env7vP17OPn6O/u4+Hh4+Xk6fXx+fDm5t/c4OHa3NnZ2Nvc3ujq7ebb3ZuYmZiUlZyjY2BncjIyMOfVz6WrqWJbHyMf4OXjn5daXGAdGxse39vRGtiYoOSj6J3foSEcWOWeoN4f3N0cZK7onmSiImWlI6Cd3KLkHN3eHZ1cn2Ff3lna19hdGyBf4aUjoeRo3x3dXVzc3d5iaO/0aexpIV6fHp1i6Cop7LItJ9ZU1tZY191b2BncHJ0hK2LcmA+MEt2ioR/j5CZpYhtenl2lm5fl4RYUFhlbXV1ZWV1eXlpkYmVsb2tfZl1WSldfXWBTUVZhXVVTVVZZVlJWVVdYWJiYlJWXmJaUl9vX2N7c2t3h387IxMHAAM2Qk5aUlZZeXFpZXB4kJCAfHRoZHR0bGRocGygjGxYRDxEREFVaXFqZk5HQ0hMTT5GU1hUWWpze3iNhn97lJmyu8jt3vP/5NGit4xpepuIXVJeU0xJVXp3c2hkXWFWYnuDm3RUVFVVVWltaX2RiZWpydnl2fX/3dWtgbHVsbHBqYWBeX1yZnJ2TkNXX2tgaGhtcXJ+h3t4fIGBinpvdHBxdmZDMzAxPWpiV2RkZU1OVnd/cFRgTUlKRkdbX2hgbWVlamJad3N7nLi82NWZfXlqanqKjoqbp5t/c4ezq8Org4+MeHRsdISMnKyoiJysmIOHi4uHd4eDk4efr/f3/7+vq5N7eJyYgGRocGx3b4Ojn3Nbd2tnc2qOrvb+mn2l4di4sHMjc8LCrqmNiICAh3duVlphZVR0eFxkh1lQWGpzfo+etHh9gGVZi5tWYWNramlndIdzhoaJdH6Fdn2IfYF1b3B4i3x9foGGf4BuY3mGe4OMjouNkaqag3GLl4F1c4OgnqmvjJCGh4WAh3BvipeHhZJ9fW5rblBLTWNbV25tYHx5cWlnQzVRbn1wb3aFjIqOdWp6coaOX2uEdGBYWWltdWlpYWaFgV1phXmN1bFteW09cZ2ZjYl1ZWFtYVFRTVFhZU1FQVJiYlpeam52foaTj5eDo6eLj5Orp3M7JyMXFyM3Wk5aTlp1aV1hZWF1fHyAaGBcXFRUXGBUREhIRDQsMT1JOUldZmpaV2NcXFldZnN/hIWFhp+gwNnSs3iJoaqvzOHCu9jFnouYlZWGf2RBMktQSGluX2dsaGFpUlZPX2NQUGRdaV1xgY2RkaWxsdXd7f//8eXd0YWZ8eDM5P//3cWtxbmdhY6GZlpXW2doZGBldZJyd3+EbGlZbntjYF1RTj8rLDA9ZlpbaFRJQVJuk6uEUFVRYl5KY1tsXGl1cXqGe3d7fJCsxcXJrZaCcm57Z3OHj6OchIhwdJCkpJyQcGh0dXWBiYikwKCAkHhsdHiAcHR8fIiMqLTEzNjgwKiApHx4gHhkZGxodIhwaGxkdGxzg4+Po8f6/9aChrnR2cB4MEOPm66uxaHBvIyrc1NSWl1RXXyYlHB3bGhvbYWBh6SOZmZ7alx4XFVcWFtmaWxqdoN6aGdmbGR2d356eHx9d4GioZuFh3+FfnV+gJORi3t7jouXqqafj5qilX+AhZKdl36DfXiEi5KQeXqNkpKcjnyknId5VlhQSVxpdIBxfl5XWlcrU312Z1xzdm5/g2xhYnF+hntna3xsbV1RXXFybnJmXoaGinqVcY2ZbWVhQV2ltZ2VwYFlcWVtaVlNXV1dXVZKYnJeZnKGlqKys8O39/+bi5+bl5vLk19jc3dbR1NXbl5KboZyeXFtcX11eXlxXVxUXHRkWFxYMCUVGSU1TTE5UkZWSkdre4iUoa6yp5+Ysa66r8DVzerjjI2ir6jIrZqPfG1ug4R5cmdgbWJGZ0hNXnJ3dGhNXUZCY1NXYFxgaWV9hZG1yb2xwb2tyd3B5f2xybV8bLzAnKDE6PD49NTI3Nm51cWKem52f3eHeHiJfWqCi3NgdGFualtYWF0+Pi9APFluWldfUFVNUmp7f3xQTVluYmdfaHR5iX2SoqOTj4iMrdXN4dKSho+Pg3tQaICQkIiIhXFZeZmhqYVpYWVlbX2JfYltfZWFhX1hcXlxeYGJmZm90e3V0aWRdX2lkYFlVV1ZWWVheXVoeIR8dIyYlM/3////h56OmrnNhThclJebkpaeja251NCfd2taRklhgVxsbINkc2tuiZOPhnJ6b4B+ZmhfYF9sb1xyeG9fYl1faWpdc3J3gXt7h4eLl6a1spGWfqFrsayZtJ6Mi5iGjJm4wpaLgI6DiIqYoZ+bho17dH+Sm5uajZSqqYaAlo+GinpnZVdca3B4dXhlREZEPVJ5dYFwanBscn57YV5XWmNrY1tgeHRdXUlZVlZmYn5uboJyWo6Gdn15UUFlhZ2NlbGFUV1hXV1VTVVlYWpeUlpugnqKjq6y0t/n25+z/493i4un2+uvq7PL48enr3u/gmZ+po6Wnp21gXF5fZ2BfXl1dXV5ZVUxRUFBOU1ZRkZaUl5jc5OwxNXh//Lr3KSpsqeXsL3Ow7uwmZavoJ2Wf4iYcYqLgHl6d2xVWldsXWlaS1dMSUFCIjs/V3iIlIV5jaWhqsb/+rWxta29xcWhscmxeCRwpJSEkKistLjE1LSktLC5taGlopaeo5+joJh9dWpuW1tgbW12Y19YZUk6Nzc8OU1qZ1NgUE1WTl9rhHBlbXZ+X2t4gImllq6Tk3iAfH25xdbu0oOTh4x8YExdfXF9lZFxdoJuhpKqjnJial5WXm5yioqCqpaKfmp+cnKCioqOkq7O3tqeinFpaYWNgnpucmJKXV1RbWmJnXmhpKzY/P///6uTk3KOppVNXaCkpKd/jqKSra3MxLiTe1ZWWmFhRVFceIead3t7i5KDgndaeHhvj3hxeGt9cnt6XFFqWGFtZGV7eYaXk5SOm4qgqdTou6CFrofMp5icoY19e36nvbSykoyMioeWkJSfraGOjZCEfYyNnIJ/iaiXcXOAfnWEVmdkWmRjZGpnYWldMDxjaXRpaHNyZW90dGZWWltPX2tfWGhodWFdWV5OZmZiXmZueoJeYm56fl4xXX19jY2ZkWFldUlNRUlhWW5eZnJ6fo6uspaCosrXy///68+fp6OAmNDgzOTYtNTw//P329vTq46ewsbW3u7+6cWtuaGNpb2lpa2hhWFJVWV6goJuVl5ee4uboOTw/////////72Gd2h8kaa7vLSVjpOYhYZ3eJWGf3BxdnuMhF1SX3RpXkpXRERJUlJHS1eQkIyVsb21zra61vbWpq6lpaWpnY2tlXw8TJSMhICfo6ebh4+vq5SgrLCQpbmxtcre2t/f5LB1ZW5eY0hobVlqb29kUUI+P1BEVVJeU1xATWJeX2NweI2RooZ3gGSBiZKKg3ObjICBiaKOlqd/Z3B0ZHlhSUlOYnaahmJua2dzd4d3Y1tnb2Nna3eHg6e3j2trc3t3f4uTj3t7orq2knKGbnJ+koZmenpqUmpeWlpyaoadqfW5yfXVwOTYnKOXb3uCVmGtsaCchIOTkq6qrbWooISLb15mamFtaWFsdHh3e3KXmlpeU3aFcJStgYR7dYN5dHFUX1ROXGZucniAja6zwrCXj6+04MalhXiNl52DdHOMfnl3j5+noJ6TnZaMiqebhZaYiIGLlYN1hoxzdYF/dHpyfYOQdmRUYGZjbWpcV1ZWVjtFcZmHWF9zb2uAjnpwTVpaU0tATGRcVF1lcV1iTlpGOj5GWlZagmpKUl5OLlaCfW19hXFtfYFZST1FUl5mampyipaiuu7y0pqSq7OXo9fbw9vcyLiwvJyYwLSglLDQzLPP+7ujp6e+tsqunqLGwqq+wm5+lp7OyrquonJeZjZmbm57f4eXv6ycyMmlvr7TwLzZpoZzYIGJjouYrZaTnIh9fn94fXJrZG16c4SFUj9IcGFSU2hwaVlaa3+PoLTBzbXJsZammo6uyp6uoo6FlZ2hhXVkRBh0kIiPf5Ojn4N/Y3N3b4uXnJygnLGtydLi6v//3JyJhXZXW3xYSUpyb1xFJTIvQ0xVXVJfUExNSWJbZ3SUpcnK16N4XGl1hmp7e4SAkZGSamNjW1h0eH1xXUpCOkJTX1tjZ1tjWGhoaFxQVFBwcGx0aHxkhJxobGh0hHyEiJSjl4uns5t7Z2dzc4ePj1tPb19bY2dfT2KezrKa4oalxamlqaiwoKRjZ1tars6xnZyIqKOn1q6OjYWEmJeHh4Z6comFZVU6XWxndZOIZGBfeHOBooCKgnR4dYKIfnVqcWtxhZ2uj3yNorOsnneGlaKll4x1VnB8cG5xeISGj5SQhX2Mnquyno2Yno2NiJGCf4yPjIOMiIl+g351f3p/iItpXm10cH6aimpYTlQ4SGl/jnFPbHdiaYaAcGxsXlJTT0BAZFhZjXV9YmpCRlpKPk5WSmZmckYyPi5ScnZqYmlhXWlpXVFZYmJqbqp2fqLC2srO8t7Cup+Ll4urj4eXsJicrKykoISkqKCImJCQsODQl5ubn5+zx6+GipamurK2bmZicoa6vs66ln56Ul9bb4ufs6zMxKSlrZJmf6OM0Zl+f390fYafn3yRim9wgXaDhG11ZldUXVprgGF6W0x5blJvdI2FcnqXq7z4////+eayim5yepqCmpJuanWVsc11RUQwUHRse4eDn5+He2tfW1tjb397g5zEuJGppdG2stOzkKCVmYJvZ2BdST5DS0AhGi47RElVVkc7SElJVltnbJSpxeL/x2BYUXZ+f5ukgI2NjmJPa1xoYHllemJaVk83NztERFhgZGRVcV1ddVVJTXFpaWlhaXmRhYWFZXGJaX18kJyUkKScjIh8gHh8mKC0iFBcbGhkcGNje4+/u3teboaampGVmaXEqGRAP6e+sr6ZhYSUnK+zjoJydY20kI+Xo66afn1lTmFdXWhkbmNuWF9ddYp+gqx5dol9lKamj5aMjoyRpKOKd6Sgl4uKhIWTmpKZooB5rYdhV4WBipikoIR9hZTburGcjpGglo6Id3Z7iZqGh3lzhIx9cHRzh3qDg3xvd5iRiZl/bl1dTU5jdntkTVdsYFJaZl9obGVdXnNnV0BAXGFhVV5adjo2TkI6Kio+Tl6WQh4iUnJqal5eVk5ZaV1ZZnJycqKe9t6qys7Szs7quqKfm4eLg5uPhJCEfISctKSodIykmIR0gIS4qHSAlKSbj7fPz7ejj6+rn6t7b2d/f3uHg5OLc3N3b4Nvb5CkpLz5/alicn+PoMShfoqLfHGBhoecnZWOh3yBam9kYWJbYGFqa2BlfpKHXGFaW3yYncaqn7uocJ35/+3Wyqp6Yk5+foqebl5ucomdjWFBJEhwhISTl5eXl5N/XkpaWmNjY3+Hj5iEiKy1tZW+rouTiIiFfn5vZGxdSjI/OCkVIjs/QFVSQkNARFFOYnOUwMGq2s9rXFldZl5/iIyhkYJyT1tcYHF9eWpmW1tbXEQ8PDlFVW1tXVlOWmZaRkJiZnZiYl5edmJmhnpmfoJedXmdhYF1scGhjZGRfX2dofWRYV1YbHiAbIykxKx/W09be5OekpKqjYFxODyQt6PCvpKFjaCwpJODemppiaWclJvT49q2qX1iVlJhXGd5amdYYXGAfomKjICQkqioxMeEur2wsZRzdH+Dq5aCfn6GjJuLnaWci829flpajpOosbemdXeLxu6lpoqXmI2Qk4t5fZCoioh/c3x1dHZ+g3JmboOIg3qLmaSReG9vT216dXqBc2tlY3BbXk9UY2RfWWKBfnqDRDxQNUVBUl5SPjo2PjoqMi4yQj4SHkpeal5eam5ybmpuen6GgoZ6rtLe4sLOqqKmtpqfr6ePj5OPo6iYiHx4gJy4wLSloamdmYGFkZCIhICUhHiIkK+7w8O3q4eLk5OHb4eHd39jW0tjc3N0jGhwcHBgaaW9moqbj5zU1a3Gv6uMdYqGj4CNgrOckY16a1BdanNwXWp7eHmWc5ihkoJrVH2lvsuntMiphYmCcoaKVjJDU2tmanaKWl5iYXl1YTUgVGh8kIenq5ObglZeYmZ2akpKa4Nvc398kKClpaWKdnd8gHFhipaXiHhhRi8nJBkaKjcwPT1CP1BMRUZaY4ygobG6h2d0iX1yb3doaHF2ak9bYGR9gXpqX1tbVEw8NUk5OT5CSlpiXlNvPzdLX1tbY2NjY19rY3eHU2ODg3p2eoqaqqaWmo6GeoKOkaWZqWVZbWl9mZV9fZ2UiHxgVGhvi6OnooZ2dlEZcaSou7OTfpalwdCciHuHbm59gaWQlLPX/7vNqXlhWnRhgoJuZ152jnh+jHOErrOrzryqnYakw8jWqHlvepCghnRuc4KGjJqginyXt3tya3mPkrXbpYpreZG0noiUlJ+Skr+mhn59jIqGkYN0eW9nZnFsdGlqZ256d3+Lk3d0aWB/2duZiXxgbm1hYldRSElYaGReeW6KmotIPDQpQT1GPjouOj42KjY2LkYyEg5GVmZyZmZ2eo6KhpKarrqejq62xrrWoo6Sjpqai4uXk4OPh3+AgISYhHyElaGloaGdsaG1sYGFfYGdjYSAgISEjIiIkIiIqIhkZGiIkIh8aFRUTFhscICQkIhlaVF9mXqCjo+z0NTB2ubv7LyRjpeQdIGCi4CBdnNkZWp3gICFnqeMiYaTrMGep3hMWYaOk3eQtJV5cmJualI7S09TV1tTWmpSVlZaTU01NVRwbHx3i4eTh3ZuWmJmbm5qcmpqXluHe3eAhJSRbXJqX3dkdIGVpn+PkGlFNicgGBkWHzQ8VUZDY1RRYVpfY3iFjYJ7e3h5bYaDc3h5eXpbT1hgfW1ubmdjUFhIMTUtLi46Qz9HS0tLV1A0WFxUVFhQYGRgbFhoiIBUaGhoY3ODl5eno3t3a2d7joqerq6Kcm6SjoamfoaJkX1xaVlIZHSUl5OHa15OJk2JiZi8k4ubor7ZwZCQlK9veo6BiYV8lMfPm8K5nYhhaWlobVlWVoGkh32IjbHBr8Xuon6amJCer6h/ioyIq7uifoiEgYWCiIxtfaCAfHZyhY6s1euPeIqBhYOSnZeUmo+dyqiMkX90c4SCdIqFanF9dWhwcWdmdHVtdoGBiW5OeqzDpqqDcGRlXFFcXExBPj9WX2JxRFdnaFAwOTU9ST42LioqMh4eHh4mNiIiRlJWWl52ioaSrrKq2v7///KyoqqCepaGjoJ+f3+Tj393e3eEdHCMfHSAjYWRpbXBpZWxub25iYGBbYGReZWJeYSUhIR8fHyMZFRUYGx8dGhUWGBwZGB4ka29iXV9aYKGjrvDs5y8tdXSo6OgpbLCr4xhUmtffHVua2RtdouAeZKLiJ2ur7DBxaKHUF1lapubmKi1oZqSjnZrU0dXT1NjV197cmZWTkYxJRFZfGBwiHeTh3duYlpmZlp6goJ+cnaGhnp/g3dscHBxZVpia1toeI2Gent8dEE6NxsMHSYSMzxNSVpbSFhdTl9bYHlleod7gHF2dm9scHmOckNYaHF9bnJzb2xQPUUtOjozLy83NDxETEhgTU1dWVlVUV1hZV1pWWFhYWlVUVhYeIyYqJxoXGBka2uLl8Pv/8N7c4+Lh5OCkoqWfmJVTVVtZXiEdGBTMxdqkoZ5jZSQl6Ov2raNiZCIiGeHinZhfYGEtKufwpKVcl5paHhtanVskcOioqWdlaGZmnpmjrSIcoCJiXl9jYixyZ+Lk419dWZyZFqZk3V4bmx/lLO9pnV9nJePmaSVjoZ2e5ObkpSQc4GGgHOQgHN2cnpygYZtbWZ4Wmhya3B8SVWnloqRpX9kYlxlX0JVQ0FSSkpXU0hMT09QXDw8NU1ZPTIyNjoyIjISFhoSLlpWTmJianKChpbC7vb////e/v/utop+fn6Cf3d/l6OXc4uPdHRsjJSMcWl5fYmhqbWdiYWaoqKainV5fXl1gW15fYWNhXl5hXFZUVVpYVldZWFtfZFxYYGRqaF5anZ6ipaPq9fIwMnBso93mJGJnr/IoIlqV2x1dm5rhGFaa3CJinuEmbrHsLGOi1tQSVJ6o7CUlYGBnpaev4tfT1NTU2Nnc5eynlpOSkUlTYWAfFRre3dvbm5WTmJlZXmFhZWdbo6egnZ+e3NjbGRpWV5iZ29oZGVuZmNMODkqGyAcDRIrTERBTjc7QD1STlNcZW1yg4+AeXZuZ4R8cWJLK0RFRUZKV2tgTFVZQjI7RztEQDA4OUVVUV1ZXmZSUlJabm5aUm5iUlpmYlZOUWF1kZWtoWFhYFhgYHys3OD8qHRoYFeDk4dzY3NqRlpednFxbWVkaEAnZ5uGfoaRjZCks8vPlpqpjXyUiJ+HXl5ldZGksIiAd3NXV26NtYh9kYeQo5exnoCPq555YVZ9jICNkYykpKaTc6Wqj6qfmohvb3hZbpOQZ1xgaHOQpI6AiJOVmZ+jnZqcj314hoOKhox/eX98dot8bHtpYGl2bGh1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e4eEmZmOd1Q0OTpDYHFpbm+AmZKWp8DNorO/qK22x7SMfYKftKWBbl9MUVU6OzA8UUZCS1NEPD1BRi4mLyMzTFRQSE1BTUVFRUFBQVFVWVlhaV1ROT1VbVh4gJx8aHyEl7O7n9P//+uampqCnpZibmmFfYnZ3JCciHdjN2qmsrWRbWx4eIeXkoqBjZiQhHt7fn56dXl8jJi3z77i9paGgZiUsP//l5jVwJSSbXqxmXF0b2NqW2RgVnSJnJN8fGdthYKSjoaKcmBynpiSgXh5gpGehoiUenODfoSejp6UtIuThnZ0jY+Dh4eJhmdtemteZV5VSzk+S15cVWt0l6izusPowJR2bXByf32EnKWts59/kXuKdWtZGxYhHBgTCyMzNCgoMDRASGiElJSYwKyciHSUkHl1eZFxaW19gXF1hYGCnoaGnpqWj4eDh5ePq8B8cHx8oZGNdWl+cnqKbmJidm+De3uPl5ezn5N/g4d/e3uHv7fH5+P////Xs8//w8Obh293e3dzbGR0iIyAhHyJjYGFgoavm5Sgue3///+0maKbi4CNfouUpcre+7SFfktASS5DMDUqR1dUZWJvY2RgYWliXlJjb1Nja2tjT1+Dk7eeck4qLWVhWGBcU19nSj4+RTFJUVxkaGxjY19vY3ODmHRkWFB8hYWRhoabr6yspbm+08vIzbGKX1x9gXp3kIV2ioO0sbrP5Pz10vP44eXW29S1os/QtKGeo5CBmWpDNEBVWmZTVEhVST46OjMrNEBYZFVVWU1eYk5KVkJSWmZufoaKbmJGcoF9gY2VpYlthIB8hKSgmNP3k4OHd3OHg2ZaZn6SsfGxYWxgSCxXk6u2xqJ1gY18kKOfdoaZuaCYmJuTioKerYmIsMy/0/drY46NlZyZ/7a7ys23jIFxku/knJGNdFRUYWBwZnmghHN+ZWqLhYZ2dHFbX5eSi5CAeImNh4V6iH6CgIOGiI6MpLzamYOhoHl8eX9zeIV9dHdybFtsXFQ5OkU/Wl1TcZ2qx9GxusWXbnRmfHObwYiMsqa9uIeVjJiOdoFALSUnFw4aIyMjKz8vOFhkmJScoLzs1JyUcGxwaHSIpIRcaXWBkamJdY2GfoaSnoZ+e39zi5uQmHh4dIiZjY2BgYaqpqKCVl9rg29rc3uLi7Ozl4+Li4eTm5vLp4/X1///5/efj7O0tMSkiHx0YGxgXGxwdIiFeX2BfXJ6f2t8iJGx9v//zMGZppd8dH16g4ypqqf/wJGGa1RNUj8wWVo/REhNWndTUFxdWWJSTlNfa2+Lh3dXb4ejk3JaNkJ1bUlgZFBHUz86Jj1BPT1AQERnX1dzY19fX2uLc2tcdJScobXJ8v/j5+TE3fHq0+O8iV5ij7jRlpK3qJGGg6iVrc77/8mq39/g3ebHoKW209fIzaaPlJmRdjs8WXGKj29obH2ZinZvU1hUZHl9aWludn6KfmJnY29zk6ens8e2omKKlop6apKheYGNbWFttYiUmIh0eHBsY3N7c3d/fq7SxnlVUTkcNIyQp6ePdmqBgYmwtMfLwq7N4dHQ0L+Xk6KyeZWZpLS8q3B/g46Khn+mtbPBj4iPe3SexbPLyJaAfHF3cn19jJJ6ZmNedYB9jWxrXUF1jX2PgnB7pK+YeIJ9cXxwcn+JiIqUppKJf5qFcHR3cF5ygHNycm1rZVxcPU1VSkVVVX+OlKS4ooCIe3Jtg4mfk6rInn+PmYiDkpxohoxqZUQxICcbBhYiIiszPzNvj4ePo6t/k7OHgHxoaGxkdJSYfKSkiIidxZWJhXmKkpKKdnpvb3N7f4xgXGx4gX19fXF6do6mtsJ3b2djc3d/d4OXi4uTn5ejn7vv////37vIgNi8rJiIjJCQnJSEcHx4eHBoXWltfWV5iYqKeneHf4CImbnCt6ekmZWei4B1gYKHkJ2au9ShscqjcHFmW2x1Zj88ODVGd1NQYGVJSkZSZ1tzi5uXf2ePn6t6bjpWiYltWFhIW0tDPjImLTE9PDBEU2dnc3NydnZ6ioeXn5u3t8zItNn5///j07zc4dHa16OUlarm/+ytnpuMeGlqa3x9nsfcoKG6r7Dh2pOQxNHG08zBem9saVE6P1xxjbLHo5Cdscqyp4N4gHB9oZl6fpKiqq+bf4uDg3+bq6/Hw7e3n8u7h4J2anaSurKCbmlpZW11fXFodGh0cHyAd2+Dl7aOXko6HSlpfIiUh3N7foaCjaHM4NvDwr7a1fXk2LCDh25yrpmppYxwdHhwi2yOiq23uquPi5GepJ6bgdSvlZWSdXV/i5CKjn5rXWyFnaeYYH5bV3x4bX+Kf53AlYKdm42QfG90e4F/d3mMh3OAfmtzfWdaZW93Z2BjXFxhUUJUXFJPT1yBoIp3lY56bm5rcoB8iKavpLaziIeFcm2OeVd2eD4vHRQjKhIVCRISHjJKXpqPt7PHw5ubj29rY29vZ2NjfJSInKiEiJy4jY2NmZGOio6Ogodna2dveHBoTHRlXW11XWpaaoqag393b2tvc4OIhIx4fISooJi80PDk/P//8P+ckIBoXHx0iJCFhYl1fXltfW1hcXFxYX6GlpaPk5OIfJGdmoqPqLSNko6XfHF2fm+AmZqPpKGer5NoWX6fsKV2T0gwWT5PQ0BUZUU+LlZrY2t3e3tjX3+HkopqSp2pkYhwZE9HPy5CNj1RNFBYT1t3h6KisqaWrq6yqqKmwufb48OwyMWxtrKfq7jQsbGql6iw3f///9SFaoN4XUpLZFhxjoNwiYqXnJh1boOYoZqzsH1id3hsXVJndH2VuuOvnKGxws7Hb3RkcaH1tn52jrvDq5uEiICguNCkkICIjICcy7uTj4Nva5fT0oZuZmZybnFhdW1xZXF1eISAgIyrm2dHJiYqVm11lXiAjKuvmop+nanMyJefm5qiraWhlHhzX4+ion5tXWF1eXR4eH+DoaCykIqvtbi65KuarH59g3VfboOiqLOsin9ffI2Si4heeWJxa4FtY3iWpo55jraypKJ+a3RxdH13b3NtfYFuaXltWWNUYm5iVVhVZ0pQX2xgUkRQfpClnYKMhIV3enuLhoWQipyilJqOiomhl4h5aWs3Jy4UHhoWEREFCSkxVnJuioKemqKisrK2upeLd3d3W09fd4eYkHR8fIB4gY2JkZGOjoaWgnd3f3d8jHxoiH1dYWVeZmZmbmtne3t3f3uAhHiEkJykqLy0rJi88Ny8rJygjGxkdYVtiYmFhXl1jX15bWVpbYGFgoJ2in6iy5+bmIx8gZGajo+goJGKk398eXJzh3yBent8iYZbU1xNTn+YoYZ3W0xZOkYvLDA9JUJSYm6DX2NnW09TY2JmXk51nZGMgGBfYzs2KkJZWVRsYGNri6qizu7//9Xl6e3y3q6itsabl6OwwK15dXaDk6yMYZKmq6z/////vKWWfnt8cWpndHGCV1iMiZKbjJ2id3x1fpeIdYKLi4iBkouMmYmqp5yckY2Wl4NsbG2BqfbSloufm6OgkHR8eHiIrLCYkIBoaJSYgIB8cGuHe6eje39zY2ZqZkJqZm5dYW15iZGQlKRsSx8DJ15+epGRoby4uNOzi3KGhbnAoIyLd4J6fn1tYHhoa39zQkpWZWZmXlphaYSLiZmNn8fX5Kf2yJduZnmEelx6fYeXnZ2TiHN7f3JtXFVjgYBrdndmZ3x3fpacpamglYGFfYZ6dXtvYWVvaGJ2f19eZGFkY2ttYlxbU393ZGdXUGyEjpKNj4eZkoaFe4uGgZCHlpGCiYN9iHmLfYRwXUZKRjU5NSUsIAQQOVVZbW11hY2VlprOrpq2ppqKgmZXU1N3g4+Xn6CAZHB4cY2NiZaalopyb2t7Y29waGB0aV1RVVpeXm5uW1tnY3N3fHB4gJiQqLzAzPzIgJCkoKmxjXlpYV1hfYWJjX11ZWl2alZyYmZebnaKhpKOms/Xx6CAgH2Fmpqfh4SNhYaTf4R5enOMgGVea0xFQkdvfGFGR2hhXmNXZHFKVis0MDE5SUZKWnJTQ0M7R0I6Rj4mdX15iGRsW2dXSlpedY2QoLh3g5PC///S////7d3p8eG9jZWeln6Kq6ewjGRlYWpXf3h8jabO2/z////HxLWKe5R5el93fG1ua4SFkoOQmY57fHV6f3eQvcKvsJ2yq4yVgYqLeHBxgoJfX3B4gYmq4sqHj5dwcHRwZXV5eX2JgW11eXFtdX1hVGh0eJB4gICAd3Nja3tnT1ZWZmJqanZ1iYl9ZEwkDC9TZ3eCjpbN0dn/1I93Z2Z2raWl4LB/m5N6bmVhaYBwZEM3R1Jea2deVmJag5ehi6DA7O7WkaG3g3JlW3p4aXJ7gnJ7lZ1tf3qMtZBTSGSAf25jYV9ccWiKjIqYpJKKkIqHjn1qg3x3d3l8dI6FenJwZlxYYXFbVmyEimltanRzdm1zboiDiJ6Fe4eGg4p3io2MfXyUfX+DY3xxaHFaWWBfbltYTExjSEB0lHRwcH11iYmNrb2RnZmZhpaamoJmYmd/b2tnZ3hofISAgX2FnZKOnoJzb3trc3RwfFBlWVFZbn5SUldjc29fY4CojJCkvKSstMnx+cGJhX19eY2JlYV9cYWhpYZualpSWk5iSl5edlZWXmpeb3ePu8fHhHxpaXlybndzeH2BdnuIgHmCi7ioYVJPOC0uT3NgTTI3SD0+Pj84VWVOPyswRCktRVpKNiIqGjY6LhouLkFpXWhsZGNbY2J2fpm9yOT8/8Ortsr//////73FwLSxnX2NrZV5ho6iq59wZGh1UV5/l5y0xf+/v/T/6resiIVuY1RNTmd4cWKHiHmNfndwdXJvgHmKm7zd+v/MpbqveGlxYmNcdGlyaneEeIGZhpamk3NvaFxcZWVhbXFxaV2GjnZycXFpbXVldY2BiYyIbGRcdGxoZ2NjX1dfX15udnaCiWFJLRQwYHRrh4uqtsa5xemkeGxnb46ajZHpwIyfq49+enJxaXFQQEhYb3N3b2djalpxmZGXrPX/28eSmZlwjWpbYm1rh4KLf4SYgVZhXXmXZEdge3FpXFlWUlluaHl7hIuMjYyFhpSGeX+EioODjp6Ii5ihdXZuS0xsXk9bdY1uYHqToIx0bXhre3J4fHdrcXF3eXN7e3iBc42Kd3NqbnZsclxXUF+BiGpibp+Tf39/lKSEdHh4iJCAfH15eYmViZG9mmpiWnJaVz8/M2NgZHiEfX2JgW5+fm5vb2dvdGxwZH1pTV1qYmpmV2Nrf4uwoNDArMTIrbm1qbmdqYF1fYmVjYmRhYZ6osK2jm52dmZeUlJaXlZWXmdzd3t7f4eXmKCIeG15amp3Z3iQfXJib2RoZW6LoHhdSjs4VV5ma1QxOj9INSU6IzQ1OTo/NzxIPElNRUImIiIeJiIaFhEVWVFYYGBfa2d6fpap0f/////7x7q6zdHZsfDAnJCclIiQhIitiX2Bko6il3NoaGhhfparq8Tt/6bH6OTJ2r+woYpvWE1aand4hZaTfIVya2x1hnuImaKnyNHi55SJnoNoaWlqg2hxeXJ3d3iAmZFmam9vd2RoZGlZUWVqcnJqXmpycnZ2bm5uhoqRnaGBial9XWlwWFhYZHBnZ2dre3N3cnpuSjENLXGIiIybm6ezqrK6mWFYbGh/h3aOnomFgJy0h3t7kopeWVVJUWx0fGxYaGBnbHN/iomq8eHQwo6fhISLa3JvdW2QeYeDeGhZT0dKXU8/SGh1bGp2XExRZWltZG54g5OckpFxg4aCkY+oobC/wa6wubGQcGhPUjxBZHBpdllZeYiXh314a3dte3Fxbmx6en58fW16fYZziKx8b2dugndwZ1paZoF8iJGx0srGn7Ozu6ODa3eUjHhwkHh4YGhtkZWVhXmCelYqMjs7X19gYGB0hX2Bbn6CZldPZ29saFxkcVFFWWJiXmZnd4OTt8TU///gwLGJhY1xdZGJdWltdYWKhnZ2enaq3r6egmpXX2tva2NbX19/d293f3+Lh5SQkIyNcVVmal9zhJCJfmpnWFxZbl9sUFk6L1xsbWJfVE0yO0M4ISInJyQtJiYrRzxMXGVFNTU2Kh4SFR0JIVVgTGBUY3N/go6KncHk+Ojz//+akp2xuZmkqKywsKyYgJiYfIiAgYGJdWJyZ19oaHGZutbLy+y1osbz//3/y7+cmZ6DXG1id4yNcp+AcXZnXImmp6C5rqvgzbqfjIlyX2BlYV5vcH19eod/fH1xWlpnb2dsZHyFfWFWWm6Gfm5qU2dvd3d2dnqKdnqanqaCnZWBkXFVSU1kaGxsbGRbb4tbY0IqFjJljZmwtOD8o5+nmpp+bXFdbGRzf4qGbnFxhZCAiH+Lj1piakppfXF1XUlpZWFdg45zhpqqsa+ghZZ2cmpzdnNtYHJ0fIV2blZOTVJaRGNrfHJkXXFPVWZjZnlxep+alqyrvZmPm5qTmsOu28qhvM2+lnh8dlZ0UkNObGBQUGN9d4V8eJh5d3V5cHRsdH15eXJ9e355joeJmnR0Ymp4cXRxcnmVo7KrvMjd/+a6spLK2rKDh3uHh3+Hh2xoWGxkcH2NjYlxZlJCYmdbZ2NgdHiBeXl1en56bmNzi2xcWGRpWT1VUl5iandzg6vHyP/07LCBlY2BdXWNjZGWhm56foJ+WlJmcpauh4d3X1dTR3NnW1NbY3d/d3N7g4N8lJSUhIl9YXZmX3NsaIFycmtkXFFSOzM0JT5TY1xVUk9QNTU6QzQxGh4bKCgpMjZfS0hAUElBPUU1ISU1AR1BXFBcg3+jopqOia2lsMTw29PDeoqVnY2IjJigoJyLh5erp6CMgGyEfIlpcVpub2twoMXF0uLHvLi1qq/v9PHit5yBgm9kdWpid2hlcl9gaW53oK2qt8DS49CptresjYJ3WFlVemt8iZGGi4d4YUFOXmdrcHhscX15dlpaXnd3c2tbY2d3f393e29vg45ukoqKioaSbWVdWXGFgHRwcGRgWzc/KxpGcpKhtdGVvNyIr7efnoZqaWFpaGx7h2taVnJ1hX2UjGxnZ3NvbnJ2UnFSVl5WaV6AaFV1j5menIx8fmlceIdrc3Z3bYF7em9kYFpeZ1VejWluc3BlbGV2hXl+k3Gy2ZWryLy6lpiVqKGUm5rZo4B/eHNkb2lifqJbQENYRDVYdIFwgIKAgnp8f4lvbWVqfn5tb3R0e4WOjId9fHNlaHJ1h5iWrs/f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cnpye4+Df5CMmJmVmY6itpp7j6SklIlxiY6af2dnbGh9gYGOhpqTr5ekkHhldY2Kdm5ra3eAfHiEmaWxse7KUlp+gmNfX19fW19vaGB0fIR0hIhsYXmVkX2JkanFvJiMkJy8pKSMfHiAgJ2loamFbkZKU29sgKCFdlZHS0AsLTIqP0hQUUZPb4RVXVaLmJCdgoKfk3h4SQ0CAAAAD09vs/f//+O7z9fLr6uykn5ybnWBaV18dHSAb2N7b2pucnqKkXFhZWVheYFtiZZydo6Ke39/jICQjX2Kno+LoLStxtLfrIR9dpeAcWpvbHF2ameInXtgUVY/RCk6S2BeW2RRUlhZWltkYWpzeIGOk5CJmp+0sb26p3vAraGKbndzbIR0cYF5mZ6Sdnp6hnZSgpaOenp+homZjYVxcXWAZHBgVDMnFz9TWkZWdnVdZWFkaGBfY2tXTkJCPj1RYWhQWFhPS09WUlJqdXVpaX2FdYBsZGhwhICEmMi0bcrSr4V2ho2Sq//ricX3nHj/vHN8tJ9nf35gQX61kZ+Kk7CHgYiBgGhnhsKul419j6tvbFlsbmZngHh5mpGipKealpeIpq21u7V/dX+Lr56KgZ2vsZGLnpiSinaOeGx5f4mSdGh7b4abmJuIh5qliIq2sKawlKCfo6SzuMDQ2PjMnJWNkZ2lmX1ybm52fpuLp5igrLnFvc66vpejm5yIhHmNjnpyb298hJy5qaWympebd3xwaGlteXJeUmtjc2x0gISRfYWJvv//9vr769+bd19fgJCIdJiUuJygsaV1hZ2hpb2hwcnJrYyAmLTI3LygfISEiIWZkX1tSiomL2OAfGlpVk5PXzxUZWJid3yQfX6Oq8y1qf//////5dKmo3wsAAEAAAIuPlKS++/r18PW////8vaymZ2lrcGcbHiIk39jY2t2an52gXmVdXV1eYGFla2NqdG+zuKmq7e/lJiooaWenn97lKDFysarqJ2asp+okYKLlJmSk5ilnpOMhXZjUWJfXG1iYFVSV2BdZ2hxfo+UpbK/qKWim7jFsZZ7d7C9kX52b2d8hHWBiZW6qqKCdnZyaoauppJyboKCfn5+dXFxZXFlYEw4FCBTV0tPXmp2VlFdYXV4dGhbS09LRj4+PkldVURcRERXX1tTYmpycoqeoaGdhZWVjY297cCh9Oiw+ry8uKyciYmPzZKEoaGRf4pvmpSAbXR7flJXr7iwvY6PmKaNbWJiWnWVp416h22WpGldV2lrZ2d0fqq1mJOOrZaEkoONj8qeYF+ZmJiXopqAmLGxl4J0d3t7gYZ/cnpuZ2xvXmh2kJqOjYRwkIWAn6iGkZWbno6qp6evr7O82LCQkIyUpZmJdX2Jnp6mxru3q4yYoJWdpa6qoo+jk6CgmZGNhpavl3h0oKmZpcKSipN7WFxcaWlxalZaV2tniIR8iIl9fW1yio6248O7r49/Y2SEoKyIbHy4qaGxpWllfZWpkWmRiYV9gVhMZJygkHh8mIx4eYV5cW1KJiJOb1tMYGFhcnZ/b5CcwbLGy9ygrcLq//jo3f//y9Dw8ZmWSxcTICAtMTk5VXJ6dqqqfpK63fX//+GptbzQ0PC8p7unh4N6an56hqmlnaWVjYWBmZ2ppbHR3cHG8rKqq5+PpLyYnXV6fnt/gIl9emt/jJGem6ShmbbTwK26x+ThyrilqpeMnZKMjXZjWEJPWGV6eJmir6yNorOUlY6fuKyBdm97hIV9doNzbHh4eX2RvrqmopZ+b2dre6eLg2t2Ykpugnp+dlVZTU1JNDAoTHBvW09rcl5OUlVpgYWEdFBHR0tLRj5GSj1JUVlIRGiUY2Nzf6OKssrK9t6iuraunv//uZ6+vb3cj9vL0di5fmFzeXyZj3+LfXWqk4SapYhgSo+sprmuhHd/l3heVmNogqSIfIuOf5VzYlhfbnNngoWnvaGQjoKYfXSLiHmInWtlhZinsJqdiYKQlIWFjn9ncXV2fYdvaWlqdIxsYoKGeHVneIJ5dKGHfIGNjpKZlaaqpqufm6ePg3yIoJyQfHR9hYmxrsbSzsO7g4iclHmNnZKyp7OvxLiZnZmyrtf3r2h4eXWFenZ6d2dgcGBhYV1WXlJnY2OIhISBfYVhXnJ2bmJ3g3uLh3xwhKTEiGRQZG1laXFtYVVdcVFFaW1pcX2FpYB0fGxsbIB4eHR8bW1dSTFKUkpbZ3OEkJWhtsbH08z46e7/96CIrdr288zc//nSt8uokZFmRk9XW2BkVDxNeWWBmaGRiaGVmbW1nJyslLjEp4uPs5+TioKCjp6t1cHFuZ2RkZWhrZWZqaWpoZ2ijpqak4uPoIyJcWFmcmtwdHVygmtsXWmGm7Cptse0pa6vuNW6z9TR0ritsquQemdYUWJgaW5/sKLD2MGKg4iNiqu4qYFiU3CUeWp2d3d4eHF1ea7Kxsq7p4t7Y2Nzd3d3c3+Db16GhmKCXkIxKTk1OVRkcGRfT29nUlZWWml1fXVoSDg4R09TRkZOUkpRXVlVaOzojJC3z6Oj29v/z4+rtrq6//+2X3tsdISM/8G5x8aLin5tZXx+eX57jZN4aIOagj9sqJqWoH1vbGlnV0RVfnh4fG+Am3rGomFjeF5ufHySnKijm6+dhIh2aXl4a4Fub4SaiZGefIGBg4SDkIeBf3Vmb3RuaXV1d5CQ0LBykIJ/cWx+em+KjXB8fomYjqCvmZWenoe3n4d/g4ubnIiAcHx9iamVobq+3r97e6CgiJmRro6Kn6egmJSVkarO59ujdHBteX1eanNze3xoaF1lYWZuW1dbXIiQcFmFlVVSboKGc4eHc3t8YFCQoJRkVE1ZZWlhVU1JYUlFTVVhWWVlcY2xuZx0YGRwYFRgYFxMTUFNXYV2ZmaHp6e4wPX/////8/C8yf/Gf2twlZWCm7/IsbnGq5eYxLWNkqqmk6eDSExIWGiMkHyAjISEnIiIiIB4e4t3Y2+DjpaGeoqqtbnN3bGJdYGIfFhsbYGJhZGVgXFqfpKHh4OYmJBpZVpSU194bG1qX29sjZ6zxPztrpuEnZKXpKn7//X227zCo4B9amB9gmtpYmNwdX+QnXZvdHVyj4R1ZU5TaHBhanpzb2hsdXF2nqrOu49/h49vY2NnY29ve3N7a2eDXl5GMioxQVFheYRsTFRXY09LTlpSXmVlcWVUVFhYS1tnX25qTlZldWmB///IjLCkvMC4uKh7g6fXo5efr8NQWWF1fcP0t5CQm6eamZR+b3R6foGRfnVydndFRZaVkoyCeWljX0xFVmt1YVdRXYeMt/1wVW94ZYmGgpOlmJGYopqil6WAcnBxcXJ9gnt7fnyGjJCMhaGikYl8eGh7bGp1eoKVkMDwtXGIkX1weIB9hnR5gouGiY2FlYyNioKClp6Pi4eHi5+bh4h8iKScpbGdor7GrouLgICQjZGVlqafj4SEeIWRstKjf39wcF1tdXJyd3OHgGhkYWlaXl5nX2NcXGBZbZWNZmpufoN3d4eHdGBYYHxoXExpbWFNTV1ZWV1RRUlJVWFdbXF1kcm9sIB8ZGhkeFxMQEBEUXmdpY2Gmrbr/9O81N3//+bz/8y8sZF+Z3NskYGOh4eQmKWOjp+rnKjV3cKamrODV1tPeIB0hISIjJCEg4uHd3d3c39/gp6CdpKGgqGxqZ2ZgYF4jJSEcGxcYWVldX11XXZqhnaHi5uQjGxlRUpSV1BcZV1qe5Spwb6n1M2es5CNipOkycKrtN7jvKlueIV+e4mWi2BqW0hpcmxpbnuIfV5faF1VXnNwcHFmcndoaFFtdXqanqubh4eXj3twdGxnZ2tvY3NnX19bOjIeLlqBjX1xhWBQVFRPPztXUj5ugWltgX1scGBge4NnY3tuanKibo3t/7W1tXGVhHyQhIiozLR0hIjowGFadpWl1tbVhKLSsY+3pIh0fH6Eg4N2dHZ5VDZkh39wgW9zW1pPUmhxY25MUUpwiG5vd2Rld3CDmIqDhJOTioyOjJ+cwuetgYFzf4V/gYiBcoCHmJqJm42Fg3x3cXRjbX+Eg5Sl1PXLinKHiHuLloiCb36Af4KHgYmQhISFeX6aioaCb3d/j5OLm6CwvMjAwbG5xqaim5N/jJCJjYWakod/b3h0fYWOhoNzi4yIZVllWmpve39kbG1xbXJaVldXX2RYRFF9gWlqgnJ6e29fa29QcHBgaFRRWZF9aUU5SVFaRkpCOjJZYWlpaYXJ7dXAmHhobGBgXEhAUHiUlanVwamqwv//67/IxM3Jzrazv9zcpZF2h5ugiYWKdouUjIGZtsvD///kpZm61rqCcm9vZ2uLg49/g4OHc29/c393hpamuq6aqoJtiYl5dW1pZGB4dHx4ZFBcXWV1hYF5jYaCYnZ/i39wbHFdUj4/P1BceYaPp7zZxq+ombK/n6imj5iZgn+UnaKUhX6jdXqXmL6jaGVbVGFed4CSm4yNZnOAkXFyg5yZgXpvV2RkTWWCkpKrp3uPp5+kmIh0dFRQaFdfZ0tHX0s3Kh5CfpaFfW1dUEhUSE9PO1tWUoqGgYGdtZmUeHikmGdfi4eXaopykqbyvrWVcZVpgZWVjYm9gXmFjYlxg3+LtuTq5sd7jb2cl6yMj4qHeICAh25ne2QhSIKEgGeBYF5ORkt0c3JdVz5GTWZgUWptdnh/fIaCfn53d4mJfY+loJa36aGJhYOCgn2IiYWCjIyZqJmbmoaFe3eCe3yDgpmXmb609uKPhYyMjJWJfX6BfHhzf4SBj5etsqiFdnJ2gpaOam9rj4urp7ywtKSVfaW5mpank3t8fIWBdY6Kk29zdHR9fXqGc4OcnJyVeWZiZm+DdHB0dWl5empfT1tgZGxpdXF9eoaakm9ja2djaFxwbHRwbYGNjYGJaU1NXlo6RkZCQkZZXW11icHNzcSMaGRcTEhEKEBomLSc0f/xvZ3G/v/ny7OgrNnxyqarl5yYpaGGi4+EgI1yfn+EpL3V/vL//7iIhL25raJ6ZmpqbnN3c293d4dvZoaKgnKKkpqappKCeXVxgX19fW1QZHBkcHRkSFRcbWFxaWFxfn5afouDe3BgaIVxUkZbeHCNoqa/zMnWqqewxbansKV2d3R9f5iJcnuJnnt0gouUsY98aWJcXWZzeKGnjIl6d5SAbZar1KF5Zk9HRFhlaX6WmsvHg6uXmJiEeGxwSEhcTEQ7OzM/OzMfRmaCfn11aVlVTExYaGNrc2+Opq66udXtwbmAgIhsfISjk5Nva2ublpKWgmqOdoKinqKGgpJ+gqamhnZ4hKfS7MnJiHSAi4WRjIKThoN7dG1oY35zOSmSpo+Ac2hZWUJGVm5te2RKTklLU1JgbnWFh4B0bHh/f4V+gYuQjKaXgX98cGNxcniCf317jpKNlI6Jk4eJg3J1eIKAe4SWpJWHn4+hq5GMjo+gl2xjantrbHN5hn2AiJCQpJyJbmpuUm5qYltvc3uPo5iUgISFoamuoqabg4B4hXl5hoKHd3RwdHl9enpzp5R8lLWBbnp6Z4OAcGx1bXp6eltDU1xgcHFpZXluen57e2t3Y2h8lJCMpLGdfZWZkYF5XV52bl5KSk5eSkpVZW2BraWZjVhcSEBAQEBQdIygxMTM//nxpbW+2safg4eoxLmtqqKbn4igrX2Kd3t8aGmmio+/5P/10t7ur4+k1OC1nY11Zl5yenZugn5yhnZ2noKSmrKuonaSfnFxbWVxcWl5ZHh0YGB4eGxUZHxpZWlpgYmBfpaOl497dGRwdWleWneLhI2ZnpOgoKmyu6ytlo+oiXJvYIF+d3lue4R+m5ydl5iRlrCVfn9tcn+EjY6MlZJ3cGCFrsvktXVeT0NEaG1laoqHo6OHi3x8dFxQVEhMREg8SDc3PysrJ0dydnJ2fm1hWWlsdICIh4+ns6re3sra3dGloWl1eHi4mJCMlH+De4d/f2dng29nl5eTp5t/c3OPp4N/fIGFqeT6oJR1dYCHipmRj4eKeYmCaWBedEUsaZGNkJ6CX2RaYG9SY2xqX1pjW2Jjb4R8goeFinh3jJeWjnmCkpyQk5iPdmVoeoN0g3+KhoqOkot8j4eChJaTg36CkI94kJ2ThIqIe3CChJWEjZB+b3Z9c3RtY2ZteHR7eHh1fY2CamZWYmZadnN3i397dISEmJ2hpbKqiouHfHhtcXV2bnd7cHRxfVluao+DYHyRkYVycnt/i4RsYXVlenZaT0tMSFhdXVVRWl5eYltnV29seIiIiJSxsamJnaGJjaV2WlpSUkZWTk5SRjlNXV11sZVlUExIQDxMdISUrNz47NjE/c2hva6SsqKvs9jQrJ21qqqLb4x4bX6Kj4OAbLmqlr/f6KTh6aqGj4+HpKSctZ19aXV5gnJmdn52cnKalq6moqqKZn19gXV9XVltXUVYiICAcGx8aFhgbF1hjZ2lraGaooqOi4dvcICFjZmWj6O0lH1+f2+EkaKfrK2Oj5B5dnNkYV5jdG6fnKm3rKGSoK2ysK2Ki3maj4iNlqegfm5raHGCq8CdcVJbS1x4cW1qemtnZ2dgYGRgTERIRDxAODRANEc3Fy9Xb2J6emZ2kY19fZCYnKCot/fvx+bqusLaqpGBYXmRnZl8pKCgpJCEeHRwjJCwoISglJiopHxwaIioiXmBho+y7NCWjYVzgYuMl5uRhXtymqyCaGtUG1F1eW5oimlbW1xdZFtdWV5bXGJpanmIhIWalJekiHx7i5uGcXl+kaGWnIxwenNzjHV2fo+Bk5KSnoKIkIeEio2Pp4+Mr4GDkXt3lZachIKCjpJ0eYJ4dnN7bWtjZmV3b4eHfISMoKGOanKCel5qcn+fi3+HjIiUpaWpqoKCg3dweH15bX56e4N8fHVxYnZqf1dogI1pjpJ+c4OUiHRpbV5uYktTQzg8WElJWVZaWmZ3a3Nza2hkaHh4jYFxeX1pUW2JhmZWSj5CSj4+Pk5CNkFRWVVNWUlITDxcbHigtJi02ODc1NzUncGdtZqqssvr9/j8yM29poaHg3B0fYZ6n7PU5P/2sqeXhJDRmX6KkpuPe3SIkICBdXl5bWlxcXF9dX2FgX19kYVVYXGFeWVZWV1dVXh0YGhwdIR8eGhpeWVlbZHFva6qto6Pu6OQqLilnaaSm7iMbXqOW2iVjpOXlImOg2hZXlhVamt8jZusucrMrZKs0d7L6bqblIqLjJmej5h9dm9oZXZ3kJFxamNXWFxlcXJWT0tPS1BQSEA4NDQ0NEQ0RDQ0KydHY3NrXnZ+hoadvaGpuNC8pLS/28fLu56KiqKKfoJ1eZmFdaXllZGZdXWEbHSMvNT/xYV9iYmdfXVtdY6WgoJ7i8fKkI94YHx8e36Cg3hxbIWinYqQhSctaW9yZnxda2dqhlhaY1ZiV3VpXm11fYZ+dIKVlIV9g4uYoG5mcnaMmo+JoXpua25jaXqOl4eOiImMfHGBe42QlZ+rn5C9mXWFfIaRmI15fIWli3prdH1waW53bmdmioZ7goOim5CYnZ2CeoZmYmJia2N3Y3uMhJSttY2KhpKTb3BscXV9loaLo5iQjXmCcoOTfHx0gXmChn9ne4B4cVlRYlZKS0c8SDg1QVFlcm5mipeHg4tkZGBsdGBlXVFJUVlZXXp2dnY+NkJCRjpGLi4uOT05XV1RQUhYYNicrMT/zJystLjI8MCpmZWhlZaiut/L29Dk5cmtnnpvd3R9nXqOm6Ok2LGKhnd3aIR9ZXFygpeXi3+ElIBobHFtZWVpbWltgW1lbWV5ZVFRZWFVVVllcXmFYYGIcGhsZGx5XWWJiW1teZWein5ufqe3p5y8vLG5zp5vd2xZcWJneImKnpuonZZ3fIVqV1l2e4iRlpyp3tepkqeptsvpooOEho+QhYZvbHmSi2hhenN4dWVWY29sXFVVPiI3Q0NHTEQ4KCwwMDRIPEREPDQvT297g4dyipKWosHZxdXF1MSktMfTy4+Hh4aWinZ6hnJyfm1xvbmRcYFpdY11cZ3Bzf+ecm5+gn5udnpzb3dzc3SUvI2Np5BbgHuEg355bnh3d5qLfLF9IW5rW2tgbFuOcHaNaGNPV4FuX1txd3WDgXmBeZGCgZmesLCHc3VtZ3SCcHJoY3B9fXCAeZGXlZOTg3Rya4eAiH2EhpmjjaCNcXuOkpWDgHWBipKRhnVgXGppd4Z4aHCKjYOClpufkKSVrZ1eZlpiYnKOf2dbW2x4hJidjYqeoo9jbGhleW6CenuDiKSVdW5yd5eAhHV9jYJyc29saFxZUU1SRkNDR0RIQDVJYWaGloJ7t7NnUDBEQFhQYWVlZV1ZVWVeanZ6ZkIuJjJCNkIiPjYuNTEtQUFZYXig6MSk4PDEqKSgsMi4pK2ZnZGBlqKusrOvu7y0qZ2efm+LiJCxraKmr5+MiX16cmN7cGBcVXl2anqLh5uPgGhYVExMWWV1cYGFkYVtaWFRUV1RWU1RXXGRgYVthXllZXWJhXFlWU15ZW19dXZqYmqju7vHtJSYubWyontfYHF5Znt0fXmGi5SJkoeUhW5jXGZ3lJWWnMHu3+WWl6Gan4h6i4R1j5Rpcltohaq/iHF6c3x4ZU5XW2hYTT0uJhcrQ0M7RDw0LDREMExASExQZHtzb4Ofq4amqq627f3Frb2YiISElJuDa2Nrb4uaenZubnZ+go6elpJuhnZ+kpJ6sq6mlnODc2tvZ2trcGx0fHx0an6SfoqhoYV2douHg4+Df3R0fIuPdjBbjWRPW2NRZHp/fW5WTlFUdoCAbXeLg4drgY+di4edrpepkm5zbmxmZWttc1VmfGxtdn99hYOLeIFzc259fXaAa29ubG94d2tygIqFhnuDcXR5ZneUdl1jSFBeWnBuZX5xg4p/i5+BfYW1hWJmYmJWYnpzV2dfYIB8fIWBjop2c2OQtGl9enpvc3N8dGFlYm5jc2h0fXVyfnZ/a0RYXGFVXlJOV1dMSDgtNXl1eqaykmOHZz88TFA8SFBtbWFxYWFdZW5mfm5WQioePj4+KiYmHiItPT1NXYGdpNT//9DMkISYpKSkzLisrZ2loY2GmrKqi5O7tLSgqaF2god/kKzZmb6+t6+ggYmOdmdfU1x0eWlhfoJ+e3djV1xcWGhAOFxtgZWNdWV1ZVltcWV5eV1NSWldcW1VWUVRYW1hYXlZPVlVaYZqYk5ijqvH49ScuMHBqZqef2N0bWl+i4yBeXJ/hHF2c4BpZl9UZXuEhYajsbbH6YKHiIaLeH6HcG13cGlqY4S92vfEbXp7cGxJOj9LTDQxOSIeJidDNyc8RDAwNEhIQERUaIijq5OPk6/Tsq6erqqx2aGppXyIgIx8eGNnb4t3b39/e3d3fp6Wkpqedm5/e3eLm5+/l5uPm5hwdGRgYGF1aXl9eXJ7c3N4fIeLkn96k4iLqptycXtwgF8sTqCTYFJrTDlMTVJZTkdBT1RvbHiJkYyNi398fI6HjaCYlqmGbXlscYtyYlpqZGtxdGhodn6AhIF2c2p5doB/b3t1b2xlbWttaGuIhJeTfXRxZV5df3BeXHNJTFZAQlFdZFtZZXCMiXF1hYVpaXJaZlZqdltjY2dMZGhodYWKglpve5TciXF2antvcHRtaWJWY2NgcHxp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aFxxdXGFXVJaWk5SX0tfX1dfc3yAeHSUgHx0gHyEnY2RpbWRaWFphcGheYmVqZGAlHhMaHB0gHhsfHxwdIBojJSsuIFxdYmFhY1qcm56e4+Xi6i4nJWZio6aj5OkqJB1nY6Ch4ebuLzFuamuno6Xm3yIfJGlqbGuppavl4ujlKDAqIylranB9e2uys6uoo6ixsubi4N/c3N7kJiMhISkqJmRfU1tjn6GdoOno3RoeJWhrr/PyJVpanOQfGl2h4hhdnOIgYpzZGVOUGFmb3h2b4yZy8ilusPhtod0cXpvYHl2i4iUkYp7c1BFSUY2M0NYdIFtVVE5TlpmXmp2dnJ2gpKGkop6bnVlcWl9jXmJiJCIeICYjJyUgHh8hHyIhISAgIB5iaHRtYF6Zmp6e3t3hICAgYlpenJyc3t3hHR4bWVRVlZWX1NUUGBoe3l/enNvYVNdIQQ+QCscTHllVlBLRl1lcXiLkJSAZ2xtYmd1amdvaG15ZGR0cmlZZGdmb3yDgoSflImFl46Ef4mcvcbCkImLpJ6DhJOJfXdrZWtqaGVrdW9tgJSBgJWOpZzBlm17e2ZVcoiMjpu02dPv3sT//+39+Pz/+c3d6uby////86O73OzIrd3CkqOjlISdtZZyi6OomNXd2s7//9j///2mtsOjm6DQ/+XV/96mnntzZ2RcZGxpbWVlTkJKUlJaT1tTY3N3b39vdHRsbHh8iJiwoIiYlYF1gZG14amZ2fH8/////9iUoKiomICgYIhweGxgcISQhXmBmbWpnnpibnp3g4OLpLDAtaGikopza4yYlIWNdnZ3f5vAtLGloaKSio+Xj5ygpJ2ZiY6Ogpd3e5ucvOjgmY19lcHO/urezq6Ca2tra2d/a3x4bGx8kHyRiamhhY2RcoJ2cn93m494ZHiVpa6yq7igdW5+X2BtbY5/gGVue4h1WltwZWdscWp/jH6PvM3/9J2Sr7ySb2Rtgk9QdXqPp6SFhm5vfGRRXlZXa4eouKB5XUk1XWVidoaOjoaGknqVkYVtaXltbW11eIx8gIR4bIhwkIxwfJCMrMy4sICowXGJ0f/1rp5ygoeDd4SEfImJenZyc29/hGxpbYF1dmJKX19ETFBFRVFbc2trc2xWUjMBPEolIDxof1FPTUNJX2JmkIpxlnF7h3VmZFljZWxbZ2hmamRidnFwfHl0ho6AiJCPsouiooeHkpnLu6eUh4GgnYWXhouAeGhZXWlkaWZxYmZvcYCBgouAjot4dXyBjYCMqMzSsJ7d/9m20ePf0LnB1fG9jqqyxr6m6//Dj5R4jImdxra6r8eQfJ2tpnNrYGx5hb6Sc4e0oMmljo6Sj3+EnMC5zanC3vbbw7fPtJx0fJFtZWVVQlZSRlZaVl9bZ297j3t3c3t4fHh8jKSgfISAiLTc1d3hoZCw2Pjw///////s8Ozk9P/YwJCMnGBsdHGJeXV1jZWObmZ2c2uDg4icsKmJnYKOfmNngIiYhW1qdntzj5yQlJmhrqKSh5enwMiwqYV1io6Cb2dzbIiwyO3NxZ2CkpaKirKvm5uPX2dkYGxwYFiAgYmpubWJgWlygp6ykmtrb3eMdGx1jY2SrrOTjIVpkntrZHWCf298dWZvbHFib3h2l5iNmpeZnpuo2f/wrYaHdGlnUFlST2x9mZKbiHldVnODcGVxbnaHs+fUzLCghU1lbXWJiYGBcXVxaY19dXFtdWVodGiEoIiIjHxkfHRsaHCAfKTU//+whMC1eYW93fKqooubj3+IgIlxaWZqZ2tzcHyJeV1eZmZXS0tXUFlRXWVdVmBoYGRZXk0zACBTLCFIZXFeP09JSkZdaXyVhnJxaHV+cWdrY2pbZFpham5oaG+HkoeEko6dlomDgJrbiI6hcHyQkb+1rbiDk5aEk5CDlHxsgHxVYVJmbWhwdWxxgIR6hYCCaXF4l6Smn5i4xtDCkHyqr7ugioaSooKxilZ6gnaeoqu/t6uwnIh1iZKOopublIB9mZJ+d39sWHltgm5ze2iMkW2GloN7d4CQhZGpoarO8vO7v9fc2NTw3eG5lXFZWmJaVlpeanJrb4eHf3djf397i4uIjJCImLjk+PTwvLSQeHC0uJisuLjUpLCssNT//////9To0Jm9ub2poXF2io56cnJ3d49/dHyUnZl5UmZjY3d8jKSReYaig3ODhHx8kZWano6Hk5/AsKmVeXp+eoN3c4iIhJCZtcnFkoJ+dm+Dl3eLt6yEkHR4fG1xXXFthanKmoJ+foaOu8evg39wfHR0jZF9jqLLr6SIcX6Wf3iEdXp/hHF5anN8iYqEjarnzIGWp7nKr7z17/C5hn9oWV5HVVZic5yFjp+EeHlyk6OkmJmFjo67x8fArLiobH2ZhYF9eamZfYl5aW11eXxoZGBoeKCkrJiIiHyIiGxwdICQuPD//3ygtYl5fZ2+5qqWi5eQsLyVdWV6WmdfaGx0jZF+emZza2NMVFRkiXFqfX1xamllYk8/NQ4cPjwmTWRrXEdERkdOR2JhfYt9fXWAaWNybWppbXJndWt5eHd6f4qdl4WLloiKl4p0lp+Ol41xgo2VqZ2kkXyLeniFfH58aXV5cF5vV3Rsa3qBaHKAfHt/c4eCb3uTxtGph7CmpL2jin6Itpd7e4efd3pmbn6Ckqejo6OsvNyckXF1ipajj4hwgYmakruvnGRlhYZ2X3eMdGFleo6bd4dseIB5ja2iqtb/23+Lm6SotMTl//n5sYmJmqqKal5uXmpehntzb2tzd3tnf3+Dj5yYqOj4+LyYlHxkbKicmLDArMS4tKykgHx4jJS86Pn/wdn/////7p6Srn5qc1t3c2BseIWVgW5iXldjb3iMmZ2NjpJ3c3OEhH2BjZqOgoublJSEgXFlbnJ6j4dzfIyYjZGFcXJuen9zf4dzfIiAgISQhZ2BhYV1goJ+kpZ6enOTf5ejk5eglHhsbWmBfnqak5OYkHllfnN7ZGlqbmd8dXZ7iJmut7zN3vP/va60qb7DtLnLsIVyX2hhYm90dWp7jHmSh6OsraKuq5ekhZGqnrK7q4+PgHCIvLCYgHyJramBlXRsdGiAjGBwZHCAiJS0pLCLf2tfX2R4kKTA5P+gaJSVgXV9pra+mnt7g4ykpZlpZnZnZ2RoaXmFhnaDb3OIgIRhcYXSqn6trIx8dWdUSDgYDEQ9OmRvbl9MQVpTRU9ZbX+IhnyAfHJ+io+EfHNwbmxte4Jxg4KblaSkjaOpfIqLj4OGkIV4bnSKg4aSkI6DnpSEfXF9f2lobmhwY2JoaG1pcXJzbHF0g3h4hYqChaW/pYaRr6mFi42JgoSmsYuDn6N/joaSi5+zz7evwLTI/8mVfnp+j4+MfImZko6br5R8TVl6ZmdrZIR9ZXWeimtrhHhsaXWlvqaqvud/c2+DjISEjJCJnal5aYWZoqqOlqJydnaSinZ7c3Nrd3uDi5ujs6/AtMDIkKCckISEiKS8uKycnJSwtKR0bGxYcGWNnYWhqcXV4tLi4ur6x6OTb2todJCFfXFqgmJba2toZHR1eYZ2am9jZGhogXmJmoqDl5OMeHyBeXJ6cneDi5SEmKWRiW5yhnZ7d3t3eHBsgGx1gXV9eXaWhoq+rpeHe4N/f3t/fIiIgIBwcXVZYnJybnuXjJiZYV5/b3iBdW6HeISNlp+oyerr4PHu5/+9s7ClpqOcppd4aWJncHmKn5iJemN4iY6j49i9oaanj4CErbHC5sKTe3tvbJDIzLSMkJS0rIyEdGh0dIyUgHyAiH+Dm7u7s4dzb2d7c3OMsKykoGRooY19eXaqsqKLf3uEtKFtbYJug3dwcGltdnqKf3OQhLCZxX12oquSirWwhZB9V1w7FwwqPUBgYWNVSUtUXlxcanR+n5yRjIyRe5Odo5eWmYt2anOElniVhZyQj6SSsbuQfnt/h3uCfHxygI98jYmTl5estKuMkXaFbGpmZ3NyYGFpdnV6cHF1en6EjZGFh4ySor+ciZ2ekoJ7eoR5fI+Sh4efi4ebl5uPp6O3xLCwuMH/3aaehneTlJiMjYWSh39oZF1NUmpbY1hkdGldaoaHc29wbHF1jam+spq6p3N3g3d8iIiIgH2NXWFdgYVRcW6GwpZ6jpqijn5ycmp/m6+Xp6u3w7esoLSgpKSknHhcjKygnKSIgIh8fIBhUUVpgYl5aXmZtoaKhm5yi8vrq39ofICIlZVxbmJ+b2dneHx4gXVxinJzZ1tsYGh1XW6CipeTd4BwcW1pdnJvb3+IfJCFeXF2dm52e3ODcHhsgHhxhX1pcnpehqKru9fHs493iIR4fIyAeIiNlX2BdlpmVmdrX3iIfYFOZoeImJGKhpOUobK6r7jV///s2fb3xaqXkI2Ce3huV1hlbpucoZ6XnJWKg4ydqsLrwJ2VioqTfKixzfHqonp3j29vc4+0pLS8oKiclHh8gIR8jHSTl5d/m3+Di2t/Z2dnf4+Li2ycfIhgcIi9tYF9fpqij4+XkJSllYWSin+LhIh9cXqCc4t7hJyV4cG6cprKd397joJ+jVFFQiEJFjI2WGBVVEtYWG5+gn6Hm6O3sL6buK6Nm6zLmLy1noxpeoOMeX10lo6HopeWpoh0hXx/cXN9i4mUrKmfm4aWoKG/1LKZhq6bbmxjbWVfbXZ2f3tudYR1k5usm4yEjY6gt6+spaajn5aIi3x7cIeAj498jJuXo7egtKScnJiVqaGelpZ/a4iEeIGFdoKHa3h8dWFufnNvYHRZVWpqY2tvaGB0fYGNqsqeio+Pg4N7d3yIgIB8iJ2JbXWZjamhmZW6sop2lqKKfmpqgpqmxsOrs6urj6ufsLSonLyYYFiQsJyIhHyAdGFdXVFdZW2NeV16hqKigpqSe3N7d294bGR4hJGxpX5qXlpnb2N0dHl9dXaalntnU1BUZY2JXnqGg3tsaGBhdWpucod3g4iMnYFxdnZuY29vc2RMbGl1iY25qoqGiouzv9/fy7i4iGB8gGx4iYWBdYWRooaKfnNbY2BoeF1xbm6Hk6StmY6bp6iluse0ub3a7/+6v7CJfoeEbV5kWVpjdIWSo5iNkpuglZKjqNnZxruMeHFqanePrLz98a2Keo6LZ3eHi6OHv6yYnKicgISIe4uPe6N7m5uvn4d7Z3NXd3ejl4t/i5yIeGx4aZmNeWqGjnqPj5yMnKGRoqarm3yspYWGiod3dIyYlY29knJup598fGB4h35nQEkoDxkqQ1VcVVlaUmyDkamsj6K1wvHm57PSvIWMqLqZzcSfpoCJgnlxe36crKa5g2pxbXZ6iIhscoycrZetu4WMg5OarpuolImMooxtgHh4amBke4p6ioSDd4qrpKeiinmEkpKYkpORnaawp5SRgIFidXV8kIGEiIygoIC0vJiJkZGRmqKOg6+MbFhpcXZyf3NsaG15fn6bk4h4gWliXmJnX3B0dImZhXqyonqCh4OLm4t8hJSUmJCgubGFkZnJwWl9bZGJaXJ6bnp6dnKOvtbi2rq/q6efn6ezuLicrJRwXHyQhHR8dHVtbXV1gXVtdYmGdnJmanaDi3uHk398aHx4WF1lcXmGgnJyY2NzdHR0bWFxfoJ3Z1tYVGBxgXl+eot/a4R0aWFhcm5/c2d8fISBfYKCamdvb3R4YFxdYWVpjpJ+go+Pj6e8xLikpKiIcXltaYGJgYmKip6alod3Z1toYGhxhZqmr5uoyOHmrqu8zbG2t7SZnq+0qZKrmHGWg1xNW2Rlbn+IkY6TiImKi5CFio+owbWqm2xsYVlqc4OkxNyxoYKKhn6Co6ujw8vjs5ern4OLh4d7j4uLk4fDy7OXd3t7d3dzi6OHb3+PjKiYaFxxiXl1anqKi6efvKCpqbLO1+ewgL29koqPi4BwdIGJopp+g5OTf4BwZYCAeFFGMxUrQERYeHdWXFdXfJbJ6c+vt6Ts+8LHqqucf4Gjn6bAurWonpaPjHxxc4ufl4FpeWt5fnmmfWVqgoqUk6iZd3l1foqWknt0eH2EcXCEgXB/b3p/oLSajIFle5Sfj4iIhXd4bnN3iIiYqJmdnIaKi3ZnanF+fHh8gISgnLWdnZ2RinqKj4uX0JxgWWV2ZoN/cGBNRU5ab3uQoIl9fXZqX2d3dHSBjZWFhp52eqOPg5+vn4h4gKColLDA5a15xcFdWWFhdV1RbW1lYXp+epKy1vLWwsK/u8uvm6+bvKyQtJhweHiMhIB1bYF5bX1pXVVaanpiYmJjd3d7c4NsaJh4aGxdZVlxcnpuen9jY3B4eHVtbXJ6dntbW2BYTV1laoKGc397dHBxaWp+godveHB8bX1tenprb3NkeHRhaXF5hpa2lo+fm6uYmLCsmI2BcYF5bW1+hoKSdnp6d3tvc19cgHB1gZWWusujkMCxrcavs7zBrqKLgIWGh4iRiodsXWZPREZrhIGKg4yJgn90hY6PlJWSf4x9dWpnX3hlXW5+e5uwnIVxiZ6SkpaSopuzy8Org6ePe3uPl4+Xi4uPq9e7s5N3a3N3e4eTf2dve4OQvJhocHlldYKCho+fr8DU1dHp/////8yJqcqqk4N8eH2BhZKCjoOTk4BsgWlpkGVZTkshPHFuX29+lHhhT1t3jtn/w6uxnO27lpalo4eMjo6KoKGvuZCajaKJiYl2hHxwZm16i5WWp7yReW1zeIqLj452aHd3f4iDfXZ6f3l0dnV3aYeCnpfQ6s2/e2FsjYV7i6ulZGhmj3qGdm6Bk5+gjqqVgnR3emZtdXF1gZGJkYGFmo6KhpN/e6C4nHlVYm5/e3yQhW1aVkdbV1h8fWlqZmdbX2SMfH2VkZ6Ohoqel6ODl7e7hGh4kKiswNi4lI3VgWFxdXltbVlZZWFtnYWBmqrSxrqizr6/w5+rr7e0tJCgpIh8jJitoY2BmYWVeW12Zl5eZlZzc2+Df3N0ZFx0iIhxhWVxbWJSgnpnY2eAdICNfYF6aoJ3a2dcZGBZYWluhoaHf3x4dGV5hoqHe3OAcHFpbWpuX19vgHh0jYWFlqq20vPrt6OwtLSUiX15cX15foJ+in6SenZre293a29waGiAjY2VkpKns4iMlYmCho+YnKWqm3hteWpnYHF6YzxJSlBJWnt4dYaPjIWGg4SNioOAhX5nfGxlcmdfYFlZWnaPm5h4eIGFkZ2imoaCnpael5eLk4eHh4+Tm5+bm6bGrqaeem5uZnN7q5Nzd2uDg5SYcGSBfXGFhn6is+Po7Pzt2f//2/PEpHl2lquPhHR1jYV+loN/j3x0fG2ZcnlxYldPMC1tk8+Me5vFnWBTUn98ufSLlJySjY2WlaG1k4+GhoyCjJuLkqeVnqCfnpmKbXNwdnuRopiro5yNeX13cHJyc3NvaXiNfoV1fIqFdnNsgoWLlY6oveDC0NKAbWFwamiJmIVwcGx0gHp3eX2Cjoh3k5V/e4aOfnKBcYGJiXl6goaCin9/i3h4hKWJgXJub3N0fIlxYnZue19YbHltdmZWV2t8eJyVgXWChnKCjper04+bz8eMeHSUlKzAsJioyM3BjWl1WVllXV2BgZmliX2FjZ6qpqqeqsKrn5ubn6egpJCEjHSAkamRiYGZpbGainZ6blJjY197e3NsZGBocIB9oZmVpYaSinqSk3d/fICMtKG93ZZ6anNvY2h4dG1lgoaKn4tzcGxpYX1+joN3dFxsaWVOUm5rZ4ygmJGxvdby2tPj///IuKCNiYGFYW5mcnp2hoqPf29fW2dfV3R0hHiAbW2dpY6an5+PkKSRimZvc3SRqqqPgH1qa1tgYV5LRDZPXGl2e3yJgo+MhY6DmJGSj3iBYm9kZHWifmdkXGVlboaDd2x4hHWFlZmWjoqOlpaOkp6emo6alqaiopqassqusop2bnZmco+nn293f3dzhHx0fIF5iZaaqrfL///4+enW6u/P4JhxeXp7e3yMeZmmhnJ/h3iIdHB9jY5yemZfSzkmX5my/7R6msCORkhZYXqDhnWRi4qJjqWqrbWekYuDjpOdlZORkJuPl7Cou56Be4R1np+QioKRoJCenHpygXBkcGpfdHludHB3gH17cnqQjKWznqOwo6i61sV6WGtdcoKAcW+Df2F2hH6Ji4CMhYGdh4d7f39jb5qKan6Kfn6Ojo+Hf3+MdHh1fXl+knNreJCAgYmGfnt7VGxhbX56Yltvi4yIlbWFfoJygoJ7f8Ovm8fT/8iMbICUoKSIkJCgyLRpUWFRXVFldYGhtbmxhZGBiZKGmpaSppubk5eXe3SklJyEcI2ViZF9fYF+cnpqanpzW1NnU3d8YFBcVGVlibHV1crOtpqao6ujn5ywsKilpb2ynpKHY3dwbGRxZWVueoKDf3RobGltamZne3t8aHVpbmJue4+IuNzNtaXG0t7Xv6+0rJSUgYVtenZqdnJub2dfb3d7c2NocGhsdJywraGFkbKipqunl3yEfYV+b1tccHmOl4+0kVJLVDU+RzxhXmtscWp3gIWKk4R9loOQmZaPdG16l5R8gZp+a2BQYW1+hmtXYHBsdIF1hY2SfoaWloqGmqaqioqmop6ekqa+qo6KhoJybmp2e4uLc4OTe4h8lIidnZGhwqajp7PExNW9ssbDv8jEcWl2enuIkIGNoo6Sa3eQfICBdYGJin5rZ19INUmJyez/mG16j2hKa4Z4iW5vf398ipSUkpyppaGPj4aOjpWdjoOXpo2du8HPvZeRjWdxdIFzeIiXiKibjYB6b2VncWpyc2BkbWlxgXWBiaecp5B3hoN3hYietm9aVVdfX2VncX96a3aBjJuir7SuxauOjXdwfGuGorqWfoKOi4+Pj4ugmIyNjXV+eoKfn5B0eH1tcmZnX0xQdWl1enJjd4ecoKChnXl6cnKCd3eLk4OPn7TkxIiEkJCQnHyEgJSsdFBkXFlRWX2Jnb254c2lxcW1mZqGho6KmpN/k4uHlKCYmHxwgY2JjZGKhpaKZnZ7i6Ozc2d8dGRIXGVVWVmFnbqyrpqGd3dvg4N0fJCViXmZmnJ2e29raHRwYWlhYnJ+g2dTbGBtcW1iamdrfHRxgZ2GjpeXsLDo6eHKppKXq4tsWHBwcWV1dnaCfnZ7c29ba29scFhwaFxwaHSBiZmlmYWKloqHm5eQgHl9bmJXX0htfYJ/mJhtYl9ETT5LSF1uf3yFcpOUkaKfmJmWj6Slko+QdZq3u7Slopp3U1BlcXJ+a1djcHCEgZGNiYWNhn6GenqKhqKOoraSjpZ+qop+amqCjnZqamprc3ODh5enkISglMHNqbLCmpOfmLDAuZGWsqeXrIltenaDj5CljZaWkpt3gHB8jZF9eoZ+a2t4cD5PdJKpxrqDY2xaTlRvf42KcIJxcIeEk4+KiIySjYCGhpSKgYyQg7O/kYOTr7y6o46BdGheX3t3hHuFh5+RippuW1hobWxvcG5zc2x5jY6SnY2HbXB4eYJtcoNfUF9eVFVPYGp8fol4dYCeoqS2xLLEqZieg39wfH9/f4eLi5ODh4uImKCkmb2lfn6Wd6OcoGBVXWZeT1tQUGlleX5yg3uTkKCwlYmBdlp6hnd7d5OPn4+cwLi8qJCAjHSEhIiEgHRkaHBQYGRwjc3N4dHBoamxoa2xkaJ2cmp+l4N/f3uMlJyMhImBgYl5bn6GipKTh4Nzm5doXHxYaE1ZTUFZUl5yfoJyb2tje2N4aGh0bVVhbXpubnNnY3R4fHFhXWZibmNrd1RcZHV1bmp3e4CIfJGl4tLL09j/+O3Bzp6Sj3+LjHBoXV1pZWp2eoODg4OXlHyIoJCIeJCIcYGBhXWBdWVuXmKCh39vhICBfXZuY2dwZHFuenuAUUpKQ1hpWmNgZXp/oKFyh5SNmqeMkYaLpK2ql5CRusOfnI2ploNncHB1iYaCe3NzhIR8gY2FhX15gXZujpJmcoqOooJycnqKcnZ6dpaWdnZ6gn9/j6ebr6iMkJSZtcWWrraHf4iMpMWtpp6Tl6SggXqCc5OIiJ2GmpaPi4SIaXF5cnp+fo+DdHxKQ4aTj4yIe2NcTFNRXm53hnh7eneKhHOUhnx/gHF1fnl/fYiCio18koJ9eIOOo6aiioOddm5yfHxwaIGMjoyIl3hhW1djYG14gH58i4aBnp+Gg3qMiXlxdm9sYWV2eXJzX2VpbYZ8c25+g56njpumsKmckpd8fHx1eGxkc3ePiICQnJSchYGVro56mtuThJScYUlKRkdLSFBkWV1uenuLh8CwvKmBdX6Gfp6fm4uPi5eXqLSwtKigkHyEfHiEfHR8dGx0bHh0fISArLCxpYmBjZmhvdHBypp2dmJ7d4+DcJSMmIBxbYWNgW5aUmpSb3Nvb3ugfGRccF1pXVlVQlJabpK2p5ODe3N8eGxkcGVpbV5eZmJjZ1tUdHiAfW1tal5iY19rZGhpdZaCipenuLS12fL///vj/Mi5lamCXnuDg3h8jKF1aXJygpODj6OkoLSkrKy4vbmprbWloZWloZ6Wjo6Gf3+bi3xsiHmFam5Ta3B1WWZjT0A5Oj9TYG1mU2BtbnuknWZvcI1/jImOl6jEzcKPdJW6s4OIiZV2Y3N8eH2Flrqrl4+EkJR4fYWBcXF1cWpyinp2eoZ6enpyfnJyhnqSppqeipKOk6Ozw6+3xKB0aXl1jYqSn4t/kIB1nZKKh4ekqJF9coOHgGR9hX6Kl4NwlI19iW5qlpKDt7N4YDZxq5SIfXBqSj9RVFpZcn1raXJpYXSAaXJ2cXlsbXl/dYOKf4yDhHVraYh7fo2Oj4KBgX92cm9tb21lboJwdIBnaHBmXGZvdnuFgoubn5GRjYx/hpGQhHWAg3ZiXXiAmYFka2iLnrCxcH2HqqOUlqevmJOTlY12enp9dYB0hKCcoJSVkZmBjaaWgoO3t3h0dIGJVj5DQ0RAQFlRYm5yd3+YqLSlfYGOmqKus8Ofp5+ftKiUmJyUhHh4eHBoZIB0fIB4cHiAnJCIiJCIiHxseXF1eY2hpamlsopyZndvf5OAfJSciH11aXV9cm5mYmNTV3N3iIh8aElJXVlhbn5uVl5jZ3uXn5N8dHyAeGltaWVyVlpua29jZFB0aF1hXVJaal9XY3hwiYWRprKvu9Tk4cHq///zz8jIoYFthm5TY3uMmI2diY2Kqqabq7uktLy8sNHRqcnFya2x3cGetr7Orsbi4ufXt8u0jIyRfZpqR0NgYE1KTlNQQEFKX2RwXWpveHFaa4R1cmd5dm90fYqnuLnJqod0dXZ/b3yRfXZzm6CcgXmeysarq6O0sJyYua2lmXVpcY2Bbo6OfmpiXm6KbnqOlrrKxtayppuLk6eXg5isrHx1aYmCgpJzd3R4gXWFfm53kJStnXp+e4h8eXVuen97cHRxgaGmjo6rq7ubfEVNXZuXj3hiXlpGRE5VWH15bGhpZ2JweGNma2pqeHZ7koF/no+Mk353dXNteG2JdXF5Z3Z7dnt8dm5pdWdpg2Rxi3x2hWpianVvho+YnZCMint+g315hIBucG5xbW1xZ2F6a2tacIafsZl1gaCip5qPnaidoJmfnYN3Z2qFdXCMeIWBfYmNfX56epaDl5OAdJ2hxebGh0dDPEw1QVZaUm97eIyMnYGJssK6zre7y4OXmKyowLSImGxwcHx0cGhocIyEgISQkKC8yLSMhHx0YHR4bXWJhYmRhZGKbnpuWnODh4dslKCIfYVxhYp2coZrb2tXbIB8fHxlWWVNVl5iXlZrb19nZ3t4gIB0kIFlZXVudnpaa3Nrc3BUVFhlYWFeSkJXb2dwhJi5tcbO3+fn////vaLuz4OIiIGFhXqCa2NUdHxxbZmeopKbp4+MqKy8pbnJ9a2Ztq62sr7Kvqaqssq6y+v/8+fk+P/Uyb26qopfQDhRUVpaX2xxbXZzcIV6houIfW5/eFVndHl2b3yNsr+4ra2al5iBem9reHWBepK3xLiFgZa2zqens7y0rLS8ycm5oYF5gYl9hYaCelZqdnqShpq6xsLGspKai4eDh4+DaISkfXl9enJue398aHBtaW5mY3N8ZIF2amNvcHF1dnJzf3iIhY19psaiq8fPy2xAJW2fkHi1gF1YUUdWWVpfcIVuZnBobHlpY4d/cn2JjHGGjYCWg4qCfYF+jHVwfpBmanRmdXh2e3x9eXF5cH57YX2NnH5zdHJ1cHaJgIaPeIiMc3R/cGlqbGJjbHJ7cHVtcmhsenRud4eBen2JoJ6dn5yal5iYnI1zdHN3anl1dYF1dXGdcmpuanZ3g4OEmIh5gZnC1s+vU0hUTVleTl5Ta5CUkJGdkcLe7tq7l5N7kIiIlIiomIyUgIR4dGxwTHB4kIyAeICYpMDYzLisqJB4fHRwfYmBbX15hYKSinpaW3uHf3CYjIiRjYWVkoJqe2NrY1xobHB1aVFhblJWanJfa3Nni4NweHR8eHV9fXVldoJ2enNvV2dsXEBJTVVpblZOW19zjJiYweXq6tr/98Dc/7GyjqOHeHR9cX16couPiGhodXWOfpqbi4+ojHyIhZmdrbK2ppaKkp7C1qqrj6O/t7O70+/YuMDQ7em5wrqei1tUVGF2bn+LsLGipqO0ubLD2PXOf5SVal9wcX53hJGir5idjoqfhGVqY2N4dXGOvtfnwJiZqbq6s5+ns6zE0KSgnaGdkZG5sXl5cZmBZnJ+jqKalq6ajn5yfn5/d397f3hsaHyBfXluVmt7d3hweWleUlNfYHBpdWZXU2BoaWlyb3OEiJillZKu8rvDw8OgUClCiIh5cblqQUVKQ1RpYV9lgH6HiXB4hF5rkomKh6KbenSGioSLj3uBi4uLb2ptdWVqfXlydpKTcZeDY3Z5dmVha319fW93hIiAdn15fYuVioR6hXtsdG9kYVNnfYh5bHV6aXiRkn92cG1zgYObmp+jrp2KipuHdWxpbGxjfpV9cYVycoZ6amZrb3drbGxwaVlVXoKPk2NsXFFJUlpqa4d8pLClqamers7Wv29/i3yIfHyEnIyAiHyYnIx8aFhhWGx8cIBseJyYkJSIiJSUlJR8bHRwcX19fYV9eYqKjmpjg49zgJSorKWJeXpualZjX1NUTFxgWXFhbYaCbnJ7r5t/i6SkpKiMgIVxkY2Rfn5+gmNbQ1NYbFRIQT1JXWJ+fmdrc5CwxMm97e7ey9fEyK2RdoaXh3CIhYF5gn5/f4CQjY2NinqGm5uXgHiEgZFtcpKeoq6mh4eHm5uTi4OHm6ufl6C0wLiwzK2plYaGgndTQFB9hZ6uq9TgycrLx9jp5u/8//////+Cc2R9hoOIjX5/kH16fo9wZVZjZ2xtfZrKu9+4jJWlpp6Oh5enmKS8qLCMjYGBgZGNcXV1kX1pdYqWqqKOfnJ+fnJyfo93c297cHRkcYF5ZmZeW3NgTGFhUVJOT1dMZXlqYltfWF1tcmKDc4icte3OkrbHj7urjHQsMWl8eWVeYkg5REVHWmxnWVFic4WTj4d+enuSh5qVoKOBgoibfZCeiX2Ai3ltZWZzbmx3d4eDiYd5l2tpc2NYVmp3iYR8fZOTnraKbGp5k6GKenp7f3d5dnptXmJ6fHVslnllXmJyaXRoW2V8hImUm4+dg4KKhnt6aGtsaHN6aoZ6fnZ2Zm5va3ODeFhocFltbWpyk5NvgGhJTVZeal97j3iktaGJhopyioNjc4RkZHRoaISEaIh8iZ2llYl5VWVhbWx0jIhofIh4hHh0cIB8cGxkZHRoZW2BlZmZmqauemtva3N8jKCxqb2hgnp6a1+LazxMVGltZXF6mqZ+Y2ufh3x4jKSkmI2NfWV5lpp6bm93a1tbaGRkZGFlYX6KiqKri3eguNzd2a2iqqOjiHyJlXJqb39waHWFhYp6Y4OEaFlpbY6Ci4tvgIx8WWmFamJqjpOTk4uTg4uYkHx8fICAkIyQlJyMkZmdhYluenpra3BoZZ2ytr+31LW5wsvEsbG+z+jVurvArXJ7eHV2e3B5dmeAcW5na2BZWmtnZGWJmsK7u5iEcZWShmp3f4ODeISEbHh0XV1pWV1tcXl5fYGFeZ29nnJ6goqChmJnf29vX2hUYFxpcXZiWltbdGhMVU1STk9HWEBJYVZbW2BUaXZia3N4iI2t6dqGl4+jn3BcUChdZWZpWUtCTkRQUUxTY1leYFhqf6a3j4yOgH6Tno2JfomPlZ6PiJaTgIiMfnRxbWtwYnN+foh8iZd9bXFuY19iZGZ7fYaHiZOlqoRvaXBxgYGDcHhxb21mbWlhZ3VtbH2BcGNtdIWEiXdPaXl2e3yDi4N3cXZse3Zse4qGin9qfnZ2bmNbW1dfWHBUaGVhVWZmcnN/b2x0aWFdZmJ/b2NobHV1dXp6goJzh3NkcGxYbGxwhXl9gXWBkZGZeYFtZWVlaYScpIBwYICQgIRwnIB0aFhcZGR4YWlxaXWBio6Gh2tbZ3SAkJ2luZV+dmZjY29oQEhhZWFVZm56c2NHW3xcbGRobXl5eVlubmp+am97Y2N3bHiQcHmRhYmarra7x/fPiISwwc3Zvqqjj6SUuJlxinpna2x0bWVicmeDjIxtaV5acmdzeGCElYFdVnpaX3Nzh5eMpLisqJiIiIx8gISJhXl9gXl5fWZ6dmJrZ39gZHWlxtqzo8jElZ6zq6ydlouryMWmt6RxaldsaW5fWFlaW2BxdmNnYFlKS1dsbYmqsqubkIhtYXliXmZXa3d3ZFRMVFRgYWVlZWmBjYmVkXV9iYV5foqamqK2cmN/d2tfYFxgXWFpclZaW19gSEVJUmJTU0xgVVFWVldXVE1pYlZnZHyAhZWifop3d49oVEAgVGlVUk5KR0M4T19USFJhU2FkbHWFq7qVjaN8Z3+Jenx/d5mNl5WsnJaCjnt2hJl7bYV5fnt8g4WQfWxubm1jX2NkXXJ3eHR2cnqMgWppcGFtb312bHNqb1taYHlmcXNzgnVvd3d8ipjoolVVZHZ+eIeIgHRdWWF2d4OHnpqLZ2tvV29rT0tPR2RYUFBxZWleWlJjY3d8bHR9hYZ6j6ebiGhccXV1cm5uc2NzdGBgZGxscYGJlY2NiYGRhYF5cWVRXWl9jJyoiHhwiIh0iIiknHRscGhsbIhwcWGBfX2Cdpaah2NfZHyAfYWJdmJic2tvUGBMTF1RPUpiQjtPS0tcXFxodY2VdWFqYlJeZm97c4+DgJiYoO2hncW+ur62t7O3yMCYeJWZraaWo5u3wMTBnZKek3d4cHFpdnZTT4hkZWVqbmdfa3RohKHFonJma3N/d3yEoKCcpa2VjYWNfZGVfYV9cWVlcpqCYmpXU1dfaERhkara06egkK21utOwkKWun4idmnaThHmGY1xlcmdkUUZfYE1WW1BUVVpXV1xlcXZyZ2d0cH1ZZVZeZmNnY1tbVERAUGx4dHF1iZ2ZgZGFdWV9jY2Nko6esqZyf5O/i2xsWFR5ZWFyXldjbFA8SWlaYk9XTGBlUVpXT1BUSU5SV1dgYGFtfnZud3NjV0gsDCh0ZVI7QENAOVSAgU9YZG9lbHV0hYmQk4t6rYNxi4R1boB7oY+Vo7KOmIZveoeUqHFjg35zb3BzfWpcc19RT1BfZWVpgnl9eXF7c2dtZHBlX2VncnZlXFZka1xwb2V2cmxwe4+cq4p5p6RudmNeen+AeoCFgGpTYXt0gHuXlIBka29fX1NPU1hcTEhRTWFpZk5GR1dniIyEka2+yo6jk+jYaF11cV5qYmtjX2NkYGxoXW2BfZWlnbGhfYF1dWVVZV1laXl8kIx0bHR0eICEoKywpISAgIh8iISEcYmNdYaWpqaXd2NYgGxhaW1mXm53Y1dQWExNVVWKck5TT08wVFRIUUFdZWlqZmJqemdni6OLoKig6P/9//+2rrayr6ejk4yUcHV9hYaWenOTn7zIsZ2ifoejlIh1aV5eX0dUcF1tZmJvc2d0dGWRnbq+a2NndHRoZIF9hYmNoZGRiY6ampJydnZ2anZ6nod7Z2drVGh0cXmGstOrqJCdjaKPs7SFdo6rkJWCT2BZan90YVZnXEVRVl9gWVpTTEhNWk9rZGl5YmpbU1xUWFFVXlJiZl9nY1NMVGRohKS4rHWFkX11kXllaYWFfZmGfp6mioKPo8OLdHx0ZUVpdmJaU1tsUEVVdmpTR1A4UUVCXmNXTElRRjZPU1hgZWlmYmZbT0tENAQQTGhVTTdKSjw9TIGEZ12Ip3+Ii4+LhoyLgH6Ne4Z7gIl/bH2UkIiYnoWYfnqAkZCGVGR1ZGlsXGhlbV9qW1NFSFhnbnKNiYh+dHFmbWFgdmpgV2lxZWhZX3GZa25eXWVZX2hzc3N/dpuViZOmd21obYFwdXdlV2l4f3x/g4d8fWxkU1dXR0xEUFBELT1JTUo2TlpbW3ekhImt4fLul4Oz5NyhZVVGZmpnZ2tncGBYZGVdZWlxfZmVsaWNcXFZWW1pYX11cYCIdIiAcGhsfICstJyUiIyIfJSchIB8bYV9gZKerp+Lb2hkZHFtaVZOXmtfW2RsaHF9eq6+W2trXHRshIFJMTlSVl52ho+Xh4OYyPT0/7mx7dn6/8aKppevo5SglIB5eYF+dnJvY3OMpJ2Zjnp7c4iMkXlyWldXTEhZWWpiX2tsfGhZeZayyqNbW3BgaGVtdXl9kqaKipKGjo6CioJ+boJrh5efw59rYGxsjK19cn6ur7OceJ2KfouAjIVyc2dkaUZXPFlmX3xhSl9gZV5aS1hVSktESE1SU29oaF1aXl9ja1hQWW1ZYmpuZnNve293jISEpLi4gIR9cX15bXl1kX2FjWZ2goJ6io+bj2d4mIxxVWmGZktbbGRkcW2GjkMzSDxFSVJmX1RMMVFaPkdUXFFhaWJaXk83OywIADxgbE09PlY/PEVgenZvZKy/eomahG17c3x9fXt3fXx5d3Z4eJGNlYF/dXuGiZKNjnVjXnJncndkaHBra19XV1ZYWGZ6fIaTnH6BdXVmbW1/hHlRUltVa1xdXmtbX1RSXXZ7aGZkcGR7koyMkJN8eGZ7lIZPWnFya3N7gYyMj4V9aFhUTDg4MDQwQDExRUE+RkJOV1tfhKTEpa3K5sKLf6Cs0LV9aWZibm9vY2RYVGBVYWFlcY1tjZmVlY19cV15fXmNgXlxgHx4mISEhHx4bJCMhICciJSYlKiYfHxtaWl1ZXaGgm9fX2hocG1lVlJWY19gdJCNobHG5v//w7+EYEx9aVlGRnaCnqPDy8/AoMT//+X17YV+npZWbneXh5uMhJCZnY19enZ+e3dveISZnaqeh5ucfIWBgpaPc2BMZXVOZod3YHR8aVVWWnafh1BcZG15YWVueo6OnnaDh3N3k59vb2tze4+Tp6/MpGBkdI2NkX52lp+TmISBfXJvh3RxcV5bXFxRRmtkdZKDlHlaZ2BpXldnbF1aQ0RISU5qd2hQUWFaWmNbaFxkbVl1XmJmb293f4+btKiIkJR0YGx5gW1laYGBcX2Bbmp+epafi5OrgIiYnYVpXmpiV2dsYHFtdp6LRzNUTE1WYm9nTExFcXpnQ0xUXV1ZUlZGPzcnDAAkTGRkbEVCPjw5UG55d2RylqB4hYV3dHOEfoh8i4N7aHd5d35zgIOLe5GPd5icnoR8gHt7dGRmcX+GhYaPgHtxbGJWXH58gJCWhIR4bm51d3qBhWVfUFleW1BSSk1QV1VRbXFRVWtwdWtrc3ByYoRyW2Z7aFVvlJx8ZGGCdoh4cXFkQFRIQDAYLCwlJTE9RTpSVlNrc3yA1P2xkbayi4d7fHxtaXFmXkpvW2dbTFRcZF1pZWl9iV1ZgYF5hXlhdYmhqbGJeWlodIyYgJychHiMlJh7h5uopJSctKB4eHBdYV1RZnJmU1tfWGRkZWFaXmpzb4SUvM29utr+w//3lHhgYWVdoraWwuv/8/f///SozP/90Zlihn6GloeHm4t8fISEiY2hlo52coubi3yUnZmOkpd/jIR9iY6an5eAdHWJqoqDh3BodGVlWl5jb29QSFlRVWJianqOk5OXo4+Df3OHh2t3d3t8fHigpIB0ZHWFnYVydnqDi5h8cW1mVl9nbFlebmtgYVZOZ4SFkpOcdVZnhH1mX3NcWVI7RFhNYlZLWFRRXWJeX2toYGhZYVlecnp2e4ujp4+vnHBcdHBkdIWBbXFxdX1pZWliZnZ6ioufn7OMiJithWFiVlNfbGBwdWFmdlc3TGRdcVp6b1NUWGVtandXSEBNUUFSTjozIwAAKFBMRHiEQUU+TjlyZ2N2bW5vf5CHhox/eWyDjpWdgXl2Zm53cnx3cXd4jIuRlZycnpmVqKqfinB1h5p1cIyCiIuSh4Z0dH6IiouZiX11dIZ5aXx8aWBQXlddVkhWSERQWVlhb3BfZWdlVGp3cHFsdXhoUUtPWHSUiohTZWBkam1dYlVJRDAkLBgYJC0pMTFCVkZec3d/jICUqaWOmqaHh3h4fH19fX5uUldLX1hccGRpZWVZYXVtXVlpaV15dXmFlcHJqXlpeGx0eISAlIx0eGeDf3eHj6eTg4iQfHhYWFBJOVVqXmJfX2t0iGhtjZJ+douPnKTZ/92yrq/nv5iAiJGJkabW/8ev29/QqLC8qYmFnYVyUl5iZnt/h5ukoJiEgX2VdX6Khntze4x0hImhlZKSk3dYTFVdeoaDl4yFjaKux6+jkHxtRT5KW0d3aEhNTV1OWnJjd3+Hg4eQbHxweHx0bHBsaHBocHRUVHmRjZGBemJma29oaGxtdXZbZ3xwaVpaT1BhbmdzjI1+h5SBcndwdXpzc2xNUltbYGFqTl9jWFVFUl5ua1dkZFRRZX1ufoKCo5efq6tzcFx0ZGh8mGlpYWVtbV1dYmZyZoaPk5erjHB4kaWNbmZeW19gcHVtZWpmU1tcWHl9fo5rW1xoZWmKa19QQDhFRUU2KhoDAB9TT19ga2RAUFVKUm5WcYFqdHuAiYWMnoVkeHCLmJiJbW9mY25xcIGAc4eAfYiClKSrpZixs823bW96gXF7h3yYq6yLmJOLiJCKjYyMf3xzbGxlZGlsWkRJT19ZSEVASFNsd251i3JVYmdQY11XV2NjZlVIRFlia2pjTFhlZXptU1ZjWkU8MCQgGBQZGRkpPUpabnuTk6escH2JjYqChouTjHyQiZWRlnpqX29DZHB4YHl1XWFdaW1ZUV1tcWVphY2VpbGNbXGEkHRobISUfICLd5t/c3uDe29nX1tUSERAQElhbW1+jpaHq6ikiJXV9u6nf5eopLHR0qKSq9OYpKyJjZaeuvL/25t8eHRgcXlFUWGCam5eT1Nba2tscHRwdXVhaXJ+iqqXf3d0eISRjYmGgnt7fGhlYV5qf398jH2Brravj7ykmX1uPjtDP1BYRUVaWk5TZ2NjV2xsdHBgYFxocGBocHBsVFk5TVl1kZWdqpKWXltnX1hkaXVyZmdjaG1tYltbVFlmd2hwiYKLhIFue3CFfnaHZFFab2N0dVlWZ2dEUFFBVlZfa2hQWGFxhWVufoKSi6O3e2djZGRYeHRkWV1ZYV1hVV12anJufpebi5SUbHiBkZlyfndfX2x4ZWVqfoN/b2xoiaGecmNvaGxxeX52Y1NMLDk9NSYaAAAbR2Nbc19XP0BQd2hoZmR6d217boR+eIudjXZsa5yAf39yb3h0e4B3jHp1hXiKf4yjoKSpl52IrKd0Z32FhI2PlJiEmIKDf4OIiImEeXyFcHptXF9baoJxRj9WTUU8PjpGSU5STF5tXltXXmBMQk43J0lUVl5dWmVmYW12fXJ4cnluX2RKTUhIQCwgFBUJAR1KXmKOd4d/nIBYeYV1go53c4+QiKS5pYqOgmd3c0N4aGRoaWlZWWVhWV1lWXFxeYmlpY2hoX2FhIyEYGh0eIBof3+Db3Nvf3tnV0tDQz9ASDxQXIGJmarK/8fr4My0lcHu+rt/fJiFjZWShpO7nJCgoZGOop6/89OvhHx4fHVtcWlSTl5qb2dTT1NYXFRgaG1pZW1yXm57e497bIiYlZmBdn6Hf3h8dYF6XmNviJSZkXqGg3+EoJGNfmpXU0dEZElJTlZiV2NbUFhYWFRYaV1VSVVlWUlJZUU1MSlVcXmBkpKKenZTY1NYVGFtXWZaW3NsbW1qa3twdXZneHhlam9seXJrfIl+bndoZXZ+g4x1YVpbUzhEPUFOWmNvb1BUZGFpYV5qfpKOn4tvW1dcZFhsbGxlaWlZVVVRWnJmanJ/h3t7fJB4fYGFim5+f2todHlxbXp2f4dgcHyVtY5ya2dYaGltXm5jP0QoIC0xHQUAFkZKWl9vTzo/O2OWimdkZG9zcH9tf4eHlYSLf295gYCBgnJ5j4ODho1+cnWPgYx8jZCgq5SejJCKh4VvcneIo4mBi3qMe3F3iZKBgXBpbmxqa2VeaGJ0dltPREtSRjs0OEQ/NkhLQVZaWWhthWgyNzE1YVBibXZ0d3N5lZi0xKaThYmDhn14fIBkZDQcGSUlIU5SWmp/c2d0aHyZlX2Opo+Ti7SsneHlnoJ2Y3NzV1hQTGFZUV1BTVldUUlVZXl9ka21mZWhmYlwiHhscHBodGt7d3tbR0tPP1NLS0tXS2NQTGh0ocm54u7//+PY2JR9kY5mX2+UlJGJjqZfb4uEpLmhtr6qo7ezmJCAdFlRXV12clJOX2tnU0NQTFRcaGlteXmOjnpqW1dfX2RgZIWloX52d3tzfIB9XVpOb1NwnY2GgmNjSFxxgWZSQ0dzdFhlYVZOQkM/R0xMODxFQT1FRVl5aVlRUVExHTFVXWlpVl52dmpyX1dXWFhYWWVOZnNrXGxZYXKPjICZjnN8YFlmZ1RlYl9sdXp2d4CNpp6TeGmFgmJPSDxBQUFebntrW1hkeE1dVW5yio6HW1NXR1NscHRkYGl1bWFZUVJibnJubnt7f4h0fI19hX6GZnt7V3CEYW12dnqDe2h0cJWZdm5rY2CEcV1iXlY7MywoGCUFAA1CXlJOWl46Ji5Lao6GYGRpboGBkJeRhXh3hoJuamtlf4CHg3aCfnt6i5KGc4CDfnKGhpCdmIx4d35yjn97dW2Hd3KIgXdxeYeBkn6Ej4FxYVxhTFtpYG1cT0dTQVA+KS42Mis0OkhQQ0pLRlRiVC9BTllwdnWSs5p6lIyPs8bDub6Reo6BZVx8WGRYGCwlISFFZlpWYm9XW2xwhJWVkYqWh4uH5LSRobmShoqPl5twSExUUU1ZQTVJUVI+RU1ZYXmVpZmJjZmhmJSAcGhkbHRnc393c2MzP0M7S0Nfb2dnZ2B8fJDE//XGyu67n5CslW1xdmJfb4BwgYmSkoODhKCpsa2afo+fn5SQmIl5WTVWbnJ6c2tfV19MPERITGF9fYGRmrLSxpdvR3NkUGRpcY2Wdm5ni3x0fXFyXktvVGiFaW5+b2dMWGFNVl5bY3x4hXVpXk43O0M4ODwhKSUpNU1RXWlpUVE5IjI+WnZiVlJeVlpiUltXZ2NsYHF5aWZmY3tscFVqeoN4mJmSg2xsbWZfZGFSX2RpYXJviJ2pomNUYImuekM/QEhBSVZWdmdvfHxsYVlJWVZidk5PSz8zT2hcaGBkbWltZV1abnZyekpnb3t4fHBweWlxcmpia29odHhZYWZmdn97eHiAlW12WmNbW3hwXVVOPjsrJxwMDAANPU1dWU1GPioZKlJxgX1rZGt5i29sk5GCcHqWhHhwZmhvcXOKgXRxeIOUprKIc3l1XX55gouSgIJ0fXOEi3V0aW97c293bXx+fH6EhH2DhXBiXVhhaGNnU1VRUj9HPz0vITk1MzA6S1E9OD0xSUM8WXR5fJayyeXqvoCUnnF5kXx9gmhza1JBPTgoOCQwODEVUYF2joZue5NrWGhwgZF5io5vd4uceI2RkYKalpezn4RQSEw9RUlFRT1RPlJZSVFRZX2NdXmRgY2AbHyAcHB4Z09PT193X1NLa2dXZ3OTk3tbb2yAlJitoaGqpod/lLitgXJuW1+AgIWRloqLk4CMqKnBqo53p5eUkJCFcXVdTk5ydn97c2tUVExMPElRVYGZfpqmvs6rj39fiKCAbVlVen5mc3eMfHV5cnZjZ3hoaYWCfntbVFhVTVpSW090jI2FfVJGPy8vKDg0KR0pHRkhKi5CSlY+NjIuWl5WSlZWSkJSWlpXY193hGhoZXFtYmp7c2h4aXJ+f5ScoaqHaHRxXmdkWVpXWGRdbmt0dXl6T2N0fbVuP0NIWGVdUVZmY3OTeHx0ZVlRRlZWQkJHN0NXXFhgYGxtcWVhWVZiZmJqX39vZ2xkZGlhYWpqUnNva2RkaXFlYmpzZ290ZHyJYWZiZmtfWEhZZUk2OisfEwAAEEBUWFVRPT05JSg5UWl0cXVqcXeChHSFjX98hoOBg2puZW59eH6Cbmp0iIZ7fYFvdX5pe3ODhpCLanR3eXh7aV1jaXKCdmxueHhebnZ1b3FxamxkY3BdX1xNSFBXQEYyOConMDE1LTI9REI9O0FddXqTt6eHpKK1wujdtHh8c2xseXZuWExmWk1lSGRsaHSMvX11nYqa1rK/08eUbIx1cXV2ZnN3g3B8iV15jpKen5ODgFxQSEFJTUU5NU1VXV1JZWlxhXF5cW1peHRgWFxgXGtXU0NXf3Nrb2NyV2eHf7v3/8ODgJB8nJ15gYZqf3uQmLmdblpvb3CAeY2WiouHcISVrbKSg4ertKSQjWltgmJqYmt7e4d/XEhYTFRdVVlhkZ6Wdpavo4+Pc3CEqKWBbVVuknt7e4RscXV2Znd7eHBhXWpyd2tUVFVVWlpPS3x8gZGCXj4zJyQgIC0hGSUlGiIyLioiOioiTmpeUko+TjY+Tk5KU19nZ3ugeIB1ZXJubn9zWFxpbm6LiIx9emtocF1OW1xlYk9gaHV2X1xcYVZLU0hJTUY+R1dceHVdWlJea3+AdGhhSVlZSlZORkM7S0dcWFhQYGVdXV1aamZeWlNjc19wZFxhVVlmbmJbW2t4aGRtaV1ecnNjZ2SEcGVhaWJqf3dnVExBPTkyGhYDAA83X1xYTEA0ODQcO1R0i5iBgYGIhISTnJV9doqIfXVqYmNubF9ic29lYWVtc3preWdndW9lbouEf2tpd3ZxdmtgY1tdZW16aHJyaF50cnR3aWxrY2dnaGFcSUdFQDs9MiA1KiosMDk0PD9CTlBQZH6oopbHpZ6KZ4aAi7GVdnl9goSEiHp1bW1ZaYh8jIikmNj12XmRdXKSmtvn08SQgHV9cX5yZ3treIR9fYGGhoafj2NgaGhUTT1JQTk5RU1NTVFpXXF5eXVxbWBgUEQ8QEA3N0NXT1+De6aWhn5Wbmp/o+/fy4ePlICQgYVtdoKDf4SEkXlyYl93bHB5gnqDh4CMiYWlkoZvg5CoqIl9cXJ+mpqLb2tnbHBkaIhpdX1lXWp+lo5uh5+Ti3tkdHCAbWlxbnqSf19oZGxhaWpiV190ZElSXmNbYFBhcX5ub1dseHBZXW5KOycfGCgUCRUNGRYWFh4mCgoeGi5CVkI+Oi42PjI6Rk8/R19jfICAfIV9ZnJeX2dMaHV6hpOEiF1WX2RcWWJraG1aU1d4jW5TR0RZRj5HQExFYlpjW2R0gVlJRmJrc3NYYHRpbWVKUk5GT0NHV2xcSFBZYV1hYWJqXlpXX2tjdIRoYGVZTVJmYmNfW2RkcG1lXW5eZmdjX4BwcG11en56b4ODbFhQQSElMgICPm97b1dHQ0c/QDhjc4+X4t2VmJSknZ6hmJCPkYyNdWVranJTbIZ/enFwXG5kbGxfcW1sZGtfaXJoWGxwcmVjZWNmYVZhZV1xbHRfXHByeXddaWZlbWhoYE5PP0pAPDQpIiclJiYmNTlFY32Aom+InZmzoZOcn4+KfYeEpJutgmVtZnBfYnR0ZWF4hHiEoLyswM1VZW1lbmaCl4+jrLCQgYltfnZ3c2t4eHltbXJ2foeDd1NUZGBJLTEtKSE1KS1JQVlRXW1lYXF0TDw4JDBALy9HQ1tLV3Z2inJaSmZeTl53s2t3d4d8aGxhcWlmeot/dHhlaXJyZ2hobX2CeodnbISJgZKKi3uMnKSlkYVyep66s7d/Z2B4hICApYmFuZV2Vm5qcodvf3t7eFRUcHFZZWpmZndvY2BYTU1WRmNbWFxNSVJaW1uIhIGFkoqHd3h4gXFVSi4jFwsEBAkNCRENAAAAAgAAABoqLjYyNiYyMio2Mi42Rz8/U1NseHiAdXleVlJTU0xcZXqKf5BsVWZfX1xdam9kUVZeY3B5Wj87QDlGMj8wKCVZUldjZFxYYV1SXlpTV2RweHR1eWVaWk5WW1tjc3BgWFlpYWVqam5iWltve3+EiHx5bWVZVnJqW2tjXGRkdXF1dnZ2g39vZICcwI2ZpaqqvsuHiHBMKSVBJT1qgpquhkpTS1dbVw=='),c=>c.charCodeAt(0));
    }
    const f=8+4*j;
    for(let y=0,t=0;y<size;y++)for(let x=0;x<size;x++){
      const u=(x+.5)/size,v=(y+.5)/size;
      const grain=hash(x,y)-.5,low=noise(u,v,4),mid=noise(u,v,32),fine=noise(u,v,256);
      const cloud=low+.53*noise(u,v,8)+.32*mid+.18*noise(u,v,64)+.08*fine;
      let k=1,add=0,R=0,G=0,B=0,relief;
      switch(group){
       case 0:{ // Flake lacquer, pearl and candy finishes
        const flake=noise(u,v,512);
        k+=.09*cloud+.18*fine+.16*grain;
        add=flake>.29?140*(flake-.29)*5:flake*22;
        if(j===2||j===3){B=38+42*sin(tau*(u+v+cloud*.2));R=28-28*sin(tau*(u+v))}
        if(j===4)add+=17*sin(tau*12*v+low);
        break;
       }
       case 1:{
        const a=(u+(j===2?v:0))*f*2,d=(v-(j===2?u:0))*f*2;
        const p=Math.floor(a),q=Math.floor(d),over=((p+(j===1?-q:q))&(j===0?1:3))<(j===0?1:2);
        const s=over?frac(a):frac(d),l=over?frac(d):frac(a);
        k=(.38+.75*sin(Math.PI*s))*(over?1.42:.82)*(.9+.16*cos(tau*l)+.19*sin(tau*s*12)+grain*.22);
        relief=.25+.42*sin(Math.PI*s)+.09*cos(tau*l);
        if(j===3&&!over){R=40;G=24}
        if(j===4&&p%6===0)B=80;
        break;
       }
       case 2:{
        const h=j===2?u+v:j===3?Math.hypot(frac(u*4)-.5,frac(v*4)-.5):j===4?u:v;
        k+=.16*cloud+.08*grain+.12*(hash(Math.floor(h*2048)&2047,0)-.5)+.042*sin(tau*1024*h+mid);
        if(j===1)add=cloud<-.26?45:0;
        if(j===4&&Math.min(abs(frac(v*12)-.5),abs(frac(u*12)-.5))<.02)k*=.48;
        break;
       }
       case 3:{
        const a=frac(u*6),d=frac(v*f+(j===0?abs(a-.5):j===1?a:j===2?0:j===3?sin(tau*a)*.3:-a));
        k+=.4*grain+.17*fine;
        if(a<.09||d<.13||(j===4&&frac(v*f+a)<.15))k*=.28;
        else if(a<.13||d<.17)add=20;
        else if(j!==2&&frac(d*4)<.07)k*=.55;
        break;
       }
       case 4:{
        const stone=noise(u,v,512);
        k+=.29*cloud+.44*fine+.41*stone+.55*grain;
        if(stone>.3)add+=34;
        if(j===1)add+=grain>.46?65:0;
        if(j===2&&abs(low+.12*mid+.05*fine)<.012)k*=.28;
        if(j===3&&abs(u-.5+fine*.006)<.05&&noise(u,v,128)>-.32){R=165;G=121;B=9}
        if(j===4&&abs(u-.5)<.055&&frac(v*2)<.63&&fine>-.34)add=144;
        break;
       }
       case 5:{
        k+=.19*cloud+.12*mid+.11*fine+.14*grain;
        if(fine>.34)k*=.63;
        const a=frac(u*(2+j)),d=frac(v*(2+j));
        if(j&&Math.min(a,d)<.012)k*=.49;
        if(j===2&&Math.hypot(a-.11,d-.11)<.034)k*=.38;
        if(j===3)k+=.07*sin(tau*v*64+mid);
        if(j===4&&abs(cloud)<.015)add=51;
        break;
       }
       case 6:{
        const y0=v*(8+j*2)+fine*.046,row=Math.floor(y0),x0=u*(4+j)+(row&1)*(j===3?0:.5)+fine*.04;
        const a=abs(frac(x0)-.5),d=abs(frac(y0)-.5);
        k+=.38*(hash(Math.floor(x0)%(4+j),row)-.5)+.24*cloud+.2*fine+.17*grain;
        const shoulder=Math.max(0,Math.min(1,(.48-a)/.066,(.46-d)/.13));
        relief=.1+.72*Math.sqrt(shoulder*(2-shoulder))+.06*mid+.045*fine;
        if(a>.48||d>.46){k=.2;add=115+grain*25}
        else if(a>.46||d>.43)k*=.69;
        break;
       }
       case 7:{
        const p=v*(4+j),w=p+.23*cloud+.018*mid;
        k+=.24*cloud+.17*sin(tau*w*7)+.09*sin(tau*w*39)+grain*.1;
        if(j===2)k+=.16*sin(50*Math.hypot(frac(u*3)-.5,frac(v*5)-.5)+cloud*3);
        if(j!==3&&frac(p)<.018)k*=.4;
        if(j===4&&frac(u*3+(Math.floor(p)&1)*.5)<.01)k*=.35;
        break;
       }
       case 8:{
        const vein=abs(sin(tau*(u*(1+j%2)+v+cloud*.65)));
        k+=.23*cloud+.07*fine+grain*.045;
        if(j===1||j===2||j===4)add+=115*Math.exp(-vein*20)+20*Math.exp(-vein*4);
        else k-=.43*Math.exp(-vein*13);
        if(j===3)k+=.1*cos(vein*47);
        break;
       }
       case 9:{
        k+=.18*cloud+.3*fine+grain*.18;
        const a=frac((u+v)*f),d=frac((v-u)*f);
        if(j===1||j===4){k*=.65+.44*sin(Math.PI*a)*sin(Math.PI*d);if(a<.022&&frac(u*128)<.55)add=95}
        if(j===2&&Math.hypot(frac(u*64)-.5,frac(v*64)-.5)<.2)k*=.15;
        if(j===3&&abs(mid+fine*.15)<.04)k*=.6;
        break;
       }
       case 10:{
        const a=u*64,d=v*(64+j*16),q=(Math.floor(a)+Math.floor(d))&1;
        k+=.16*cloud+.19*grain+.23*sin(tau*(q?a:d))+.12*cos(tau*(q?d:a));
        if(j===1&&frac(u*8)<.3)k*=.61;
        if(j===2&&frac((u-v)*16)<.5)k*=.72;
        if(j===3&&(frac(u*8)<.16||frac(v*8)<.16))add=65;
        if(j===4)k+=.26*sin(tau*(u+v)*32);
        break;
       }
       case 11:{
        k+=.67*cloud+.67*fine+.38*grain;
        const blade=frac(512*u+f*v+low*6+mid*2);
        k+=.29*sin(tau*blade)*cos(tau*(v*32+mid));
        if(j===2&&fine>.24)add=54;
        if(j===3&&cloud<0)k*=.69;
        if(j===4&&fine>.29){R=132;G=100;B=72}
        break;
       }
       case 12:{
        k+=cloud*.34+fine*.26+grain*.28;
        if(j===1)k+=.1*sin(tau*(v*16+low));
        if(j===2&&abs(low+.14*mid+.03*fine)<.015)k*=.32;
        if(j===3&&fine>.23)add=51;
        if(j===4)k+=.18*sin(tau*(u*4+v*16+cloud*.3));
        break;
       }
       case 13:{
        const a=frac((u+(j===2?v:0))*f),d=frac(v*f),dist=Math.hypot(a-.5,d-.5);
        const edge=j===0?Math.min(a,d):j===1?abs(dist-.32):j===2?a:j===3?abs(a-abs(d-.5)*1.5):abs(abs(a-.5)+abs(d-.5)-.42);
        const light=Math.exp(-edge*60)+.23*Math.exp(-edge*10);
        k+=.16*mid+.08*grain;R=light*[34,12,171,247,230][j];G=light*[147,235,35,46,155][j];B=light*[255,227,255,7,43][j];
        break;
       }
       case 14:{
        const mask=cloud+.19*noise(u,v,16)+.016*grain;
        k=mask<-.29?.38:mask<-.12?.78:mask<.08?1.18:mask<.28?1.7:2.35;
        if(j===1||j===3)k=1+Math.round(noise(Math.floor(u*64)/64,Math.floor(v*64)/64,8)*4)*.31;
        if(j===4)k=1+.47*Math.sign(sin(tau*(u*4+cloud*.85)));
        k+=.12*grain;break;
       }
       case 15:case 16:case 17:{
        // Warp the repeating photo slightly without breaking the UV seam.
        const sx=1024*u+id*73+38*low,sy=1024*v+id*113+38*noise(u,v,8);
        const ix=sx|0,iy=sy|0,ax=sx-ix,ay=sy-iy;
        const x0=ix&511,x1=(ix+1)&511,y0=(iy&511)*512,y1=((iy+1)&511)*512;
        const a=skin[y0+x0]*(1-ax)+skin[y0+x1]*ax;
        const d=skin[y1+x0]*(1-ax)+skin[y1+x1]*ax;
        const detail=(a+(d-a)*ay-128)/255,warmth=noise(u,v,16);
        k+=.075*cloud+.04*mid+.017*fine+.019*grain;
        add=detail*(32+.38*r);
        R=6*warmth+2*low;G=-2*warmth;B=-4*warmth+2*mid;
        relief=.52+.23*detail+.024*mid+.017*fine;
        break;
       }
       case 18:{
        const warp=sin(tau*u*144),weft=sin(tau*v*144);
        k+=.07*cloud+.1*grain+.055*(warp+weft);
        if(j===0){ // Oxford shirting
          const thread=sin(tau*u*48)*sin(tau*v*48);
          add=thread>0?64:6;relief=.5+.13*thread;
        }else if(j===1){ // Corduroy
          const ridge=Math.pow(.5+.5*cos(tau*u*24),.35);
          k*=.44+.68*ridge;relief=.19+.65*ridge+.024*grain;
        }else if(j===2){ // Chevrons of interlocking yarn
          const loop=cos(tau*(v*32+.65*abs(frac(u*24)-.5)));
          k+=.21*loop+.12*cos(tau*u*24);relief=.48+.17*loop+.08*cos(tau*u*24);
        }else if(j===3){ // Honeycomb thermal
          const cell=sin(Math.PI*frac(16*u))*sin(Math.PI*frac(16*v));
          k*=1.06-.28*cell;relief=.75-.5*cell;
        }else{
          const check=(frac(u*8)<.5?1:0)+(frac(v*8)<.5?1:0);
          k*=1.48-.48*check;add=(2-check)*16;relief=.5+.035*(warp+weft);
        }
        break;
       }
       case 19:{
        const thread=.5+.5*sin(tau*(u*112+v*96));
        k+=.055*cloud+.105*grain+.075*thread;
        if(j===0){
          const sheen=.5+.5*sin(tau*(u*3+v+low*.28));
          k+=.27*sheen;B=23*sheen;relief=.47+.045*sheen+.01*thread;
        }else if(j===1){
          const stripe=abs(frac(u*12)-.5);
          if(stripe<.03)add=112;else if(stripe<.055)add=28;
          relief=.49+.04*thread;
        }else if(j===2){
          const a=frac((u+v)*6),b=frac((v-u)*6);
          const puff=Math.pow(sin(Math.PI*a)*sin(Math.PI*b),.43);
          k*=.64+.51*puff;relief=.14+.73*puff;
          if((a<.032||b<.032)&&frac(96*u)<.62)add=94;
        }else if(j===3){
          const mesh=Math.hypot(frac(24*u+((Math.floor(36*v)&1)*.5))-.5,frac(36*v)-.5);
          k*=mesh<.27?.2:mesh<.33?1.35:1;
          relief=mesh<.27?.08:.62+.075*thread;
        }else{
          const chevron=sin(tau*(v*40+4*abs(frac(u*8)-.5)));
          add=chevron>0?63:0;relief=.5+.08*chevron+.03*thread;
        }
        break;
       }
      }
      // Pack material height into the unused channel of renderer-only maps.
      if(heightMap&&group>=18)relief+=.022*fine+.016*grain;
      if(heightMap&&relief===undefined){
        if(group===0||group===2||group===8)relief=.5+.07*(k-1)+.018*fine;
        else if(group===7)relief=.5+.26*(k-1)+.045*mid;
        else if(group===3||group===9)relief=.1+.57*k;
        else if(group===13)relief=.35+Math.max(R,G,B)/500;
        else relief=.5+.26*(k-1)+.09*mid+.03*fine;
      }
      data[t++]=r*k+add+R;data[t++]=g*k+add+G;data[t++]=b*k+add+B;data[t++]=heightMap?255*relief:255;
    }
    return data;
  }

  // Generate the smaller fallback off the UI thread with the high resolution map.
  function generateMap({data:{id,size,opaque=false}}){
    const pixels=texturePixels(id,size,!opaque);
    if(size===4096){
      const small=new Uint8Array(1024*1024*4);
      for(let y=0,t=0;y<4096;y+=4)for(let x=0;x<4096;x+=4){
        const p=(y*4096+x)*4;
        for(let c=0;c<4;c++){
          let sum=0;
          for(let j=0;j<4;j++){
            const k=p+j*16384+c;
            sum+=pixels[k]+pixels[k+4]+pixels[k+8]+pixels[k+12];
          }
          small[t++]=sum/16;
        }

      }
      postMessage({id,size,pixels,small},[pixels.buffer,small.buffer]);
    }else postMessage({id,size,pixels},[pixels.buffer]);
  }

  const Textures = {
    catalog: [{"id": 1, "category": "Lacquer", "name": "Ruby Flake"},
      {"id": 2, "category": "Lacquer", "name": "Glacier Blue"},
      {"id": 3, "category": "Lacquer", "name": "Iris Shift"},
      {"id": 4, "category": "Lacquer", "name": "Lagoon Pearl"},
      {"id": 5, "category": "Lacquer", "name": "Solar Gold"},
      {"id": 6, "category": "Carbon", "name": "Plain Carbon"},
      {"id": 7, "category": "Carbon", "name": "Silver Twill"},
      {"id": 8, "category": "Carbon", "name": "Diagonal Graphite"},
      {"id": 9, "category": "Carbon", "name": "Bronze Hybrid"},
      {"id": 10, "category": "Carbon", "name": "Azure Tow"},
      {"id": 11, "category": "Metal", "name": "Brushed Steel"},
      {"id": 12, "category": "Metal", "name": "Aged Copper"},
      {"id": 13, "category": "Metal", "name": "Satin Brass"},
      {"id": 14, "category": "Metal", "name": "Machined Discs"},
      {"id": 15, "category": "Metal", "name": "Gunmetal Panels"},
      {"id": 16, "category": "Rubber", "name": "Rain Chevron"},
      {"id": 17, "category": "Rubber", "name": "Rally Cut"},
      {"id": 18, "category": "Rubber", "name": "Track Blocks"},
      {"id": 19, "category": "Rubber", "name": "Wave Sipes"},
      {"id": 20, "category": "Rubber", "name": "Cross Lug"},
      {"id": 21, "category": "Road", "name": "Granite Asphalt"},
      {"id": 22, "category": "Road", "name": "Wet Bitumen"},
      {"id": 23, "category": "Road", "name": "Cracked Tar"},
      {"id": 24, "category": "Road", "name": "Yellow Centerline"},
      {"id": 25, "category": "Road", "name": "Dashed White"},
      {"id": 26, "category": "Concrete", "name": "Cast Cement"},
      {"id": 27, "category": "Concrete", "name": "Slab Seams"},
      {"id": 28, "category": "Concrete", "name": "Tie Holes"},
      {"id": 29, "category": "Concrete", "name": "Board Form"},
      {"id": 30, "category": "Concrete", "name": "Dark Aggregate"},
      {"id": 31, "category": "Masonry", "name": "Kiln Brick"},
      {"id": 32, "category": "Masonry", "name": "Old Warehouse"},
      {"id": 33, "category": "Masonry", "name": "Sandstone Wall"},
      {"id": 34, "category": "Masonry", "name": "Slate Tiles"},
      {"id": 35, "category": "Masonry", "name": "Narrow Brick"},
      {"id": 36, "category": "Wood", "name": "Cedar"},
      {"id": 37, "category": "Wood", "name": "Honey Oak"},
      {"id": 38, "category": "Wood", "name": "Knotted Walnut"},
      {"id": 39, "category": "Wood", "name": "Maple"},
      {"id": 40, "category": "Wood", "name": "Teak Deck"},
      {"id": 41, "category": "Stone", "name": "Carrara"},
      {"id": 42, "category": "Stone", "name": "Black Onyx"},
      {"id": 43, "category": "Stone", "name": "Green Jade"},
      {"id": 44, "category": "Stone", "name": "Banded Agate"},
      {"id": 45, "category": "Stone", "name": "Blue Quartz"},
      {"id": 46, "category": "Leather", "name": "Espresso Hide"},
      {"id": 47, "category": "Leather", "name": "Ruby Quilted"},
      {"id": 48, "category": "Leather", "name": "Perforated Black"},
      {"id": 49, "category": "Leather", "name": "Saddle Grain"},
      {"id": 50, "category": "Leather", "name": "Navy Stitch"},
      {"id": 51, "category": "Fabric", "name": "Canvas"},
      {"id": 52, "category": "Fabric", "name": "Striped Linen"},
      {"id": 53, "category": "Fabric", "name": "Denim"},
      {"id": 54, "category": "Fabric", "name": "Tartan"},
      {"id": 55, "category": "Fabric", "name": "Twill"},
      {"id": 56, "category": "Grass", "name": "Meadow"},
      {"id": 57, "category": "Grass", "name": "Dry Prairie"},
      {"id": 58, "category": "Grass", "name": "Moss"},
      {"id": 59, "category": "Grass", "name": "Pine Turf"},
      {"id": 60, "category": "Grass", "name": "Alpine Bloom"},
      {"id": 61, "category": "Earth", "name": "Packed Dirt"},
      {"id": 62, "category": "Earth", "name": "Dune Sand"},
      {"id": 63, "category": "Earth", "name": "Cracked Clay"},
      {"id": 64, "category": "Earth", "name": "Gravel"},
      {"id": 65, "category": "Earth", "name": "Desert Ripples"},
      {"id": 66, "category": "Neon", "name": "Blue Grid"},
      {"id": 67, "category": "Neon", "name": "Aqua Rings"},
      {"id": 68, "category": "Neon", "name": "Violet Slash"},
      {"id": 69, "category": "Neon", "name": "Ember Arrows"},
      {"id": 70, "category": "Neon", "name": "Amber Lattice"},
      {"id": 71, "category": "Camo", "name": "Woodland"},
      {"id": 72, "category": "Camo", "name": "Digital Urban"},
      {"id": 73, "category": "Camo", "name": "Outback"},
      {"id": 74, "category": "Camo", "name": "Digital Arctic"},
      {"id": 75, "category": "Camo", "name": "Tiger Stripe"},
      {"id": 76, "category": "Skin", "name": "Deep Neutral"},
      {"id": 77, "category": "Skin", "name": "Deep Warm"},
      {"id": 78, "category": "Skin", "name": "Deep Rose"},
      {"id": 79, "category": "Skin", "name": "Rich Neutral"},
      {"id": 80, "category": "Skin", "name": "Rich Golden"},
      {"id": 81, "category": "Skin", "name": "Rich Rose"},
      {"id": 82, "category": "Skin", "name": "Medium Deep"},
      {"id": 83, "category": "Skin", "name": "Medium Golden"},
      {"id": 84, "category": "Skin", "name": "Medium Neutral"},
      {"id": 85, "category": "Skin", "name": "Medium Rose"},
      {"id": 86, "category": "Skin", "name": "Light Golden"},
      {"id": 87, "category": "Skin", "name": "Light Rose"},
      {"id": 88, "category": "Skin", "name": "Light Neutral"},
      {"id": 89, "category": "Skin", "name": "Fair Rose"},
      {"id": 90, "category": "Skin", "name": "Fair Neutral"},
      {"id": 91, "category": "Clothing", "name": "Sky Oxford"},
      {"id": 92, "category": "Clothing", "name": "Rust Corduroy"},
      {"id": 93, "category": "Clothing", "name": "Pine Knit"},
      {"id": 94, "category": "Clothing", "name": "Waffle Cotton"},
      {"id": 95, "category": "Clothing", "name": "Blue Gingham"},
      {"id": 96, "category": "Clothing", "name": "Plum Satin"},
      {"id": 97, "category": "Clothing", "name": "Slate Pinstripe"},
      {"id": 98, "category": "Clothing", "name": "Quilted Ruby"},
      {"id": 99, "category": "Clothing", "name": "Sport Mesh"},
      {"id": 100, "category": "Clothing", "name": "Herringbone"},...superCatalog],
    pixels: texturePixels,
    worker(){
      const src='const superCatalog='+JSON.stringify(superCatalog)+';'+superPixels.toString()+';'+texturePixels.toString()+';onmessage='+generateMap.toString();
      const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
      try{return new Worker(url)}finally{URL.revokeObjectURL(url)}
    }
  };

  const VERT_SRC = `#version 300 es
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNormal;layout(location=2) in vec2 customUV;out vec2 uv44;
  uniform vec3 zOffset;
  uniform vec2 zWind;
  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat3 uNormalMat;
  out vec3 vLocal;out vec3 vBark;
  out vec3 vAxis;
  out vec3 vNormal;
  out vec3 vWorld;
  void main() {
    float azimuth=float((gl_VertexID%18)/2)*.6981317;
    vBark=vec3(cos(azimuth),sin(azimuth),float(gl_VertexID%2));
    vec4 world = uModel * vec4(aPos, 1.0);
    world.xyz+=zOffset*float(gl_InstanceID);
    world.x+=zWind.y*max(aPos.y,0.)*.029*sin(world.x*.73+world.z+zWind.x*3.);
    vWorld = world.xyz;
    uv44=customUV;vLocal = aPos;
    vAxis = aNormal;
    vNormal = normalize(uNormalMat * aNormal);
    gl_Position = uViewProj * world;
  }`;

  const FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 uv44; uniform float uManualUV; in vec3 vLocal;in vec3 vBark;uniform float uTreeGrain;
  in vec3 vAxis;
  uniform highp sampler2D uMap;
  uniform sampler2D uExtra0; uniform vec2 uMix0;
uniform sampler2D uExtra1; uniform vec2 uMix1;
uniform sampler2D uExtra2; uniform vec2 uMix2;
uniform sampler2D uLayer;
  uniform vec2 uBlend;
  uniform vec3 uFinishB;
  uniform highp sampler2D uInk;
  uniform int uDabs;
  // Every row stores a sample in object space. Skip blocks outside the brush bounds.
  vec3 painted(vec3 under){
    vec3 result=under;
    float strongest=0.;
    for(int i=0;i<uDabs;){
      vec3 lo=texelFetch(uInk,ivec2(4,i),0).xyz,hi=texelFetch(uInk,ivec2(5,i),0).xyz;
      int end=min(i+12,uDabs);
      if(strongest==0. && (any(lessThan(vLocal,lo))||any(greaterThan(vLocal,hi)))){
        if(texelFetch(uInk,ivec2(3,i),0).w>0.)strongest=0.;
        i=end;continue;
      }
      for(;i<end;i++){
        vec4 pos=texelFetch(uInk,ivec2(0,i),0);
        vec4 axis=texelFetch(uInk,ivec2(1,i),0);
        vec4 ink=texelFetch(uInk,ivec2(2,i),0);
        vec4 norm=texelFetch(uInk,ivec2(3,i),0);
        vec3 diff=(vLocal-pos.xyz)*axis.xyz;
        float dist=length(diff);
        if(dist<1. && dot(vAxis,norm.xyz)>0. && abs(dot(diff,norm.xyz))<.48)
          strongest=max(strongest,1.-smoothstep(axis.w,1.,dist));
        if(pos.w>0.){
          result=mix(result,ink.a<0.?under:ink.rgb,strongest*abs(ink.a));
          strongest=0.;
        }
      }
    }
    return result;
  }
  uniform float uTile;
  uniform float uRelief;
  uniform highp samplerCube uNeighbors;
  uniform float uReflect;
  uniform vec3 uTileAxes;
  uniform vec2 uTileAngle;
  uniform float uTileOffset; uniform float uScanAspect;
  uniform highp sampler2DArray uScanTiles,uScanUpper;uniform bool uSplitScan;uniform bool uHasPBR;uniform sampler2D uMarble;
  uniform vec2 uScanRows;
  vec4 sampleScan(vec2 p){
    if(uScanRows.y<.5)return texture(uMap,p);
    vec2 uv=fract(p)*uScanRows;
    float layer=floor(uv.x)+4.*floor(uv.y);
    vec2 coord=p*uScanRows;
    vec2 dx=dFdx(coord),dy=dFdy(coord);
    if(uSplitScan && layer>=8.)return textureGrad(uScanUpper,vec3(fract(uv),layer-8.),dx,dy);
    return textureGrad(uScanTiles,vec3(fract(uv),layer),dx,dy);
  }
  in vec3 vNormal;
  in vec3 vWorld;
  uniform vec3 uColor;
  uniform vec3 uLightDir;     // direction light travels (normalized)
  uniform vec4 uApexSource[8],uApexCone[8];
  uniform vec3 uApexHue[8];
  uniform vec4 uApexGrade;
  uniform vec2 uApexShade;
  uniform mat4 uApexVP;
  uniform highp sampler2D uApexMap;
  float apexVisibility(vec3 pos){
    vec4 t=uApexVP*vec4(pos,1.);
    if(t.w<=0.)return 0.;
    vec3 q=t.xyz/t.w*.5+.5;
    if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 0.;
    float bias=.000035+.00038/max(.2,t.w),sum=0.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)
      sum+=step(q.z-bias,textureLod(uApexMap,q.xy+vec2(float(i),float(j))*uApexShade.y,0.).r);
    return mix(1.,sum/9.,uApexShade.x);
  }
  uniform vec4 uLampA,uLampB,uBeamA,uBeamB;
  uniform vec3 uTintA,uTintB;
  vec3 lamp(vec4 source,vec4 beam,vec3 tint,vec3 pos,vec3 n,vec3 eye,vec3 base,vec3 mat){
    if(source.w<=0.)return vec3(0.);
    vec3 d=source.xyz-pos;
    float falloff=source.w/(1.+dot(d,d));
    vec3 l=normalize(d);
    if(beam.w>0.)falloff*=smoothstep(beam.w,mix(beam.w,1.,.46),dot(-l,beam.xyz));
    float shine=pow(max(dot(normalize(l+eye),n),0.),mix(192.,5.,mat.x));
    vec3 glossy=mix(vec3(.07+.15*mat.z),base,mat.y);
    return tint*falloff*max(dot(n,l),0.)*(base*(1.-.84*mat.y)+shine*glossy*(2.-mat.x));
  }
  vec3 localLight(vec3 p,vec3 n,vec3 eye,vec3 base,vec3 mat){
    vec3 result=lamp(uLampA,uBeamA,uTintA,p,n,eye,base,mat)+lamp(uLampB,uBeamB,uTintB,p,n,eye,base,mat);
    if(uApexGrade.x>0.)for(int i=0;i<8;i++){
      if(uApexSource[i].w<=0.)continue;
      vec3 strength=lamp(uApexSource[i],uApexCone[i],uApexHue[i],p,n,eye,base,mat);
      if(i==0&&uApexShade.x>0.)strength*=apexVisibility(p);
      result+=strength;
    }
    return result;
  }
  uniform vec3 uLightColor;
  uniform vec3 uAmbient;
  uniform vec3 uCameraPos;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec4 zSea;
 uniform vec3 zAir;
 uniform sampler2D zBack;
 uniform vec4 zB[16];uniform vec4 zClimate;uniform vec3 zGrade;
  float zWet(vec3 pos){
   float f=sin(pos.x*3.42+sin(pos.z*2.7))+sin(pos.z*4.1+sin(pos.x*3.2))+.2*cos(dot(pos.xz,vec2(11.,19.)));
   return smoothstep(1.85-zClimate.y*3.1,2.1-zClimate.y*3.1,f)*step(.001,zClimate.y);
  }
  uniform float uEmissive;    // 0 = lit, 1 = fully self-lit
  uniform float uChecker;     // checker tile size in world units, 0 = off
  uniform float uOpacity;
  uniform float uScatter;
  uniform vec3 uNova; uniform vec3 uSurface; // roughness (negative for classic shading), metalness, clearcoat
  uniform highp sampler2D uDepth, uContactDepth;
  uniform vec4 uContact; // inverse viewport, strength, depth scale
  float contactLight(){
    if(uContact.z<=0.)return 1.;
    vec2 uv=gl_FragCoord.xy*uContact.xy;
    float z=gl_FragCoord.z;
    vec2 slope=vec2(dFdx(z),dFdy(z));
    float scale=max(1.e-7,uContact.w>0.?1.-z+uContact.w:-uContact.w);
    float occ=0.;
    for(int i=0;i<16;i++){
      float a=float(i)*2.39996;
      vec2 offset=vec2(cos(a),sin(a))*(.004+.002*float(i))/uContact.y;
      vec2 st=uv+offset*uContact.xy;
      float dz=(z+dot(offset,slope)-texture(uContactDepth,st).r)/scale;
      occ+=smoothstep(.002,.019,dz)*(1.-smoothstep(.045,.15,dz));
    }
    return 1.-uContact.z*min(.85,occ*.105);
  }
  uniform mat4 uSunVP;
  uniform float uShadow, uSpread, uFloor, uReflection, uRim, uBox;
  uniform vec3 uFloorCenter;
  float visibility(vec3 n){
    if(uShadow<=0.)return 1.;
    vec3 q=(uSunVP*vec4(vWorld,1.)).xyz*.5+.5;
    vec3 dx=dFdx(q),dy=dFdy(q);
    if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;
    float bias=.00024+.00075*(1.-clamp(dot(n,-uLightDir),0.,1.));
    float sum=0.;
    if(uFloor>0. && uSpread>0.){
      // Filter a wider disk on the floor. Correct the receiver depth at each tap.
      float det=dx.x*dy.y-dx.y*dy.x;
      vec2 slope=abs(det)>1.e-12?vec2(dx.z*dy.y-dx.y*dy.z,dx.x*dy.z-dx.z*dy.x)/det:vec2(0.);
      vec2 tap=vec2(1.,0.);
      for(int i=0;i<24;i++){
        vec2 delta=tap*sqrt((float(i)+.5)/24.)*uSpread*4.;
        sum+=step(q.z+dot(slope,delta)-bias,texture(uDepth,q.xy+delta).r);
        tap=mat2(-.73737,.67549,-.67549,-.73737)*tap;
      }
      return mix(1.,sum/24.,uShadow);
    }
    for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
      vec2 offset=vec2(float(x),float(y))*uSpread;
      sum+=step(q.z-bias,texture(uDepth,q.xy+offset).r);
    }
    return mix(1.,sum/9.,uShadow);
  }
  // Object-space details stay attached to the mesh during animation.
  uniform vec4 uWear; // scratches, fingerprints, rust, dirt
  uniform vec2 uFilm; // wetness, pattern frequency (zero bypasses all layers)
  uniform vec3 uWearScale;
  float grainHash(vec2 p){
    vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.x+h.y)*h.z);
  }
  float grain(vec2 p){
    vec2 a=floor(p),t=fract(p);
    t=t*t*(3.-2.*t);
    return mix(mix(grainHash(a),grainHash(a+vec2(1,0)),t.x),
               mix(grainHash(a+vec2(0,1)),grainHash(a+1.),t.x),t.y);
  }
  vec2 angled(vec2 p,float a){
    float s=sin(a),c=cos(a);
    return mat2(c,s,-s,c)*p;
  }
  float scuff(vec2 p,float px){
    vec2 id=floor(p);
    float seed=grainHash(id);
    vec2 q=angled(fract(p)-.5,seed*3.14159);
    float d=abs(q.y+.024*q.x*q.x);
    float w=.006+.008*grainHash(id+12.);
    return (1.-smoothstep(w*.4,w+px,d))*min(1.,w/max(px,.0001))*
      (1.-smoothstep(.10+.13*seed,.22+.25*seed,abs(q.x)))*smoothstep(.2,.6,seed);
  }
  float printRidges(vec2 p,float px){
    vec2 id=floor(p);
    float seed=grainHash(id+19.);
    vec2 q=angled(fract(p)-.5,seed*6.283);
    q.x*=1.46;
    q.x+=.045*sin(q.y*9.+seed*4.);
    float d=length(q);
    float lines=.5+.5*sin(d*157.+1.6*sin(q.x*20.));
    float smudge=smoothstep(.12,.56,grain(p*13.));
    return smoothstep(.34,.64,seed)*(1.-smoothstep(.25,.44,d))*smudge*
      mix(.42,lines,1.-smoothstep(.012,.026,px));
  }
  float beads(vec2 p,float px){
    vec2 id=floor(p);
    vec2 q=fract(p)-.5+.39*(vec2(grainHash(id),grainHash(id+54.))-.5);
    float r=.07+.202*grainHash(id-15.);
    float d=length(q)/r;
    return r*max(0.,1.-d*d)*smoothstep(.14,.6,grainHash(id+2.))*(1.-smoothstep(.08,.38,px));
  }
  // Each projection returns scratches, oily ridges, corrosion field and dust.
  vec4 finishMap(vec2 p,float px,out float drop){
    vec4 f=vec4(0.);
    if(uWear.x>0.)f.x=max(scuff(p*4.,px*4.),scuff(angled(p,1.32)*7.+17.,px*7.));
    if(uWear.y>0.)f.y=printRidges(p*3.4+.37,px*3.4);
    if(uWear.z+uWear.w>0.){
      float low=grain(p*3.+13.),mid=grain(p*13.),fine=grain(p*51.);
      f.z=.49*low+.27*mid+.16*fine+.08*grain(p*147.);
      f.w=.48*grain(p*vec2(9.,3.)+7.)+.24*mid+.19*fine+.09*grain(p*126.);
    }
    drop=0.;
    if(uFilm.x>0.)drop=beads(p*24.,px*24.)+.35*beads(p*55.+28.,px*55.);
    return f;
  }
  void weatherSurface(inout vec3 base,inout vec3 n,inout vec3 surface){
    vec3 p=vLocal*uWearScale*uFilm.y;
    vec3 w=pow(abs(vAxis),vec3(6.));
    w/=max(.0001,dot(w,vec3(1.)));
    float px=max(length(dFdx(p)),length(dFdy(p)));
    float a,b,c;
    vec4 m=finishMap(p.zy,px,a)*w.x+finishMap(p.xz,px,b)*w.y+finishMap(p.xy,px,c)*w.z;
    float drop=dot(vec3(a,b,c),w)*uFilm.x;
    float scratch=m.x*uWear.x,oil=m.y*uWear.y;
    float rust=smoothstep(.87-.55*uWear.z,.95-.55*uWear.z,m.z)*min(1.,uWear.z*5.);
    float dust=smoothstep(.72-.50*uWear.w,.92-.50*uWear.w,m.w)*uWear.w;
    float wet=uFilm.x;
    base=mix(base,vec3(.68,.69,.72),scratch*.82);
    base=mix(base,base*.49+vec3(.119,.111,.097),oil*.84);
    vec3 oxide=mix(vec3(.49,.116,.024),vec3(.09,.021,.008),smoothstep(.48,.74,m.z));
    base=mix(base,oxide,rust);
    base=mix(base,vec3(.145,.097,.061)*(.54+m.w),dust);
    base*=1.-wet*(.18+.19*dust);
    surface.x=mix(surface.x,.81,clamp(scratch+oil,0.,1.));
    surface.x=mix(surface.x,.93,max(rust,dust));
    surface.x=mix(surface.x,.065,wet*.88);
    surface.y=mix(surface.y,.74,scratch)*(1.-max(rust,dust));
    surface.z=mix(surface.z*(1.-max(rust,dust)),1.,wet);
    float height=(.013*drop+.003*rust*(m.z-.58)-.00045*scratch+.0008*dust)/uFilm.y;
    vec3 dx=dFdx(vWorld),dy=dFdy(vWorld),tx=cross(dy,n),ty=cross(n,dx);
    float det=dot(dx,tx);
    if(abs(det)>1.e-15)n=normalize(n-(dFdx(height)*tx+dFdy(height)*ty)/det);
  }
  uniform vec4 uMatter;
  uniform vec4 uMatterParams;
  uniform vec3 uPigmentA,uPigmentB,uPartSize;
  float matterNoise(vec3 p){
    float h=floor(p.z),v=fract(p.z);v=v*v*(3.-2.*v);
    return mix(grain(p.xy+h*vec2(61.,13.)),grain(p.xy+(h+1.)*vec2(61.,13.)),v);
  }
  float matterCloud(vec3 p){
    float a=.54,r=0.;
    for(int k=0;k<5;k++){
      r+=a*matterNoise(p);p=p.yzx*2.17+vec3(3.,7.,.6);a*=.485;
    }
    return r;
  }
  float weave(vec2 uv,float px){
    vec2 p=uv*29.;
    vec2 t=sin(3.141593*p);
    float w=mix(abs(t.x),abs(t.y),smoothstep(-.16,.16,t.x*t.y));
    return mix(w,.54,smoothstep(.19,.9,px*29.));
  }
  void matterSurface(inout vec3 base,inout vec3 n,inout vec3 finish){
    vec3 p=vLocal*uPartSize*uMatter.y;
    p.xy=angled(p.xy,uMatter.w);p+=vec3(2.1,8.3,4.6)*uMatterParams.x;
    float px=max(length(dFdx(p)),length(dFdy(p))),value=.5,height=0.;
    float fine=matterNoise(p*81.);
    if(uMatter.x<1.5){
      float warp=matterCloud(2.45*p),f=p.x*.74+p.y*.51+p.z*.32+warp*.96;
      float d=abs(fract(f*2.48)-.5);
      float width=.013+px*1.8;
      value=.038+.13*warp+.78*(1.-smoothstep(0.,width+.027,d))+.19*(1.-smoothstep(.012,.16,d));
      value+=.19*(1.-smoothstep(.0,.019+px,abs(fract((f+.051*warp)*8.)-.5)));
      height=value*.14+fine*.03;
    }else if(uMatter.x<2.5){
      float r=length(p.yz+vec2(.1,.46)+.13*matterCloud(p*vec3(1.3,3.,3.)));
      float a=sin(94.*r+3.*matterNoise(p*4.));
      float fiber=grain(vec2(p.x*3.,r*155.));
      value=.32+.21*a+.29*fiber+.15*matterNoise(p*5.);
      height=(fiber+.43*a)*.31;
    }else if(uMatter.x<3.5){
      vec3 w=pow(abs(vAxis),vec3(6.));w/=max(.001,dot(w,vec3(1.)));
      float fabric=dot(w,vec3(weave(p.zy,px),weave(p.xz,px),weave(p.xy,px)));
      value=.15+.51*fabric+.23*fine;height=.52*fabric+.06*fine;
    }else if(uMatter.x<4.5){
      float hammer=matterNoise(p*18.);
      value=.1+.32*hammer+.36*fine;height=.65*hammer+.088*fine;
    }else if(uMatter.x<5.5){
      value=.038+.076*fine;
      for(int j=0;j<2;j++){
        vec3 q=p*(j==0?7.:19.)+float(j)*.35,cell=floor(q);
        vec2 id=cell.xy+cell.z*16.;
        float a=grainHash(id),b=grainHash(id+2.7),c=grainHash(id-8.6);
        vec3 chip=fract(q)-.5+vec3(a-.5,b-.5,c-.5)*.32;
        chip.xy=angled(chip.xy,c*6.28);
        chip.yz=angled(chip.yz,b*6.28);
        float dist=max(max(abs(chip.x)*.9,abs(chip.y)*(1.+a)),max(abs(chip.z),abs(chip.x*.8+chip.y*.81-chip.z*.51)));
        float size=.1+.235*b;
        float shape=1.-smoothstep(size,size+.014+px*(j==0?4.:8.),dist);
        value=mix(value,.24+.74*a,shape*(j==0?1.:.65));
      }
      height=value*.11+fine*.04;
    }else{
      float t=sin(58.*p.x+9.*p.z);float flute=sqrt(max(.0,.5+.5*t));
      value=.15+.76*flute;height=flute;
    }
    float fade=1.-smoothstep(.019,.1,px);
    value=clamp(mix(.45,(value-.45)*uMatterParams.y+.45,fade),0.,1.);
    base=mix(base,mix(uPigmentA,uPigmentB,value),uMatter.z);
    finish.x=clamp(finish.x+uMatter.z*(value-.45)*uMatterParams.z,.055,1.);
    vec3 dx=dFdx(vWorld),dy=dFdy(vWorld),s=cross(dy,n),t=cross(n,dx);
    float det=dot(dx,s);
    if(abs(det)>1.e-14){
      vec3 grad=dFdx(height)*s+dFdy(height)*t;
      n=normalize(n-grad*(fade*uMatterParams.w*uMatter.z*.023/(det*uMatter.y)));
    }
  }

  uniform vec4 uCut;
  uniform sampler2D uPanel;
  uniform float uBrightness;
  out vec4 outColor;
  void main() {
    vec3 n = normalize(vNormal);
    if(dot(vec4(vWorld,1.),uCut)<-.0001)discard;
    if(uBrightness>0.){
      vec3 reflection=texelFetch(uPanel,ivec2(gl_FragCoord.xy),0).rgb;
      outColor=vec4(reflection*uBrightness+vec3(.02,.03,.045),1.);return;
    }
    float light=visibility(n);
    if(uFloor>0.){
      float fade=exp(-.45*length(vWorld-uFloorCenter)/uFloor);
      vec3 floorColor=uFogColor*(1.+1.55*fade)+uLightColor*.014*fade;
      floorColor*=.18+.82*light;
      float alpha=1.-mix(uReflection,.97,zWet(vWorld))*fade*(.65+.35*light);
      outColor=vec4(pow(floorColor,vec3(1./2.2)),alpha);
      return;
    }
    vec2 marble=vec2(0.);vec3 base = uColor;
    if (uTile > 0.) {
      vec3 weights = pow(abs(vAxis),vec3(6.));
      weights /= max(dot(weights,vec3(1.)),.00001);
      vec3 p = vLocal*uTileAxes*uTile; if(uManualUV>.5&&uv44.x>=0.){weights=vec3(0.,0.,1.);p.xy=uv44*uTile-uTileOffset;}
      mat2 spin=mat2(uTileAngle.x,uTileAngle.y,-uTileAngle.y,uTileAngle.x);
      mat2 baseSpin=mat2(1.,0.,0.,uScanAspect)*spin;
      if(uHasPBR)marble=texture(uMarble,baseSpin*p.zy+uTileOffset).rg*weights.x+texture(uMarble,baseSpin*p.xz+uTileOffset).rg*weights.y+texture(uMarble,baseSpin*p.xy+uTileOffset).rg*weights.z;
      vec4 surface = sampleScan(baseSpin*p.zy+uTileOffset)*weights.x
                   + sampleScan(baseSpin*p.xz+uTileOffset)*weights.y
                   + sampleScan(baseSpin*p.xy+uTileOffset)*weights.z;
      if(uBlend.x>0.){
      vec4 second=texture(uLayer,spin*p.zy*uBlend.y+uTileOffset)*weights.x
                 +texture(uLayer,spin*p.xz*uBlend.y+uTileOffset)*weights.y
                 +texture(uLayer,spin*p.xy*uBlend.y+uTileOffset)*weights.z;
      surface=mix(surface,second,uBlend.x);
      base=mix(base,vec3(1.),uBlend.x);
      }
      
      if(uMix0.x>0.){
        vec3 q=p*uMix0.y;
        vec4 tex=texture(uExtra0,spin*q.zy+uTileOffset)*weights.x+texture(uExtra0,spin*q.xz+uTileOffset)*weights.y+texture(uExtra0,spin*q.xy+uTileOffset)*weights.z;
        surface=mix(surface,tex,uMix0.x);
        base=mix(base,vec3(1.),uMix0.x);
      }
      if(uMix1.x>0.){
        vec3 q=p*uMix1.y;
        vec4 tex=texture(uExtra1,spin*q.zy+uTileOffset)*weights.x+texture(uExtra1,spin*q.xz+uTileOffset)*weights.y+texture(uExtra1,spin*q.xy+uTileOffset)*weights.z;
        surface=mix(surface,tex,uMix1.x);
        base=mix(base,vec3(1.),uMix1.x);
      }
      if(uMix2.x>0.){
        vec3 q=p*uMix2.y;
        vec4 tex=texture(uExtra2,spin*q.zy+uTileOffset)*weights.x+texture(uExtra2,spin*q.xz+uTileOffset)*weights.y+texture(uExtra2,spin*q.xy+uTileOffset)*weights.z;
        surface=mix(surface,tex,uMix2.x);
        base=mix(base,vec3(1.),uMix2.x);
      }
      base*=surface.rgb;
      // Convert height gradients to a world-space surface normal, independent of zoom.
      if(uRelief>0.){
        vec3 dx=dFdx(vWorld),dy=dFdy(vWorld);
        vec3 tx=cross(dy,n),ty=cross(n,dx);
        float det=dot(dx,tx);
        float tileWorld=length(dx)/max(length(dFdx(p)),1.e-7);
        vec3 grad=dFdx(surface.a)*tx+dFdy(surface.a)*ty;
        if(abs(det)>1.e-15)n=normalize(n-grad*(uRelief*.021*tileWorld/det));
        base*=1.-uRelief*.28*max(0.,.64-surface.a);
      }
    }
    if(uTreeGrain>.5){
      vec2 around=normalize(vBark.xy);
      vec3 p=vec3(around*18.,vBark.z*2.8);
      p.xy+=1.74*matterNoise(p*.54)+.62*matterNoise(p*1.95);
      float grain=matterNoise(p)+.29*matterNoise(p*3.9);
      float groove=smoothstep(.25,.48,grain);
      float fleck=matterNoise(vLocal*234.);
      base*=vec3(.92,.88,.84)*(.28+.56*groove+.49*grain+.26*fleck);
      n=normalize(n+.19*vec3(grain-.6,0.,fleck-.5));
    }
    if (uChecker > 0.0) {
      vec3 c = floor(vWorld / uChecker + 0.001);
      float k = mod(c.x + c.y + c.z, 2.0);
      base *= mix(0.82, 1.0, k);
    }

    vec3 finish=mix(uSurface,uFinishB,uBlend.x);
    if(uHasPBR)finish.xy=mix(vec2(marble.x+uSurface.x-.19,mix(uSurface.y,1.,marble.y)),uFinishB.xy,uBlend.x);
    if(uMatter.x>0.)matterSurface(base,n,finish);
    if(uDabs>0)base=painted(base);
    if(uFilm.y>0.)weatherSurface(base,n,finish);
    vec3 direct=uLightColor*light;
    vec3 L = -uLightDir;
    float diff = max(dot(n, L), 0.0);
    vec3 V = normalize(uCameraPos - vWorld);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(n, H), 0.0), 32.0) * 0.25 * step(0.0, diff);
    // Hemisphere-style ambient: brighter from above.
    vec3 amb = uAmbient * (0.75 + 0.25 * n.y) * contactLight();
    vec3 lit = base * (amb + direct * diff) + direct * spec;
    if (uSurface.x >= 0.0) {
      // GGX direct light plus a procedural studio reflection environment.
      float r = clamp(finish.x, .055, 1.), metal = clamp(finish.y, 0., 1.);
      float nv = clamp(dot(n,V),.001,1.), nh = max(dot(n,H),0.);
      float a2 = r*r*r*r;
      float den = nh*nh*(a2-1.)+1.;
      float D = a2 / max(3.14159*den*den,.000001);
      float k = (r+1.)*(r+1.)*.125;
      vec3 f0 = mix(vec3(.04),base,metal);
      vec3 f = f0+(1.-f0)*pow(1.-clamp(dot(H,V),0.,1.),5.);
      if(uNova.x>0.){
       vec3 T=normalize(cross(n,abs(n.y)<.99?vec3(0,1,0):vec3(1,0,0)));
       float ax=max(.012,r*r*(1.+3.*uNova.x)),ay=max(.008,r*r/(1.+3.*uNova.x));
       vec2 ht=vec2(dot(T,H)/ax,dot(cross(n,T),H)/ay);
       float d=dot(ht,ht)+nh*nh;D=1./max(.00001,3.14159*ax*ay*d*d);
      }
      vec3 specular = f*D/(4.*mix(nv,1.,k)*mix(diff,1.,k));
      vec3 R = reflect(-V,n);
      float sky = smoothstep(-.18-r*.45,.17+r*.45,R.y);
      vec3 env = mix(vec3(.045,.046,.068),vec3(.46,.55,.78),sky);
      float strip = abs(R.y-.39+.17*R.x);
      env += vec3(3.7,3.95,4.)*(1.-smoothstep(.02,.09+.42*r,strip))*pow(1.-r,2.);
      env += vec3(2.6,1.38,.7)*pow(max(dot(R,normalize(vec3(-.8,.25,.5))),0.),12.)*(1.-r);
      vec3 boxAxis=normalize(vec3(L.x,.38,L.z));
      float boxEdge=max(abs(dot(R,normalize(vec3(-L.z,0.001,L.x))))-.38,abs(R.y-.38)-.075);
      env+=uBox*vec3(3.8,3.95,4.25)*(1.-smoothstep(-.02,.025+.45*r,boxEdge))*max(0.,dot(boxAxis,R))*(1.-r);
      if(uReflect>0.){
        vec4 neighbor=textureLod(uNeighbors,R,r*6.);
        vec3 captured=pow(neighbor.rgb/max(neighbor.a,.001),vec3(2.2));
        env=mix(env,captured,neighbor.a*uReflect);
      }
      if(uApexGrade.x>0.)env*=uApexGrade.y;
      vec3 rim = f0+(1.-f0)*pow(1.-nv,5.);
      lit = base*(1.-metal)*(amb+direct*diff*.8)+specular*diff*direct;
      lit += env*(rim*(1.-.62*r)+finish.z*(.045+.42*pow(1.-nv,4.)));
      if(uReflect>0.)lit+=env*uReflect*(1.-metal)*.4;
      // Approximate skin diffusion with wrapped diffuse and warm backlighting.
      float wrap=max(0.,(dot(n,L)+.45)/1.45);
      vec3 soft=vec3(1.,.43,.24)*(max(0.,wrap-diff)+.55*pow(max(dot(-L,V),0.),4.)*(1.-nv));
      lit+=uScatter*base*(1.-metal)*soft*uLightColor;
      lit+=uNova.z*sqrt(base)*pow(1.-nv,3.)*(.45+.55*diff);
      lit=mix(lit,lit*(1.+.65*cos(vec3(0.,2.094,4.189)+nv*16.))*1.1,uNova.y);
      if(uApexGrade.x==0.)lit = lit/(1.+lit*.64);
    }
    lit+=localLight(vWorld,n,V,base,finish);
    if(zClimate.x>0.)for(int zi=0;zi<8;zi++){
      vec4 source=zB[zi*2];vec3 delta=source.xyz-vWorld;
      lit+=base*zB[zi*2+1].rgb*zClimate.x*max(0.,dot(n,normalize(delta+vec3(.00001))))*source.w/(dot(delta,delta)+source.w+.01);
    }
    if(zClimate.y>0.&&n.y>.88){
      float wet=zWet(vWorld);float ring=sin(length(fract(vWorld.xz*3.)-.5)*53.-zClimate.z*16.);
      lit=mix(lit,lit*.49+uFogColor*(.34+ring*.045+.8*pow(1.-clamp(dot(n,V),0.,1.),3.)),wet);
    }
    float edge=pow(1.-clamp(dot(n,V),0.,1.),3.);
    lit+=uRim*edge*max(0.,dot(n,normalize(vec3(-L.x,.6,-L.z))))*vec3(.53,.77,1.);
    vec3 color = mix(lit, base, uEmissive);
    if(uApexGrade.x>0.){
      color=max(vec3(0.),mix(lit,base*uApexGrade.z,uEmissive))*uApexGrade.w;
      color=color*(1.+color*.09)/(1.+color);
    }
    float dist = length(uCameraPos - vWorld);
    if(zSea.x>.5){
 vec2 p=vWorld.xz;
 float t=zClimate.z*(zSea.x-1.);
 vec2 d=vec2(0.);
 for(int i=0;i<6;i++){
   float f=float(i),angle=f*2.39;
   vec2 dir=vec2(cos(angle),sin(angle));
   float k=12.+f*f*1.9;
   float w=k*dot(dir,p)+sin(dot(p,dir.yx)*4.2+t)-sqrt(9.81*k)*t;
   d+=dir*cos(w)*(.029-.003*f);
 }
 vec3 N=normalize(n+vec3(d.x,0.,d.y)*zSea.y);
 if(dot(N,V)<0.)N=-N;
 float cv=clamp(dot(N,V),0.,1.);
 float fres=.0204+.9796*pow(1.-cv,5.);
 vec2 uv=gl_FragCoord.xy/vec2(textureSize(zBack,0));
 vec2 shift=N.xz*vec2(.06,-.105);
 vec3 bed=pow(texture(zBack,clamp(uv-shift*.38,.002,.998)).rgb,vec3(2.2));
 vec3 trans=exp(-vec3(4.5,1.48,1.17)*zSea.z/max(cv,.18));
 vec3 below=mix(base*(.25+light*.43),bed,trans);
 vec3 R=reflect(-V,N);
 vec3 sky=uFogColor*(.92+.38*max(R.y,0.));
 vec3 mirror=sky;
 if(zSea.w>.5)mirror=pow(texture(uPanel,clamp(uv+shift,.002,.998)).rgb,vec3(2.2));
 float glint=pow(max(dot(R,L),0.),540.)*light;
 color=mix(below,mirror,fres)+uLightColor*glint*2.7+localLight(vWorld,N,V,base,vec3(.085,.05,.8))*.48;
}

    float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fog, 0.0, 1.0));
    if(zAir.x>0.){
 float mu=clamp(dot(V,uLightDir),-1.,1.),g=zAir.y;
 float phase=(1.-g*g)/pow(max(.01,1.+g*g-2.*g*mu),1.5);
 float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005838))));
 float stepLen=min(dist,90.)/24.,tr=1.;
 vec3 scatter=vec3(0.);
 for(int i=0;i<24;i++){
  vec3 pos=uCameraPos-V*((float(i)+jitter)*stepLen);
  float extinction=exp(-stepLen*zAir.x*exp(-max(0.,pos.y)*zAir.z));
  float sun=1.;
  if(uShadow>0.){
   vec3 q=(uSunVP*vec4(pos,1.)).xyz*.5+.5;
   if(all(greaterThan(q,vec3(0.)))&&all(lessThan(q,vec3(1.))))sun=step(q.z-.00045,textureLod(uDepth,q.xy,0.).r);
  }
  vec3 energy=.22*uFogColor+sun*uLightColor*(.19+.23*phase);
  if(uApexGrade.x>0.&&uApexSource[0].w>0.&&uApexCone[0].w>0.){
   vec3 delta=pos-uApexSource[0].xyz;
   float cone=smoothstep(uApexCone[0].w,1.,dot(normalize(delta),uApexCone[0].xyz));
   if(cone>0.)energy+=cone*uApexHue[0]*uApexSource[0].w/(1.+dot(delta,delta))*(uApexShade.x>0.?apexVisibility(pos):1.);
  }
  scatter+=energy*tr*(1.-extinction);tr*=extinction;
 }
 color=color*tr+scatter;
}else if(zClimate.w>0.&&uShadow>0.){
     float beam=0.;
     for(int i=0;i<10;i++){
      vec3 q=(uSunVP*vec4(mix(uCameraPos,vWorld,(float(i)+.5)*.1),1.)).xyz*.5+.5;
      if(all(greaterThan(q,vec3(0.)))&&all(lessThan(q,vec3(1.))))beam+=.1*step(q.z-.0006,texture(uDepth,q.xy).r);
     }
     color+=uLightColor*beam*(1.-exp(-dist*zClimate.w))*(.13+.62*pow(max(dot(V,uLightDir),0.),6.));
    }
color=max(vec3(0.),mix(vec3(dot(color,vec3(.2126,.7152,.0722))),color,zGrade.x)*exp2(zGrade.y)*vec3(1.+zGrade.z,1.,1.-zGrade.z));
    outColor = vec4(pow(color, vec3(1.0 / 2.2)), uOpacity);
  }`;

  class Renderer {
    // opts.pixelHeight: draw at this many pixels tall and scale up with crisp pixels (pixel-art look)
    constructor(canvas, opts = {}) {
      this.pixelHeight = opts.pixelHeight || 0;
      if (this.pixelHeight) canvas.style.imageRendering = 'pixelated';
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { antialias: !this.pixelHeight });
      if (!gl) throw new Error('WebGL2 is not available in this browser.');
      this.gl = gl;
      this.program = this._buildProgram(VERT_SRC, FRAG_SRC);
      this.u = {};
      const n = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(this.program, i);
        this.u[info.name] = gl.getUniformLocation(this.program, info.name);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.drawCalls = 0;
      this.buffers = new WeakMap();
      this.maps = new Map();
      this.aniso=gl.getExtension('EXT_texture_filter_anisotropic');
      this.anisoLimit=this.aniso?Math.min(8,gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1;
      this.supports8=gl.getParameter(gl.MAX_TEXTURE_SIZE)>=8192;this.mapLimit=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),4096);
      this.blank = this._map(new Uint8Array([255,255,255,255]),1);
      this.textureFocus = 0;
    }

    _map(pixels,size) {
      const gl=this.gl,tex=gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      if(this.aniso&&size>1)gl.texParameterf(gl.TEXTURE_2D,this.aniso.TEXTURE_MAX_ANISOTROPY_EXT,this.anisoLimit);
      gl.generateMipmap(gl.TEXTURE_2D);
      return tex;
    }

    // Prioritize the selected finish. Budget two 4K maps, then 1K and 512px.
    _ink(e){
      const gl=this.gl,u=this.u,strokes=e.ink;
      gl.uniform1i(u.uInk,5);
      gl.activeTexture(gl.TEXTURE5);
      if(!strokes?.length){
        gl.bindTexture(gl.TEXTURE_2D,this.blank);gl.uniform1i(u.uDabs,0);
      }else{
        const cache=this.inkCache??=new Map();
        let entry=cache.get(strokes);
        const total=strokes.reduce((s,t)=>s+t.points.length,0);
        if(!entry){entry={tex:gl.createTexture()};cache.set(strokes,entry)}
        gl.bindTexture(gl.TEXTURE_2D,entry.tex);
        if(entry.total!==total||entry.last!==strokes.at(-1)){
          const data=new Float32Array(24*total);
          let j=0;
          for(const t of strokes){
            for(const p of t.points){
              const at=24*j++;
              data.set(p.slice(0,3),at);
              data[at+3]=+(p===t.points.at(-1));
              data.set(t.scale.map(s=>s/p[3]),at+4);
              data[at+7]=t.hardness;
              data.set(t.color,at+8);data[at+11]=t.opacity;
              data.set(p.slice(4),at+12);
            }
          }
          for(let b=0;b<total;b+=12){
            const lo=[Infinity,Infinity,Infinity],hi=lo.map(()=>-Infinity);
            let ends=0;
            for(let i=b;i<Math.min(b+12,total);i++){
              ends+=data[i*24+3];
              for(let k=0;k<3;k++){
                const r=1/data[i*24+4+k],c=data[i*24+k];
                lo[k]=Math.min(lo[k],c-r);hi[k]=Math.max(hi[k],c+r);
              }
            }
            data.set(lo,b*24+16);data.set(hi,b*24+20);data[b*24+15]=ends;
          }
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA32F,6,total,0,gl.RGBA,gl.FLOAT,data);
          entry.total=total;entry.last=strokes.at(-1);
        }
        gl.uniform1i(u.uDabs,total);
      }
      gl.activeTexture(gl.TEXTURE0);
    }

    _prepareMaps(scene) {
      if(this.inkCache?.size){
        const keep=new Set(scene.entities.map(e=>e.ink));
        for(const [k,v] of this.inkCache)if(!keep.has(k)){this.gl.deleteTexture(v.tex);this.inkCache.delete(k)}
      }
      const ids=new Set();
      for(const e of scene.entities)if(e.visible&&e.extraLayers)for(const l of e.extraLayers)if(l.amount)ids.add(l.id);
      for(const e of scene.entities)if(e.visible&&e.layer?.amount)ids.add(e.layer.id);
      for(const e of scene.entities)if(e.visible&&e.mesh&&Number.isInteger(e.texture)&&e.texture>0&&e.texture<=Textures.catalog.length)ids.add(e.texture);
      for(const [id,item] of this.maps)if(!ids.has(id)){
        this.gl.deleteTexture(item.preview);
        if(item.upper){this.gl.deleteTexture(item.upper);item.upper=null}if(item.full)this.gl.deleteTexture(item.full);
        if(item.pbr)this.gl.deleteTexture(item.pbr);this.maps.delete(id);
      }
      if(!ids.size&&!this.loadingMap)return;
      const order=[...ids];
      if(ids.has(this.textureFocus))order.unshift(...order.splice(order.indexOf(this.textureFocus),1));
      const jobs=[];
      order.forEach((id,i)=>{
        if(!this.maps.has(id))this.maps.set(id,{preview:this._map(texturePixels(id,256,true),256),size:256});
        const item=this.maps.get(id);
        if(id>450){global.Forge.Ultra.prepare(this,id,item,i);return}
        item.target=this.supports8&&this.focus8===id&&this.textureFocus===id&&id>0?8192:Math.min(this.mapLimit,i<2?4096:i<10?1024:512);
        if(item.full&&item.target<item.fullSize){
          this.gl.deleteTexture(item.full);item.full=null;
        }
        if(item.size>item.target){
          this.gl.deleteTexture(item.preview);
          item.size=item.target;item.preview=this._map(texturePixels(id,item.size,true),item.size);
        }
        if(this.textureSize(id)<item.target)jobs.push({id,size:item.target});
      });
      if(this.loadingMap||this.mapError)return;
      const job=jobs[0];
      if(!job){this.mapWorker?.terminate();this.mapWorker=null;return}
      const fail=()=>{
        this.mapWorker?.terminate();this.mapWorker=null;this.mapError=true;this.loadingMap=0;
        this.onTextureReady?.();
      };
      try{
        this.loadingMap=job.id;
        this.mapWorker??=Textures.worker();
        this.mapWorker.onerror=fail;
        this.mapWorker.onmessage=({data:{id,size,pixels,small}})=>{
          this.loadingMap=0;
          const item=this.maps.get(id);
          if(item&&item.target>=size){
            if(size>=4096){
              const tex=this._map(pixels,size);
              if(size===8192&&this.gl.getError()!==this.gl.NO_ERROR){
                this.gl.deleteTexture(tex);this.focus8=null;this.supports8=false;
                this.onTextureReady?.();return;
              }
              if(item.upper){this.gl.deleteTexture(item.upper);item.upper=null}if(item.full)this.gl.deleteTexture(item.full);
              item.full=tex;item.fullSize=size;
              // Keep a filtered copy when another object takes this 4K slot.
              if(small&&item.size<1024){
                this.gl.deleteTexture(item.preview);
                item.preview=this._map(small,1024);item.size=1024;
              }
            }else{
              this.gl.deleteTexture(item.preview);
              item.preview=this._map(pixels,size);item.size=size;
            }
          }
          this.onTextureReady?.();
          if(!this.loadingMap){this.mapWorker?.terminate();this.mapWorker=null}
        };
        this.mapWorker.postMessage(job);
      }catch{this.mapError=true;this.loadingMap=0}
    }

    textureSize(id){
      const item=this.maps.get(id);
      return item?.full?item.fullSize:item?.size??0;
    }

    deform(entity,g){
      entity.mesh.revision72=(entity.mesh.revision72||0)+1;
      const mesh=entity.mesh;
      if(mesh.vertices.length!==g.points.length*6||mesh.indices.length!==g.faces.length){
        this.disposeMesh(mesh);entity.mesh=Model.mesh(g);return;
      }
      Model.fillVertices(mesh.vertices,g);
      const gpu=this.buffers.get(mesh);
      if(gpu){
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER,gpu.vbo);
        this.gl.bufferSubData(this.gl.ARRAY_BUFFER,0,mesh.vertices);
      }
    }
    disposeMesh(mesh) {
      const gpu=this.buffers.get(mesh);
      if (!gpu) return;
      this.gl.deleteBuffer(gpu.vbo);
      this.gl.deleteBuffer(gpu.ibo);if(gpu.uvbo)this.gl.deleteBuffer(gpu.uvbo);
      this.gl.deleteVertexArray(gpu.vao);
      this.buffers.delete(mesh);
      if (mesh.gpu===gpu) mesh.gpu=null;
    }

    _buildProgram(vs, fs) {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }

    _upload(mesh) {
      const gl = this.gl;
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      let uvbo;
      if(mesh.manualUV){uvbo=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,uvbo);gl.bufferData(gl.ARRAY_BUFFER,mesh.manualUV,gl.STATIC_DRAW);gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,2,gl.FLOAT,false,8,0)}
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      mesh.gpu = { vao, vbo, ibo, uvbo, count: mesh.indices.length };
      this.buffers.set(mesh,mesh.gpu);
      return mesh.gpu;
    }

    resize() {
      let w, h;
      if (this.pixelHeight) {
        h = this.pixelHeight;
        w = Math.max(1, Math.round((h * this.canvas.clientWidth) / Math.max(1, this.canvas.clientHeight)));
      } else {
        const dpr = this.pixelRatio || Math.min(global.devicePixelRatio || 1, 2);
        w = Math.floor(this.canvas.clientWidth * dpr);
        h = Math.floor(this.canvas.clientHeight * dpr);
      }
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, w, h);
    }

    // Fit a directional shadow camera and an optional mirror to visible geometry.
    _studioBounds(parts) {
      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
      for(const e of parts){
        const m=e.worldMatrix(),v=e.mesh.vertices;
        for(let i=0;i<v.length;i+=6){
          for(let k=0;k<3;k++){
            const n=m[k]*v[i]+m[4+k]*v[i+1]+m[8+k]*v[i+2]+m[12+k];
            if(n<lo[k])lo[k]=n;
            if(n>hi[k])hi[k]=n;
          }
        }
      }
      const size=Math.max(.01,Vec3.distance(lo,hi));
      return {center:Vec3.lerp(lo,hi,.5),size,y:lo[1]-.0004*size};
    }

    _shadowTarget(){
      const gl=this.gl,size=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));
      const program=this._buildProgram(`#version 300 es
        layout(location=0) in vec3 aPos;
        uniform mat4 uMVP;uniform vec3 zStep;
        void main(){gl_Position=uMVP*vec4(aPos+zStep*float(gl_InstanceID),1.);}`,`#version 300 es
        precision highp float;
        void main(){}`);
      const texture=gl.createTexture(),fbo=gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,size,size);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      for(const side of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,side,gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
      gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
      const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      if(!ok){gl.deleteFramebuffer(fbo);gl.deleteTexture(texture);gl.deleteProgram(program);return false}
      return {texture,fbo,program,size,step:gl.getUniformLocation(program,'zStep'),mvp:gl.getUniformLocation(program,'uMVP')};
    }

    _shadowPass(parts,box,direction){
      const gl=this.gl,s=this.shadowTarget??=this._shadowTarget();
      if(!s)return null;
      const r=box.size*.53,eye=Vec3.sub(box.center,Vec3.scale(direction,2*r));
      const view=Mat4.lookAt(eye,box.center,Math.abs(direction[1])>.98?[0,0,1]:[0,1,0]);
      const vp=Mat4.multiply(Mat4.orthographic(-r,r,-r,r,.5*r,4*r),view);
      this._depthPass(s,parts,vp,true);
      return vp;
    }
    _depthPass(s,parts,vp,bias){
      const prior=s.cache72;
      let fresh=!!prior&&prior.list.length===parts.length&&vp.every((v,i)=>v===prior.vp[i])&&prior.bias===bias;
      const list=parts.map((e,i)=>{
        const m=e.worldMatrix(),r=e.zCopies,t=prior?.list[i],a=e.mesh,rev=a.revision72||0;
        if(fresh&&(a!==t.a||rev!==t.rev||r?.count!==t.count||r?.axis!==t.axis||r?.step!==t.step||!m.every((v,j)=>v===t.m[j])))fresh=false;
        return {a,rev,m,count:r?.count,axis:r?.axis,step:r?.step}
      });
      if(fresh)return;
      s.cache72={list,vp:Array.from(vp),bias};
      const gl=this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER,s.fbo);
      gl.viewport(0,0,s.size,s.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(s.program);
      gl.disable(gl.CULL_FACE);
      if(bias){gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.5,2)}
      for(const e of parts){
        const gpu=this.buffers.get(e.mesh)||this._upload(e.mesh);
        gl.uniformMatrix4fv(s.mvp,false,Mat4.multiply(vp,e.worldMatrix()));
        gl.bindVertexArray(gpu.vao);
        const rep=e.zCopies;
        if(rep){
         const m=e.worldMatrix(),k=rep.axis;
         gl.uniform3f(s.step,...[0,4,8].map(j=>rep.step*m[j+k]/(m[j]**2+m[j+1]**2+m[j+2]**2)));
         gl.drawElementsInstanced(gl.TRIANGLES,gpu.count,gl.UNSIGNED_SHORT,0,rep.count)
        }else{gl.uniform3f(s.step,0,0,0);gl.drawElements(gl.TRIANGLES,gpu.count,gl.UNSIGNED_SHORT,0)}
        this.drawCalls++;
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);gl.enable(gl.CULL_FACE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,this.canvas.width,this.canvas.height);
      gl.useProgram(this.program);
    }

    _cube(size){
      const gl=this.gl,tex=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP,tex);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP,1+Math.log2(size),gl.RGBA8,size,size);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      return tex;
    }

    // Render neighbors into six faces. Never sample a texture while writing it.
    _captureReflections(scene,parts,targets,vp){
      const gl=this.gl,u=this.u,size=256;
      this.captures??=new Map();
      const candidates=targets.filter(e=>e.reflections>0);
      const focus=candidates.indexOf(this.reflectionFocus);
      if(focus>0)candidates.unshift(...candidates.splice(focus,1));
      const selected=candidates.slice(0,4);
      for(const [e,tex] of this.captures)if(!selected.includes(e)){
        gl.deleteTexture(tex);this.captures.delete(e);
      }
      gl.uniform1i(u.uNeighbors,2);
      gl.activeTexture(gl.TEXTURE2);
      this.emptyCube??=this._cube(1);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP,this.emptyCube);
      gl.activeTexture(gl.TEXTURE0);
      if(!selected.length)return;
      if(!this.captureFbo){
        this.captureFbo=gl.createFramebuffer();
        this.captureDepth=gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER,this.captureDepth);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,size,size);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.captureFbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.captureDepth);
      gl.viewport(0,0,size,size);gl.clearColor(0,0,0,0);
      const dirs=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
      this.capturing=true;
      for(const target of selected){
        const center=this._studioBounds([target]).center;
        const proj=Mat4.perspective(Math.PI/2,1,Math.max(.0001,scene.camera.near*.1),scene.camera.far);
        if(!this.captures.has(target))this.captures.set(target,this._cube(size));
        const tex=this.captures.get(target);
        gl.uniform3fv(u.uCameraPos,center);
        for(let i=0;i<6;i++){
          const up=i===2?[0,0,1]:i===3?[0,0,-1]:[0,-1,0];
          const view=Mat4.lookAt(center,Vec3.add(center,dirs[i]),up);
          gl.uniformMatrix4fv(u.uViewProj,false,Mat4.multiply(proj,view));
          gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,tex,0);
          gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
          for(const part of parts)if(part!==target)this._draw(part);
        }
        gl.bindTexture(gl.TEXTURE_CUBE_MAP,tex);
        gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      }
      this.capturing=false;
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,this.canvas.width,this.canvas.height);
      gl.uniform3fv(u.uCameraPos,scene.camera.position);
      gl.uniformMatrix4fv(u.uViewProj,false,vp);
    }

    _planar(scene,opaque,transparent,vp){
      const gl=this.gl,u=this.u,eye=scene.camera.position;
      this.panel=opaque.find(e=>e.planar)||transparent.find(e=>e.sea);
      if(!this.panel)return;
      const m=this.panel.worldMatrix(),origin=Array.from(m.slice(12,15));
      let normal=Vec3.normalize(Array.from(this.panel.sea?m.slice(4,7):m.slice(8,11)));
      if(Vec3.dot(normal,Vec3.sub(eye,origin))<0)normal=Vec3.scale(normal,-1);
      const h=Vec3.dot(normal,origin),r=Mat4.identity();
      for(let i=0;i<3;i++){
        for(let j=0;j<3;j++)r[i*4+j]-=2*normal[i]*normal[j];
        r[12+i]=2*h*normal[i];
      }
      const w=this.canvas.width,t=this.canvas.height;
      const a=this.planarTarget??={fbo:gl.createFramebuffer(),tex:gl.createTexture(),depth:gl.createRenderbuffer()};
      gl.bindFramebuffer(gl.FRAMEBUFFER,a.fbo);
      gl.activeTexture(gl.TEXTURE6);
      if(a.w!==w||a.t!==t){
        gl.bindTexture(gl.TEXTURE_2D,a.tex);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,t,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,a.tex,0);
        gl.bindRenderbuffer(gl.RENDERBUFFER,a.depth);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,t);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,a.depth);
        a.w=w;a.t=t;
      }
      gl.bindTexture(gl.TEXTURE_2D,this.blank);gl.activeTexture(gl.TEXTURE0);
      gl.clearColor(...scene.fogColor.map(x=>Math.pow(x,1/2.2)),1);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(u.uCut,...normal,-h);
      gl.uniformMatrix4fv(u.uViewProj,false,Mat4.multiply(vp,r));
      const reflected=Vec3.sub(eye,Vec3.scale(normal,2*(Vec3.dot(normal,eye)-h)));
      gl.uniform3fv(u.uCameraPos,reflected);gl.frontFace(gl.CW);
      for(const e of opaque)if(e!==this.panel)this._draw(e);
      gl.enable(gl.BLEND);gl.depthMask(false);
      for(const e of transparent.filter(e=>!e.sea).sort((a,b)=>Vec3.distance(b.position,reflected)-Vec3.distance(a.position,reflected)))this._draw(e);
      gl.depthMask(true);gl.disable(gl.BLEND);gl.frontFace(gl.CCW);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.uniformMatrix4fv(u.uViewProj,false,vp);gl.uniform3fv(u.uCameraPos,eye);
      gl.uniform4f(u.uCut,0,0,0,0);
      gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,a.tex);gl.activeTexture(gl.TEXTURE0);
    }
    _studio(scene,parts,vp,transparent){
      const gl=this.gl,u=this.u,fx=scene.studio,cam=scene.camera;
      gl.uniform1i(u.uContactDepth,3);gl.uniform4f(u.uContact,0,0,0,0);
      gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,this.blank);
      gl.uniform1i(u.uDepth,1);
      gl.uniform1f(u.uShadow,0);gl.uniform1f(u.uFloor,0);
      gl.uniform1f(u.uBox,fx?.box??0);gl.uniform1f(u.uRim,fx?.rim??0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,this.blank);
      gl.activeTexture(gl.TEXTURE0);
      if(!fx||!parts.length){
        this._captureReflections(scene,parts,parts.concat(transparent),vp);
        return;
      }
      const box=this._studioBounds(parts);
      if(fx.ground===0)box.y=-.0004*box.size;
      if(fx.shadow>0){
        const matrix=this._shadowPass(parts,box,Vec3.normalize(scene.light.direction));
        if(matrix){
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.shadowTarget.texture);
          gl.activeTexture(gl.TEXTURE0);
          gl.uniformMatrix4fv(u.uSunVP,false,matrix);
          gl.uniform1f(u.uShadow,fx.shadow);
          gl.uniform1f(u.uSpread,(fx.softness??1)/this.shadowTarget.size);
        }
      }
      this._captureReflections(scene,parts,parts.concat(transparent),vp);
      if(!fx.floor||cam.position[1]<=box.y)return;
      const y=box.y,reflect=fx.reflection??0;
      // Reflect the camera across the floor. The winding reverses under reflection.
      if(reflect>0){
        const mirror=Mat4.identity();mirror[5]=-1;mirror[13]=2*y;
        gl.uniformMatrix4fv(u.uViewProj,false,Mat4.multiply(vp,mirror));
        gl.uniform3f(u.uCameraPos,cam.position[0],2*y-cam.position[1],cam.position[2]);
        gl.frontFace(gl.CW);
        for(const e of parts)this._draw(e);
        gl.frontFace(gl.CCW);
        gl.uniformMatrix4fv(u.uViewProj,false,vp);
        gl.uniform3fv(u.uCameraPos,cam.position);
      }
      const floor=this.studioPlane??=new Entity({mesh:Mesh.shared.plane});
      this.gridFloorY=y+.0002*box.size;
      floor.position=[box.center[0],y,box.center[2]];
      floor.scale=[box.size*80,1,box.size*80];
      gl.uniform1f(u.uFloor,box.size);
      gl.uniform3fv(u.uFloorCenter,floor.position);
      gl.uniform1f(u.uReflection,reflect);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      this._draw(floor);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.BLEND);
      gl.uniform1f(u.uFloor,0);
    }

    // Editor-only construction lines share the opaque meshes' depth buffer.
    _editorGrid(vp,{step,cx,cz}) {
      const gl=this.gl;
      if(!this.gridPass){
        const program=this._buildProgram(`#version 300 es
          uniform mat4 matrix;
          uniform vec4 grid;
          flat out vec4 tint;
          void main(){
            int line=gl_VertexID/2;
            bool alongZ=line<33;
            float fixedCoord=float(line%33-16)+(alongZ?grid.y:grid.z);
            float endCoord=(gl_VertexID%2==0?-16.:16.)+(alongZ?grid.z:grid.y);
            vec2 p=alongZ?vec2(fixedCoord,endCoord):vec2(endCoord,fixedCoord);
            gl_Position=matrix*vec4(p.x*grid.x,grid.w,p.y*grid.x,1.);
            tint=fixedCoord!=0.?vec4(.737,.773,.878,.09):
              (alongZ?vec4(.33,.62,1.,.45):vec4(1.,.44,.42,.51));
          }`,`#version 300 es
          precision highp float;
          flat in vec4 tint;
          out vec4 outColor;
          void main(){outColor=tint;}`);
        this.gridPass={program,matrix:gl.getUniformLocation(program,'matrix'),grid:gl.getUniformLocation(program,'grid')};
      }
      const pass=this.gridPass;
      gl.bindVertexArray(null);
      gl.useProgram(pass.program);
      gl.uniformMatrix4fv(pass.matrix,false,vp);
      gl.uniform4f(pass.grid,step,cx,cz,this.gridFloorY);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.drawArrays(gl.LINES,0,132);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.program);
    }

    render(scene,editorGrid=null) {
      const gl = this.gl;
      this.resize();
      gl.activeTexture(gl.TEXTURE0);
      this._prepareMaps(scene);
      const cam = scene.camera;
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      const proj = cam.ortho
        ? Mat4.orthographic(-cam.ortho * aspect, cam.ortho * aspect, -cam.ortho, cam.ortho, cam.near, cam.far)
        : Mat4.perspective(cam.fov, aspect, cam.near, cam.far);
      if(cam.lens&&!cam.ortho){
        proj[8]-=cam.lens[0]*proj[0]/cam.lens[2];
        proj[9]-=cam.lens[1]*proj[5]/cam.lens[2];
      }
      const viewProj = Mat4.multiply(proj, cam.viewMatrix());

      const fog = scene.fogColor;
      gl.clearColor(Math.pow(fog[0], 1 / 2.2), Math.pow(fog[1], 1 / 2.2), Math.pow(fog[2], 1 / 2.2), 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.program);
      const u = this.u;
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniform3fv(u.uLightDir, Vec3.normalize(scene.light.direction));
      gl.uniform3fv(u.uLightColor, scene.light.color);
      for(const [i,k] of ['A','B'].entries()){
        const l=scene.lamps?.[i];
        if(!l||l.type==='off'){gl.uniform4f(u['uLamp'+k],0,0,0,0);continue}
        const delta=Vec3.sub(l.target,[l.x,l.y,l.z]);
        const axis=Math.hypot(...delta)<1e-6?[0,-1,0]:Vec3.normalize(delta);
        gl.uniform4f(u['uLamp'+k],l.x,l.y,l.z,l.power);
        gl.uniform3fv(u['uTint'+k],l.tint);
        gl.uniform4f(u['uBeam'+k],...axis,l.type==='spot'?Math.cos(l.angle*Math.PI/180):0);
      }
      gl.uniform3fv(u.uAmbient, scene.ambient);
      gl.uniform3fv(u.uCameraPos, cam.position);
      gl.uniform3fv(u.uFogColor, fog);
      gl.uniform1f(u.uFogDensity, scene.fogDensity);
      const zen=scene.z7;
      gl.uniform3f(u.zAir,zen?.volume??0,zen?.forward??.55,zen?.heightFall??.22);
      gl.uniform4f(u.zSea,0,0,0,0);
      this.waterReady=false;
      gl.uniform1i(u.zBack,14);gl.activeTexture(gl.TEXTURE14);gl.bindTexture(gl.TEXTURE_2D,this.blank);gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(u.zClimate,zen?.gi||0,zen?.wet||0,zen?.time||0,zen?.fog||0);
      gl.uniform3f(u.zGrade,zen?.sat??1,zen?.ev??0,zen?.warm??0);
      if(zen?.bounce)gl.uniform4fv(u['zB[0]'],zen.bounce);
      this._zenSky(scene,viewProj,false);
      gl.uniform1i(u.uMarble,12);gl.uniform1i(u.uScanTiles,10);gl.uniform1i(u.uScanUpper,11);
      gl.activeTexture(gl.TEXTURE10);
      if(!this.emptyScan){
        this.emptyScan=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.emptyScan);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY,1,gl.RGBA8,1,1,1)
      }
      gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.emptyScan);gl.activeTexture(gl.TEXTURE11);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.emptyScan);gl.activeTexture(gl.TEXTURE0);

      // Opaque first, then transparent sorted back-to-front.
      const opaque = [], transparent = [];
      for (const e of scene.entities) {
        if (!e.mesh || !e.visible) continue;
        (e.opacity < 1 ? transparent : opaque).push(e);
      }
      transparent.sort(
        (a, b) => Vec3.distance(b.position, cam.position) - Vec3.distance(a.position, cam.position)
      );

      this.drawCalls = 0;
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      this.panel=null;
      gl.uniform1i(u.uPanel,6);
      gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,this.blank);gl.activeTexture(gl.TEXTURE0);
      this._apex(scene,opaque);
      this.gridFloorY=0;
      this._studio(scene,opaque,viewProj,transparent);
      this._planar(scene,opaque,transparent,viewProj);
      if(scene.studio?.ao>0 && opaque.length){
        gl.activeTexture(gl.TEXTURE3);
        const target=this.contactTarget??=this._shadowTarget();
        if(target){
          this._depthPass(target,opaque,viewProj,false);
          gl.bindTexture(gl.TEXTURE_2D,target.texture);
          gl.uniform4f(u.uContact,1/this.canvas.width,1/this.canvas.height,scene.studio.ao,
            cam.ortho?-cam.ortho*2/(cam.far-cam.near):cam.near/(cam.far-cam.near));
        }
        gl.activeTexture(gl.TEXTURE0);
      }
      for (const e of opaque) if(!this.canopyDraw?.(e,viewProj))this._draw(e);
      if(editorGrid)this._editorGrid(viewProj,editorGrid);
      if (transparent.length) {
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        if(transparent.some(e=>e.sea)){
          const back=this.underSea??=gl.createTexture();
          gl.activeTexture(gl.TEXTURE14);gl.bindTexture(gl.TEXTURE_2D,back);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
          gl.copyTexImage2D(gl.TEXTURE_2D,0,gl.RGBA,0,0,this.canvas.width,this.canvas.height,0);
          gl.activeTexture(gl.TEXTURE0);this.waterReady=true;
        }
        for (const e of transparent) this._draw(e);
        this.waterReady=false;
        gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(true);
      }
      this._zenSky(scene,viewProj,true);if(scene.spray?.count)this._spray(scene,viewProj);
      if(scene.apex?.glow>0)this._apexGlow(scene.apex.glow);
    }
    _apex(scene,parts){
      const gl=this.gl,u=this.u,a=scene.apex;
      gl.uniform1i(u.uApexMap,13);
      gl.activeTexture(gl.TEXTURE13);gl.bindTexture(gl.TEXTURE_2D,this.blank);
      gl.uniform2f(u.uApexShade,0,0);
      gl.uniform4f(u.uApexGrade,a?1:0,a?.reflect??1,a?.emission??1,2**(a?.ev??0));
      if(a){
        const src=new Float32Array(32),cones=new Float32Array(32),hue=new Float32Array(24);
        for(const [i,l] of a.lights.entries()){
          if(!l.on||!l.power)continue;
          const p=[l.x,l.y,l.z],dir=Vec3.sub(l.aim,p);
          const axis=Math.hypot(...dir)<.0001?[0,-1,0]:Vec3.normalize(dir);
          src.set([...p,l.power],i*4);hue.set(l.rgb,i*3);
          cones.set([...axis,l.spot?Math.cos(l.angle*Math.PI/180):0],i*4);
          if(i===0&&l.spot&&a.shade>0&&parts.length){
            const map=this.apexDepth??=this._shadowTarget();
            if(map){
              const proj=Mat4.perspective(l.angle*Math.PI/90,1,.045,500);
              const vp=Mat4.multiply(proj,Mat4.lookAt(p,Vec3.add(p,axis),Math.abs(axis[1])>.98?[1,0,0]:[0,1,0]));
              this._depthPass(map,parts.filter(e=>e.emissive<.85),vp,true);
              gl.activeTexture(gl.TEXTURE13);gl.bindTexture(gl.TEXTURE_2D,map.texture);
              gl.uniformMatrix4fv(u.uApexVP,false,vp);
              gl.uniform2f(u.uApexShade,a.shade,(.55+a.soft*1.8)/map.size);
            }
          }
        }
        gl.uniform4fv(u['uApexSource[0]'],src);
        gl.uniform4fv(u['uApexCone[0]'],cones);
        gl.uniform3fv(u['uApexHue[0]'],hue);
      }
      gl.activeTexture(gl.TEXTURE0);
    }
    _zenSky(scene,vp,rain){
      const z=scene.z7;if(!z||!(rain?z.rain:z.clouds))return;
      const gl=this.gl,cam=scene.camera;
      if(!this.zenSky){
       this.zenSky=this._buildProgram(`#version 300 es
       out vec2 uv;
       void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;gl_Position=vec4(uv,1.,1.);}`,`#version 300 es
       precision highp float;
       in vec2 uv;uniform mat4 vp;uniform vec3 eye,hue,key;uniform vec4 params;out vec4 pixel;
       float hash(vec2 p){return fract(sin(dot(p,vec2(41.31,17.71)))*40011.);}
       float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+1.),u.x),u.y);
       }
       void main(){
        vec4 w=inverse(vp)*vec4(uv,.5,1.);vec3 d=normalize(w.xyz/w.w-eye);
        vec2 a=d.xz/max(.04,d.y+.15)*1.4+params.xy;
        float den=.54*noise(a)+.26*noise(a*2.31)+.14*noise(a*5.2)+.06*noise(a*11.);
        float c=smoothstep(.68-params.z*.37,.93-params.z*.4,den)*smoothstep(-.07,.17,d.y);
        vec3 sky=hue*(.9+.6*max(d.y,0.));float sun=max(dot(d,key),0.);
        sky=mix(sky+vec3(1.,.78,.49)*params.w*(pow(sun,400.)+.19*pow(sun,12.)),hue*.55+vec3(.6,.62,.64)*params.w*c,c);
        pixel=vec4(pow(max(sky,vec3(0.)),vec3(.4545)),1.);
       }`);
       this.zenRain=this._buildProgram(`#version 300 es
       uniform mat4 vp;uniform vec3 eye;uniform vec4 params;out float strength;
       float seed(float i){return fract(sin(i*21.21)*45613.59);}
       void main(){
        float j=float(gl_InstanceID)+.17,t=params.x;
        vec3 o=vec3(seed(j),seed(j+.1),seed(j+.8))*vec3(20.,12.,20.);
        float endp=float(gl_VertexID);
        vec3 q=mod(o+vec3(params.y*t,-t*(7.+seed(j+.2)*4.),0.)-eye+vec3(10.,4.,10.),vec3(20.,12.,20.))-vec3(10.,4.,10.);
        q+=endp*vec3(-params.y*.016,.13,0.);
        strength=(.12+.38*seed(j+.43))*(1.-smoothstep(3.,10.,length(q)))*endp;
        gl_Position=vp*vec4(q+eye,1.);
       }`,`#version 300 es
       precision highp float;in float strength;out vec4 pixel;
       void main(){pixel=vec4(.69,.84,1.,strength);}`)
      }
      const prog=rain?this.zenRain:this.zenSky,L=k=>gl.getUniformLocation(prog,k);
      gl.useProgram(prog);gl.bindVertexArray(null);gl.depthMask(false);
      gl.uniformMatrix4fv(L('vp'),false,vp);gl.uniform3fv(L('eye'),cam.position);
      if(rain){
       gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
       gl.uniform4f(L('params'),z.time,z.wind,0,0);
       gl.drawArraysInstanced(gl.LINES,0,2,Math.round(z.rain*9500));gl.disable(gl.BLEND)
      }else{
       gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
       gl.uniform4f(L('params'),z.time*(.026+z.wind*.027),.012*z.time,z.clouds,z.day);
       gl.uniform3fv(L('hue'),scene.fogColor);gl.uniform3fv(L('key'),scene.light.direction.map(x=>-x));
       gl.drawArrays(gl.TRIANGLES,0,3);gl.enable(gl.DEPTH_TEST)
      }
      gl.depthMask(true);gl.useProgram(this.program)
    }

    _apexGlow(amount){
      const gl=this.gl,w=this.canvas.width,h=this.canvas.height;
      if(!this.glowPass){
        const prog=this._buildProgram(`#version 300 es
          out vec2 uv;
          void main(){
            uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
            gl_Position=vec4(uv*2.-1.,0.,1.);
          }`,`#version 300 es
          precision highp float;
          uniform sampler2D frame;
          uniform float amount;
          in vec2 uv;out vec4 color;
          vec3 halo(float lod){
            vec3 c=textureLod(frame,uv,lod).rgb;
            float lum=max(max(c.r,c.g),c.b);
            return c*c*smoothstep(.53,.98,lum);
          }
          void main(){
            vec4 original=textureLod(frame,uv,0.);
            vec3 glow=halo(2.3)*.25+halo(3.8)*.48+halo(5.4)*.55+halo(6.5)*.33;
            color=vec4(1.-(1.-original.rgb)*exp(-glow*amount),original.a);
          }`);
        this.glowPass={prog,amount:gl.getUniformLocation(prog,'amount'),tex:gl.createTexture()};
      }
      const g=this.glowPass;
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,g.tex);
      if(w!==g.w||h!==g.h){
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
        g.w=w;g.h=h;
      }
      gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,w,h);gl.generateMipmap(gl.TEXTURE_2D);
      gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.bindVertexArray(null);gl.useProgram(g.prog);
      gl.uniform1f(g.amount,amount);gl.drawArrays(gl.TRIANGLES,0,3);
      gl.enable(gl.DEPTH_TEST);gl.useProgram(this.program);
    }

    _spray(scene,vp){
      const gl=this.gl,s=scene.spray;
      if(!this.particles){
        this.particles=this._buildProgram(`#version 300 es
        precision highp float;
        uniform mat4 vp;
        uniform vec4 origin;
        uniform vec4 params;
        uniform highp int style;
        out vec4 shade;
        float noise(float seed){
          vec3 p=fract(vec3(seed)*vec3(.1031,.1030,.0973));
          p+=dot(p,p.yzx+33.33);
          return fract((p.x+p.y)*p.z);
        }
        void main(){
          float i=float(gl_VertexID)+1.;
          float cycle=origin.w/5.*params.x;
          float u=fract(cycle+noise(i));
          float a=noise(i+338.)*6.2831853;
          float r=sqrt(noise(i+181.));
          float v=noise(i+920.);
          float flicker=sin(6.2831853*(u*3.+v));
          vec3 p=vec3(cos(a),0.,sin(a))*r*params.y;
          float width=params.z*(.55+.8*noise(i+741.));
          float fade=smoothstep(0.,.09,u)*(1.-smoothstep(.55,1.,u));
          if(style==0){
            p*=.22+u*1.5;
            p.y+=params.y*((3.8+v*4.)*u-5.4*u*u);
            width*=.56;
            shade=vec4(mix(vec3(1.,.86,.42),vec3(1.,.23,.035),u),fade);
          }else if(style==1){
            p*=.75*(1.-u);
            p.y+=params.y*(1.+v*1.6)*u;
            p.x+=flicker*.09*params.y;
            width*=6.*(1.-u)+.2;
            shade=vec4(mix(vec3(1.,.64,.1),vec3(.9,.07,.005),u),fade*.42);
          }else if(style==2){
            p*=.4+.6*u;p.x+=params.y*(u*.65+.12*flicker);
            p.y+=params.y*u*(2.4+v);
            width*=8.+12.*u;
            shade=vec4(vec3(.54,.59,.68),fade*.115);
          }else{
            p*=2.5;p.y+=params.y*(2.-4.*u);p.x+=params.y*.2*flicker;
            shade=vec4(.89,.95,1.,fade*.92);
          }
          p.x+=params.w*u*params.y;
          gl_Position=vp*vec4(origin.xyz+p,1.);
          gl_PointSize=clamp(width/max(.1,gl_Position.w),1.,180.);
        }`,`#version 300 es
        precision highp float;
        in vec4 shade;
        uniform highp int style;
        out vec4 pixel;
        void main(){
          vec2 p=gl_PointCoord*2.-1.;
          float d=dot(p,p);
          float alpha=style==3?1.-smoothstep(.15,1.,d):pow(max(0.,1.-d),3.);
          pixel=vec4(shade.rgb,shade.a*alpha);
        }`);
      }
      const prog=this.particles,loc=name=>gl.getUniformLocation(prog,name);
      gl.useProgram(prog);gl.bindVertexArray(null);
      const style=['sparks','fire','smoke','snow'].indexOf(s.type);
      gl.uniform1i(loc('style'),style);
      gl.uniformMatrix4fv(loc('vp'),false,vp);
      gl.uniform4f(loc('origin'),s.x,s.y,s.z,scene.seconds);
      gl.uniform4f(loc('params'),s.speed,s.spread,s.size*gl.drawingBufferHeight*.005/(scene.camera.ortho?scene.camera.ortho*2.4:1),s.wind);
      gl.depthMask(false);gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,style<2?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS,0,s.count);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.disable(gl.BLEND);gl.depthMask(true);
      gl.useProgram(this.program);
    }

    _draw(e) {
      const gl = this.gl, u = this.u;
      const gpu=this.buffers.get(e.mesh)||this._upload(e.mesh);
      const model = e.worldMatrix();
      const copies=e.zCopies;
      gl.uniform3f(u.zOffset,...[0,1,2].map(k=>copies?.axis===k?copies.step:0));
      gl.uniform2f(u.zWind,e.zTime||0,e.zWind||0);
      gl.uniformMatrix4fv(u.uModel, false, model);
      gl.uniformMatrix3fv(u.uNormalMat, false, Mat4.normalMatrix(model));
      gl.uniform3fv(u.uColor, e.color);
      gl.uniform1f(u.uManualUV,gpu.uvbo?1:0);gl.uniform1f(u.uTreeGrain,/^(Oak|Birch|Pine|Japanese maple) trunk$/.test(e.name)?1:0);
      gl.uniform1f(u.uBrightness,e===this.panel&&e.planar?e.planar:0);
      const sw=this.waterReady&&e.sea;
      gl.uniform4f(u.zSea,sw?1+sw.flow:0,sw?.wave||0,sw?.depth||0,sw&&this.panel===e?1:0);
      const capture=!this.capturing&&this.captures.get(e);
      gl.uniform1f(u.uReflect,capture?e.reflections:0);
      if(capture){
        gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_CUBE_MAP,capture);gl.activeTexture(gl.TEXTURE0);
      }
      const material=e.matter;
      if(material){
        gl.uniform4f(u.uMatter,material.pattern,material.size,material.mix,material.angle*Math.PI/180);
        gl.uniform4f(u.uMatterParams,material.seed,material.contrast,material.grain,material.bump);
        gl.uniform3fv(u.uPigmentA,material.a);gl.uniform3fv(u.uPigmentB,material.b);
        gl.uniform3f(u.uPartSize,...e.scale.map(Math.abs));
      }else gl.uniform4f(u.uMatter,0,1,0,0);
      const fx=e.finish;
      if(fx){
        gl.uniform4f(u.uWear,fx.scratches,fx.fingerprints,fx.rust,fx.dirt);
        gl.uniform2f(u.uFilm,fx.wetness,fx.frequency);
        gl.uniform3f(u.uWearScale,Math.abs(e.scale[0]),Math.abs(e.scale[1]),Math.abs(e.scale[2]));
      }else gl.uniform2f(u.uFilm,0,0);
      gl.uniform1f(u.uRelief,e.relief);
      const item=(e.zImage&&window.zenImage?.(this,e.zImage))||this.maps.get(e.texture);
      gl.uniform1i(u.uHasPBR,item?.pbr?1:0);gl.activeTexture(gl.TEXTURE12);gl.bindTexture(gl.TEXTURE_2D,item?.pbr||this.blank);gl.activeTexture(gl.TEXTURE0);
      const tiled=item?.tiled&&item.full;
      const tileMap=tiled&&global.Forge.Ultra.byId.get(e.texture),tileWidth=tileMap?.width===16384?4096:3072;gl.uniform2f(u.uScanRows,tiled?tileMap.width/tileWidth:0,tiled?tileMap.height/Math.min(tileWidth,tileMap.height):0);
      gl.uniform1i(u.uSplitScan,tiled&&item.upper?1:0);if(tiled){gl.activeTexture(gl.TEXTURE11);gl.bindTexture(gl.TEXTURE_2D_ARRAY,item.upper||this.emptyScan);gl.activeTexture(gl.TEXTURE10);gl.bindTexture(gl.TEXTURE_2D_ARRAY,tiled);gl.activeTexture(gl.TEXTURE0)}
      gl.bindTexture(gl.TEXTURE_2D,(!tiled&&item?.full)||item?.preview||this.blank);
      this._ink(e);
      const layer=e.layer,other=layer&&this.maps.get(layer.id);
      const finish=other&&Textures.catalog[layer.id-1].finish;
      gl.uniform3fv(u.uFinishB,finish?finish.slice(0,3):[.58,.08,.1]);
      gl.uniform2f(u.uBlend,other?layer.amount:0,other?layer.scale:1);
      
      {
       const l=e.extraLayers?.[0],m=l&&this.maps.get(l.id);
       gl.uniform1i(u.uExtra0,7);gl.uniform2f(u.uMix0,m?l.amount:0,m?l.scale:1);
       gl.activeTexture(gl.TEXTURE0+7);gl.bindTexture(gl.TEXTURE_2D,(!m?.tiled&&m?.full)||m?.preview||this.blank);
      }
      {
       const l=e.extraLayers?.[1],m=l&&this.maps.get(l.id);
       gl.uniform1i(u.uExtra1,8);gl.uniform2f(u.uMix1,m?l.amount:0,m?l.scale:1);
       gl.activeTexture(gl.TEXTURE0+8);gl.bindTexture(gl.TEXTURE_2D,(!m?.tiled&&m?.full)||m?.preview||this.blank);
      }
      {
       const l=e.extraLayers?.[2],m=l&&this.maps.get(l.id);
       gl.uniform1i(u.uExtra2,9);gl.uniform2f(u.uMix2,m?l.amount:0,m?l.scale:1);
       gl.activeTexture(gl.TEXTURE0+9);gl.bindTexture(gl.TEXTURE_2D,(!m?.tiled&&m?.full)||m?.preview||this.blank);
      }
      gl.uniform1i(u.uLayer,4);gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D,(!other?.tiled&&other?.full)||other?.preview||this.blank);gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(u.uTile,item||other?(e.textureScale||1):0);
      if(item||other){
        const a=(e.textureAngle||0)*Math.PI/180;
        gl.uniform2f(u.uTileAngle,Math.cos(a),Math.sin(a));
        const legacy=e.textureFit==='Stretch';
        const axes=legacy?[1,1,1]:e.scale.map(Math.abs);
        // Cancel uniform resizing. The middle dimension keeps a 3:1:1 beam
        // tiled along its length and a 10:10:1 wall at one tile per broad face.
        if(e.textureFit==='Tile'){
          const [x,y,z]=axes;
          const middle=Math.max(Math.min(x,y),Math.min(y,z),Math.min(z,x))||1;
          for(let i=0;i<3;i++)axes[i]/=middle;
        }
        // Road markings run down the center of one lane across its width.
        if(!legacy&&(e.texture===24||e.texture===25)){
          const width=axes[Math.abs(Math.sin(a))>.5?2:0]||1;
          for(let i=0;i<3;i++)axes[i]/=width;
        }
        gl.uniform3fv(u.uTileAxes,axes);
        gl.uniform1f(u.uTileOffset,legacy?0:.5);
        const scan=!e.zImage&&global.Forge.Ultra?.byId.get(e.texture);
        gl.uniform1f(u.uScanAspect,scan&&!legacy?scan.width/scan.height:1);
      }
      gl.uniform1f(u.uEmissive, e.emissive);
      gl.uniform1f(u.uChecker, e.checker);
      gl.uniform1f(u.uOpacity, sw?1:e.opacity);
      gl.uniform1f(u.uScatter,e.scatter??(e.texture>=76&&e.texture<=90?.42:0));
      gl.uniform3f(u.uNova,e.novaFinish?.brush||0,e.novaFinish?.film||0,e.novaFinish?.velvet||0);gl.uniform3f(u.uSurface, e.roughness ?? -1, e.metalness || 0, e.clearcoat || 0);
      gl.bindVertexArray(gpu.vao);
      if(copies)gl.drawElementsInstanced(gl.TRIANGLES,gpu.count,gl.UNSIGNED_SHORT,0,copies.count);
      else gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_SHORT, 0);
      this.drawCalls++;
    }
  }

  // ===================================================================
  // Scene graph
  // ===================================================================
  class Component {
    // Override any of: start(), update(dt), onDestroy()
  }

  let nextId = 1;
  class Entity {
    constructor(opts = {}) {
      this.id = nextId++;
      this.name = opts.name || 'entity' + this.id;
      this.tags = new Set(opts.tags || []);
      this.position = opts.position ? [...opts.position] : [0, 0, 0];
      this.rotation = opts.rotation ? [...opts.rotation] : [0, 0, 0];
      this.scale = opts.scale ? [...opts.scale] : [1, 1, 1];
      this.mesh = opts.mesh || null;
      this.color = opts.color || [1, 1, 1];
      this.emissive = opts.emissive ?? 0;
      this.checker = opts.checker ?? 0;
      this.matter=opts.matter;this.extraLayers=opts.extraLayers;this.layer=opts.layer;this.texture = opts.texture ?? 0;
      this.finish = opts.finish;
      this.relief = opts.relief ?? .55;
      this.reflections = opts.reflections ?? 0;
      this.textureScale = opts.textureScale ?? 1;
      this.textureFit = opts.textureFit ?? 'Tile';
      this.textureAngle = opts.textureAngle ?? 0;
      this.opacity = opts.opacity ?? 1;
      this.roughness = opts.roughness ?? -1;
      this.metalness = opts.metalness ?? 0;
      this.clearcoat = opts.clearcoat ?? 0;
      this.visible = opts.visible ?? true;
      this.solid = opts.solid ?? false;       // blocks physics bodies
      this.collider = opts.collider || null;  // { half: [x,y,z] } — defaults to scale/2
      this.components = [];
      this.scene = null;
      this.destroyed = false;
    }
    add(component) {
      component.entity = this;
      this.components.push(component);
      if (this.scene && component.start) component.start();
      return component;
    }
    get(Type) {
      return this.components.find((c) => c instanceof Type) || null;
    }
    destroy() {
      this.destroyed = true;
    }
    worldMatrix() {
      return Mat4.fromTRS(this.position, this.rotation, this.scale);
    }
    halfExtents() {
      return this.collider ? this.collider.half : [this.scale[0] / 2, this.scale[1] / 2, this.scale[2] / 2];
    }
    bounds() {
      const h = this.halfExtents(), p = this.position;
      return { min: [p[0] - h[0], p[1] - h[1], p[2] - h[2]], max: [p[0] + h[0], p[1] + h[1], p[2] + h[2]] };
    }
  }

  class Camera {
    constructor() {
      this.position = [0, 2, 5];
      this.yaw = 0;   // radians, 0 looks toward -Z
      this.pitch = 0; // radians, positive looks up
      this.fov = (70 * Math.PI) / 180;
      this.near = 0.05;
      this.far = 500;
      this.ortho = 0;       // > 0 switches to a flat 2D view: how many world units fit from the centre to the top edge
      this.up = [0, 1, 0];  // which way is "up" on screen; for a camera looking straight down use [0, 0, -1]
    }
    forward() {
      const cp = Math.cos(this.pitch);
      return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    }
    viewMatrix() {
      return Mat4.lookAt(this.position, Vec3.add(this.position, this.forward()), this.up);
    }
  }

  class Scene {
    constructor() {
      this.entities = [];
      this.camera = new Camera();
      this.light = { direction: [-0.4, -1, -0.3], color: [1, 0.96, 0.88] };
      this.ambient = [0.35, 0.4, 0.5];
      this.fogColor = [0.55, 0.7, 0.9];
      this.fogDensity = 0.012;
      this.time = 0;
      this._pending = [];
    }
    add(entity) {
      entity.scene = this;
      this._pending.push(entity);
      return entity;
    }
    spawn(opts) {
      return this.add(new Entity(opts));
    }
    _flush() {
      while (this._pending.length) {
        const e = this._pending.shift();
        this.entities.push(e);
        for (const c of e.components) c.start && c.start();
      }
    }
    findByTag(tag) {
      return this.entities.filter((e) => e.tags.has(tag) && !e.destroyed);
    }
    find(name) {
      return this.entities.find((e) => e.name === name && !e.destroyed) || null;
    }
    update(dt) {
      this._flush();
      this.time += dt;
      for (const e of this.entities) {
        if (e.destroyed) continue;
        for (const c of e.components) c.update && c.update(dt);
      }
      if (this.entities.some((e) => e.destroyed)) {
        this.entities = this.entities.filter((e) => {
          if (e.destroyed) for (const c of e.components) c.onDestroy && c.onDestroy();
          return !e.destroyed;
        });
      }
    }
  }

  // ===================================================================
  // Physics — axis-aligned boxes, resolved one axis at a time
  // ===================================================================
  const Physics = {
    overlap(a, b) {
      return (
        a.min[0] < b.max[0] && a.max[0] > b.min[0] &&
        a.min[1] < b.max[1] && a.max[1] > b.min[1] &&
        a.min[2] < b.max[2] && a.max[2] > b.min[2]
      );
    },
    // Moves `entity` by `delta`, sliding along solids. Returns contact info.
    moveAndSlide(entity, delta, scene) {
      const result = { ground: null, hitX: false, hitY: false, hitZ: false, ceiling: false };
      const solids = scene.entities.filter((e) => e.solid && e !== entity && !e.destroyed);
      const half = entity.halfExtents();
      for (let axis = 0; axis < 3; axis++) {
        if (delta[axis] === 0) continue;
        entity.position[axis] += delta[axis];
        const box = entity.bounds();
        for (const s of solids) {
          const sb = s.bounds();
          if (!this.overlap(box, sb)) continue;
          if (delta[axis] > 0) entity.position[axis] = sb.min[axis] - half[axis] - 1e-4;
          else entity.position[axis] = sb.max[axis] + half[axis] + 1e-4;
          if (axis === 0) result.hitX = true;
          if (axis === 2) result.hitZ = true;
          if (axis === 1) {
            result.hitY = true;
            if (delta[1] < 0) result.ground = s;
            else result.ceiling = true;
          }
          box.min[axis] = entity.position[axis] - half[axis];
          box.max[axis] = entity.position[axis] + half[axis];
        }
      }
      return result;
    },
    // Entities with `tag` whose bounds overlap `entity`.
    overlapping(entity, scene, tag) {
      const b = entity.bounds();
      return scene.entities.filter(
        (e) => e !== entity && !e.destroyed && (!tag || e.tags.has(tag)) && this.overlap(b, e.bounds())
      );
    },
    // Ray vs solids; returns { entity, distance, point } or null.
    raycast(origin, dir, maxDist, scene, filter) {
      let best = null;
      for (const e of scene.entities) {
        if (e.destroyed || !(filter ? filter(e) : e.solid)) continue;
        const { min, max } = e.bounds();
        let tmin = 0, tmax = maxDist;
        let hit = true;
        for (let a = 0; a < 3; a++) {
          if (Math.abs(dir[a]) < 1e-9) {
            if (origin[a] < min[a] || origin[a] > max[a]) { hit = false; break; }
          } else {
            let t1 = (min[a] - origin[a]) / dir[a], t2 = (max[a] - origin[a]) / dir[a];
            if (t1 > t2) [t1, t2] = [t2, t1];
            tmin = Math.max(tmin, t1);
            tmax = Math.min(tmax, t2);
            if (tmin > tmax) { hit = false; break; }
          }
        }
        if (hit && (!best || tmin < best.distance)) {
          best = { entity: e, distance: tmin, point: Vec3.add(origin, Vec3.scale(dir, tmin)) };
        }
      }
      return best;
    },
  };

  // ===================================================================
  // Input
  // ===================================================================
  // Keyboard + mouse, game controllers, and on-screen touch controls all feed the same
  // key codes, so a game written for the keyboard works everywhere.
  const PAD_BUTTONS = {
    0: ['Space'],                    // A / Cross: jump, confirm
    1: ['KeyE'],                     // B / Circle
    2: ['ShiftLeft'],                // X / Square: sprint
    3: ['KeyM'],                     // Y / Triangle: map
    4: ['KeyQ'], 5: ['KeyE'],        // shoulder buttons
    6: ['KeyS', 'ArrowDown'],        // left trigger: brake / back
    7: ['KeyW', 'ArrowUp'],          // right trigger: gas / forward
    9: ['Escape'],                   // Start / Options: pause
    12: ['ArrowUp'], 13: ['ArrowDown'], 14: ['ArrowLeft'], 15: ['ArrowRight'],   // D-pad
  };
  const STICK_DEAD = 0.25;

  class Input {
    constructor(canvas) {
      this.canvas = canvas;
      this.down = new Set();         // keyboard keys held
      this.pressed = new Set();      // keys that went down this tick (any device)
      this.padKeys = new Set();      // keys held on a game controller
      this.touchKeys = new Set();    // keys held with on-screen touch controls
      this.mouseDX = 0;
      this.mouseDY = 0;
      this.mouseButtons = new Set();
      this.mousePressed = new Set();
      this.locked = false;
      this.gamepad = null;           // the connected controller, if any
      this.touch = null;             // on-screen touch controls, if shown
      this._padPrev = new Set();
      addEventListener('keydown', (e) => {
        // "/" opens the arcade's chat in multiplayer rooms (the arcade page ignores it otherwise)
        if (e.key === '/' && global.parent !== global && global.__forgeChat) {
          e.preventDefault(); this.down.clear();
          if (document.pointerLockElement) document.exitPointerLock();
          global.parent.postMessage({ type: 'forgechat:open' }, '*');
          return;
        }
        if (!this.down.has(e.code)) this.pressed.add(e.code);
        this.down.add(e.code);
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      });
      addEventListener('keyup', (e) => this.down.delete(e.code));
      addEventListener('blur', () => this.down.clear());
      canvas.addEventListener('mousedown', (e) => {
        this.mouseButtons.add(e.button);
        this.mousePressed.add(e.button);
      });
      addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
      addEventListener('mousemove', (e) => {
        // Captured mouse, or click-and-drag look when capture isn't allowed.
        if (!this.locked && !this.mouseButtons.has(0)) return;
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      });
      document.addEventListener('pointerlockchange', () => {
        this.locked = document.pointerLockElement === canvas;
      });
      // Show touch controls automatically on touch screens (or add ?touch to the address to test)
      const touchScreen = (global.matchMedia && global.matchMedia('(pointer: coarse)').matches) || /[?&]touch\b/.test(global.location ? global.location.search : '');
      if (touchScreen) this.setTouchControls({ stick: 'move', look: true, buttons: [{ label: 'Jump', key: 'Space' }, { label: 'Sprint', key: 'ShiftLeft' }] });
    }
    isDown(code) { return this.down.has(code) || this.padKeys.has(code) || this.touchKeys.has(code); }
    wasPressed(code) { return this.pressed.has(code); }
    wasClicked(button = 0) { return this.mousePressed.has(button); }
    // -1..1 along an axis from two keys sets, e.g. axis(['KeyA'], ['KeyD'])
    axis(neg, pos) {
      return (pos.some((k) => this.isDown(k)) ? 1 : 0) - (neg.some((k) => this.isDown(k)) ? 1 : 0);
    }
    consumeMouse() {
      const d = [this.mouseDX, this.mouseDY];
      this.mouseDX = this.mouseDY = 0;
      return d;
    }
    lockPointer() {
      if (this.locked || this.touch || !this.canvas.requestPointerLock) return;
      try {
        const p = this.canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {}); // refused (e.g. sandboxed page): drag-to-look still works
      } catch (e) { /* ignore */ }
    }
    endFrame() {
      this.pressed.clear();
      this.mousePressed.clear();
    }

    // ---- Game controllers (called by the engine every frame) ----
    pollGamepad(dt) {
      const pads = global.navigator && global.navigator.getGamepads ? Array.from(global.navigator.getGamepads()).filter(Boolean) : [];
      const gp = pads[0] || null;
      this.gamepad = gp;
      const now = new Set();
      if (gp) {
        const ax = (i) => (gp.axes && Math.abs(gp.axes[i]) > STICK_DEAD ? gp.axes[i] : 0);
        const lx = ax(0), ly = ax(1), rx = ax(2), ry = ax(3);
        if (ly < 0) now.add('KeyW').add('ArrowUp');
        if (ly > 0) now.add('KeyS').add('ArrowDown');
        if (lx < 0) now.add('KeyA').add('ArrowLeft');
        if (lx > 0) now.add('KeyD').add('ArrowRight');
        this.mouseDX += rx * 900 * dt;   // right stick looks around
        this.mouseDY += ry * 700 * dt;
        (gp.buttons || []).forEach((b, i) => { if (b && (b.pressed || b.value > 0.5) && PAD_BUTTONS[i]) PAD_BUTTONS[i].forEach((k) => now.add(k)); });
      }
      for (const k of now) if (!this.padKeys.has(k) && !this.down.has(k)) this.pressed.add(k);
      // Menus: D-pad moves between buttons on the start screen, A presses them, Start resumes
      const edge = (k) => now.has(k) && !this._padPrev.has(k);
      const menu = this._menu();
      if (menu) {
        if (edge('ArrowLeft') || edge('ArrowUp')) this._moveFocus(menu, -1);
        if (edge('ArrowRight') || edge('ArrowDown')) this._moveFocus(menu, 1);
        if (edge('Space') || edge('Escape')) {
          const active = global.document.activeElement;
          if (active && menu.contains(active) && active.tagName === 'BUTTON') active.click();
          else if (this._menuButtons(menu).length) this._moveFocus(menu, 0);
          else menu.click();
        }
      } else if (edge('Escape')) this._tapKey('Escape');   // Start pauses the game like the Esc key
      
      this._padPrev = now;
      this.padKeys = now;
    }
    // Send a real key press, for games that listen for keys themselves (like Esc to pause)
    _tapKey(code) {
      const opts = { code, key: code, bubbles: true };
      global.dispatchEvent(new global.KeyboardEvent('keydown', opts));
      global.dispatchEvent(new global.KeyboardEvent('keyup', opts));
    }
    _menu() {
      const o = global.document && global.document.getElementById('overlay');
      if (!o || o.hidden) return null;
      const st = global.getComputedStyle ? global.getComputedStyle(o) : null;
      return st && st.display === 'none' ? null : o;
    }
    _menuButtons(menu) {
      return Array.from(menu.querySelectorAll('button')).filter((b) => b.offsetParent !== null && !b.disabled);
    }
    _moveFocus(menu, step) {
      const list = this._menuButtons(menu);
      if (!list.length) return;
      const i = list.indexOf(global.document.activeElement);
      const next = list[i < 0 ? 0 : (i + step + list.length) % list.length];
      next.focus();
    }

    // ---- On-screen touch controls ----
    // layout: { stick: 'move' | 'horizontal' | false, look: true/false,
    //           left: [{ label, key }], buttons: [{ label, key }] }
    // Buttons hold their key down while touched. Use key 'Click' for a tap that counts as a mouse click.
    setTouchControls(layout) {
      if (this.touch) { this.touch.root.remove(); this.touch = null; }
      if (global.document && global.document.body) global.document.body.classList.remove('forge-touch-on');
      this.touchKeys.clear();
      if (!layout || !global.document) return;
      const doc = global.document;
      if (!doc.getElementById('forge-touch-style')) {
        const css = doc.createElement('style');
        css.id = 'forge-touch-style';
        css.textContent = `
          .forge-touch { position: fixed; inset: 0; z-index: 5; pointer-events: none; user-select: none; -webkit-user-select: none; touch-action: none; }
          .forge-touch > * { pointer-events: auto; touch-action: none; }
          .forge-touch .look { position: absolute; top: 0; bottom: 0; right: 0; width: 55%; }
          .forge-touch .stick { position: absolute; left: 28px; bottom: 28px; width: 132px; height: 132px; border-radius: 50%; background: #ffffff1f; border: 2px solid #ffffff55; }
          .forge-touch .stick.h { height: 84px; border-radius: 42px; width: 170px; }
          .forge-touch .knob { position: absolute; left: 50%; top: 50%; width: 60px; height: 60px; margin: -30px; border-radius: 50%; background: #ffffffcc; box-shadow: 0 2px 8px #0006; }
          .forge-touch .pad { position: absolute; bottom: 24px; display: flex; gap: 14px; align-items: flex-end; }
          .forge-touch .pad.r { right: 24px; flex-direction: row-reverse; }
          .forge-touch .pad.l { left: 24px; }
          .forge-touch .tb { min-width: 76px; height: 76px; padding: 0 14px; border-radius: 38px; border: 2px solid #ffffff88; background: #00000055; color: #fff;
                             font: 800 17px system-ui, sans-serif; text-shadow: 0 1px 2px #000; }
          .forge-touch .tb.on { background: #ffffff55; transform: scale(.94); }
          .forge-touch .pause { position: absolute; top: 12px; right: 50%; transform: translateX(50%); width: 52px; height: 52px; border-radius: 50%;
                                border: 2px solid #ffffff88; background: #00000055; color: #fff; font: 800 18px system-ui, sans-serif; }
          @media (orientation: portrait) and (max-width: 600px) {
            .forge-touch .pause { top: auto; right: auto; transform: none; left: 28px; bottom: 182px; }
            .forge-touch .stick { left: 20px; bottom: 22px; }
          }`;
        doc.head.appendChild(css);
      }
      const root = doc.createElement('div');
      root.className = 'forge-touch';
      const hold = (el, key) => {
        const on = (e) => {
          e.preventDefault();
          el.classList.add('on');
          if (key === 'Click') { this.mousePressed.add(0); return; }
          if (!this.touchKeys.has(key)) this.pressed.add(key);
          this.touchKeys.add(key);
        };
        const off = () => { el.classList.remove('on'); this.touchKeys.delete(key); };
        el.addEventListener('pointerdown', on);
        el.addEventListener('pointerup', off);
        el.addEventListener('pointercancel', off);
        el.addEventListener('pointerleave', off);
      };
      if (layout.look) {
        const look = doc.createElement('div');
        look.className = 'look';
        let last = null;
        look.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; look.setPointerCapture && look.setPointerCapture(e.pointerId); });
        look.addEventListener('pointermove', (e) => {
          if (!last) return;
          this.mouseDX += (e.clientX - last[0]) * 1.6;
          this.mouseDY += (e.clientY - last[1]) * 1.6;
          last = [e.clientX, e.clientY];
        });
        const end = () => { last = null; };
        look.addEventListener('pointerup', end);
        look.addEventListener('pointercancel', end);
        root.appendChild(look);
      }
      if (layout.stick) {
        const horizontal = layout.stick === 'horizontal';
        const base = doc.createElement('div');
        base.className = 'stick' + (horizontal ? ' h' : '');
        const knob = doc.createElement('div');
        knob.className = 'knob';
        base.appendChild(knob);
        const R = horizontal ? 55 : 46;
        const keysFor = (x, y) => {
          const k = [];
          if (x < -0.35) k.push('KeyA', 'ArrowLeft');
          if (x > 0.35) k.push('KeyD', 'ArrowRight');
          if (!horizontal && y < -0.35) k.push('KeyW', 'ArrowUp');
          if (!horizontal && y > 0.35) k.push('KeyS', 'ArrowDown');
          return k;
        };
        let held = [];
        const move = (e) => {
          const r = base.getBoundingClientRect();
          let x = (e.clientX - (r.left + r.width / 2)) / R, y = horizontal ? 0 : (e.clientY - (r.top + r.height / 2)) / R;
          const len = Math.hypot(x, y);
          if (len > 1) { x /= len; y /= len; }
          knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
          const want = keysFor(x, y);
          held.filter((k) => !want.includes(k)).forEach((k) => this.touchKeys.delete(k));
          want.filter((k) => !held.includes(k)).forEach((k) => { if (!this.touchKeys.has(k)) this.pressed.add(k); this.touchKeys.add(k); });
          held = want;
        };
        const release = () => { held.forEach((k) => this.touchKeys.delete(k)); held = []; knob.style.transform = ''; };
        base.addEventListener('pointerdown', (e) => { e.preventDefault(); base.setPointerCapture && base.setPointerCapture(e.pointerId); move(e); });
        base.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') move(e); });
        base.addEventListener('pointerup', release);
        base.addEventListener('pointercancel', release);
        root.appendChild(base);
      }
      for (const [side, list] of [['l', layout.left], ['r', layout.buttons]]) {
        if (!list || !list.length) continue;
        const pad = doc.createElement('div');
        pad.className = 'pad ' + side;
        for (const b of list) {
          const el = doc.createElement('button');
          el.type = 'button';
          el.className = 'tb';
          el.textContent = b.label;
          hold(el, b.key);
          pad.appendChild(el);
        }
        root.appendChild(pad);
      }
      if (layout.pause !== false) {
        const pause = doc.createElement('button');
        pause.type = 'button';
        pause.className = 'pause';
        pause.setAttribute('aria-label', 'Pause');
        pause.textContent = 'II';
        pause.addEventListener('pointerdown', (e) => { e.preventDefault(); this._tapKey('Escape'); });
        root.appendChild(pause);
      }
      (doc.body || doc.documentElement).appendChild(root);
      if (doc.body) doc.body.classList.add('forge-touch-on');   // lets games move their HUD out of the way
      this.touch = { root, layout };
    }
    // Hide touch controls while the start/pause screen (#overlay) is showing
    updateTouch() {
      if (this.touch) this.touch.root.style.display = this._menu() ? 'none' : '';
    }
  }

  // ===================================================================
  // Audio — synthesized blips, no sound files needed
  // ===================================================================
  const Audio = {
    ctx: null,
    volume: 0.3,
    unlock() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone({ freq = 440, to = null, duration = 0.15, type = 'square', volume = 1 } = {}) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, t + duration);
      gain.gain.setValueAtTime(this.volume * volume, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    },
  };

  // ===================================================================
  // Engine — fixed-timestep simulation, variable-rate rendering
  // ===================================================================
  class Engine {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.renderer = new Renderer(canvas, opts);
      this.input = new Input(canvas);
      this.scene = new Scene();
      this.step = 1 / (opts.tickRate || 60);
      this.timeScale = 1;
      this.paused = false;
      this.fps = 0;
      this.onUpdate = null; // optional global hook (dt)
      this._acc = 0;
      this._last = 0;
      this._frames = 0;
      this._fpsTimer = 0;
      this._running = false;
      const unlock = () => Audio.unlock();
      addEventListener('mousedown', unlock);
      addEventListener('keydown', unlock);
    }
    setScene(scene) {
      this.scene = scene;
      return scene;
    }
    start() {
      if (this._running) return;
      this._running = true;
      this._last = performance.now();
      const frame = (now) => {
        if (!this._running) return;
        const elapsed = Math.min((now - this._last) / 1000, 0.25);
        this._last = now;
        this._frames++;
        this._fpsTimer += elapsed;
        if (this._fpsTimer >= 0.5) {
          this.fps = Math.round(this._frames / this._fpsTimer);
          this._frames = 0;
          this._fpsTimer = 0;
        }
        this.input.pollGamepad(elapsed);
        this.input.updateTouch();
        if (!this.paused) {
          this._acc += elapsed * this.timeScale;
          let steps = 0;
          while (this._acc >= this.step && steps < 5) {
            this.scene.update(this.step);
            if (this.onUpdate) this.onUpdate(this.step);
            this.input.endFrame();
            this._acc -= this.step;
            steps++;
          }
          if (steps === 5) this._acc = 0;
        } else {
          this.input.endFrame();
        }
        this.scene._flush(); // newly spawned entities are visible even while paused
        this.renderer.render(this.scene);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    stop() {
      this._running = false;
    }
  }

  // ===================================================================
  // Ready-made components — drop these on entities to save time
  // ===================================================================

  // Spins an entity and bobs it up and down. Great for pickups.
  class Spinner extends Component {
    constructor(speed = 1.5, bob = 0.25) {
      super();
      this.speed = speed;
      this.bob = bob;
      this.phase = Math.random() * Math.PI * 2;
    }
    start() { this.baseY = this.entity.position[1]; }
    update(dt) {
      const e = this.entity;
      e.rotation[1] += this.speed * dt;
      e.rotation[0] += this.speed * 0.6 * dt;
      e.position[1] = this.baseY + Math.sin(e.scene.time * 2 + this.phase) * this.bob;
    }
  }

  // Slides an entity back and forth between two points. Players standing on it ride along.
  class Mover extends Component {
    constructor(from, to, period = 4) {
      super();
      this.from = from;
      this.to = to;
      this.period = period;
      this.delta = [0, 0, 0];
    }
    update() {
      const e = this.entity;
      const t = 0.5 - 0.5 * Math.cos((e.scene.time / this.period) * Math.PI * 2);
      const next = Vec3.lerp(this.from, this.to, t);
      this.delta = Vec3.sub(next, e.position);
      e.position = next;
    }
  }

  // A complete first-person player: mouse/arrow look, WASD, sprint, jump with
  // coyote time, gravity, riding Movers, and respawning after a fall.
  //   player.add(new Forge.FirstPersonController(engine.input, { onLand: (ground) => {} }))
  class FirstPersonController extends Component {
    constructor(input, opts = {}) {
      super();
      this.input = input;
      this.speed = opts.speed ?? 6.5;
      this.sprintSpeed = opts.sprintSpeed ?? 10;
      this.jumpSpeed = opts.jumpSpeed ?? 9;
      this.gravity = opts.gravity ?? 25;
      this.eyeHeight = opts.eyeHeight ?? 0.65;
      this.sensitivity = opts.sensitivity ?? 0.0025;
      this.fallLimit = opts.fallLimit ?? -25;
      this.onLand = opts.onLand || null;   // (groundEntity) => {}
      this.onJump = opts.onJump || null;   // () => {}
      this.onFall = opts.onFall || null;   // () => {}  called just before respawning
      this.velocity = [0, 0, 0];
      this.grounded = false;
      this.ground = null;
      this.coyote = 0;
      this.jumpBuffer = 0;
    }
    start() {
      const e = this.entity;
      if (!e.collider) e.collider = { half: [0.35, 0.9, 0.35] };
      this.respawnPoint = this.respawnPoint || [...e.position];
    }
    respawn() {
      this.entity.position = [...this.respawnPoint];
      this.velocity = [0, 0, 0];
    }
    update(dt) {
      const e = this.entity, input = this.input, cam = e.scene.camera;

      const [mx, my] = input.consumeMouse();
      cam.yaw += mx * this.sensitivity + input.axis(['ArrowLeft'], ['ArrowRight']) * 2.4 * dt;
      cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch - my * this.sensitivity));

      const fwd = [Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)];
      const right = [Math.cos(cam.yaw), 0, Math.sin(cam.yaw)];
      let wish = Vec3.add(
        Vec3.scale(fwd, input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp'])),
        Vec3.scale(right, input.axis(['KeyA'], ['KeyD']))
      );
      const len = Vec3.length(wish);
      if (len > 0) wish = Vec3.scale(wish, 1 / len);
      const speed = input.isDown('ShiftLeft') || input.isDown('ShiftRight') ? this.sprintSpeed : this.speed;
      const k = Math.min(1, (this.grounded ? 14 : 5) * dt);
      this.velocity[0] += (wish[0] * speed - this.velocity[0]) * k;
      this.velocity[2] += (wish[2] * speed - this.velocity[2]) * k;

      this.coyote = this.grounded ? 0.1 : this.coyote - dt;
      this.jumpBuffer = input.wasPressed('Space') ? 0.12 : this.jumpBuffer - dt;
      if (this.jumpBuffer > 0 && this.coyote > 0) {
        this.velocity[1] = this.jumpSpeed;
        this.jumpBuffer = this.coyote = 0;
        if (this.onJump) this.onJump();
      }
      this.velocity[1] = Math.max(this.velocity[1] - this.gravity * dt, -40);

      const mover = this.grounded && this.ground && this.ground.get(Mover);
      if (mover) Physics.moveAndSlide(e, mover.delta, e.scene);

      const wasGrounded = this.grounded;
      const hit = Physics.moveAndSlide(e, Vec3.scale(this.velocity, dt), e.scene);
      this.grounded = !!hit.ground;
      this.ground = hit.ground;
      if (hit.hitY) this.velocity[1] = hit.ceiling ? Math.min(0, this.velocity[1]) : 0;
      if (this.grounded && !wasGrounded && this.onLand) this.onLand(this.ground);

      if (e.position[1] < this.fallLimit) {
        if (this.onFall) this.onFall();
        this.respawn();
      }
      cam.position = [e.position[0], e.position[1] + this.eyeHeight, e.position[2]];
    }
  }

  // ===================================================================
  // Forge Arcade connection: ForgeBucks and shop items
  // ===================================================================
  // Games on Forge Arcade run in a safe sandbox. These send messages to the arcade page around them.
  // Outside the arcade (e.g. testing on your own computer) they quietly do nothing.
  const Arcade = {
    items: {},        // things the player owns and has equipped in the ForgeBucks Shop, e.g. { 'pixel-highway-paint': 'gold' }
    _listeners: [],
    // Reward the player with ForgeBucks. Up to 50 per call; the arcade also limits how many one game can give per day.
    earn(amount, reason = '') {
      const n = Math.max(0, Math.min(50, Math.floor(amount) || 0));
      if (!n || !global.parent || global.parent === global) return;
      global.parent.postMessage({ type: 'forgebucks:earn', amount: n, reason: String(reason).slice(0, 40) }, '*');
    },
    // Run fn now and whenever the player's equipped shop items arrive or change.
    onItems(fn) {
      this._listeners.push(fn);
      fn(this.items);
    },
  };
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('message', (e) => {
      if (e.source !== global.parent || !e.data || e.data.type !== 'forgebucks:items') return;
      Arcade.items = Object.assign({}, e.data.items);
      Arcade._listeners.forEach((fn) => fn(Arcade.items));
    });
  }

  // ===================================================================
  // Multiplayer (on Forge Arcade): rooms, other players, shared random seed, results
  // ===================================================================
  // The arcade page runs the room (lobby, connection). The game gets messages through it, so games
  // never talk to the internet directly. Outside the arcade, Multiplayer.active stays false.
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const Multiplayer = {
    active: false,      // true when this game was started from a multiplayer room
    seed: 0,            // same number for everyone in the room: use random() to build identical levels
    mode: null,         // difficulty the host picked, e.g. 'hard'
    startAt: 0,         // when everyone starts (milliseconds, Date.now() clock)
    me: null,           // { id, name, color }
    players: new Map(), // id -> { id, name, color, state, results }
    random: Math.random,
    _handlers: {},
    _lastSend: 0,
    on(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); },
    _emit(type, ...args) { (this._handlers[type] || []).forEach((fn) => fn(...args)); },
    _post(msg) { if (global.parent && global.parent !== global) global.parent.postMessage(msg, '*'); },
    // Share where you are and how you're doing (sent at most 10 times a second)
    send(state, force) {
      if (!this.active) return;
      const now = Date.now();
      if (!force && now - this._lastSend < 100) return;
      this._lastSend = now;
      this.me.state = state;
      this._post({ type: 'forgenet:state', state });
    },
    // Tell everyone you've finished. better: 'higher' or 'lower' (lower is better, e.g. a time)
    finish(score, label = '', better = 'higher') {
      if (!this.active) return;
      this.me.result = { score, label, better };
      this._post({ type: 'forgenet:finish', result: this.me.result });
      showResults();
    },
    backToLobby() { this._post({ type: 'forgenet:lobby' }); },
    // Shows a big 3, 2, 1, GO! counting down to the shared start time, then runs onGo
    waitForStart(onGo) {
      const doc = global.document;
      const el = doc.createElement('div');
      el.id = 'forge-countdown';
      el.style.cssText = 'position:fixed;inset:0;z-index:40;display:grid;place-items:center;pointer-events:none;font:900 120px system-ui,sans-serif;color:#fff;text-shadow:0 6px 0 #000,0 0 30px #000';
      doc.body.appendChild(el);
      const tick = () => {
        const left = Math.ceil(this.secondsToStart());
        el.textContent = left > 0 ? String(left) : 'GO!';
        if (left > 0) { setTimeout(tick, 100); return; }
        onGo();
        setTimeout(() => el.remove(), 700);
      };
      tick();
    },
    secondsToStart() { return Math.max(0, (this.startAt - Date.now()) / 1000); },

    // Draw the other players in a 3D scene as coloured figures with name tags.
    // Call once after making the scene; positions come from each player's state.pos.
    ghosts(scene, opts = {}) {
      const height = opts.height || 1.8;
      const k = height / 1.8;   // everything below is for a 1.8-tall person
      const figures = new Map();
      const tags = global.document ? global.document.createElement('div') : null;
      if (tags) { tags.className = 'forge-tags'; global.document.body.appendChild(tags); }
      const mp = this;
      const HEX = /^#[0-9a-f]{6}$/i;
      const pick = (v, fallback) => hexToLinear(HEX.test(v) ? v : fallback);
      // Parts of a blocky person. Sizes are [width, height, depth]; positions are
      // [right, up, forward] from the feet. Arms and legs hang from a pivot and swing.
      function build(p) {
        const look = p.look || {};
        const c = {
          skin: pick(look.skin, '#f1c27d'), shirt: pick(look.shirt, HEX.test(p.color) ? p.color : '#0099db'),
          pants: pick(look.pants, '#3a5ea8'), hair: pick(look.hair, '#6b4226'), shoes: pick(look.shoes, '#262b44'), dark: hexToLinear('#1a1a24'),
        };
        const part = (size, color, at, limb) => ({ e: scene.spawn({ mesh: Mesh.shared.box, scale: size.map((v) => v * k), color }), at, limb });
        const parts = [
          part([0.62, 0.62, 0.34], c.shirt, [0, 1.03, 0]),                                   // body
          part([0.44, 0.44, 0.44], c.skin, [0, 1.56, 0]),                                    // head
          part([0.48, 0.12, 0.48], c.hair, [0, 1.8, 0]),                                     // hair on top
          part([0.48, 0.3, 0.1], c.hair, [0, 1.66, -0.2]),                                   // hair at the back
          part([0.08, 0.1, 0.03], c.dark, [-0.1, 1.6, 0.225]),                               // eyes
          part([0.08, 0.1, 0.03], c.dark, [0.1, 1.6, 0.225]),
          part([0.16, 0.04, 0.03], c.dark, [0, 1.47, 0.225]),                                // smile
          part([0.2, 0.44, 0.24], c.shirt, [-0.42, 1.32, 0], { side: -1, arm: true, from: 0, to: 0.44 }),   // arms (sleeve + hand)
          part([0.18, 0.16, 0.2], c.skin, [-0.42, 1.32, 0], { side: -1, arm: true, from: 0.44, to: 0.6 }),
          part([0.2, 0.44, 0.24], c.shirt, [0.42, 1.32, 0], { side: 1, arm: true, from: 0, to: 0.44 }),
          part([0.18, 0.16, 0.2], c.skin, [0.42, 1.32, 0], { side: 1, arm: true, from: 0.44, to: 0.6 }),
          part([0.27, 0.62, 0.3], c.pants, [-0.16, 0.72, 0], { side: -1, from: 0, to: 0.62 }),         // legs (leg + shoe)
          part([0.29, 0.1, 0.38], c.shoes, [-0.16, 0.72, 0], { side: -1, from: 0.62, to: 0.72, toe: 0.04 }),
          part([0.27, 0.62, 0.3], c.pants, [0.16, 0.72, 0], { side: 1, from: 0, to: 0.62 }),
          part([0.29, 0.1, 0.38], c.shoes, [0.16, 0.72, 0], { side: 1, from: 0.62, to: 0.72, toe: 0.04 }),
        ];
        // Things bought in the ForgeBucks shop: hair style, hat, face item, back item and a floating buddy
        const col = (v, fb) => pick(v, fb);
        const GOLD = hexToLinear('#ffd23a'), WHITE = hexToLinear('#f2f2f7'), GREY = hexToLinear('#8b9bb4'), BLACK = hexToLinear('#141418'), RED = hexToLinear('#e43b44');
        const add = (size, color, at, extra) => parts.push(part(size, color, at, extra));
        const style = look.hairStyle || 'short';
        if (style === 'bald') { parts[2].e.destroy(); parts[3].e.destroy(); parts.splice(2, 2); }
        else if (style === 'mohawk') { parts[2].e.scale = [0.14 * k, 0.22 * k, 0.5 * k]; parts[2].at = [0, 1.88, 0]; }
        else if (style === 'long') { parts[3].e.scale = [0.48 * k, 0.6 * k, 0.1 * k]; parts[3].at = [0, 1.52, -0.2]; }
        else if (style === 'spiky') for (const x of [-0.14, 0, 0.14]) add([0.1, 0.16, 0.1], c.hair, [x, 1.92, 0]);
        else if (style === 'bun') add([0.2, 0.2, 0.2], c.hair, [0, 1.92, -0.14]);
        const hat = look.hat;
        if (hat === 'cap') { add([0.5, 0.14, 0.5], col(look.hatColor, '#e43b44'), [0, 1.85, 0]); add([0.44, 0.04, 0.24], col(look.hatColor, '#e43b44'), [0, 1.79, 0.32]); }
        else if (hat === 'beanie') { add([0.5, 0.22, 0.5], col(look.hatColor, '#3e8948'), [0, 1.86, 0]); add([0.12, 0.12, 0.12], WHITE, [0, 2.02, 0]); }
        else if (hat === 'headphones') { add([0.52, 0.06, 0.1], BLACK, [0, 1.85, 0]); for (const x of [-0.25, 0.25]) add([0.08, 0.18, 0.18], RED, [x, 1.6, 0]); }
        else if (hat === 'halo') { add([0.42, 0.04, 0.06], GOLD, [0, 2.06, 0.18]); add([0.42, 0.04, 0.06], GOLD, [0, 2.06, -0.18]); add([0.06, 0.04, 0.42], GOLD, [0.18, 2.06, 0]); add([0.06, 0.04, 0.42], GOLD, [-0.18, 2.06, 0]); }
        else if (hat === 'tophat') { add([0.62, 0.04, 0.62], BLACK, [0, 1.84, 0]); add([0.38, 0.42, 0.38], BLACK, [0, 2.06, 0]); add([0.39, 0.06, 0.39], RED, [0, 1.9, 0]); }
        else if (hat === 'wizard') { const pur = hexToLinear('#6a3fb5'); add([0.54, 0.08, 0.54], pur, [0, 1.84, 0]); add([0.38, 0.2, 0.38], pur, [0, 1.98, 0]); add([0.24, 0.2, 0.24], pur, [0, 2.16, 0]); add([0.12, 0.18, 0.12], pur, [0, 2.32, 0]); add([0.08, 0.08, 0.03], GOLD, [0, 2.0, 0.2]); }
        else if (hat === 'crown') { add([0.5, 0.12, 0.5], GOLD, [0, 1.86, 0]); for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0, 0.2]]) add([0.08, 0.12, 0.08], GOLD, [x, 1.98, z]); add([0.08, 0.08, 0.03], RED, [0, 1.86, 0.255]); }
        const face = look.face;
        if (face === 'glasses') { for (const x of [-0.1, 0.1]) add([0.14, 0.14, 0.02], GREY, [x, 1.6, 0.235]); for (const x of [-0.1, 0.1]) add([0.09, 0.09, 0.03], hexToLinear('#cfe8ff'), [x, 1.6, 0.24]); }
        else if (face === 'sunglasses') add([0.38, 0.1, 0.03], BLACK, [0, 1.61, 0.24]);
        else if (face === 'mask') add([0.4, 0.17, 0.03], WHITE, [0, 1.47, 0.24]);
        else if (face === 'eyepatch') { add([0.13, 0.13, 0.03], BLACK, [-0.1, 1.6, 0.24]); add([0.46, 0.03, 0.03], BLACK, [0, 1.68, 0.235]); }
        else if (face === 'blush') for (const x of [-0.16, 0.16]) add([0.08, 0.05, 0.02], hexToLinear('#ff8fa8'), [x, 1.52, 0.23]);
        const back = look.back;
        if (back === 'backpack') { add([0.44, 0.5, 0.18], col(look.backColor, '#c8452c'), [0, 1.04, -0.26]); add([0.3, 0.16, 0.06], BLACK, [0, 0.92, -0.37]); }
        else if (back === 'cape') add([0.6, 0.95, 0.04], col(look.backColor, '#c8452c'), [0, 0.9, -0.2]);
        else if (back === 'jetpack') { for (const x of [-0.13, 0.13]) { add([0.16, 0.44, 0.16], GREY, [x, 1.08, -0.28]); add([0.1, 0.12, 0.1], hexToLinear('#ff8a2a'), [x, 0.8, -0.28]); } }
        else if (back === 'wings') for (const x of [-0.38, 0.38]) add([0.5, 0.62, 0.04], WHITE, [x, 1.28, -0.22]);
        const BUDDY = { flame: '#ff7a2f', rocket: '#e43b44', cat: '#f0a040', robot: '#8b9bb4', ghost: '#f2f2f7', crown: '#ffd23a' };
        if (BUDDY[look.buddy]) {
          add([0.26, 0.26, 0.26], hexToLinear(BUDDY[look.buddy]), [0.62, 1.95, 0], { bob: true });
          for (const x of [0.56, 0.68]) add([0.05, 0.06, 0.02], BLACK, [x, 1.98, 0.135], { bob: true });
        }
        return { parts, pos: [...p.state.pos], last: [...p.state.pos], speed: 0, phase: 0, tag: null };
      }
      class Ghosts extends Component {
        update(dt) {
          for (const [id, p] of mp.players) {
            if (id === mp.me.id || !p.state || !p.state.pos) continue;
            let f = figures.get(id);
            if (!f) {
              f = build(p);
              if (tags) { f.tag = global.document.createElement('span'); f.tag.textContent = p.name; tags.appendChild(f.tag); }
              figures.set(id, f);
            }
            // glide towards the latest position, and work out how fast they're walking
            f.pos = Vec3.lerp(f.pos, p.state.pos, Math.min(1, dt * 12));
            const moved = Math.hypot(f.pos[0] - f.last[0], f.pos[2] - f.last[2]) / Math.max(dt, 1e-3);
            f.last = [...f.pos];
            f.speed += (moved - f.speed) * Math.min(1, dt * 8);
            f.phase += dt * (2 + f.speed * 1.6);
            const swing = Math.sin(f.phase) * Math.min(1, f.speed / 5) * 0.75;
            const feet = f.pos[1] - (opts.eyeAbove || 0.9);
            const yaw = p.state.yaw || 0;
            const fw = [Math.sin(yaw), 0, -Math.cos(yaw)], rt = [Math.cos(yaw), 0, Math.sin(yaw)];
            const place = (r, u, fwd) => [f.pos[0] + (rt[0] * r + fw[0] * fwd) * k, feet + u * k, f.pos[2] + (rt[2] * r + fw[2] * fwd) * k];
            for (const { e, at, limb } of f.parts) {
              if (!limb || limb.bob) { e.position = place(at[0], at[1] + (limb ? Math.sin(f.phase * 0.5 + 1) * 0.08 : 0), at[2]); e.rotation = [0, -yaw, 0]; continue; }
              // arms swing the opposite way to the leg on the same side
              const a = (limb.arm ? -swing : swing) * limb.side;
              const mid = (limb.from + limb.to) / 2;
              e.position = place(at[0], at[1] - Math.cos(a) * mid, at[2] + Math.sin(a) * mid + (limb.toe || 0));
              e.rotation = [a, -yaw, 0];
            }
            if (f.tag) {
              const sp = project(scene, [f.pos[0], feet + (1.85 * k) + 0.35, f.pos[2]]);
              f.tag.style.display = sp ? '' : 'none';
              if (sp) f.tag.style.transform = `translate(${sp[0]}px, ${sp[1]}px) translate(-50%, -100%)`;
            }
          }
          for (const [id, f] of figures) {
            if (mp.players.has(id)) continue;
            f.parts.forEach(({ e }) => e.destroy());
            if (f.tag) f.tag.remove();
            figures.delete(id);
          }
        }
      }
      return scene.spawn({ name: 'ghosts' }).add(new Ghosts());
    },
    // A live list of players and their scores, top right. format(state) turns a player's state into text.
    scoreboard(title, format) {
      if (!global.document) return;
      const box = global.document.createElement('div');
      box.className = 'forge-board';
      global.document.body.appendChild(box);
      const draw = () => {
        const rows = [...this.players.values()].map((p) => ({ p, text: p.result ? '✓ ' + (p.result.label || p.result.score) : (p.state ? format(p.state) : '…') }));
        box.innerHTML = `<b></b>` + rows.map(() => '<div><i></i><span></span><em></em></div>').join('');
        box.firstChild.textContent = title;
        [...box.querySelectorAll('div')].forEach((row, i) => {
          row.querySelector('i').style.background = rows[i].p.color;
          row.querySelector('span').textContent = rows[i].p.name + (rows[i].p.id === this.me.id ? ' (you)' : '');
          row.querySelector('em').textContent = rows[i].text;
          row.classList.toggle('me', rows[i].p.id === this.me.id);
        });
      };
      setInterval(draw, 250);
      draw();
    },
  };
  function hexToLinear(h) { return [1, 3, 5].map((i) => Math.pow(parseInt(String(h).slice(i, i + 2), 16) / 255, 2.2)); }
  // Where a point in the world appears on screen (CSS pixels), or null if it's behind the camera
  function project(scene, p) {
    const cv = global.document && global.document.querySelector('canvas');
    if (!cv) return null;
    const cam = scene.camera, aspect = cv.clientWidth / Math.max(1, cv.clientHeight);
    const proj = cam.ortho ? Mat4.orthographic(-cam.ortho * aspect, cam.ortho * aspect, -cam.ortho, cam.ortho, cam.near, cam.far) : Mat4.perspective(cam.fov, aspect, cam.near, cam.far);
    const m = Mat4.multiply(proj, cam.viewMatrix());
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (w <= 0.05) return null;
    return [(x / w * 0.5 + 0.5) * cv.clientWidth, (1 - (y / w * 0.5 + 0.5)) * cv.clientHeight];
  }
  // Results panel: everyone's finishing scores, best first
  function showResults() {
    if (!global.document) return;
    let box = global.document.getElementById('forge-results');
    if (!box) {
      box = global.document.createElement('div');
      box.id = 'forge-results';
      global.document.body.appendChild(box);
    }
    const list = [...Multiplayer.players.values()];
    const better = (Multiplayer.me.result && Multiplayer.me.result.better) || 'higher';
    list.sort((a, b) => {
      if (!a.result !== !b.result) return a.result ? -1 : 1;
      if (!a.result) return 0;
      return better === 'lower' ? a.result.score - b.result.score : b.result.score - a.result.score;
    });
    const medals = ['🥇', '🥈', '🥉'];
    box.innerHTML = '<h2>Results</h2><ol></ol><button type="button">Back to lobby</button>';
    box.querySelector('ol').innerHTML = list.map(() => '<li><span></span><b></b></li>').join('');
    [...box.querySelectorAll('li')].forEach((li, i) => {
      const p = list[i];
      li.querySelector('span').textContent = (p.result ? (medals[i] || `${i + 1}.`) : '⏳') + ' ' + p.name + (p.id === Multiplayer.me.id ? ' (you)' : '');
      li.querySelector('b').textContent = p.result ? (p.result.label || p.result.score) : 'still playing…';
      li.classList.toggle('me', p.id === Multiplayer.me.id);
    });
    box.querySelector('button').onclick = () => Multiplayer.backToLobby();
  }
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('message', (e) => {
      const d = e.data;
      if (e.source !== global.parent || !d || typeof d.type !== 'string' || !d.type.startsWith('forgenet:')) return;
      const mp = Multiplayer;
      if (d.type === 'forgenet:start') {
        global.__forgeChat = true;   // multiplayer: "/" opens the chat
        mp.active = true; mp.seed = d.seed >>> 0; mp.mode = d.mode || null; mp.startAt = d.startAt;
        mp.random = mulberry32(mp.seed);
        mp.players = new Map(d.players.map((p) => [p.id, { ...p }]));
        if (!mp.players.has(d.me.id)) mp.players.set(d.me.id, { ...d.me });
        mp.me = mp.players.get(d.me.id);   // the same object, so the scoreboard and results see my score too
        if (global.document && !global.document.getElementById('forge-mp-style')) {
          const css = global.document.createElement('style');
          css.id = 'forge-mp-style';
          css.textContent = `
            .forge-tags { position: fixed; inset: 0; pointer-events: none; z-index: 4; overflow: hidden; }
            .forge-tags span { position: absolute; left: 0; top: 0; background: #000a; color: #fff; font: 700 13px system-ui, sans-serif; padding: 2px 8px; border-radius: 6px; white-space: nowrap; }
            .forge-board { position: fixed; right: 12px; top: 60px; z-index: 6; background: #000a; color: #fff; font: 600 14px system-ui, sans-serif; padding: 8px 10px; border-radius: 10px; min-width: 180px; pointer-events: none; }
            .forge-board b { display: block; font-size: 12px; opacity: .8; margin-bottom: 4px; text-transform: uppercase; letter-spacing: .05em; }
            .forge-board div { display: flex; align-items: center; gap: 8px; padding: 2px 0; } .forge-board div.me span { color: #ffd23a; }
            .forge-board i { width: 10px; height: 10px; border-radius: 50%; flex: none; } .forge-board span { flex: 1; } .forge-board em { font-style: normal; opacity: .9; }
            #forge-results { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 30; background: #15122bee; color: #fff; border: 2px solid #ffd23a; border-radius: 16px; padding: 20px 24px; min-width: 300px; font: 16px system-ui, sans-serif; box-shadow: 0 20px 60px #000a; }
            #forge-results h2 { margin: 0 0 10px; font-size: 26px; text-align: center; } #forge-results ol { list-style: none; padding: 0; margin: 0 0 16px; }
            #forge-results li { display: flex; justify-content: space-between; gap: 18px; padding: 6px 0; border-bottom: 1px solid #ffffff22; } #forge-results li.me { color: #ffd23a; }
            #forge-results button { width: 100%; min-height: 44px; font: 700 16px system-ui, sans-serif; border: 0; border-radius: 10px; background: #ff7a2f; color: #1a0d05; cursor: pointer; }`;
          global.document.head.appendChild(css);
        }
        mp._emit('start', mp);
      } else if (!mp.active) {
        return;
      } else if (d.type === 'forgenet:join') {
        mp.players.set(d.player.id, { ...d.player }); mp._emit('join', d.player);
      } else if (d.type === 'forgenet:leave') {
        mp.players.delete(d.id); mp._emit('leave', d.id);
        if (global.document && global.document.getElementById('forge-results')) showResults();
      } else if (d.type === 'forgenet:state') {
        const p = mp.players.get(d.id); if (p) p.state = d.state; mp._emit('state', d.id, d.state);
      } else if (d.type === 'forgenet:finish') {
        const p = mp.players.get(d.id); if (p) p.result = d.result; mp._emit('finish', d.id, d.result);
        if (global.document && global.document.getElementById('forge-results')) showResults();
      }
    });
  }

  // Forge Model objects store local positions, triangle indices and transform keys.
  Mesh.cylinder = function(segments=32) {
    const v=[],f=[];
    if(!Number.isInteger(segments)||segments<3||segments>1024)throw Error('Invalid cylinder segments');
    for(let i=0;i<=segments;i++){
      const a=i*2*Math.PI/segments,x=Math.cos(a),z=Math.sin(a),n=i*4;
      v.push(x/2,-.5,z/2,x,0,z,x/2,.5,z/2,x,0,z,x/2,-.5,z/2,0,-1,0,x/2,.5,z/2,0,1,0);
      if(i)f.push(n-4,n-3,n+1,n-4,n+1,n);
      if(i>1&&i<segments)f.push(2,n-2,n+2,3,n+3,n-1);
    }
    return new Mesh(v,f);
  };
  Mesh.torus = function(radius=.38,tube=.12) {
    const v=[],f=[];
    for(let i=0;i<48;i++)for(let j=0;j<16;j++){
      const a=i*Math.PI/24,b=j*Math.PI/8,x=Math.cos(a),y=Math.sin(a),c=Math.cos(b),z=Math.sin(b),r=radius+tube*c;
      v.push(x*r,y*r,tube*z,x*c,y*c,z);
      const p=i*16+j,q=(i+1)%48*16+j,t=(j+1)%16-j;
      f.push(p,q,q+t,p,q+t,p+t);
    }
    return new Mesh(v,f);
  };
  const Model={
    geometry(mesh){
      const points=[];
      for(let i=0;i<mesh.vertices.length;i+=6)points.push(Array.from(mesh.vertices.slice(i,i+3)));
      return {points,faces:Array.from(mesh.indices)};
    },
    validate(g){
      if(!g||!Array.isArray(g.points)||!g.points.length||g.points.length>65535||
        !g.points.every(p=>Array.isArray(p)&&p.length===3&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<=100000))||
        !Array.isArray(g.faces)||!g.faces.length||g.faces.length%3||g.faces.length>600000||
        !g.faces.every(i=>Number.isInteger(i)&&i>=0&&i<g.points.length))throw Error('Invalid geometry or mesh exceeds 65,535 vertices.');
      return g;
    },
    normal(g,i){
      const [a,b,c]=g.faces.slice(i,i+3).map(k=>g.points[k]);
      return Vec3.cross(Vec3.sub(b,a),Vec3.sub(c,a));
    },
    mesh(g){
      this.validate(g);
      const mesh=new Mesh(6*g.points.length,g.faces);
      this.fillVertices(mesh.vertices,g);if(g.uv44?.length===g.points.length)mesh.manualUV=new Float32Array(g.uv44.flat());
      return mesh;
    },
    fillVertices(v,{points,faces}){
      v.fill(0);
      for(let i=0;i<faces.length;i+=3){
        const a=points[faces[i]],b=points[faces[i+1]],c=points[faces[i+2]];
        const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],w=c[1]-a[1],t=c[2]-a[2];
        for(let j=i;j<i+3;j++){
          const k=faces[j]*6;v[k+3]+=y*t-z*w;v[k+4]+=z*u-x*t;v[k+5]+=x*w-y*u;
        }
      }
      for(let i=0;i<points.length;i++){
        const k=6*i,n=Math.hypot(v[k+3],v[k+4],v[k+5])||1;
        for(let j=0;j<3;j++){v[k+j]=points[i][j];v[k+3+j]/=n}
      }
    },
    ease(key,t){
      if(!key.curve)return t;
      const [x,y,u,v]=key.curve;
      const bez=(a,b,s)=>3*s*(1-s)*((1-s)*a+s*b)+s*s*s;
      if(t<=0||t>=1)return t;
      let lo=0,hi=1;
      for(let i=0;i<18;i++){const m=(lo+hi)/2;if(bez(x,u,m)<t)lo=m;else hi=m}
      return bez(y,v,(lo+hi)/2);
    },
    // Offset each face toward the solid, then bridge adjacent faces with arcs.
    bevel(g,radius=.06,steps=4){
      this.validate(g);
      if(!(Number.isFinite(radius)&&radius>0&&Number.isInteger(steps)&&steps>=1&&steps<=8))throw Error('Use a positive radius and 1–8 segments.');
      const V=Vec3,vertices=[],weld=new Map(),edges=new Map(),triangles=[];
      const ids=g.points.map(p=>{
        const key=p.map(x=>Math.round(x*1e6)).join();
        if(!weld.has(key))weld.set(key,vertices.push({p,normals:new Map(),ring:new Map()})-1);
        return weld.get(key);
      });
      const keyOf=n=>n.map(x=>Math.round(x*1e5)).join();
      for(let i=0;i<g.faces.length;i+=3){
        const t=g.faces.slice(i,i+3).map(k=>ids[k]);
        if(new Set(t).size<3)continue;
        const n=V.normalize(this.normal(g,i));
        if(!V.length(n))continue;
        triangles.push({t,n});
        for(let j=0;j<3;j++){
          const a=t[j],b=t[(j+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);
          vertices[a].normals.set(keyOf(n),n);
          const other=edges.get(key);
          if(!other)edges.set(key,{a,b,n});
          else if(other.m||other.b!==a)throw Error('Bevel needs a closed mesh with consistent face directions.');
          else other.m=n;
        }
      }
      const points=[],faces=[];
      for(const v of vertices){
        // Solve the offset plane constraints at each original corner.
        let shift=[0,0,0];
        for(let pass=0;pass<16;pass++)for(const n of v.normals.values()){
          shift=V.add(shift,V.scale(n,radius-V.dot(shift,n)));
        }
        v.center=V.sub(v.p,shift);v.path=new Map();
      }
      function corner(i,n){
        const v=vertices[i],key=keyOf(n);
        if(!v.ring.has(key)){
          if(points.length>=65535)throw Error('Too many vertices. Use fewer segments.');
          v.ring.set(key,points.push(V.add(v.center,V.scale(n,radius)))-1);
        }
        return v.ring.get(key);
      }
      for(const {t,n} of triangles){
        const [a,b,c]=t.map(i=>corner(i,n));
        if(V.dot(n,V.cross(V.sub(points[b],points[a]),V.sub(points[c],points[a])))<=0)throw Error('Radius too large for a face. Try a smaller bevel.');
        faces.push(a,b,c);
      }
      for(const {a,b,n,m} of edges.values()){
        if(!m)throw Error('Bevel needs a closed solid. Give your outline depth first.');
        if(keyOf(n)===keyOf(m))continue;
        if(V.dot(n,m)<-.99999)throw Error('Overlapping faces cannot be beveled.');
        if(V.dot(V.sub(vertices[b].center,vertices[a].center),V.sub(vertices[b].p,vertices[a].p))<=0)
          throw Error('Bevel would collapse an edge. Reduce the radius.');
        let left=corner(a,n),right=corner(b,n);
        for(let j=1;j<=steps;j++){
          const d=V.normalize(V.lerp(n,m,j/steps)),l=corner(a,d),r=corner(b,d);
          faces.push(right,left,l,right,l,r);
          vertices[a].path.set(l,left);vertices[b].path.set(right,r);
          left=l;right=r;
        }
      }
      for(const v of vertices){
        if(v.normals.size<3)continue;
        const axis=V.normalize([...v.normals.values()].reduce((s,n)=>V.add(s,n),[0,0,0]));
        const c=points.push(V.add(v.center,V.scale(axis,radius)))-1;
        for(const [a,b] of v.path)faces.push(a,b,c);
      }
      return this.validate({points,faces});
    },
    // Tessellate and physically displace a copy of the visible texture. Weld
    // coincident positions during displacement to keep hard-edge seams closed.
    bakeRelief(o){
      if(!o.texture||!o.relief)throw Error('Choose a texture and raise Relief first.');
      let g=this.validate(o.geometry);
      while(g.faces.length<=48000&&g.points.length+g.faces.length<65000)g=this.subdivide(g);
      const mesh=this.mesh(g),n=512,map=texturePixels(o.texture,n,true);
      const {abs,cos,sin,PI,floor}=Math,angle=(o.textureAngle||0)*PI/180;
      const scale=o.scale,legacy=o.textureFit==='Stretch',axes=legacy?[1,1,1]:scale.slice();
      if((o.textureFit||'Tile')==='Tile'){
        const middle=scale.slice().sort((a,b)=>a-b)[1];
        for(let k=0;k<3;k++)axes[k]/=middle;
      }
      if(!legacy&&(o.texture===24||o.texture===25)){
        const width=axes[abs(sin(angle))>.5?2:0];
        for(let k=0;k<3;k++)axes[k]/=width;
      }
      const sample=(x,y)=>{
        const u=floor(n*(cos(angle)*x-sin(angle)*y+(legacy?0:.5)))&(n-1);
        const v=floor(n*(sin(angle)*x+cos(angle)*y+(legacy?0:.5)))&(n-1);
        return map[(v*n+u)*4+3]/255;
      };
      const groups=new Map(),repeat=o.textureScale||1;
      const corners=g.points.map((p,i)=>{
        const key=p.map(x=>Math.round(x*1e6)).join();
        if(!groups.has(key))groups.set(key,{p,normal:[0,0,0]});
        const c=groups.get(key);
        for(let k=0;k<3;k++)c.normal[k]+=mesh.vertices[i*6+3+k];
        return c;
      });
      const depth=.036*o.relief*Math.min(...scale)/Math.max(1,repeat);
      for(const c of groups.values()){
        const normal=Vec3.normalize(c.normal),w=normal.map(x=>x**6);
        const [x,y,z]=c.p.map((p,k)=>p*axes[k]*repeat);
        const h=(sample(z,y)*w[0]+sample(x,z)*w[1]+sample(x,y)*w[2])/(w[0]+w[1]+w[2]||1);
        c.result=c.p.map((v,k)=>v+depth*(h-.5)*normal[k]/scale[k]);
      }
      return this.validate({points:corners.map(c=>c.result.slice()),faces:g.faces.slice()});
    },
    subdivide(g){
      this.validate(g);
      if(g.faces.length>150000)throw Error('Too many triangles to subdivide.');
      const points=g.points.slice(),faces=[],edges=new Map();
      const mid=(a,b)=>{
        const k=a<b?a+':'+b:b+':'+a;
        if(!edges.has(k))edges.set(k,points.push(Vec3.lerp(points[a],points[b],.5))-1);
        return edges.get(k);
      };
      for(let i=0;i<g.faces.length;i+=3){
        const [a,b,c]=g.faces.slice(i,i+3),d=mid(a,b),e=mid(b,c),f=mid(c,a);
        faces.push(a,d,f,d,b,e,f,e,c,d,e,f);
      }
      return this.validate({points,faces});
    },
    extrude(g,i,height){
      this.validate(g);
      if(!Number.isInteger(i)||i<0||i%3||i+2>=g.faces.length||!Number.isFinite(height)||!height)throw Error('Select a triangle and a nonzero depth.');
      const step=Vec3.scale(Vec3.normalize(this.normal(g,i)),height);
      if(!Vec3.length(step))throw Error('Degenerate triangle.');
      const points=g.points.slice(),faces=g.faces.slice(),old=faces.slice(i,i+3);
      const cap=old.map(j=>points.push(Vec3.add(points[j],step))-1);
      faces.splice(i,3,...cap);
      for(let a=0;a<3;a++){
        const b=(a+1)%3;
        faces.push(old[a],old[b],cap[b],old[a],cap[b],cap[a]);
      }
      return this.validate({points,faces});
    },
    parseOBJ(text){
      const points=[],faces=[];
      for(const line of text.split(/\r?\n/)){
        const [type,...args]=line.split('#')[0].trim().split(/\s+/);
        if(type==='v')points.push(args.slice(0,3).map(Number));
        if(type==='f'){
          const ids=args.map(s=>{const k=Number(s.split('/')[0]);return k<0?points.length+k:k-1});
          for(let i=1;i+1<ids.length;i++)faces.push(ids[0],ids[i],ids[i+1]);
        }
      }
      return this.validate({points,faces});
    },
    sample(o,frame){
      const keys=o.keys||[];
      if(!keys.length)return o;
      const b=keys.findIndex(k=>k.frame>=frame);
      if(b<0)return keys[keys.length-1];
      if(!b)return keys[0];
      const from=keys[b-1],to=keys[b],t=Model.ease(from,(frame-from.frame)/(to.frame-from.frame));
      const result={};
      for(const prop of ['position','rotation','scale'])result[prop]=Vec3.lerp(from[prop],to[prop],t);
      return result;
    },
    spawn(scene,o){
      return scene.spawn({name:o.name,mesh:this.mesh(o.geometry),position:o.position,rotation:o.rotation,scale:o.scale,
        color:o.color,matter:o.matter,finish:o.finish,opacity:o.opacity,reflections:o.reflections,relief:o.relief,layer:o.layer,extraLayers:o.extraLayers,texture:o.texture,textureScale:o.textureScale,textureAngle:o.textureAngle,textureFit:o.textureFit,roughness:o.roughness,metalness:o.metalness,clearcoat:o.clearcoat,emissive:o.emissive,visible:o.visible});
    }
  };

  // Rig coordinates and bind points are local to the owning mesh.
  const Character=(()=>{
    const {add,sub,scale,dot,cross,normalize,distance,lerp}=Vec3;
    const zero=()=>[0,0,0],unit=i=>[0,1,2].map(j=>+(i===j)),rad=Math.PI/180;
    const apply=(m,v)=>add(scale(m[0],v[0]),add(scale(m[1],v[1]),scale(m[2],v[2])));
    const turn=(v,n,a)=>add(add(scale(v,Math.cos(a)),scale(cross(n,v),Math.sin(a))),scale(n,dot(n,v)*(1-Math.cos(a))));
    function solve(r,pose,last=r.bones.length-1){
      const out=[];
      for(let i=0;i<=last;i++){
        const b=r.bones[i];
        const parent=out[b.parent],origin=parent?parent.move(b.a):b.a;
        let basis=parent?parent.basis:[unit(0),unit(1),unit(2)];
        const axes=[];
        for(let k=0;k<3;k++){
          axes.push(basis[k]);
          const angle=(pose[i*3+k]||0)*rad;
          if(angle)basis=basis.map(v=>turn(v,axes[k],angle));
        }
        const move=p=>add(origin,apply(basis,sub(p,b.a)));
        out.push({origin,basis,axes,move,end:move(b.b)});
      }
      return out;
    }
    function reach(r,p,i,target,count=2){
      const chain=[];
      for(let j=i;j>=0&&chain.length<count;j=r.bones[j].parent)chain.push(j);
      // Seed a straight chain so it can fold toward its root.
      if(chain.length>1&&!p[i*3])p[i*3]=5;
      for(let pass=0;pass<14;pass++){
        for(const j of chain)for(let k=2;k>=0;k--){
          const s=solve(r,p,i),{origin,axes}=s[j],axis=axes[k];
          const a=sub(s[i].end,origin),b=sub(target,origin);
          const x=dot(a,b)-dot(a,axis)*dot(b,axis),y=dot(axis,cross(a,b));
          if(Math.abs(y)+Math.abs(x)>1e-10){
            const n=3*j+k;
            p[n]=((p[n]+Math.atan2(y,x)/rad+540)%360)-180;
          }
        }
        if(distance(solve(r,p,i)[i].end,target)<.0005)break;
      }
    }
    function bind(points,bones){
      return points.map(p=>{
        // Only the two nearest segments contribute to a vertex.
        let i=0,j=0,x=Infinity,y=Infinity;
        for(let n=0;n<bones.length;n++){
          const {a,b}=bones[n],v=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),v)/(dot(v,v)||1)));
          const d=distance(p,lerp(a,b,t))+.00001;
          if(d<x){j=i;y=x;i=n;x=d}
          else if(d<y){j=n;y=d}
        }
        if(bones.length===1)y=x;
        return [i,j,+(1/(1+(x/y)**4)).toFixed(4)];
      });
    }
    function skin(points,weights,s){
      return points.map((p,k)=>{
        const [i,j,w]=weights[k];
        return w===1?s[i].move(p):lerp(s[j].move(p),s[i].move(p),w);
      });
    }
    function sample(o,f){
      const keys=o.keys||[],i=keys.findIndex(k=>k.frame>=f);
      if(!keys.length)return o.rig.pose.slice();
      const a=keys[i<0?keys.length-1:Math.max(0,i-1)],b=keys[i]||a;
      const t=Model.ease(a,(f-a.frame)/(b.frame-a.frame||1));
      return a.pose.map((v,j)=>v+(b.pose[j]-v)*t);
    }
    function validate(o){
      const r=o.rig,valid=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<10000);
      const ok=(v,n)=>Number.isInteger(v)&&v>=0&&v<n;
      if(!r||!Array.isArray(r.bones)||!r.bones.length||r.bones.length>80||
        r.bones.some((b,i)=>!valid(b.a)||!valid(b.b)||typeof b.name!=='string'||(i===0?b.parent!==-1:!ok(b.parent,i)))||
        !Array.isArray(r.weights)||r.weights.length!==o.geometry.points.length||
        r.weights.some(w=>!valid(w)||!ok(w[0],r.bones.length)||!ok(w[1],r.bones.length)||w[2]<0||w[2]>1)||
        [r,...o.keys].some(t=>!Array.isArray(t.pose)||t.pose.length!==3*r.bones.length+3||t.pose.some(x=>!Number.isFinite(x)||Math.abs(x)>360)))
        throw Error('Invalid rig or changed vertex count. Remove the rig before changing topology.');
    }
    // Pinned cloth with Verlet integration and structural, shear and bending constraints.
    function cloth(rest,faces,pins,stiffness=1){
      const links=[],seen=new Set();
      for(let i=0;i<faces.length;i+=3)for(let k=0;k<3;k++){
        const a=faces[i+k],b=faces[i+(k+1)%3],id=Math.min(a,b)*65536+Math.max(a,b);
        if(!seen.has(id)){links.push([a,b,distance(rest[a],rest[b])]);seen.add(id)}
      }
      let x=rest.map(p=>p.slice()),prev=x;
      return (anchors,wind,time,collide)=>{
        const last=x;
        x=x.map((p,i)=>pins[i]?anchors[i]:add(add(p,scale(sub(p,prev[i]),.965)),
          [.001*wind*Math.sin(time*.17+p[1]*4),-.004,.002*wind*(1+.65*Math.sin(p[0]*9+time*.23))]));
        prev=last;
        for(let pass=0;pass<Math.round(2+3*stiffness);pass++){for(const [a,b,len] of links){
          const d=distance(x[a],x[b])||1;
          const delta=scale(sub(x[b],x[a]),(d-len)/d*(.25+.75*stiffness)*(pins[a]||pins[b]?1:.5));
          if(!pins[a])x[a]=add(x[a],delta);
          if(!pins[b])x[b]=sub(x[b],delta);
        }
        if(collide&&(arguments.length>3||pass===4))x.forEach((p,i)=>{if(!pins[i])collide(p,i,prev[i])});}
        return x;
      };
    }
    // Place the mesh's bounds center in the posed palm, even for off-center OBJ pivots.
    function grasp(actor,hold,frame){
      const rig=actor.rig,pose=sample(actor,frame),tr=Model.sample(actor,frame);
      const index=rig.bones.findIndex(b=>b.name===hold.side+' palm');
      const palm=solve(rig,pose)[index],joint=rig.bones[index];
      const offset=add(joint.b,rig.detailed?[(hold.side==='Right'?-1:1)*(.037+hold.depth),-.013,-.012]:[0,.007,-.053-hold.depth]);
      const local=palm.move(offset);
      const root=Mat4.fromTRS(tr.position,tr.rotation,[1,1,1]);
      const axes=[0,4,8].map(i=>Array.from(root.slice(i,i+3)));
      const center=add(tr.position,apply(axes,local.map((x,i)=>x*tr.scale[i])));
      const rot=Mat4.fromTRS(zero(),hold.rotation,[1,1,1]);
      const basis=[0,4,8].map(i=>apply(axes,apply(palm.basis,rot.slice(i,i+3))));
      const [x,y,z]=basis;
      // Inverse of Forge's Y-X-Z rotation order.
      const pitch=Math.asin(Math.min(1,Math.max(-1,-z[1])));
      const rotation=Math.abs(z[1])<.9999999?
        [pitch,Math.atan2(z[0],z[2]),Math.atan2(x[1],y[1])]:
        [pitch,Math.atan2(-x[2],x[0]),0];
      const position=sub(center,apply(basis,hold.center.map((n,i)=>n*hold.scale[i])));
      return {position,rotation,scale:hold.scale.slice()};
    }
    function curl(rig,pose,hold,frame){
      const amount=Math.min(1,(frame-hold.start+1)/4,((hold.end??125)-frame)/4);
      if(amount<=0)return;
      const bend=Math.max(25,Math.min(74,79-hold.depth*330));
      rig.bones.forEach(({name},i)=>{
        if(name.startsWith(hold.side+' ')&&/ [123]$/.test(name)){
          const thumb=name.includes('thumb');
          const delta=bend*(thumb?.45:name.endsWith('3')?.82:1);
          if(rig.detailed){
            const sign=hold.side==='Right'?1:-1;
            pose[3*i+1]+=amount*delta*sign*(thumb?-1:.72);
            pose[3*i+2]-=amount*delta*sign*(thumb?-.5:.65);
          }else pose[3*i]=Math.min(100,pose[3*i]+amount*delta);
          if(thumb&&name.endsWith('1'))pose[3*i+2]+=(hold.side==='Right'?1:-1)*amount*27;
        }
      });
    }
    return {grasp,curl,solve,reach,bind,skin,sample,validate,cloth};
  })();
  const VERSION = '2.3.0 Eclipse';

  global.Forge = {
    VERSION, Character, Vec3, Mat4, Mesh, Model, Textures, Renderer, Component, Entity, Camera, Scene, Physics, Input, Audio, Engine,
    Spinner, Mover, FirstPersonController, Arcade, Multiplayer,
  };
})(typeof window !== 'undefined' ? window : globalThis);

// Evaluate from bind positions so that changing a parameter is reversible.
class NovaStack {
 constructor(points){
  this.points=points;let lo=Infinity,hi=-Infinity;
  for(const q of points){lo=Math.min(lo,q[1]);hi=Math.max(hi,q[1])}
  this.height=Math.max(.001,hi-lo);
  this.profile=Float64Array.from(points,q=>(q[1]-lo)/this.height-.5);
  this.buffer=points.map(()=>[0,0,0])
 }
 evaluate([tw,ta,be,wa]){
  const H=this.height;
  for(let i=0;i<this.points.length;i++){
   const [x,y,z]=this.points[i],t=this.profile[i],a=t*tw*Math.PI/180,r=1+t*ta,c=Math.cos(a)*r,s=Math.sin(a)*r,p=this.buffer[i];
   p[0]=x*c-z*s+be*H*t*t;p[1]=y;p[2]=x*s+z*c+wa*H*Math.sin(2*Math.PI*t)
  }
  return this.buffer
 }
}
