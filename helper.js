// Forge Code Helper: a rule-based bug scanner and a Forge question helper.
// It never runs the code it scans: it only reads it as text.
(() => {
  'use strict';

  // ===================================================================
  // Knowledge about Forge Engine
  // ===================================================================
  const FORGE_MEMBERS = ['VERSION', 'Vec3', 'Mat4', 'Mesh', 'Renderer', 'Component', 'Entity', 'Camera', 'Scene', 'Physics', 'Input', 'Audio', 'Engine', 'Spinner', 'Mover', 'FirstPersonController', 'Arcade', 'Multiplayer'];
  const NEEDS_NEW = ['Engine', 'Scene', 'Entity', 'Camera', 'Spinner', 'Mover', 'FirstPersonController', 'Component', 'Renderer', 'Input', 'Mesh'];
  const MESH_SHARED = ['box', 'sphere', 'plane'];
  const PHYSICS = ['overlap', 'moveAndSlide', 'overlapping', 'raycast'];
  const AUDIO = ['tone', 'unlock', 'volume', 'ctx'];
  const VEC3 = ['add', 'sub', 'scale', 'dot', 'cross', 'length', 'normalize', 'distance', 'lerp'];
  const INPUT = ['isDown', 'wasPressed', 'wasClicked', 'axis', 'consumeMouse', 'lockPointer', 'endFrame', 'locked', 'down', 'pressed', 'mouseDX', 'mouseDY', 'mouseButtons', 'mousePressed', 'canvas', 'setTouchControls', 'touch', 'gamepad', 'pollGamepad', 'updateTouch', 'padKeys', 'touchKeys'];
  const SCENE = ['spawn', 'add', 'find', 'findByTag', 'update', 'entities', 'camera', 'light', 'ambient', 'fogColor', 'fogDensity', 'time', '_flush', '_pending'];
  const ENGINE = ['renderer', 'input', 'scene', 'setScene', 'start', 'stop', 'paused', 'timeScale', 'fps', 'onUpdate', 'step', 'canvas'];
  // (engine option for pixel art: new Forge.Engine(canvas, { pixelHeight: 200 }))
  const SPAWN_OPTIONS = ['name', 'tags', 'position', 'rotation', 'scale', 'mesh', 'color', 'emissive', 'checker', 'opacity', 'visible', 'solid', 'collider'];
  const CRASH_NAMES = ['top', 'window', 'document', 'location'];
  const RISKY_NAMES = ['name', 'status', 'length', 'parent', 'self', 'event', 'history', 'screen', 'origin', 'closed', 'frames', 'opener', 'scroll', 'close', 'open', 'stop', 'focus', 'blur', 'print', 'find', 'alert', 'confirm', 'prompt'];
  const KEY_FIXES = {
    space: 'Space', spacebar: 'Space', ' ': 'Space', enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape', shift: 'ShiftLeft', ctrl: 'ControlLeft', control: 'ControlLeft',
    alt: 'AltLeft', tab: 'Tab', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
    backspace: 'Backspace', capslock: 'CapsLock',
  };
  const VALID_KEY = /^(Key[A-Z]|Digit[0-9]|Numpad\w+|Arrow(Up|Down|Left|Right)|Space|Enter|Escape|Tab|Backspace|CapsLock|(Shift|Control|Alt|Meta)(Left|Right)|F\d{1,2}|Minus|Equal|Comma|Period|Slash|Backslash|Backquote|Semicolon|Quote|Bracket(Left|Right))$/;

  function distance(a, b) {
    a = a.toLowerCase(); b = b.toLowerCase();
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[a.length][b.length];
  }
  const ALIASES = { cube: 'box', ball: 'sphere', floor: 'plane', colour: 'color', pos: 'position', size: 'scale', rot: 'rotation', glow: 'emissive', alpha: 'opacity', transparency: 'opacity', tag: 'tags' };
  function closest(word, list) {
    if (ALIASES[word] && list.includes(ALIASES[word])) return ALIASES[word];
    let best = null, bestD = Infinity;
    for (const w of list) { const d = distance(word, w); if (d < bestD) { bestD = d; best = w; } }
    return bestD <= Math.max(2, Math.floor(word.length / 3)) ? best : null;
  }

  // ===================================================================
  // Reading the code: blank out comments (and optionally strings) but keep
  // every character's position, and check brackets and quotes as we go.
  // ===================================================================
  function analyse(src) {
    const pairs = { ')': '(', ']': '[', '}': '{' };
    const names = { '(': 'round bracket (', '[': 'square bracket [', '{': 'curly brace {', ')': ')', ']': ']', '}': '}' };
    const stack = [];
    const noComments = src.split('');
    const codeOnly = src.split('');
    const depthAtLine = [0];
    let line = 1, state = 'code', quote = '', problem = null, startLine = 0;
    const blank = (arr, i) => { if (arr[i] !== '\n') arr[i] = ' '; };
    for (let i = 0; i < src.length; i++) {
      const c = src[i], n = src[i + 1];
      if (c === '\n') { line++; depthAtLine[line - 1] = stack.filter((s) => s.ch === '{').length; }
      if (state === 'line') { if (c === '\n') state = 'code'; else { blank(noComments, i); blank(codeOnly, i); } continue; }
      if (state === 'block') {
        blank(noComments, i); blank(codeOnly, i);
        if (c === '*' && n === '/') { blank(noComments, i + 1); blank(codeOnly, i + 1); i++; state = 'code'; }
        continue;
      }
      if (state === 'string') {
        blank(codeOnly, i);
        if (c === '\\') { blank(codeOnly, i + 1); i++; continue; }
        if (c === quote) { state = 'code'; continue; }
        if (c === '\n' && quote !== '`') { problem = problem || { line: startLine, kind: 'quote', msg: `This text (string) starts with ${quote} but never ends. Add a closing ${quote} before the end of the line.` }; state = 'code'; }
        if (quote === '`' && c === '$' && n === '{') { stack.push({ ch: '${', line }); i++; state = 'code'; }
        continue;
      }
      // code
      if (c === '/' && n === '/') { state = 'line'; blank(noComments, i); blank(codeOnly, i); continue; }
      if (c === '/' && n === '*') { state = 'block'; blank(noComments, i); blank(codeOnly, i); continue; }
      if (c === "'" || c === '"' || c === '`') { state = 'string'; quote = c; startLine = line; continue; }
      if (c === '(' || c === '[' || c === '{') stack.push({ ch: c, line });
      else if (c === '}' && stack.length && stack[stack.length - 1].ch === '${') { stack.pop(); state = 'string'; quote = '`'; }
      else if (c === ')' || c === ']' || c === '}') {
        const top = stack.pop();
        if (!top) { problem = problem || { line, kind: 'bracket', msg: `There's an extra ${names[c]} here with nothing to close. Delete it, or check for a missing opening bracket before it.` }; continue; }
        if (top.ch !== pairs[c]) {
          problem = problem || { line, kind: 'bracket', msg: `This ${names[c]} doesn't match the ${names[top.ch]} opened on line ${top.line}. One of them is missing its partner.` };
        }
      }
    }
    if (state === 'string' && !problem) problem = { line: startLine, kind: 'quote', msg: `The text starting with ${quote} on this line is never closed.` };
    if (state === 'block' && !problem) problem = { line, kind: 'quote', msg: 'A /* comment */ is never closed with */.' };
    if (stack.length && !problem) {
      const open = stack[stack.length - 1];
      problem = { line: open.line, kind: 'bracket', msg: `This ${names[open.ch] || open.ch} is opened but never closed. Add the matching closing bracket.` };
    }
    return { problem, noComments: noComments.join(''), codeOnly: codeOnly.join(''), depthAtLine };
  }
  const lineOf = (text, index) => text.slice(0, index).split('\n').length;

  // ===================================================================
  // The scanner
  // ===================================================================
  function scan(src) {
    const issues = [];
    const add = (level, line, title, detail, fix) => issues.push({ level, line, title, detail, fix });
    if (!src.trim()) return [{ level: 'tip', line: 0, title: 'Paste your game.js code to scan it.', detail: 'Or click "Load an example with bugs" to see what the scanner finds.' }];

    const { problem, noComments: nc, codeOnly: co, depthAtLine } = analyse(src);
    const lines = nc.split('\n');

    // 1. Brackets, quotes and other syntax mistakes
    if (problem) add('error', problem.line, problem.kind === 'quote' ? 'Unclosed quote or comment' : 'Bracket problem', problem.msg);
    else {
      try { new Function(src); } catch (e) {
        add('error', e.line || 0, 'The code has a syntax error', `The browser says: "${e.message}". Look for a missing comma, a typo in a keyword, or a stray character${e.line ? '' : ' (the browser didn\'t say which line)'}.`);
      }
    }

    // 2. Names the browser reserves
    lines.forEach((text, i) => {
      if (depthAtLine[i] !== 0) return;
      const m = /^\s*(const|let|var|function|class)\s+(.+)/.exec(text);
      if (!m) return;
      let declared = [];
      if (m[1] === 'function' || m[1] === 'class') declared = [(/^([A-Za-z_$][\w$]*)/.exec(m[2]) || [])[1]];
      else {
        const body = m[2].replace(/\{[^}]*\}|\[[^\]]*\]|\([^)]*\)/g, '');
        declared = [...body.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*(?==|,|;|$)/g)].map((x) => x[1]);
        const destructured = /^\{([^}]*)\}/.exec(m[2]);
        if (destructured) declared.push(...destructured[1].split(',').map((s) => s.split(':').pop().trim()).filter(Boolean));
      }
      for (const name of declared.filter(Boolean)) {
        if (CRASH_NAMES.includes(name)) add('error', i + 1, `"${name}" is a name the browser reserves`, `Making your own variable called ${name} at the top level of your code stops the whole game from loading (the start screen will do nothing when clicked).`, `Rename it, e.g. "${name}Value" or "my${name[0].toUpperCase() + name.slice(1)}".`);
        else if (RISKY_NAMES.includes(name)) add('warning', i + 1, `"${name}" is also a browser name`, `The browser already has something called ${name}. It usually works, but can cause confusing bugs (for example, "var name" always turns into text).`, `Use a more specific name, like "player${name[0].toUpperCase() + name.slice(1)}".`);
      }
    });

    // 3. Forge commands that don't exist
    const checkMembers = (regex, list, what) => {
      for (const m of nc.matchAll(regex)) {
        const member = m[1];
        if (list.includes(member)) continue;
        const guess = closest(member, list);
        add('error', lineOf(nc, m.index), `${what}.${member} doesn't exist`, `Forge doesn't have ${what}.${member}.${guess ? '' : ' Check the docs for what is available.'}`, guess ? `Did you mean ${what}.${guess}?` : `Available: ${list.filter((x) => !x.startsWith('_')).join(', ')}`);
      }
    };
    checkMembers(/\bForge\.(\w+)/g, FORGE_MEMBERS, 'Forge');
    checkMembers(/\bMesh\.shared\.(\w+)/g, MESH_SHARED, 'Mesh.shared');
    checkMembers(/\bPhysics\.(\w+)/g, PHYSICS, 'Physics');
    checkMembers(/\bAudio\.(\w+)/g, AUDIO, 'Audio');
    checkMembers(/\bVec3\.(\w+)/g, VEC3, 'Vec3');
    checkMembers(/\binput\.(\w+)/g, INPUT, 'input');
    checkMembers(/\bengine\.(\w+)/g, ENGINE, 'engine');
    checkMembers(/\bscene\.(\w+)/g, SCENE, 'scene');

    // 4. Missing "new"
    for (const m of nc.matchAll(/(\bnew\s+)?\bForge\.(\w+)\s*\(/g)) {
      if (!m[1] && NEEDS_NEW.includes(m[2])) add('error', lineOf(nc, m.index), `Missing "new" before Forge.${m[2]}`, `Forge.${m[2]} is a blueprint, so you create one with the word new.`, `Write: new Forge.${m[2]}(...)`);
    }

    // 5. Key names
    for (const m of nc.matchAll(/\b(isDown|wasPressed|axis)\s*\(([^)]*)\)/g)) {
      for (const k of m[2].matchAll(/(['"`])([^'"`]*)\1/g)) {
        const key = k[2];
        if (VALID_KEY.test(key)) continue;
        const lower = key.toLowerCase();
        const fix = KEY_FIXES[lower] || (/^[a-z]$/i.test(key) ? 'Key' + key.toUpperCase() : /^[0-9]$/.test(key) ? 'Digit' + key : null);
        add('error', lineOf(nc, m.index), `"${key}" isn't a key name Forge understands`, 'Forge uses the browser\'s official key codes, which are case-sensitive. That key will never count as pressed.', fix ? `Use '${fix}' instead.` : 'Examples: \'KeyW\', \'Space\', \'ArrowUp\', \'ShiftLeft\', \'Digit1\'.');
      }
    }

    // 6. Spawn options: typos, arrays with the wrong number of values, colours above 1
    for (const m of nc.matchAll(/[{,]\s*([A-Za-z_$][\w$]*)\s*:/g)) {
      const opt = m[1];
      // Walk back to the "{" this option sits in, and check it belongs to spawn( { … } )
      let depth = 0, inSpawn = false;
      for (let i = m.index; i >= 0 && m.index - i < 3000; i--) {
        const ch = nc[i];
        if (ch === '}') depth++;
        else if (ch === '{') {
          if (depth === 0) { inSpawn = /spawn\s*\(\s*$/.test(nc.slice(Math.max(0, i - 40), i)); break; }
          depth--;
        }
      }
      if (inSpawn && !SPAWN_OPTIONS.includes(opt)) {
        const guess = closest(opt, SPAWN_OPTIONS);
        add('warning', lineOf(nc, m.index + m[0].indexOf(opt)), `"${opt}" isn't a spawn option`, `scene.spawn will ignore ${opt}.`, guess ? `Did you mean ${guess}?` : `Spawn options: ${SPAWN_OPTIONS.join(', ')}`);
      }
    }
    for (const m of nc.matchAll(/\b(position|rotation|scale|color)\s*:\s*\[([^\[\]]*)\]/g)) {
      const parts = [];
      let depth = 0, cur = '';
      for (const ch of m[2]) {
        if (ch === '(' || ch === '{') depth++;
        if (ch === ')' || ch === '}') depth--;
        if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
      }
      if (cur.trim()) parts.push(cur.trim());
      if (m[2].includes('...')) continue;
      const ln = lineOf(nc, m.index);
      if (parts.length !== 3) add('error', ln, `${m[1]} needs exactly 3 numbers`, `It has ${parts.length}. ${m[1] === 'color' ? 'Colours are [red, green, blue].' : 'Use [x, y, z].'}`, `Example: ${m[1]}: [${m[1] === 'color' ? '1, 0.5, 0.2' : '0, 1, 0'}]`);
      if (m[1] === 'color' && parts.some((p) => parseFloat(p) > 1)) add('warning', ln, 'Colour values are bigger than 1', 'Forge colours go from 0 to 1, not 0 to 255. Anything above 1 just shows as full brightness.', `Divide by 255, e.g. 128 → ${(128 / 255).toFixed(2)}.`);
    }

    // 7. Common logic mistakes
    lines.forEach((text, i) => {
      const ln = i + 1;
      if (/\bif\s*\((?:[^()=!<>]|\([^()]*\))*[^=!<>]=[^=>](?:[^()]|\([^()]*\))*\)/.test(text)) add('warning', ln, 'Using = inside an if', 'A single = changes the value instead of comparing it, so this if will almost always be true.', 'Use === to compare, e.g. if (coins === 5).');
      if (/\bwhile\s*\(\s*true\s*\)/.test(text)) add('warning', ln, 'while (true) can freeze the game', 'A loop that never ends stops the whole browser tab. Games repeat things using engine.onUpdate or a component\'s update(dt) instead.', 'Move this code into engine.onUpdate = (dt) => { ... }');
      if (/\bengine\.onUpdate\s*=\s*[A-Za-z_$][\w$]*\s*\(\s*\)\s*;?\s*$/.test(text)) add('error', ln, 'onUpdate is being given the result of a function', 'The () runs your function once, right now, instead of giving it to Forge to run every frame.', 'Remove the brackets: engine.onUpdate = myFunction;');
      if (/\blocalStorage\b/.test(text) && !/\btry\b/.test(text)) add('warning', ln, 'localStorage can be blocked', 'On Forge Arcade, games run in a safe box where saving can be blocked, which would crash your game.', 'Wrap it: try { localStorage.setItem(...) } catch (e) {}');
      if (/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b|window\.open|location\.href\s*=/.test(text)) add('warning', ln, 'Contacting other websites isn\'t allowed', 'The Forge Arcade rules don\'t allow games to load or send data to outside sites, and the arcade blocks it anyway.', 'Keep everything your game needs inside its own files.');
      if (/\bconsole\.log\b/.test(text)) add('tip', ln, 'Leftover console.log', 'Handy while testing. You can remove it before submitting.');
      if (/[^=!<>]==[^=]/.test(text.replace(/===|!==/g, ''))) add('tip', ln, 'Use === instead of ==', '=== is stricter and avoids surprising results, like 0 == "" being true.');
    });

    // 8. Components: super() and this.entity in constructors
    for (const m of nc.matchAll(/class\s+(\w+)\s+extends\s+[\w.]+\s*\{/g)) {
      let depth = 1, j = m.index + m[0].length;
      while (j < co.length && depth) { if (co[j] === '{') depth++; else if (co[j] === '}') depth--; j++; }
      const body = nc.slice(m.index, j);
      const ctor = /constructor\s*\([^)]*\)\s*\{/.exec(body);
      if (ctor) {
        let d = 1, k = ctor.index + ctor[0].length;
        while (k < body.length && d) { if (body[k] === '{') d++; else if (body[k] === '}') d--; k++; }
        const ctorBody = body.slice(ctor.index, k);
        const ln = lineOf(nc, m.index + ctor.index);
        if (!/\bsuper\s*\(/.test(ctorBody)) add('error', ln, `${m[1]}'s constructor must call super()`, 'A class that extends another must call super() first, or it crashes when created.', 'Add super(); as the first line inside constructor() { ... }');
        if (/this\.entity/.test(ctorBody)) add('error', ln, 'this.entity isn\'t ready in the constructor', 'A component only gets its entity when it is added. In the constructor, this.entity is still empty.', 'Move that code into start() { ... }, which runs once the component is attached.');
      }
    }

    // 9. FirstPersonController needs the input
    for (const m of nc.matchAll(/FirstPersonController\s*\(([^)]*)\)?/g)) {
      if (!/input/.test(m[1] || '')) add('error', lineOf(nc, m.index), 'FirstPersonController needs the input', 'Without engine.input the player can\'t move.', 'Write: new Forge.FirstPersonController(engine.input, { ... })');
    }

    // 10. The game never starts
    if (!/new\s+(Forge\.)?Engine\s*\(/.test(nc)) add('error', 0, 'No engine is created', 'Every Forge game needs an engine.', "Add: const engine = new Forge.Engine(document.getElementById('view'));");
    else if (!/\.start\s*\(\s*\)/.test(nc)) add('warning', 0, 'engine.start() is missing', 'Without it, nothing moves and nothing is drawn.', 'Add engine.start(); at the very end of your code.');

    const order = { error: 0, warning: 1, tip: 2 };
    issues.sort((a, b) => order[a.level] - order[b.level] || a.line - b.line);
    return issues;
  }

  // ===================================================================
  // The question helper
  // ===================================================================
  const REFUSAL = "Sorry, I'm here to help, but I'm not authorized to help with stuff not related to coding or Forge.";
  const DOCS = 'github.com/jacob-games-001/forge-arcade/blob/main/docs/API.md';
  // k: keywords (rarer words count more), p: phrases that are a strong match, a: answer, c: code to copy
  const KB = [
    // ---- Chat ----
    { k: 'hi hello hey sup yo greetings hiya howdy', a: "Hi! I'm the Forge helper. Ask me how to build things in your game (platforms, coins, enemies, levels, sounds…), how to submit it to Forge Arcade, or paste your code on the left to scan it for bugs." },
    { k: 'helper abilities features thanks thank', p: ['what can you do', 'what do you do', 'how do you work', 'are you ai', 'thank you'], a: "I answer questions about making games with Forge Engine, JavaScript coding, and submitting to Forge Arcade. The scanner on the left checks your game.js for bugs. I follow built-in rules (I'm not AI), so if I don't know something, try asking it a different way." },

    // ---- Forge Arcade: submitting and rules ----
    { k: 'submit submission submitting upload uploading publish publishing post posting send release share', p: ['submit my game', 'upload my game', 'post my game', 'send my game', 'put my game on', 'get my game on', 'publish my game'],
      a: "To submit your game:\n1. Zip your game folder (Mac: right-click it → Compress. Windows: right-click → Send to → Compressed (zipped) folder).\n2. On Forge Arcade, open the Make a game page and click Submit your game.\n3. Fill in your game's name, your creator name, a short description and the genre.\n4. Drag your .zip into the box, tick the three boxes, and click Submit.\nYou'll need a free GitHub account. Once your game is approved, it appears on Forge Arcade!" },
    { k: 'approve approved approval review reviewed reviewing long wait waiting status live accepted pending', p: ['how long', 'when will my game', 'is my game approved', 'did my game get'],
      a: "Every game is checked by hand before it goes live, so it can take a few days. You'll get a reply on your submission on GitHub, and once it's approved your game shows up on the Forge Arcade Games page." },
    { k: 'rejected reject rejection declined denied refused removed', p: ['why was my game', 'not accepted', 'turned down'],
      a: "Games are turned down when they break the Forge Arcade rules: not made with Forge Engine, copied games, characters, art or music, content that isn't friendly for all ages, code that contacts other websites, or a game that doesn't start. The reply on your submission says why. Fix it, scan your code here, and submit again!" },
    { k: 'update updating updated version fix fixed resubmit change changes', p: ['after submitting', 'after i submit', 'new version', 'update my game', 'fix my game after'],
      a: "To update a game that's already on Forge Arcade, zip the new version and submit it again with the same game name, and start the title with \"Update:\". Explain what changed in the description." },
    { k: 'multiple several another second more', p: ['more than one game', 'another game', 'two games', 'many games', 'second game'],
      a: "Yes! You can submit as many games as you like. Submit each one separately, each in its own zip." },
    { k: 'github account signup sign age 13 parent', p: ['github account', 'need an account', 'sign up', 'old enough'],
      a: "Submissions go through GitHub, which is free. GitHub's rules say you must be 13 or older to have an account. If you're younger, ask a parent or guardian to submit your game for you." },
    { k: 'zip zipped compress compressed unzip', p: ['zip my game', 'zip file', 'make a zip'],
      a: "Zip the whole game folder (the one containing index.html, game.js and forge.js).\nMac: right-click the folder → Compress.\nWindows: right-click the folder → Send to → Compressed (zipped) folder.\nTo unzip the starter kit, just double-click the .zip." },
    { k: 'cover thumbnail picture image screenshot poster icon', p: ['cover picture', 'cover image', 'game picture', 'take a screenshot'],
      a: "Your cover is the picture shown on Forge Arcade. Add a 16:9 image (about 1280×720) called cover.png to your game folder. A screenshot of your game works great: on Mac press ⌘ Shift 4 and drag over the game; on Windows use the Snipping Tool. If you don't add one, the starter kit's cover.svg is used." },
    { k: 'name title rename called', p: ["game's name", 'game name', 'name my game', 'change the name', 'change the title'],
      a: "To name your game, open index.html in a text editor and change the text in <title> and <h1>. Use the same name when you submit it.", c: "<title>My Awesome Game</title>\n...\n<h1>My Awesome Game</h1>" },
    { k: 'sell selling money paid price itch steam website websites license licence elsewhere', p: ['sell my game', 'other websites', 'my own website', 'make money'],
      a: "Under the Forge Engine License, games made with Forge Engine can be published only on Forge Arcade. You can't sell them or post them on other websites without written permission. You still own your game (your code, levels, art and sounds)." },
    { k: 'free cost costs price pay', p: ['is forge free', 'does it cost'], a: "Yes, Forge Engine and Forge Arcade are free. Download the starter kit, make games, and play them for free." },
    { k: 'forge arcade engine who made creator about', p: ['who made forge', 'what is forge', 'what is forge arcade', 'who made this'],
      a: "Forge Engine is a 3D game engine for web browsers, made by forge.engine. Forge Arcade is the website where Forge games are published and played. You make your game with the starter kit, then submit it to the arcade." },
    { k: 'download starter kit get engine', p: ['starter kit', 'download forge', 'get forge', 'where do i download'],
      a: "On Forge Arcade, open the Make a game page and click Download starter kit. It has Forge Engine and a small working game called Coin Hop that you can turn into your own." },
    { k: 'rules allowed allow rule', p: ['what are the rules', 'am i allowed', 'is it allowed'],
      a: "Forge Arcade rules: made with Forge Engine; only your own work (no copied games, characters, art or music); friendly for all ages; no code that tracks players or contacts other websites. You keep ownership of your game." },

    { k: 'forgebucks forgebuck bucks currency money reward rewards robux earn earning', p: ['forge bucks', 'give forgebucks', 'earn forgebucks', 'get forgebucks', 'reward the player'],
      a: "ForgeBucks are Forge Arcade's free play currency. Players earn them in games and spend them in the ForgeBucks Shop on avatars, themes and car paint. In your game, reward players with Forge.Arcade.earn. Players can earn up to 10 ForgeBucks a day in total. Buying them with real money (coming soon) needs someone 18+ or a parent or guardian.",
      c: "// when the player grabs a coin:\nForge.Arcade.earn(2, 'coin');\n\n// when they win:\nForge.Arcade.earn(20, 'win');" },
    { k: 'age kid kids child children minor minors permission guardian parent', p: ['buy forgebucks', 'buying forgebucks', 'how old to buy', 'can kids buy', 'under 18', 'real money'],
      a: "Buying ForgeBucks with real money needs someone 18 or older. If you're under 18, a parent or guardian has to do it with you: they confirm their own age and give permission. Real-money purchases are coming soon. Until then, you can earn up to 10 ForgeBucks a day for free by playing." },
    { k: 'shop spend spending buy buying avatar avatars theme themes paint', p: ['forgebucks shop', 'spend my forgebucks', 'what can i buy'],
      a: "Open the Shop at the top of any Forge Arcade page. You can buy pixel avatars, arcade colour themes and car paint for Pixel Highway. Things you buy are equipped straight away, and you can switch between things you own any time. You can earn up to 10 ForgeBucks a day by playing games." },

    // ---- Editing code ----
    { k: 'edit editing editor textedit vscode notepad safari opens open app', p: ["can't edit", 'cant edit', 'cannot edit', 'opens in safari', 'open game.js', 'what app', 'which app', 'edit my code', 'edit the code'],
      a: "Double-clicking game.js can open it in Safari, which only shows code and can't edit it. Instead:\nMac: right-click game.js → Open With → TextEdit. In TextEdit, go to Edit → Substitutions and turn off Smart Quotes (curly quotes break code).\nWindows: right-click → Open with → Notepad.\nSave with ⌘ S (Ctrl S), then refresh your game in the browser. Tip: the free VS Code editor colours your code and shows line numbers." },

    // ---- Computer basics ----
    { k: 'unzip unzipping unzipped extract extracting', p: ['unzip', 'open the zip', 'open a zip', 'extract the', 'open the starter kit', 'unzip the', 'unzip my'],
      a: "To unzip the starter kit:\nMac: open your Downloads folder and double-click starter-kit.zip. A folder called forge-starter-kit appears right next to it.\nWindows: open your Downloads folder, right-click starter-kit.zip → Extract All… → Extract.\nAlways work inside the unzipped folder, not inside the .zip." },
    { k: 'downloads downloaded download', p: ['downloads folder', 'where did it download', 'where is my download', "can't find the download", 'find my download'],
      a: "Downloads usually go to your Downloads folder.\nMac: open Finder and click Downloads in the sidebar (or press ⌥ ⌘ L).\nWindows: open File Explorer and click Downloads.\nIn the browser you can also see recent downloads: Safari ⌥ ⌘ L, Chrome ⌘ J (Ctrl J on Windows), then click the little folder or magnifying glass next to the file." },
    { k: 'drag dragging drop dropping', p: ['drag and drop', 'how do i drag', 'drag a file', 'drag the files', 'drag it'],
      a: "To drag and drop:\n1. Put the pointer on the file.\n2. Press and HOLD the mouse button (on a trackpad, press down and keep pressing).\n3. While still holding, move the pointer to where you want the file (like the box on a web page).\n4. Let go.\nTip: put the two windows side by side first so you can see both. To drag several files, select them all first (⌘ A on Mac, Ctrl A on Windows)." },
    { k: 'rightclick secondary', p: ['right click', 'right-click', 'right click on', 'right-click on', 'control click', 'control-click', 'two finger', "don't have a right", 'dont have a right', 'no right click'],
      a: "To right-click:\nMac with a trackpad: click with two fingers. Or hold the Control key and click.\nMac with a mouse: click the right side, or hold Control and click.\nWindows: press the right mouse button, or tap the trackpad with two fingers.\nIf two-finger click doesn't work on a Mac, turn it on in System Settings → Trackpad → Secondary click." },
    { k: 'copy paste pasting copying cut', p: ['copy and paste', 'copy paste', 'how do i paste', 'how do i copy'],
      a: "To copy and paste:\n1. Select the text (drag over it, or press ⌘ A / Ctrl A to select everything).\n2. Copy: ⌘ C on Mac, Ctrl C on Windows.\n3. Click where you want it to go.\n4. Paste: ⌘ V on Mac, Ctrl V on Windows.\nOn the Code helper you can also click the Copy button on any code example." },
    { k: 'save saving saved', p: ['save my code', 'save the file', 'save my changes', "didn't save", 'didnt save', 'changes not showing', "changes don't show", 'changes dont show', 'changes arent showing', 'nothing changed'],
      a: "To save your code: press ⌘ S on Mac or Ctrl S on Windows in your text editor. Then refresh your game in the browser to see the change.\nIf your changes don't show up: make sure you saved, that you edited the game.js inside the same folder as the index.html you opened, and that TextEdit is using plain text (Format → Make Plain Text)." },
    { k: 'refresh reload refreshing reloading', p: ['refresh the page', 'refresh the browser', 'reload the page', 'see my changes'],
      a: "To refresh (reload) your game: press ⌘ R on Mac or Ctrl R (or F5) on Windows, or click the circular arrow next to the address bar. If you still see the old version, do a hard refresh: ⌘ Shift R on Mac, Ctrl Shift R on Windows." },
    { k: 'extension extensions txt rtf filename', p: ['file extension', 'game.js.txt', 'show extensions', '.js.txt', 'saved as rtf', 'plain text'],
      a: "A file's extension is the part after the dot (.js, .html). Your files must be exactly game.js and index.html, not game.js.txt or game.rtf.\nSee extensions on Mac: Finder → Settings → Advanced → tick Show all filename extensions.\nOn Windows: File Explorer → View → Show → File name extensions.\nIn TextEdit, choose Format → Make Plain Text before saving." },
    { k: 'rename renaming', p: ['rename a file', 'rename the folder', 'change the file name', 'change the folder name'],
      a: "To rename a file or folder:\nMac: click it once, press Return, type the new name, press Return.\nWindows: click it once, press F2, type the new name, press Enter.\nKeep the game files named exactly index.html, game.js and forge.js. You can name the folder anything, like my-cool-game." },
    { k: 'duplicate', p: ['new game', 'start a new game', 'make another game', 'copy the starter kit', 'keep the original'],
      a: "To start a new game but keep your old one: copy the whole starter kit folder.\nMac: click the folder, press ⌘ D (Duplicate), then rename the copy.\nWindows: click the folder, press Ctrl C then Ctrl V, then rename the copy.\nEach folder is its own game." },
    { k: 'play test run', p: ['play my game', 'test my game', 'run my game', 'open my game', 'open index.html', 'how do i play it'],
      a: "To play your game on your computer, double-click index.html in your game folder. It opens in your web browser. Click the start screen to play. If it opens in the wrong app, right-click index.html → Open With → Safari or Chrome." },
    { k: 'lost find search spotlight', p: ['find my game', 'lost my game', 'where is my game', "can't find my", 'find a file', 'where is my folder'],
      a: "To find your game folder:\nMac: press ⌘ Space to open Spotlight, type forge-starter-kit (or your folder's name) and press Return.\nWindows: click the search box on the taskbar and type the folder's name.\nIf you never moved it, it's in your Downloads folder." },
    { k: 'shortcut shortcuts hotkey hotkeys', p: ['keyboard shortcuts', 'useful shortcuts'],
      a: "Handy shortcuts (Mac: ⌘, Windows: Ctrl):\n⌘/Ctrl S save · ⌘/Ctrl Z undo · ⌘/Ctrl A select all · ⌘/Ctrl C copy · ⌘/Ctrl V paste · ⌘/Ctrl F find · ⌘/Ctrl R refresh the browser.\nMac: ⌘ Space search · ⌘ Shift 4 screenshot. Windows: Win + Shift + S screenshot." },
    { k: 'install installing vscode visual studio', p: ['install vs code', 'get vs code', 'download vs code', 'code editor'],
      a: "VS Code is a free code editor that colours your code and shows line numbers. Get it from code.visualstudio.com → Download. On Mac, open the downloaded file and drag Visual Studio Code into your Applications folder. Then right-click game.js → Open With → Visual Studio Code. (Ask a parent first if you need permission to install apps.)" },
    { k: 'undo undid mistake oops deleted', p: ['undo', 'deleted my code', 'messed up my code', 'broke my code', 'go back'],
      a: "Made a mistake? Press ⌘ Z (Ctrl Z on Windows) in your editor to undo, as many times as you need. If your game is badly broken, you can always download a fresh starter kit and copy your changes across bit by bit." },

    // ---- Building things ----
    { k: 'block blocks platform platforms floor ground wall walls solid stand box', a: 'Platforms are solid boxes. In the starter kit, use the block helper: block(x, top, z, width, depth). Or spawn one yourself:', c: "scene.spawn({\n  mesh: Forge.Mesh.shared.box,\n  position: [0, -0.5, 0],   // x, y, z (the middle of the box)\n  scale: [6, 1, 6],         // width, height, depth\n  color: [0.4, 0.7, 0.35],\n  checker: 1,\n  solid: true,              // you can stand on it\n});" },
    { k: 'coin coins collect collectible collectibles pickup pickups gem gems orb orbs item items star stars', a: 'Spawn a spinning box with a tag, then check for overlaps each frame:', c: "const c = scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 2, -5], scale: [0.5, 0.5, 0.12],\n  color: [1, 0.8, 0.2], emissive: 0.8, tags: ['coin'], collider: { half: [0.5, 0.5, 0.5] } });\nc.add(new Forge.Spinner(3, 0.15));\n\n// inside engine.onUpdate:\nfor (const coin of Forge.Physics.overlapping(player, scene, 'coin')) {\n  coin.destroy();\n  coins++;\n}" },
    { k: 'moving mover elevator lift slide sliding', p: ['moving platform', 'back and forth', 'platform that moves', 'go up and down'], a: 'Add a Mover to a block. Give it a start point, an end point and how many seconds a round trip takes. Players ride along automatically.', c: "const lift = block(4, 2, -17, 3, 3, [0.95, 0.6, 0.25]);\nlift.add(new Forge.Mover([4, 1.5, -17], [-4, 1.5, -17], 5));\n// from and to are the block's middle (top minus half its height)" },
    { k: 'sky fog background sunset night dark daytime morning evening atmosphere', p: ['sky colour', 'sky color', 'night time', 'make it night', 'make it dark'], a: 'The sky is the fog colour. Values go from 0 to 1 as [red, green, blue]:', c: "scene.fogColor = [0.08, 0.1, 0.3];   // starry night\nscene.fogDensity = 0.02;             // 0 = no fog\nscene.ambient = [0.4, 0.4, 0.6];     // light in the shadows" },
    { k: 'jump higher height jumpspeed gravity speed faster slower run walk sprint floaty', p: ['jump higher', 'run faster', 'move faster', 'walk faster'], a: 'Change the player options in FirstPersonController:', c: "player.add(new Forge.FirstPersonController(engine.input, {\n  speed: 6.5,        // walking speed\n  sprintSpeed: 10,   // holding Shift\n  jumpSpeed: 12,     // higher number = higher jump\n  gravity: 25,       // lower = floatier\n}));" },
    { k: 'character fps firstperson', p: ['first person', 'make a player', 'add a player', 'the player'], a: "Forge has a ready-made first-person player. Spawn an entity and add a FirstPersonController. It handles WASD, mouse look, jumping, gravity and respawning.", c: "const player = scene.spawn({ position: [0, 1, 2] });\nplayer.add(new Forge.FirstPersonController(engine.input, {\n  onJump: () => {},\n  onLand: (ground) => {},\n  onFall: () => {},\n}));" },
    { k: 'win winning finish victory complete completed', p: ['win screen', 'game over', 'you win', 'end screen', 'finish the level'], a: 'Keep a variable, check it in onUpdate, then show a message and pause (the starter kit has showMessage):', c: "if (coins === totalCoins) {\n  won = true;\n  showMessage('You win!', 'You collected every coin');\n}" },
    { k: 'sound sounds audio noise beep effect effects tone sfx', p: ['sound effect', 'add sound', 'make a sound'], a: 'Forge makes sound effects from code, so you need no sound files. freq is the pitch; to slides the pitch:', c: "Forge.Audio.tone({ freq: 880, to: 1760, duration: 0.15, type: 'square', volume: 0.5 });\n// type: 'sine', 'square', 'sawtooth' or 'triangle'" },
    { k: 'music song songs melody tune soundtrack background', p: ['background music', 'add music'], a: "Forge doesn't play music files, but you can make a little tune from notes in onUpdate:", c: "const notes = [523, 659, 784, 659];   // pitches (C, E, G, E)\nlet beat = 0, nextNote = 0;\n\n// inside engine.onUpdate = (dt) => { ... }\nnextNote -= dt;\nif (nextNote <= 0) {\n  Forge.Audio.tone({ freq: notes[beat % notes.length], duration: 0.3, type: 'triangle', volume: 0.15 });\n  beat++;\n  nextNote = 0.4;   // seconds between notes\n}" },
    { k: 'spin spinning rotate rotating rotation bob float floating', a: 'Add a Spinner for spinning and bobbing, or change rotation yourself (in radians) inside a component:', c: "thing.add(new Forge.Spinner(2, 0.2));   // speed, bob height\n\n// or by hand:\nthing.rotation[1] += dt;   // spin around the Y (up) axis" },
    { k: 'key keys keyboard press pressed input wasd keycode', p: ['which key', 'key name', 'when i press', 'press a key'], a: "Use the official key codes: 'KeyW', 'Space', 'ArrowUp', 'ShiftLeft', 'Digit1'. They're case-sensitive.", c: "if (engine.input.wasPressed('Space')) { /* just pressed */ }\nif (engine.input.isDown('KeyE'))     { /* held down */ }\nconst x = engine.input.axis(['KeyA'], ['KeyD']);   // -1, 0 or 1" },
    { k: 'click clicks aim raycast target targets pointing', p: ['looking at', 'mouse click', 'click on'], a: 'Use wasClicked for clicks and Physics.raycast to find what the player is looking at:', c: "if (engine.input.wasClicked(0)) {\n  const cam = scene.camera;\n  const hit = Forge.Physics.raycast(cam.position, cam.forward(), 50, scene, (e) => e.tags.has('target'));\n  if (hit) hit.entity.destroy();\n}" },
    { k: 'shoot shooting bullet bullets projectile projectiles throw throwing launch ball fireball', a: 'Spawn a ball that flies forward, with a small component that moves it and checks what it hits:', c: "class Projectile extends Forge.Component {\n  constructor(velocity) { super(); this.velocity = velocity; this.life = 3; }\n  update(dt) {\n    const e = this.entity;\n    e.position = Forge.Vec3.add(e.position, Forge.Vec3.scale(this.velocity, dt));\n    this.life -= dt;\n    if (this.life <= 0) e.destroy();\n    for (const t of Forge.Physics.overlapping(e, e.scene, 'target')) { t.destroy(); e.destroy(); }\n  }\n}\n\n// inside engine.onUpdate, when the player clicks:\nif (engine.input.wasClicked(0)) {\n  const cam = scene.camera;\n  scene.spawn({ mesh: Forge.Mesh.shared.sphere, position: [...cam.position], scale: [0.3, 0.3, 0.3], color: [1, 0.5, 0.2], emissive: 1 })\n    .add(new Projectile(Forge.Vec3.scale(cam.forward(), 20)));\n}" },
    { k: 'collision collide colliding touch touching overlap trigger hit detect', a: 'Solid things block the player automatically (solid: true). To detect touching without blocking, use tags and Physics.overlapping:', c: "for (const e of Forge.Physics.overlapping(player, scene, 'goal')) {\n  showMessage('You made it!', '');\n}" },
    { k: 'respawn checkpoint checkpoints fall falling die dying death reset restart', a: 'The player respawns automatically below fallLimit. Move the respawn point to make checkpoints:', c: "const controls = player.get(Forge.FirstPersonController);\ncontrols.respawnPoint = [10, 3, -20];   // new checkpoint\ncontrols.respawn();                     // send the player there now" },
    { k: 'bounce bouncy pad trampoline boost spring jumppad', p: ['bounce pad', 'jump pad'], a: 'Tag a block, then launch the player upward when they stand on it:', c: "const pad = block(5, 1, -8, 2, 2, [0.9, 0.3, 0.55]);\npad.tags.add('bounce');\n\n// inside engine.onUpdate:\nconst controls = player.get(Forge.FirstPersonController);\nif (controls.grounded && controls.ground.tags.has('bounce')) controls.velocity[1] = 17;" },
    { k: 'enemy enemies hazard hazards danger obstacle obstacles spike spikes monster monsters saw trap traps', a: 'A simple enemy: a moving, spinning block tagged "hazard" that sends the player back when touched:', c: "const saw = scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 1.5, -10], scale: [1, 1, 1], color: [0.9, 0.2, 0.2], tags: ['hazard'] });\nsaw.add(new Forge.Mover([-3, 1.5, -10], [3, 1.5, -10], 2));\nsaw.add(new Forge.Spinner(6, 0));\n\n// inside engine.onUpdate:\nif (Forge.Physics.overlapping(player, scene, 'hazard').length) {\n  player.get(Forge.FirstPersonController).respawn();\n}" },
    { k: 'spawn spawning wave waves', p: ['over time', 'every few seconds', 'keep spawning', 'spawn enemies'], a: 'Count time in onUpdate and spawn something new every few seconds:', c: "let spawnTimer = 0;\n\n// inside engine.onUpdate = (dt) => { ... }\nspawnTimer -= dt;\nif (spawnTimer <= 0) {\n  const x = Math.random() * 10 - 5;\n  scene.spawn({ mesh: Forge.Mesh.shared.box, position: [x, 1, -15], color: [0.9, 0.2, 0.2], tags: ['hazard'] })\n    .add(new Forge.Mover([x, 1, -15], [x, 1, 5], 6));\n  spawnTimer = 2;   // seconds until the next one\n}" },
    { k: 'particle particles explosion explosions explode confetti sparks spark burst effect firework fireworks', a: "Spawn lots of tiny glowing cubes with a small component that flings them out and shrinks them:", c: "class Particle extends Forge.Component {\n  constructor(v) { super(); this.v = v; this.life = 0.8; }\n  update(dt) {\n    const e = this.entity;\n    this.v[1] -= 9 * dt;   // gravity\n    e.position = Forge.Vec3.add(e.position, Forge.Vec3.scale(this.v, dt));\n    this.life -= dt;\n    const s = Math.max(0, this.life) * 0.2;\n    e.scale = [s, s, s];\n    if (this.life <= 0) e.destroy();\n  }\n}\nfunction burst(pos, color) {\n  for (let i = 0; i < 20; i++) {\n    scene.spawn({ mesh: Forge.Mesh.shared.box, position: [...pos], color, emissive: 1 })\n      .add(new Particle([Math.random() * 6 - 3, Math.random() * 5, Math.random() * 6 - 3]));\n  }\n}\nburst([0, 2, -5], [1, 0.6, 0.2]);" },
    { k: 'health hp hearts heart damage hurt lives life', p: ['add health', 'health bar', 'give the player lives'], a: 'Keep a number for lives, take one away when the player gets hurt, and show it in the HUD:', c: "let lives = 3;\n\nfunction hurt() {\n  lives--;\n  player.get(Forge.FirstPersonController).respawn();\n  if (lives <= 0) showMessage('Game over', 'Click to try again');\n}\n\n// inside engine.onUpdate:\nif (Forge.Physics.overlapping(player, scene, 'hazard').length) hurt();\nhud.textContent = `Lives: ${lives}   Coins: ${coins} / ${totalCoins}`;" },
    { k: 'doublejump', p: ['double jump', 'jump twice', 'jump in the air', 'air jump'], a: 'Let the player jump once more while in the air, and reset it when they land:', c: "let jumpsLeft = 1, wasOnGround = true;\n\n// inside engine.onUpdate:\nconst controls = player.get(Forge.FirstPersonController);\nif (controls.grounded) jumpsLeft = 1;\nelse if (!wasOnGround && engine.input.wasPressed('Space') && jumpsLeft > 0) {\n  controls.velocity[1] = 9;\n  jumpsLeft--;\n}\nwasOnGround = controls.grounded;" },
    { k: 'crouch crouching duck ducking sneak', p: ['crouch'], a: "Forge doesn't have crouching built in, but you can lower the camera while a key is held:", c: "// inside engine.onUpdate:\nconst controls = player.get(Forge.FirstPersonController);\ncontrols.eyeHeight = engine.input.isDown('KeyC') ? 0.1 : 0.65;" },
    { k: 'dash dashing teleport blink', a: 'Give the player a quick burst of speed in the direction they are looking:', c: "// inside engine.onUpdate:\nif (engine.input.wasPressed('KeyQ')) {\n  const controls = player.get(Forge.FirstPersonController);\n  const f = scene.camera.forward();\n  controls.velocity[0] = f[0] * 25;\n  controls.velocity[2] = f[2] * 25;\n}" },
    { k: 'door doors gate gates locked unlock open opens', p: ['door that opens', 'open a door', 'opens with a key', 'pick up a key', 'need a key'], a: "Make a solid door and a key to pick up. When the player has the key and walks up to the door, remove it:", c: "const door = scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 1.5, -20], scale: [3, 3, 0.5], color: [0.5, 0.3, 0.2], solid: true });\nconst key = scene.spawn({ mesh: Forge.Mesh.shared.box, position: [5, 1.5, -8], scale: [0.3, 0.6, 0.3], color: [1, 0.85, 0.2], emissive: 0.6, tags: ['key'] });\nkey.add(new Forge.Spinner(2, 0.2));\nlet hasKey = false;\n\n// inside engine.onUpdate:\nif (!hasKey && Forge.Physics.overlapping(player, scene, 'key').length) { key.destroy(); hasKey = true; }\nif (hasKey && Forge.Vec3.distance(player.position, door.position) < 3) door.destroy();" },
    { k: 'button buttons switch switches lever plate pressure door doors', p: ['pressure plate', 'step on', 'button that'], a: 'Tag a flat block as a button and react when the player stands on it:', c: "const button = block(3, 0.2, -6, 1.5, 1.5, [0.9, 0.2, 0.2]);\nbutton.tags.add('button');\n\n// inside engine.onUpdate:\nconst controls = player.get(Forge.FirstPersonController);\nif (controls.grounded && controls.ground.tags.has('button')) door.destroy();   // or anything else!" },
    { k: 'timer time clock countdown seconds stopwatch', a: 'Count time in onUpdate (dt is the seconds since the last update). For a countdown, subtract instead:', c: "let timeLeft = 60;\n\n// inside engine.onUpdate = (dt) => { ... }\ntimeLeft -= dt;\nhud.textContent = `Time: ${Math.ceil(timeLeft)}`;\nif (timeLeft <= 0) showMessage('Time\\'s up!', 'Click to try again');" },
    { k: 'score points hud text display show counter', p: ['show the score', 'on the screen'], a: "Write to the hud element. It's the text in the top-left corner of the starter kit:", c: "hud.textContent = `Score: ${score}   Coins: ${coins} / ${totalCoins}`;" },
    { k: 'save best highscore remember storage localstorage', p: ['high score', 'best score', 'save progress', 'save my score'], a: 'Save small things with localStorage, always inside try, because the arcade can block it:', c: "let best = 0;\ntry { best = +localStorage.getItem('my-game-best') || 0; } catch (e) {}\n// later:\ntry { localStorage.setItem('my-game-best', best); } catch (e) {}" },
    { k: 'leaderboard leaderboards global ranking rankings', a: "There's no online leaderboard yet. In multiplayer, the results screen ranks everyone in the room. You can also save each player's own best score on their device. Ask me \"how do I save a high score\"." },
    { k: 'multiplayer online network networking server friends coop versus pvp race room rooms', p: ['play with friends', 'two player', 'room code', 'make my game multiplayer'],
      a: "Yes! On Forge Arcade, players pick Multiplayer, make a room and share its 4-letter code (up to 6 players). In your game, Forge.Multiplayer tells you when the room starts, gives everyone the same random numbers (so levels match), shows the other players, and collects results. There's no chat, to keep players safe.",
      c: "const MP = Forge.Multiplayer;\nMP.on('start', () => {\n  // MP.random() gives everyone the same numbers: use it to build the level\n  MP.ghosts(scene);                                  // show the other players\n  MP.scoreboard('Coins', (s) => String(s.score));   // live scores\n  MP.waitForStart(() => { engine.paused = false; }); // 3, 2, 1, GO!\n});\n// every frame:\nMP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: coins });\n// when you finish (better: 'higher' or 'lower'):\nMP.finish(time, time.toFixed(1) + 's', 'lower');" },
    { k: 'phone phones mobile touch touchscreen tablet ipad iphone android', p: ['touch controls', 'on my phone', 'on a phone'], a: "Yes! On touch screens, Forge Engine shows on-screen controls automatically: a joystick to move, swipe to look, and Jump and Sprint buttons, plus a pause button. You can change them for your game with setTouchControls. Add ?touch to your game's address to test them on a computer.", c: "// only when the player is on a touch screen:\nif (engine.input.touch) engine.input.setTouchControls({\n  stick: 'move',          // 'move', 'horizontal' or false\n  look: true,             // swipe to look around\n  left: [],               // buttons on the left side\n  buttons: [{ label: 'Jump', key: 'Space' }, { label: 'Fire', key: 'KeyF' }],\n});" },
    { k: 'controller controllers gamepad joystick xbox playstation ps5 ps4', p: ['use a controller', 'game controller'], a: "Yes! Plug in or connect an Xbox, PlayStation, Switch Pro or Steam Deck controller and it just works. Left stick = WASD and arrows, right stick = look, A = Space, X = Shift, Y = M, triggers = W/S (gas and brake), D-pad = arrows, Start = Esc (pause). On the start screen, the D-pad and A pick menu buttons. Your game reads them with the normal key names, like engine.input.isDown('Space')." },
    { k: 'level levels stage stages world worlds', p: ['second level', 'next level', 'new level', 'more levels', 'level 2'], a: "Put each level in its own function. When a level is finished, remove everything except the player, build the next one, and move the player to the start:", c: "function clearLevel() {\n  for (const e of scene.entities) if (e !== player) e.destroy();\n}\nfunction level2() {\n  block(0, 0, 0, 8, 8);\n  block(0, 2, -8, 3, 3);   coin(0, 3.2, -8);\n}\n\n// when level 1 is done:\nclearLevel();\nlevel2();\nconst controls = player.get(Forge.FirstPersonController);\ncontrols.respawnPoint = [0, 1, 2];\ncontrols.respawn();" },
    { k: 'menu menus title start', p: ['start menu', 'main menu', 'title screen', 'start screen'], a: "The starter kit already has a start screen: the overlay in index.html. Change its <h1> and text there. For choices like difficulty, add buttons to it (Lava Rise and Maze Escape do this).", c: "<div id=\"overlay\">\n  <h1>My Game</h1>\n  <p>Click to play</p>\n  <small>WASD move · Space jump</small>\n</div>" },
    { k: 'pause paused pausing resume unpause', a: "The starter kit already pauses with Esc or P. To pause from your own code, set engine.paused:", c: "engine.paused = true;    // freeze the game\nengine.paused = false;   // keep playing" },
    { k: 'water swim swimming pool lake river ocean', a: 'Make a see-through blue box (not solid) and slow the player down while they are in it:', c: "scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, -0.4, -10], scale: [10, 0.8, 10], color: [0.2, 0.5, 0.9], opacity: 0.5, tags: ['water'] });\n\n// inside engine.onUpdate:\nconst inWater = Forge.Physics.overlapping(player, scene, 'water').length > 0;\nplayer.get(Forge.FirstPersonController).speed = inWater ? 3 : 6.5;" },
    { k: 'lava acid deadly kills kill poison', p: ['lava floor', 'lava that kills', 'floor that kills', 'touch the lava'], a: 'Tag a glowing solid block as lava, then send the player back when they touch it:', c: "const lava = block(0, 0, -12, 10, 6, [1, 0.35, 0.08]);\nlava.emissive = 0.9;\nlava.tags.add('lava');\n\n// inside engine.onUpdate:\nconst controls = player.get(Forge.FirstPersonController);\nif (controls.grounded && controls.ground.tags.has('lava')) controls.respawn();" },
    { k: 'ice icy slippery slide skating', a: "Forge doesn't have slippery surfaces built in yet. A fun alternative is a speed pad that makes the player fast while standing on it:", c: "const pad = block(0, 0, -10, 3, 8, [0.3, 0.8, 1]);\npad.tags.add('speed');\n\n// inside engine.onUpdate:\nconst controls = player.get(Forge.FirstPersonController);\ncontrols.speed = controls.grounded && controls.ground.tags.has('speed') ? 14 : 6.5;" },
    { k: 'ladder ladders climb climbing vine vines rope', a: 'Make a tall, see-through box tagged "ladder". While the player touches it and holds W, push them upward:', c: "scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 3, -6], scale: [1, 6, 0.3], color: [0.6, 0.4, 0.2], tags: ['ladder'] });\n\n// inside engine.onUpdate:\nif (Forge.Physics.overlapping(player, scene, 'ladder').length && engine.input.isDown('KeyW')) {\n  player.get(Forge.FirstPersonController).velocity[1] = 4;\n}" },
    { k: 'walljump', p: ['wall jump', 'jump off walls', 'wall run'], a: "Wall jumping isn't built into Forge yet. Try a double jump instead: ask me \"how do I add a double jump\"." },
    { k: 'texture textures picture pictures image images photo png jpg skin skins block blocks', p: ['add textures', 'pictures on', 'pictures to', 'images on', 'images to'], a: "Forge doesn't support pictures or textures on shapes yet. You can still make things look great with colours, the checker pattern (checker: 1), glow (emissive) and see-through (opacity)." },
    { k: 'model models 3d blender obj fbx gltf import', p: ['3d model', 'import a model'], a: "Forge can't load 3D models yet. Build things out of boxes and spheres instead. For example, a tree:", c: "scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 1, -5], scale: [0.4, 2, 0.4], color: [0.45, 0.3, 0.2] });    // trunk\nscene.spawn({ mesh: Forge.Mesh.shared.sphere, position: [0, 2.6, -5], scale: [2, 2, 2], color: [0.3, 0.6, 0.3] });  // leaves" },
    { k: 'thirdperson body avatar', p: ['third person', 'see my character', 'see the player', 'see myself', 'behind the player'], a: "The built-in player is first-person. For a third-person view, add a body that follows the player and move the camera behind it at the end of onUpdate:", c: "const body = scene.spawn({ mesh: Forge.Mesh.shared.box, scale: [0.7, 1.8, 0.7], color: [0.3, 0.5, 0.9] });\n\n// at the END of engine.onUpdate:\nconst cam = scene.camera, f = cam.forward();\nbody.position = [...player.position];\ncam.position = [player.position[0] - f[0] * 6, player.position[1] + 3, player.position[2] - f[2] * 6];" },
    { k: '2d pixel pixelart topdown retro sprite sprites orthographic ortho flat racing racer car cars', p: ['2d game', 'pixel art', 'top down', 'top-down', 'make it 2d', 'racing game', 'car game'],
      a: "Forge can make 2D pixel-art games! Turn on pixel-art mode, point the camera straight down and switch to the flat (orthographic) view. Then build sprites from flat boxes with emissive: 1 for crisp colours. Pixel Highway on Forge Arcade is made this way.",
      c: "const engine = new Forge.Engine(document.getElementById('view'), { pixelHeight: 200 });\nconst scene = engine.scene, cam = scene.camera;\ncam.ortho = 9;               // how much of the world fits on screen\ncam.position = [0, 40, 0];\ncam.pitch = -Math.PI / 2;    // look straight down\ncam.up = [0, 0, -1];         // -Z is the top of the screen\ncam.near = 1; cam.far = 100;\nscene.fogDensity = 0;\n\n// a red pixel 'sprite'\nscene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 1, 0], scale: [1.6, 0.2, 3], color: [0.8, 0.05, 0.05], emissive: 1 });" },
    { k: 'camera view angle pitch yaw', a: 'The camera has position, yaw (turn left/right) and pitch (look up/down), in radians:', c: "scene.camera.position = [0, 5, 10];\nscene.camera.yaw = 0;      // facing -Z\nscene.camera.pitch = -0.3; // looking a bit down" },
    { k: 'sensitivity invert inverted', p: ['mouse sensitivity', 'mouse speed', 'invert mouse'], a: 'Change sensitivity in the FirstPersonController options. A negative number inverts it:', c: "player.add(new Forge.FirstPersonController(engine.input, {\n  sensitivity: 0.004,   // default 0.0025. Bigger = faster looking\n}));" },
    { k: 'controls remap rebind', p: ['change the controls', 'change controls', 'different keys'], a: "The built-in player always uses WASD or the arrow keys, the mouse, Space and Shift. For your own actions (like dash or crouch), you can pick any keys you like with engine.input.isDown('KeyE') or wasPressed('KeyE')." },
    { k: 'maze mazes labyrinth', a: 'Draw your maze as text, where # is a wall, and turn it into blocks with a loop:', c: "const maze = [\n  '#########',\n  '#   #   #',\n  '# # # # #',\n  '# #   # #',\n  '#########',\n];\nmaze.forEach((row, z) => [...row].forEach((ch, x) => {\n  if (ch === '#') scene.spawn({ mesh: Forge.Mesh.shared.box, position: [x * 3, 1.5, z * 3], scale: [3, 3, 3], color: [0.45, 0.43, 0.5], solid: true });\n}));\n// add a floor underneath and start the player in an empty square" },
    { k: 'checker checkered checkerboard pattern tiles tiled floor', a: 'Add checker to anything. The number is the tile size:', c: "scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, -0.5, 0], scale: [10, 1, 10], color: [0.5, 0.7, 0.4], checker: 1, solid: true });" },
    { k: 'pretty prettier beautiful graphics look looks nicer better style', p: ['look better', 'look nicer', 'look cool'], a: "Tips to make your game look great: pick a sky colour that sets the mood (scene.fogColor); use 3 or 4 colours that go together; add a little fog; make important things glow (emissive: 1); add the checker pattern to floors; and add decorations like floating rocks or clouds made of see-through boxes." },
    { k: 'bigger larger huge size scale smaller', p: ['world bigger', 'map bigger', 'make it bigger', 'make it smaller'], a: "scale is [width, height, depth]. Shapes start 1 unit big. For a bigger world, place more blocks further away and lower the fog (scene.fogDensity = 0.008) so players can see further.", c: "thing.scale = [3, 1, 3];   // wide and flat" },
    { k: 'lag laggy slow performance fps stutter choppy', p: ['runs slow', 'is slow'], a: "If your game is slow, it probably has too many things in it. Use fewer decorations, join rows of blocks into one long block, and destroy things you don't need any more (like particles and old projectiles)." },
    { k: 'glow glowing emissive bright shine neon transparent opacity seethrough', a: 'emissive makes things glow (0 = normal, 1 = fully bright). opacity below 1 makes them see-through:', c: "scene.spawn({ mesh: Forge.Mesh.shared.sphere, position: [0, 3, 0], color: [0.3, 1, 0.5], emissive: 1, opacity: 0.5 });" },
    { k: 'light lights lighting sun shadow shadows', a: 'Change the sun with scene.light. direction is the way the light travels:', c: "scene.light = { direction: [-0.4, -1, -0.3], color: [1, 0.95, 0.85] };\nscene.ambient = [0.4, 0.45, 0.55];" },
    { k: 'sphere ball round circle shape shapes cube plane', a: 'Forge has three shapes: Forge.Mesh.shared.box, .sphere and .plane. Change their size with scale and their colour with color.' },
    { k: 'colour colours color colors red blue green rgb', a: "Colours are [red, green, blue], each from 0 to 1. If you know a 0–255 colour, divide each number by 255.", c: "color: [1, 0.4, 0.2]   // orange\ncolor: [0.2, 0.5, 1]   // blue" },

    { k: 'goal flag finish exit portal', p: ['finish line', 'goal at the end', 'end of the level', 'reach the end'], a: 'Put a glowing goal at the end of your level and check when the player touches it:', c: "scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 1.5, -40], scale: [2, 3, 0.3], color: [0.3, 1, 0.5], emissive: 1, opacity: 0.6, tags: ['goal'] });\n\n// inside engine.onUpdate:\nif (Forge.Physics.overlapping(player, scene, 'goal').length) {\n  won = true;\n  showMessage('Level complete!', 'Click to play again');\n}" },
    { k: 'boss bosses', a: "A boss can be a big enemy with health. Make it move with a Mover, and take away its health when the player hits it (for example with projectiles; ask me \"how do I shoot\"):", c: "const boss = scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, 2, -25], scale: [3, 3, 3], color: [0.6, 0.1, 0.3], emissive: 0.3, tags: ['hazard', 'target'] });\nboss.add(new Forge.Mover([-6, 2, -25], [6, 2, -25], 4));\nlet bossHealth = 10;\n\n// when a projectile hits the boss (instead of destroying it straight away):\nbossHealth--;\nif (bossHealth <= 0) { boss.destroy(); showMessage('You beat the boss!', ''); }" },
    { k: 'idea ideas inspiration theme themes about', p: ['what should my game', 'game ideas', 'idea for a game', 'what game should i make', 'what kind of game'], a: "Some ideas that work well with Forge: a parkour course in the sky, a maze with a timer, a collect-them-all treasure hunt, a race up a tower before something rises, an aiming game at a carnival booth, or an obstacle course with moving enemies. Start small: one level, one goal. Then add more!" },

    // ---- Code concepts ----
    { k: 'component components class extends behavior behaviour script', a: 'Components give things behaviour. start() runs once; update(dt) runs every frame. Always call super() in the constructor:', c: "class Bob extends Forge.Component {\n  constructor(height) { super(); this.height = height; }\n  start() { this.baseY = this.entity.position[1]; }\n  update(dt) {\n    this.entity.position[1] = this.baseY + Math.sin(this.entity.scene.time) * this.height;\n  }\n}\nthing.add(new Bob(0.5));" },
    { k: 'entity entities object objects thing things destroy delete remove', a: 'Everything in your world is an entity. Create with scene.spawn({...}), remove with entity.destroy(), and find with scene.find(name) or scene.findByTag(tag).' },
    { k: 'dt delta deltatime frame frames', a: 'dt is the number of seconds since the last update (1/60 in Forge). Multiply speeds by dt so things move the same on every computer: position += speed * dt.' },
    { k: 'difficulty easy easier normal hard harder challenging challenge mode modes', p: ['make my game harder', 'make it harder', 'make it easier', 'too easy', 'too hard'], a: 'Keep the settings for each mode in an object, then build the level with the chosen one:', c: "const MODES = {\n  easy:   { coins: 3, enemySpeed: 1 },\n  normal: { coins: 5, enemySpeed: 2 },\n  hard:   { coins: 8, enemySpeed: 3 },\n};\nconst cfg = MODES['normal'];" },
    { k: 'variable variables let const var store value', a: 'Variables store values. Use const for things that never change and let for things that do:', c: "const totalCoins = 5;   // never changes\nlet coins = 0;          // changes\ncoins = coins + 1;" },
    { k: 'function functions define return', a: 'Functions are reusable chunks of code:', c: "function makeTower(x, z, floors) {\n  for (let i = 0; i < floors; i++) block(x, i * 2, z, 2, 2);\n}\nmakeTower(5, -10, 4);" },
    { k: 'loop loops for repeat repeating', p: ['for loop', 'while loop', 'lots of blocks'], a: 'A for loop repeats code, handy for building lots of blocks:', c: "for (let i = 0; i < 10; i++) {\n  block(0, i, -i * 4, 3, 3);   // a staircase\n  coin(0, i + 1.2, -i * 4);\n}" },
    { k: 'if else condition conditions compare comparing equal equals', p: ['if statement'], a: 'if runs code only when something is true. Compare with ===, !==, <, >:', c: "if (coins === 5) {\n  console.log('all coins!');\n} else if (coins > 2) {\n  console.log('getting there');\n}" },
    { k: 'array arrays list lists', a: 'Arrays hold lists. Forge uses them for positions and colours ([x, y, z] and [r, g, b]):', c: "const spots = [[0, 1, -5], [3, 2, -9], [6, 3, -13]];\nfor (const [x, y, z] of spots) coin(x, y, z);" },
    { k: 'random randomly chance randomise randomize', a: 'Math.random() gives a number from 0 to 1:', c: "const x = Math.random() * 10 - 5;        // -5 to 5\nif (Math.random() < 0.25) { /* 25% chance */ }" },
    { k: 'javascript js coding programming learn language beginner start tutorial', p: ['learn to code', 'how do i start', 'new to coding'], a: "Forge games are written in JavaScript. Start with the starter kit: every section of game.js has notes explaining it. Change one small thing, save, refresh, and see what happens! There's also a video tutorial on Forge Arcade called \"How to make a game\"." },
    { k: 'docs documentation api reference commands', a: `The full Forge Engine docs are at ${DOCS}. They list every command with examples.` },

    // ---- Fixing problems ----
    { k: 'blank black white screen nothing broken crash crashes crashed', p: ["won't start", 'wont start', "doesn't start", 'doesnt start', 'not working', 'nothing happens', 'something went wrong', 'click to play does nothing'], a: 'Paste your game.js on the left and click Scan. The most common causes are a missing bracket, a variable named "top", a missing engine.start(), or a typo in a Forge command. If the game shows "Something went wrong: …", that message tells you the line.' },
    { k: 'error errors bug bugs debug debugging console mistake mistakes check review', p: ['is my code', 'check my code', 'my code good', 'my code right', 'my code ok'], a: 'Use the scanner on the left to find bugs. In the browser you can also open the console (Mac: ⌥⌘J in Chrome, ⌥⌘C in Safari) to see error messages with line numbers.' },
    { k: 'through', p: ['falls through', 'fall through', 'go through the floor', 'walk through walls', 'through the floor', 'through walls'], a: "Things only block the player if they have solid: true. Check your floor and walls have it, and that the player starts above the floor (its y position is higher than the floor's top).", c: "scene.spawn({ mesh: Forge.Mesh.shared.box, position: [0, -0.5, 0], scale: [10, 1, 10], color: [0.5, 0.7, 0.4], solid: true });" },
    { k: 'invisible disappear disappeared missing', p: ["can't see", 'cant see', 'is invisible', "doesn't show", 'not showing'], a: "If something is invisible, check that it has a mesh (mesh: Forge.Mesh.shared.box), its opacity isn't 0, visible isn't false, and its position is somewhere the player can see. Also check its scale isn't [0, 0, 0]." },
    { k: 'disappear vanish', p: ["coins don't disappear", 'coins dont disappear', "can't collect", 'cant collect', "won't collect", "doesn't collect"], a: "Coins disappear when the player overlaps them. Check that the coin has tags: ['coin'], that your onUpdate uses the same tag in Forge.Physics.overlapping(player, scene, 'coin'), and that it calls coin.destroy(). A bigger collider makes coins easier to grab: collider: { half: [0.5, 0.5, 0.5] }." },
    { k: 'spacebar', p: ['press space', 'space does nothing', "space doesn't", 'keys dont work', "keys don't work", 'keyboard not working'], a: "Key names are case-sensitive: use 'Space', 'KeyW' or 'ArrowUp', not 'space' or 'w'. Also click inside the game first so it gets your key presses. The scanner on the left spots wrong key names." },
  ];

  const STOP = new Set('a an the i me my you your to of in on at for with and or is it do does did how what why can could would should make get put use using about this that there be are was were will just so please want need way some any add create build give have has into from then when where which who whom whose tell im its it\'s i\'m dont don\'t doesnt doesn\'t cant can\'t wont won\'t not no yes if also very really thing player players game games'.split(' '));
  // Words that show a question is about making a game or coding. "game" alone isn't enough
  // ("who won the football game" is off-topic), so it only counts in phrases like "my game".
  const ON_TOPIC = /\b(code|coding|coder|program|programming|javascript|js|html|css|script|function|variable|loop|array|class|method|bug|bugs|error|errors|debug|syntax|forge|engine|mesh|scene|entity|entities|component|physics|collision|spawn|render|webgl|3d|starter|arcade|github|console|game\.js|index\.html|level|levels|player|players|enemy|enemies|jump|jumping|coin|coins|platform|platforms|hud|respawn|checkpoint|camera|texture|textures|sprite|hitbox|collider|block|blocks|submit|submission|upload|zip|leaderboard|multiplayer|gameplay|npc|boss|powerup|power-up|inventory|door|doors|button|buttons|controller|gamepad|touchscreen|forgebucks|forgebuck|robux|unzip|zip|zipped|extract|downloads|right-click|rightclick|refresh|reload|rename|extension|shortcut|shortcuts|textedit|notepad|vscode|finder|trackpad)\b|\b(my|your|this|our|the) (own )?game\b(?! (of|show|night|day|today|tonight|yesterday|last|score))|game (dev|development|design|engine|idea|ideas)|make a game|making a game|build a game/i;

  function words(text) {
    return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w));
  }
  const stem = (w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w.replace(/s$/, ''));
  // Rarer keywords count for more (a word in one topic beats a word in ten)
  const df = new Map();
  KB.forEach((item) => { item.keys = new Set(item.k.split(' ').map(stem)); item.keys.forEach((w) => df.set(w, (df.get(w) || 0) + 1)); });
  const weight = (w) => Math.log(1 + KB.length / (df.get(w) || 1));

  // A little fun: two jokes, then back to work
  let jokeStep = null, jokesTold = 0;
  function joke(text) {
    if (jokeStep === 'duck') { jokeStep = null; return { text: "To prove he wasn't chicken! 🦆\nDone with the jokes. Stop being lazy, time for the game! 🎮" }; }
    if (jokeStep === 'guess') {
      jokeStep = null;
      return /\bwhat\b/.test(text)
        ? { text: 'Chicken butt! 🐔\nDone with the jokes. Stop being lazy, time for the game! 🎮' }
        : { text: 'You were supposed to say "what"! …Chicken butt! 🐔\nDone with the jokes. Stop being lazy, time for the game! 🎮' };
    }
    if (!/\b(joke|jokes|funny|make me laugh)\b/.test(text)) return null;
    jokesTold++;
    if (jokesTold === 1) { jokeStep = 'duck'; return { text: 'Why did the duck cross the road?' }; }
    if (jokesTold === 2) { jokeStep = 'guess'; return { text: 'Guess what?' }; }
    return { text: "Done with the jokes. Stop being lazy, time for the game! 🎮" };
  }

  const MAKER_TYPES = [['obby', /\b(obby|obstacle|parkour|course)\b/], ['targets', /\b(shoot|shooter|shooting|target|targets|blaster|aim)\b/], ['dodge', /\b(dodge|dodging|survive|survival|falling)\b/],
    ['maze', /\b(maze|labyrinth)\b/], ['coins', /\b(coin|coins|collect|collector|platformer|tower|platform)\b/]];
  function wantsGame(text) {
    const asks = /\b(make|build|create|code|write|generate)\b.{0,25}\b(me|for me|us)\b|\b(can|could|will|would) you (make|build|create|code|write|generate)\b|\bgame maker\b|\bmake (me )?(a|an) .{0,20}game\b/.test(text);
    if (!asks || !/\bgames?\b|\bobby\b/.test(text)) return null;
    const hit = MAKER_TYPES.find(([, re]) => re.test(text));
    return { pick: hit ? hit[0] : null };
  }
  function answer(question) {
    const text = question.toLowerCase().replace(/[’']/g, "'");
    const funny = joke(text);
    if (funny) return funny;
    const game = wantsGame(text);
    if (game) {
      const T = window.ForgeGameMaker && window.ForgeGameMaker.TYPES;
      return game.pick && T
        ? { text: `Yes! I picked ${T[game.pick].emoji} ${T[game.pick].name} for you in the Game maker at the top of this page. Choose a name and look, then click "Make my game".`, pick: game.pick }
        : { text: 'Yes! Use the Game maker at the top of this page. I can make 5 kinds of games: 🪙 Coin Collector, 🧗 Obby, 🎯 Target Blaster, ☄️ Dodge Arena and 🌀 Maze Run. Pick one, choose a name and look, then click "Make my game".', pick: 'show' };
    }
    const q = words(text).map(stem);
    if (!q.length && !/\w/.test(text)) return { text: 'Ask me something about Forge or coding!' };
    let best = null, bestScore = 0;
    for (const item of KB) {
      let score = 0;
      for (const w of new Set(q)) if (item.keys.has(w)) score += weight(w);
      for (const p of item.p || []) if (text.includes(p)) score += 6;
      if (score > bestScore) { bestScore = score; best = item; }
    }
    const onTopic = ON_TOPIC.test(text);
    if (best && (bestScore >= 5 || (bestScore >= 2 && (onTopic || q.length === 1)))) return { text: best.a, code: best.c };
    if (onTopic) return { text: `I'm not sure about that one yet. Try asking it a different way (for example "how do I make a moving platform?"), or look in the Forge Engine docs: ${DOCS}` };
    return { text: REFUSAL, refused: true };
  }

  // ===================================================================
  // Page wiring
  // ===================================================================
  const $ = (id) => document.getElementById(id);
  const editor = $('code'), gutter = $('gutter'), results = $('results'), summary = $('summary');

  function updateGutter() {
    const n = editor.value.split('\n').length;
    gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
  }
  editor.addEventListener('input', updateGutter);
  editor.addEventListener('scroll', () => { gutter.scrollTop = editor.scrollTop; });
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); const s = editor.selectionStart; editor.setRangeText('  ', s, editor.selectionEnd, 'end'); updateGutter(); }
  });

  function goToLine(n) {
    const lines = editor.value.split('\n');
    const start = lines.slice(0, n - 1).reduce((a, l) => a + l.length + 1, 0);
    editor.focus();
    editor.setSelectionRange(start, start + (lines[n - 1] || '').length);
    const lh = parseFloat(getComputedStyle(editor).lineHeight) || 22;
    editor.scrollTop = Math.max(0, (n - 4) * lh);
  }

  function runScan() {
    const issues = scan(editor.value);
    const counts = { error: 0, warning: 0, tip: 0 };
    issues.forEach((i) => counts[i.level]++);
    results.textContent = '';
    if (!issues.length) {
      summary.className = 'summary ok';
      summary.textContent = '✓ No problems found. Nice work!';
      return;
    }
    summary.className = 'summary ' + (counts.error ? 'bad' : counts.warning ? 'warn' : 'ok');
    summary.textContent = `${counts.error} error${counts.error === 1 ? '' : 's'} · ${counts.warning} warning${counts.warning === 1 ? '' : 's'} · ${counts.tip} tip${counts.tip === 1 ? '' : 's'}`;
    for (const it of issues) {
      const li = document.createElement('li');
      li.className = 'issue ' + it.level;
      const head = document.createElement('div');
      head.className = 'head';
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = it.level === 'error' ? 'Error' : it.level === 'warning' ? 'Warning' : 'Tip';
      head.append(tag);
      if (it.line) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'line';
        btn.textContent = 'Line ' + it.line;
        btn.addEventListener('click', () => goToLine(it.line));
        head.append(btn);
      }
      const title = document.createElement('b');
      title.textContent = it.title;
      head.append(title);
      const detail = document.createElement('p');
      detail.textContent = it.detail;
      li.append(head, detail);
      if (it.fix) { const fix = document.createElement('p'); fix.className = 'fix'; fix.textContent = '💡 ' + it.fix; li.append(fix); }
      results.append(li);
    }
  }
  $('scan').addEventListener('click', runScan);

  $('example').addEventListener('click', () => {
    editor.value = `const engine = new Forge.Engine(document.getElementById('view'));
const scene = engine.scene;
let top = 0;

scene.fogColor = [255, 180, 120];

scene.spawn({
  mesh: Forge.Mesh.shared.cube,
  position: [0, -0.5],
  colour: [0.4, 0.7, 0.3],
  solid: true,
});

class Bob extends Forge.Component {
  constructor() {
    this.baseY = this.entity.position[1];
  }
}

const player = scene.spawn({ position: [0, 1, 2] });
player.add(new Forge.FirstPersonController({ jumpSpeed: 12 }));

engine.onUpdate = (dt) => {
  if (engine.input.wasPressed('space')) {
    Forge.Audio.tone({ freq: 440 });
  }
  if (top = 5) {
    console.log('high!');
  }
};
`;
    updateGutter();
    runScan();
  });

  $('file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    editor.value = await f.text();
    updateGutter();
    runScan();
  });
  editor.addEventListener('dragover', (e) => e.preventDefault());
  editor.addEventListener('drop', async (e) => {
    const f = e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    editor.value = await f.text();
    updateGutter();
    runScan();
  });

  // Chat
  const log = $('chatlog'), form = $('ask'), box = $('question');
  function say(who, text, code, refused) {
    const m = document.createElement('div');
    m.className = 'msg ' + who + (refused ? ' refused' : '');
    const p = document.createElement('p');
    p.textContent = text;
    m.append(p);
    if (code) {
      const wrap = document.createElement('div');
      wrap.className = 'codebox';
      const pre = document.createElement('pre');
      pre.textContent = code;
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = 'Copy';
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(code); copy.textContent = 'Copied!'; } catch (e) { copy.textContent = 'Select and copy'; }
        setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
      });
      wrap.append(copy, pre);
      m.append(wrap);
    }
    log.append(m);
    log.scrollTop = log.scrollHeight;
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = box.value.trim();
    if (!q) return;
    say('you', q);
    box.value = '';
    const a = answer(q);
    setTimeout(() => say('bot', a.text, a.code, a.refused), 250);
    if (a.pick && window.GameMakerUI) window.GameMakerUI.pick(a.pick === 'show' ? null : a.pick);
  });
  document.querySelectorAll('.chips button').forEach((b) => b.addEventListener('click', () => { box.value = b.textContent; form.requestSubmit(); }));
  say('bot', "Hi! I'm the Forge helper. Ask me how to build something in your game, paste your code on the left and click Scan to check it for bugs, or ask me to make you a game!");

  // ===================================================================
  // Game maker
  // ===================================================================
  const GM = window.ForgeGameMaker;
  if (GM) {
    let type = 'coins', code = '', name = '';
    const types = $('gm-types');
    Object.entries(GM.TYPES).forEach(([id, t]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.type = id;
      b.innerHTML = `<b>${t.emoji} ${t.name}</b><span>${t.blurb}</span>`;
      b.onclick = () => pick(id);
      types.append(b);
    });
    Object.entries(GM.THEMES).forEach(([id, t]) => $('gm-theme').append(new Option(t.name, id)));
    function pick(id) {
      if (id) type = id;
      types.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.type === type)));
      $('gm-name').placeholder = GM.TYPES[type].name;
      if (id) $('game-maker').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    pick(null);
    function makeIt() {
      name = $('gm-name').value.trim() || GM.TYPES[type].name;
      code = GM.make(type, { name, theme: $('gm-theme').value, difficulty: $('gm-diff').value, size: $('gm-size').value, jump: $('gm-jump').value, seed: $('gm-seed').value });
      $('gm-code').textContent = code;
      $('gm-out').hidden = false;
      $('gm-frame').srcdoc = GM.indexHtml(name, code, new URL('engine/', location.href).href);
      $('gm-out').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    $('gm-make').onclick = makeIt;
    $('gm-random').onclick = () => {
      const any = (sel) => { const o = $(sel).options; $(sel).selectedIndex = Math.floor(Math.random() * o.length); };
      pick(Object.keys(GM.TYPES)[Math.floor(Math.random() * 5)]);
      ['gm-theme', 'gm-diff', 'gm-size'].forEach(any);
      $('gm-seed').value = 1 + Math.floor(Math.random() * 99999);
      makeIt();
    };
    $('gm-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(code); $('gm-copy').textContent = 'Copied! Now paste it into game.js'; }
      catch (e) { $('gm-code').parentElement.open = true; $('gm-copy').textContent = 'Select the code below and copy it'; }
      setTimeout(() => { $('gm-copy').textContent = 'Copy game.js'; }, 2500);
    };
    $('gm-zip').onclick = async () => {
      $('gm-zip').disabled = true;
      try {
        const engineCode = await (await fetch('engine/forge.js')).text();
        const folder = (name.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'my-game') + '/';
        const readme = name + '\r\n\r\nMade with the Forge Arcade Game maker and Forge Engine.\r\nDouble-click index.html to play. Change game.js to make it your own.\r\nWhen it is ready, submit it at https://jacob-games-001.github.io/forge-arcade/create.html\r\n';
        const blob = GM.zip([[folder + 'index.html', GM.indexHtml(name)], [folder + 'game.js', code], [folder + 'forge.js', engineCode], [folder + 'README.txt', readme]]);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = folder.slice(0, -1) + '.zip';
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (e) { alert("Couldn't make the .zip. Check your internet connection and try again."); }
      $('gm-zip').disabled = false;
    };
    $('gm-scan').onclick = () => { editor.value = code; updateGutter(); runScan(); editor.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    window.GameMakerUI = { pick, make: makeIt };
  }

  updateGutter();
  window.ForgeHelper = { scan, answer }; // for testing
})();
