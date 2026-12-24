// Forge Arcade avatars: a pixel-art character built from layers (skin, hair, clothes,
// accessories), plus the catalogue of avatar items and boosts sold for ForgeBucks.
(() => {
  'use strict';
  const W = 20, H = 28;

  // ---------------------------------------------------------------
  // Drawing helpers on a 20 × 28 pixel grid
  // ---------------------------------------------------------------
  const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');
  function grid() { return Array.from({ length: H }, () => Array(W).fill(null)); }
  const px = (g, x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H && c) g[y][x] = c; };
  const rect = (g, x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(g, x + i, y + j, c); };
  // Draw a little picture from rows of letters, with a colour for each letter
  const art = (g, x, y, rows, pal) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (pal[ch]) px(g, x + i, y + j, pal[ch]); }));

  // ---------------------------------------------------------------
  // Item drawings. Each draws onto the grid. The body is: head x6-13 y5-12,
  // shirt x6-13 y13-19, arms x4-5 & x14-15, legs y20-24, shoes y25-26.
  // ---------------------------------------------------------------
  const SKIN = { 'skin-1': '#ffdbac', 'skin-2': '#f1c27d', 'skin-3': '#e0ac69', 'skin-4': '#c68642', 'skin-5': '#8d5524', 'skin-6': '#5c3a21', 'skin-alien': '#8fdb6a', 'skin-robot': '#b8c4d6' };
  const hairDraw = {
    short: (g, c) => { rect(g, 6, 4, 8, 2, c); px(g, 6, 6, c); px(g, 13, 6, c); px(g, 6, 7, c); px(g, 13, 7, c); rect(g, 7, 6, 6, 1, shade(c, 0.85)); },
    spiky: (g, c) => { rect(g, 6, 4, 8, 2, c); art(g, 6, 1, ['.x..x..x', 'xx.xx.xx', 'xxxxxxxx'], { x: c }); px(g, 6, 6, c); px(g, 13, 6, c); },
    long: (g, c) => { rect(g, 6, 4, 8, 2, c); rect(g, 5, 5, 1, 10, c); rect(g, 14, 5, 1, 10, c); px(g, 6, 6, c); px(g, 13, 6, c); rect(g, 6, 6, 1, 7, c); rect(g, 13, 6, 1, 7, c); },
    bun: (g, c) => { rect(g, 6, 4, 8, 2, c); rect(g, 8, 1, 4, 3, c); px(g, 6, 6, c); px(g, 13, 6, c); px(g, 9, 2, shade(c, 1.2)); },
    curly: (g, c) => { art(g, 5, 2, ['.x.xx.x.x.', 'xxxxxxxxxx', 'xxxxxxxxxx', 'x.x....x.x', 'x........x', 'x........x'], { x: c }); },
    mohawk: (g, c) => { rect(g, 9, 0, 2, 6, c); px(g, 9, 0, shade(c, 1.25)); },
    buzz: (g, c) => { rect(g, 6, 5, 8, 1, c); },
    bald: () => {},
  };
  const HAIR_COLORS = { black: '#2b2b35', brown: '#6b4226', blonde: '#e8c36a', red: '#c8452c', blue: '#3a7bd5', pink: '#ff7ac0', white: '#e9e9f2' };

  // Shirts: base colour + an optional detail
  const shirtDraw = (base, detail) => (g) => {
    rect(g, 6, 13, 8, 7, base);
    rect(g, 4, 13, 2, 3, base); rect(g, 14, 13, 2, 3, base);   // sleeves
    if (detail) detail(g, base);
  };
  const details = {
    plain: null,
    stripes: (g, b) => { for (let y = 14; y < 20; y += 2) rect(g, 6, y, 8, 1, shade(b, 0.7)); },
    hoodie: (g, b) => { rect(g, 4, 13, 2, 5, b); rect(g, 14, 13, 2, 5, b); rect(g, 8, 17, 4, 2, shade(b, 0.8)); px(g, 8, 13, '#f4f4f4'); px(g, 11, 13, '#f4f4f4'); px(g, 8, 14, '#f4f4f4'); px(g, 11, 14, '#f4f4f4'); },
    jacket: (g, b) => { rect(g, 4, 13, 2, 5, b); rect(g, 14, 13, 2, 5, b); rect(g, 9, 13, 2, 7, '#f4f4f4'); px(g, 8, 15, shade(b, 0.7)); px(g, 11, 15, shade(b, 0.7)); },
    star: (g) => { art(g, 8, 14, ['.yy.', 'yyyy', '.yy.', 'y..y'], { y: '#ffd23a' }); },
    flame: (g) => { art(g, 7, 15, ['..o...', '.oo.o.', 'oyyoo.', 'oyyyoo'], { o: '#ff7a2f', y: '#ffd23a' }); },
    heart: (g) => { art(g, 8, 14, ['r..r', 'rrrr', '.rr.'], { r: '#ff4f6d' }); },
    forge: (g) => { art(g, 8, 14, ['.o..', '.oo.', 'oyyo', 'oyyo', '.oo.'], { o: '#ff7a2f', y: '#ffd23a' }); },
  };
  const pantsDraw = (base, kind) => (g, skin) => {
    if (kind === 'shorts') { rect(g, 6, 20, 8, 2, base); rect(g, 6, 22, 3, 3, skin); rect(g, 11, 22, 3, 3, skin); }
    else { rect(g, 6, 20, 8, 1, base); rect(g, 6, 21, 3, 4, base); rect(g, 11, 21, 3, 4, base); }
    if (kind === 'stripe') { rect(g, 6, 21, 1, 4, '#f4f4f4'); rect(g, 13, 21, 1, 4, '#f4f4f4'); }
    if (kind === 'jeans') { px(g, 7, 22, shade(base, 1.25)); px(g, 12, 22, shade(base, 1.25)); }
  };
  const shoesDraw = (c, kind) => (g) => {
    rect(g, 5, 25, 4, 2, c); rect(g, 11, 25, 4, 2, c);
    if (kind === 'sneaker') { rect(g, 5, 26, 4, 1, '#f4f4f4'); rect(g, 11, 26, 4, 1, '#f4f4f4'); }
    if (kind === 'fire') { px(g, 5, 24, '#ffd23a'); px(g, 14, 24, '#ffd23a'); px(g, 6, 24, '#ff7a2f'); px(g, 13, 24, '#ff7a2f'); }
  };
  const hatDraw = {
    cap: (c) => (g) => { rect(g, 6, 3, 8, 3, c); rect(g, 6, 6, 10, 1, shade(c, 0.75)); px(g, 9, 3, '#f4f4f4'); px(g, 10, 3, '#f4f4f4'); },
    beanie: (c) => (g) => { rect(g, 6, 3, 8, 3, c); rect(g, 6, 6, 8, 1, shade(c, 0.75)); rect(g, 9, 2, 2, 1, '#f4f4f4'); },
    crown: () => (g) => { art(g, 6, 1, ['y..y..y.'.slice(0, 8), 'yy.yy.yy', 'yyyyyyyy', 'yryybyry'], { y: '#ffd23a', r: '#e43b44', b: '#2ce8f5' }); },
    tophat: () => (g) => { rect(g, 7, 0, 6, 5, '#262b44'); rect(g, 7, 3, 6, 1, '#e43b44'); rect(g, 5, 5, 10, 1, '#262b44'); },
    wizard: () => (g) => { art(g, 5, 0, ['.....p....', '....ppp...', '...ppyp...', '...ppppp..', '..pppppp..', 'pppppppppp'], { p: '#6a3fb5', y: '#ffd23a' }); },
    headphones: () => (g) => { rect(g, 6, 3, 8, 1, '#262b44'); rect(g, 5, 4, 1, 1, '#262b44'); rect(g, 14, 4, 1, 1, '#262b44'); rect(g, 4, 7, 2, 3, '#e43b44'); rect(g, 14, 7, 2, 3, '#e43b44'); },
    halo: () => (g) => { rect(g, 7, 1, 6, 1, '#ffe98a'); px(g, 6, 2, '#ffe98a'); px(g, 13, 2, '#ffe98a'); },
  };
  const faceDraw = {
    sunglasses: (g) => { rect(g, 7, 8, 6, 2, '#121218'); px(g, 7, 8, '#3a3f5a'); px(g, 11, 8, '#3a3f5a'); },
    glasses: (g) => { art(g, 7, 7, ['bbb.bb', 'b.bb.b', 'bbb.bb'].map((r) => r.slice(0, 6)), { b: '#262b44' }); },
    mask: (g) => { rect(g, 7, 10, 6, 2, '#9ad1f5'); },
    blush: (g) => { px(g, 7, 10, '#ff9eb5'); px(g, 12, 10, '#ff9eb5'); },
    eyepatch: (g) => { rect(g, 7, 7, 3, 3, '#121218'); rect(g, 6, 7, 8, 1, '#121218'); },
  };
  const backDraw = {
    cape: (c) => (g) => { rect(g, 5, 13, 10, 12, c); rect(g, 5, 24, 10, 1, shade(c, 0.75)); },
    wings: () => (g) => { art(g, 0, 11, ['.wwww.', 'wwwwww', 'wwwww.', '.wwww.', '..ww..'], { w: '#f4f4f4' }); art(g, 14, 11, ['.wwww.', 'wwwwww', '.wwwww', '.wwww.', '..ww..'], { w: '#f4f4f4' }); },
    backpack: (c) => (g) => { rect(g, 5, 13, 1, 7, c); rect(g, 14, 13, 1, 7, c); },
    jetpack: () => (g) => { rect(g, 3, 13, 2, 7, '#8b9bb4'); rect(g, 15, 13, 2, 7, '#8b9bb4'); px(g, 3, 20, '#ff7a2f'); px(g, 4, 20, '#ffd23a'); px(g, 16, 20, '#ff7a2f'); px(g, 15, 20, '#ffd23a'); px(g, 3, 21, '#ffd23a'); px(g, 16, 21, '#ffd23a'); },
  };

  // ---------------------------------------------------------------
  // The catalogue: every avatar item and boost (prices in ForgeBucks)
  // ---------------------------------------------------------------
  const ITEMS = [];
  const add = (slot, id, name, price, extra = {}) => ITEMS.push({ slot, id, name, price, ...extra });
  Object.entries(SKIN).forEach(([id, c], i) => add('skin', id, id === 'skin-alien' ? 'Alien' : id === 'skin-robot' ? 'Robot' : 'Skin ' + (i + 1), id.endsWith('alien') ? 120 : id.endsWith('robot') ? 120 : 0, { color: c }));
  [['short', 'Short', 0], ['spiky', 'Spiky', 0], ['long', 'Long', 0], ['bun', 'Bun', 20], ['curly', 'Curly', 20], ['buzz', 'Buzz cut', 0], ['mohawk', 'Mohawk', 60], ['bald', 'Bald', 0]].forEach(([style, name, price]) => {
    Object.entries(HAIR_COLORS).forEach(([col, hex]) => {
      if (style === 'bald' && col !== 'black') return;
      const fancy = ['blue', 'pink', 'white'].includes(col);
      add('hair', `hair-${style}-${col}`, style === 'bald' ? 'Bald' : `${name} (${col})`, style === 'bald' ? 0 : price + (fancy ? 30 : 0), { style, color: hex, group: style });
    });
  });
  [['tee-blue', 'Blue tee', '#0099db', 'plain', 0], ['tee-red', 'Red tee', '#e43b44', 'plain', 0], ['tee-green', 'Green tee', '#3e8948', 'plain', 0], ['tee-white', 'White tee', '#e9e9f2', 'plain', 0],
   ['stripes', 'Striped shirt', '#262b44', 'stripes', 40], ['hoodie-grey', 'Grey hoodie', '#8b9bb4', 'hoodie', 60], ['hoodie-purple', 'Purple hoodie', '#6a3fb5', 'hoodie', 80],
   ['jacket', 'Racing jacket', '#e43b44', 'jacket', 120], ['star', 'Star shirt', '#262b44', 'star', 90], ['heart', 'Heart shirt', '#f4f4f4', 'heart', 70],
   ['flame', 'Flame shirt', '#2b2b35', 'flame', 150], ['forge', 'Forge Arcade shirt', '#3b2a7a', 'forge', 200]].forEach(([id, name, c, d, price]) => add('shirt', 'shirt-' + id, name, price, { color: c, detail: d }));
  [['jeans', 'Jeans', '#3a5ea8', 'jeans', 0], ['black', 'Black pants', '#2b2b35', 'plain', 0], ['shorts', 'Shorts', '#c68642', 'shorts', 0], ['track', 'Track pants', '#e43b44', 'stripe', 60], ['green', 'Cargo pants', '#5a6b3a', 'plain', 40], ['gold', 'Golden pants', '#ffd23a', 'plain', 250]]
    .forEach(([id, name, c, k, price]) => add('pants', 'pants-' + id, name, price, { color: c, kind: k }));
  [['white', 'White sneakers', '#e9e9f2', 'sneaker', 0], ['black', 'Black shoes', '#262b44', 'plain', 0], ['red', 'Red sneakers', '#e43b44', 'sneaker', 40], ['boots', 'Brown boots', '#743f39', 'plain', 50], ['fire', 'Fire shoes', '#2b2b35', 'fire', 180], ['gold', 'Gold shoes', '#ffd23a', 'plain', 220]]
    .forEach(([id, name, c, k, price]) => add('shoes', 'shoes-' + id, name, price, { color: c, kind: k }));
  add('hat', 'hat-none', 'No hat', 0);
  [['cap-red', 'Red cap', 'cap', '#e43b44', 40], ['cap-blue', 'Blue cap', 'cap', '#0099db', 40], ['beanie', 'Beanie', 'beanie', '#3e8948', 50], ['headphones', 'Headphones', 'headphones', null, 120],
   ['halo', 'Halo', 'halo', null, 300], ['tophat', 'Top hat', 'tophat', null, 200], ['wizard', 'Wizard hat', 'wizard', null, 260], ['crown', 'Crown', 'crown', null, 500]]
    .forEach(([id, name, k, c, price]) => add('hat', 'hat-' + id, name, price, { kind: k, color: c }));
  add('face', 'face-none', 'Nothing', 0);
  [['blush', 'Blush', 0], ['glasses', 'Glasses', 50], ['sunglasses', 'Sunglasses', 90], ['mask', 'Face mask', 30], ['eyepatch', 'Eye patch', 80]].forEach(([k, name, price]) => add('face', 'face-' + k, name, price, { kind: k }));
  add('back', 'back-none', 'Nothing', 0);
  [['backpack', 'Backpack', 'backpack', '#c8452c', 60], ['cape-red', 'Red cape', 'cape', '#c8452c', 150], ['cape-purple', 'Royal cape', 'cape', '#6a3fb5', 180], ['jetpack', 'Jetpack', 'jetpack', null, 350], ['wings', 'Angel wings', 'wings', null, 400]]
    .forEach(([id, name, k, c, price]) => add('back', 'back-' + id, name, price, { kind: k, color: c }));
  // Boosts: used up one at a time, Solo only
  const BOOSTS = [
    { id: 'boost-super-jump', name: 'Super Jump', price: 30, uses: 3, gameIds: ['coin-hop', 'sky-orbs', 'lava-rise'], games: 'Coin Hop, Sky Orbs, Lava Rise', desc: 'Jump 30% higher for one game.' },
    { id: 'boost-lava-slow', name: 'Lava Slowdown', price: 40, uses: 3, gameIds: ['lava-rise'], games: 'Lava Rise', desc: 'The lava rises 30% slower for one game.' },
    { id: 'boost-extra-time', name: 'Extra Time', price: 30, uses: 3, gameIds: ['balloon-pop'], games: 'Balloon Pop', desc: '15 extra seconds to pop balloons.' },
    { id: 'boost-nitro-start', name: 'Nitro Start', price: 30, uses: 3, gameIds: ['pixel-highway'], games: 'Pixel Highway', desc: 'Start the race with a full nitro boost.' },
    { id: 'boost-maze-map', name: 'Maze Map', price: 40, uses: 3, gameIds: ['maze-escape'], games: 'Maze Escape', desc: 'Get the compass and map, even on Hard.' },
  ];
  BOOSTS.forEach((b) => add('boost', b.id, b.name, b.price, b));

  const DEFAULT_LOOK = { skin: 'skin-2', hair: 'hair-short-brown', shirt: 'shirt-tee-blue', pants: 'pants-jeans', shoes: 'shoes-white', hat: 'hat-none', face: 'face-none', back: 'back-none' };
  const byId = (id) => ITEMS.find((i) => i.id === id);

  // ---------------------------------------------------------------
  // Build the character from the equipped items
  // ---------------------------------------------------------------
  function look(equipped) {
    const out = {};
    for (const slot of Object.keys(DEFAULT_LOOK)) {
      const it = byId((equipped || {})[slot]);
      out[slot] = it && it.slot === slot ? it : byId(DEFAULT_LOOK[slot]);
    }
    return out;
  }
  function paint(equipped) {
    const L = look(equipped);
    const g = grid();
    const skin = L.skin.color;
    // back items go behind the body
    if (L.back.kind && L.back.kind !== 'wings' && L.back.kind !== 'jetpack') backDraw[L.back.kind](L.back.color)(g);
    if (L.back.kind === 'wings' || L.back.kind === 'jetpack') backDraw[L.back.kind](L.back.color)(g);
    // body
    rect(g, 6, 5, 8, 8, skin);                     // head
    rect(g, 4, 16, 2, 3, skin); rect(g, 14, 16, 2, 3, skin);   // arms
    px(g, 4, 19, skin); px(g, 5, 19, skin); px(g, 14, 19, skin); px(g, 15, 19, skin);   // hands
    shirtDraw(L.shirt.color, details[L.shirt.detail])(g);
    pantsDraw(L.pants.color, L.pants.kind)(g, skin);
    shoesDraw(L.shoes.color, L.shoes.kind)(g);
    // face
    px(g, 8, 8, '#262b44'); px(g, 11, 8, '#262b44'); px(g, 8, 7, '#ffffff'); px(g, 11, 7, '#ffffff');
    px(g, 9, 10, shade(skin, 0.6)); px(g, 10, 10, shade(skin, 0.6));
    if (L.skin.id === 'skin-robot') { px(g, 8, 8, '#2ce8f5'); px(g, 11, 8, '#2ce8f5'); rect(g, 9, 2, 2, 3, '#8b9bb4'); px(g, 9, 1, '#e43b44'); }
    // hair, then face items, then hats
    if (L.hair.style) hairDraw[L.hair.style](g, L.hair.color);
    if (L.face.kind) faceDraw[L.face.kind](g);
    if (L.hat.kind) { if (L.hat.kind !== 'halo' && L.hat.kind !== 'headphones') rect(g, 6, 4, 8, 1, null); hatDraw[L.hat.kind](L.hat.color)(g); }
    const suit=equipped?.plusSuit;
    if(suit==='solar'||suit==='lunar'){
      const sun=suit==='solar',metal=sun?'#ffac32':'#a38aff',light=sun?'#fff18e':'#7affff',dark=sun?'#6e2631':'#302667';
      rect(g,5,4,10,8,metal);rect(g,4,6,12,5,dark);
      rect(g,6,7,8,3,'#171638');rect(g,7,8,2,1,light);rect(g,11,8,2,1,light);
      rect(g,8,11,4,2,dark);rect(g,6,13,8,7,dark);rect(g,7,13,6,2,metal);
      rect(g,9,14,2,4,light);rect(g,8,15,4,2,light);
      for(const x of [4,14]){
        rect(g,x,13,2,4,metal);rect(g,x,17,2,3,dark);rect(g,x,18,2,1,light);
        rect(g,x,2,2,5,metal);rect(g,x,1,2,2,light);
        if(!sun)rect(g,x===4?3:15,9,2,4,metal);
      }
      if(sun){rect(g,9,1,2,6,metal);rect(g,9,0,2,3,light)}
      else{rect(g,7,4,6,1,light);rect(g,9,3,2,2,light)}
    }
    if(/^\d{4}-\d{2}$/.test(equipped?.plusBag)){
      const n=Number(equipped.plusBag.replace('-','')),gem=['#ff8266','#90ffcb','#b999ff','#56dfff','#ff8fde','#98ec57'][n%6];
      for(let i=0;i<7;i++)px(g,6+i,13+i,'#ffd76a');
      rect(g,11,18,7,6,'#85402d');rect(g,11,18,7,3,'#ffc446');rect(g,12,21,5,2,gem);
      rect(g,14,20,1,2,'#fff6b4');px(g,12+n%5,19,gem);
    }
    const tint=key=>['#ffb464','#77ffe4','#fc7bd2','#9dc0ff','#bb97ff','#ebff79'][Number(key.slice(-2))%6];
    if(/^vip-wings-\d{4}-\d{2}$/.test(equipped?.wings)){
      for(let j=0;j<4;j++)for(const x of [j,19-j]){
        rect(g,x,9+2*j,1,7,tint(equipped.wings));px(g,x,9+2*j,'#fff5b6');px(g,x,15+2*j,'#c78642');
      }
    }
    if(/^vip-halo-\d{4}-\d{2}$/.test(equipped?.halo)){
      rect(g,5,0,10,1,'#fff4b0');rect(g,5,2,10,1,tint(equipped.halo));px(g,4,1,'#fff4b0');px(g,15,1,'#fff4b0');
    }
    if(/^\d{4}-\d{2}-\d{2}$/.test(equipped?.crest)){
      rect(g,7,15,4,3,'#ffe38c');rect(g,8,18,2,1,'#ffb446');rect(g,8,16,2,1,tint(equipped.crest));
    }
    // dark outline around the whole character
    const out = grid();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (g[y][x]) { out[y][x] = g[y][x]; continue; }
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => g[y + dy] && g[y + dy][x + dx])) out[y][x] = '#121218';
    }
    return out;
  }
  // SVG (rows of same-coloured pixels merged). crop: [top, bottom] rows to show
  function toSvg(g, crop) {
    const [top, bottom] = crop || [0, H];
    let rects = '';
    for (let y = top; y < bottom; y++) {
      let x = 0;
      while (x < W) {
        const c = g[y][x];
        if (!c) { x++; continue; }
        let w = 1;
        while (x + w < W && g[y][x + w] === c) w++;
        rects += `<rect x="${x}" y="${y - top}" width="${w}" height="1" fill="${c}"/>`;
        x += w;
      }
    }
    return `<svg viewBox="0 0 ${W} ${bottom - top}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
  }
  const svg = (equipped) => toSvg(paint(equipped));
  const headSvg = (equipped) => toSvg(paint(equipped), [0, 14]);
  // A picture of one item on its own (for the avatar shop)
  function itemSvg(item) {
    if (item.slot === 'boost') return null;
    const eq = { ...DEFAULT_LOOK, [item.slot]: item.id };
    if (item.slot === 'hat' || item.slot === 'face' || item.slot === 'hair') return toSvg(paint(eq), [0, 14]);
    if (item.slot === 'shoes') return toSvg(paint(eq), [19, 28]);
    if (item.slot === 'pants') return toSvg(paint(eq), [18, 28]);
    return svg(eq);
  }
  // Colours for 3D figures in multiplayer
  function colors(equipped) {
    const L = look(equipped);
    return { skin: L.skin.color, shirt: L.shirt.color, pants: L.pants.color, hair: L.hair.style === 'bald' ? L.skin.color : L.hair.color || L.skin.color };
  }

  window.ForgeAvatar = { ITEMS, BOOSTS, DEFAULT_LOOK, SLOTS: Object.keys(DEFAULT_LOOK), byId, svg, headSvg, itemSvg, colors };
})();
