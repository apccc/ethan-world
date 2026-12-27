// The game: controls, falling and toppling, and drawing the room.
(function () {
  "use strict";

  const { N, H, KINDS, World, makeBox, footprint } = Rules;
  const $ = (id) => document.getElementById(id);
  const code = (c) => c.charCodeAt(0);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // ---------------------------------------------------------------- colours

  const PAPER = "#fcfdfb", BAR = "#eff7ef";
  const PAINTS = [
    { name: "red", css: "#c5342a" },
    { name: "blue", css: "#2458b5" },
    { name: "orange", css: "#c76410" },
    { name: "green", css: "#1f8248" },
    { name: "purple", css: "#7a3fa6" },
    { name: "teal", css: "#0d7a82" },
    { name: "black", css: "#3b4147" },
  ];

  // How each kind is typed: a character for the top, one for each side,
  // its usual paint and an icon for the list.
  const LOOKS = {
    cube: { faces: [".", "o", "8"], paint: 0, icon: "[8]" },
    post: { faces: [".", "|", "H"], paint: 1, icon: "[H]" },
    plank: { faces: ["-", "=", "="], paint: 2, icon: "[===]" },
    beam: { faces: [":", "%", "%"], paint: 3, icon: "[%%%%%]" },
    slab: { faces: [".", "+", "#"], paint: 4, icon: "[+++]" },
    crate: { faces: [":", "x", "X"], paint: 5, icon: "[XX]" },
  };

  function mix(a, b, t) {
    const n = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
    const p = n(a), q = n(b);
    return "#" + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }

  const INK = { grid: 0, wall: 1, text: 2, water: 3, shore: 4, star: 5, shine: 6, alarm: 7, ghost: 8, cable: 9, pick: 10 };
  const inks = ["#889f90", "#75877c", "#24292d", "#5b99c7", "#3c79b0", "#9f5c00", "#df9000", "#b31f1f", "#00655e", "#4a545a", "#7128a2"];
  const TINT = { star: 2, ghost: 3, alarm: 4, pick: 5 };
  const papers = [PAPER, BAR, "#ffe495", "#a0efdc", "#ffd3ca", "#ead7ff"];
  const boxInk = inks.length; // then 4 per paint: top, side, side, edge
  const boxPaper = papers.length; // then 3 per paint: top, side, side
  for (const p of PAINTS) {
    inks.push(mix(p.css, PAPER, 0.25), p.css, mix(p.css, "#000000", 0.18), mix(p.css, "#000000", 0.4));
    papers.push(mix(p.css, PAPER, 0.93), mix(p.css, PAPER, 0.84), mix(p.css, PAPER, 0.74));
  }

  const canvas = $("screen");
  const screen = new Ascii(canvas, inks, papers, (row) => (row >> 2) & 1);

  // ------------------------------------------------------------------ state

  const save = load();
  const g = {
    mode: "stars",
    level: 0,
    world: null,
    left: {}, // boxes left in the kit, by kind
    kinds: [], // the kinds on offer, in order
    kind: "cube",
    turned: false,
    paint: null, // null = each kind's usual paint
    cell: { x: 4, z: 4 }, // the square under the crane
    guide: null, // landing and pickup at that square
    falling: null,
    toppling: [],
    bits: [], // flying characters
    won: false,
    sureUntil: 0, // "start over" was pressed once
    time: 0,
    shake: 0,
  };
  const crane = { x: 2, y: 6, z: 6 }; // where the held box is drawn
  const home = { yaw: 0.55, pitch: 0.55, zoom: 1 };
  const view = { ...home, yawTo: home.yaw, pitchTo: home.pitch, top: H, overhead: false, topZoom: 1 };
  screen.cam.target = [N / 2, H / 2, N / 2];

  function load() {
    const blank = { open: 0, best: 0, boxes: [], sound: true };
    try {
      return { ...blank, ...JSON.parse(localStorage.getItem("ethan-world")) };
    } catch {
      return blank;
    }
  }

  function store() {
    try {
      localStorage.setItem("ethan-world", JSON.stringify(save));
    } catch {
      // Saving is a nicety; the game works without it.
    }
  }

  // ------------------------------------------------------------- game rules

  function heldBox() {
    const k = makeBox(g.kind, 0, 0, g.turned);
    k.x = clamp(g.cell.x - (k.w >> 1), 0, N - k.w);
    k.z = clamp(g.cell.z - (k.d >> 1), 0, N - k.d);
    k.paint = g.paint ?? LOOKS[g.kind].paint;
    return k;
  }

  function reset(mode) {
    g.mode = mode;
    g.falling = null;
    g.toppling = [];
    g.bits = [];
    g.won = false;
    g.sureUntil = 0;
    g.turned = false;
    g.cell = { x: 2, z: 6 };
  }

  function startLevel(i) {
    reset("stars");
    g.level = i;
    const level = LEVELS[i];
    g.world = new World(level);
    g.left = { ...level.kit };
    g.kinds = Object.keys(KINDS).filter((k) => level.kit[k]);
    g.kind = g.kinds[0];
    say(level.hint);
    refresh();
  }

  function startFree(boxes = save.boxes) {
    reset("free");
    g.world = new World();
    // Saved boxes are rebuilt from their kind, so a damaged save cannot break the room.
    for (const s of boxes) {
      if (!KINDS[s.kind]) continue;
      const b = { ...makeBox(s.kind, s.x, s.z, s.turned), y: s.y, turned: !!s.turned, paint: PAINTS[s.paint] ? s.paint : 0 };
      const fits = [b.x, b.y, b.z].every(Number.isInteger) && b.x >= 0 && b.z >= 0 && b.y >= 0 &&
        b.x + b.w <= N && b.z + b.d <= N && b.y + b.h <= H;
      if (fits && g.world.landing(b).y === b.y) g.world.add(b);
    }
    g.world.settle();
    g.kinds = Object.keys(KINDS);
    g.left = Object.fromEntries(g.kinds.map((k) => [k, Infinity]));
    if (!g.kinds.includes(g.kind)) g.kind = "cube";
    say("Build anything you like. The boxes never run out.");
    refresh();
  }

  function keepFree() {
    if (g.mode !== "free") return;
    save.boxes = g.world.boxes.map(({ kind, x, y, z, turned, paint }) => ({ kind, x, y, z, turned, paint }));
    save.best = Math.max(save.best, g.world.height());
    store();
  }

  function drop() {
    if (g.falling || g.won) return;
    const box = heldBox();
    if (!g.left[g.kind]) return refuse(`No ${KINDS[g.kind].name.toLowerCase()}s left. Choose another box.`);
    const { y, splash, tooHigh } = g.world.landing(box);
    if (tooHigh) return refuse("Too high. That would poke out of the box!");
    g.left[g.kind]--;
    box.turned = g.turned;
    g.falling = { box, y: crane.y, v: 0, to: splash ? -box.h - 0.2 : y, splash };
    say("");
    refresh();
  }

  function refuse(why) {
    Sound.no();
    say(why, true);
  }

  function land({ box, to, splash }) {
    g.falling = null;
    const size = box.w * box.h * box.d;
    if (splash) {
      Sound.splash();
      burst(box, 0.1, 26, "~o.'", [INK.water, INK.shore], 5);
      say(`Splash! The ${KINDS[box.kind].name.toLowerCase()} sank.`, true);
    } else {
      box.y = to;
      g.world.add(box);
      Sound.thud(size);
      burst(box, to + 0.1, 6 + size, ".,'", [INK.wall], 1.6);
      if (!calm.matches) g.shake = Math.min(0.5, 0.08 + size * 0.03);
      topple(g.world.settle());
      const got = g.world.collectStars();
      for (const s of got)
        burst({ x: s.x, z: s.z, w: 1, d: 1 }, s.y + 0.5, 30, "*+.'", [INK.star, INK.shine], 5);
      if (got.length) Sound.star();
      if (g.world.stars.length && g.world.allStars()) win();
      else if (got.length) say("Got one! Keep going.");
    }
    keepFree();
    if (!g.won) nextBox();
    refresh();
  }

  // Swap to a kind that is still in the kit, or say what to do when it is empty.
  function nextBox() {
    if (g.left[g.kind]) return;
    const kind = g.kinds.find((k) => g.left[k]);
    if (kind) {
      g.kind = kind;
      g.turned = false;
    } else if (g.world.boxes.length) {
      say("Out of boxes. Pick one back up, or start over.", true);
    } else {
      say("Out of boxes. Start over to try again.", true);
    }
  }

  function win() {
    g.won = true;
    save.open = Math.max(save.open, Math.min(g.level + 1, LEVELS.length - 1));
    store();
    Sound.win();
    say(g.level + 1 < LEVELS.length ? "You did it!" : "You reached every star in the world!");
  }

  function onward() {
    if (g.level + 1 < LEVELS.length) startLevel(g.level + 1);
    else startFree();
  }

  function grab() {
    if (g.falling || g.won) return;
    const { box, blocked } = g.world.pickupAt(g.cell.x, g.cell.z);
    if (!box) return refuse("No box there to pick up.");
    if (blocked) return refuse("Something is resting on that box.");
    g.world.remove(box);
    g.left[box.kind]++;
    g.kind = box.kind;
    g.turned = box.turned;
    crane.y = box.y;
    say("");
    Sound.tick();
    topple(g.world.settle());
    keepFree();
    refresh();
  }

  function restart() {
    if (g.mode === "stars") return startLevel(g.level);
    if (g.world.boxes.length && performance.now() > g.sureUntil) {
      g.sureUntil = performance.now() + 4000;
      return refuse("This clears everything you built. Press again if you mean it.");
    }
    save.boxes = [];
    store();
    startFree();
  }

  function pick(kind) {
    if (!kind || kind === g.kind) return;
    g.kind = kind;
    Sound.tick();
    refresh();
  }

  function turn() {
    g.turned = !g.turned;
    Sound.tick();
    refresh();
  }

  function repaint() {
    g.paint = ((g.paint ?? LOOKS[g.kind].paint) + 1) % PAINTS.length;
    Sound.tick();
    refresh();
  }

  function mute() {
    save.sound = Sound.on = !Sound.on;
    store();
    refresh();
  }

  function setCell(x, z) {
    if (x === g.cell.x && z === g.cell.z) return;
    g.cell = { x, z };
    updateGuide();
  }

  // Keep the aim independent of the footprint so X can reach the edges
  // even when the crane holds a wide box or the kit is empty.
  function nudge(right, away) {
    const yaw = view.overhead ? 0 : view.yawTo;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const dx = right * c - away * s, dz = -right * s - away * c;
    if (Math.abs(dx) > Math.abs(dz)) setCell(clamp(g.cell.x + Math.sign(dx), 0, N - 1), g.cell.z);
    else setCell(g.cell.x, clamp(g.cell.z + Math.sign(dz), 0, N - 1));
  }

  // --------------------------------------------------------- things in motion

  function burst(box, y, count, chars, inkList, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      g.bits.push({
        p: [box.x + Math.random() * box.w, y, box.z + Math.random() * box.d],
        v: [Math.cos(a) * s * 0.6, s * (0.4 + Math.random()), Math.sin(a) * s * 0.6],
        ch: chars[(Math.random() * chars.length) | 0],
        ink: inkList[(Math.random() * inkList.length) | 0],
        life: 0.5 + Math.random() * 0.7,
      });
    }
  }

  function smash(part) {
    const { box, c } = part;
    const chars = LOOKS[box.kind].faces.join("") + "/\\-#";
    const at = { x: c[0] - box.w / 2, z: c[2] - box.d / 2, w: box.w, d: box.d };
    burst(at, Math.max(0.2, c[1]), 14 + box.w * box.h * box.d * 4, chars, [boxInk + box.paint * 4 + 1, boxInk + box.paint * 4 + 3], 5);
    Sound.crash();
    if (!calm.matches) g.shake = 0.5;
  }

  // Start each fallen group leaning over the edge it lost its balance on.
  function topple(groups) {
    let count = 0;
    for (const { boxes, pivot, dir } of groups) {
      count += boxes.length;
      const d = dir[0] || dir[1] ? dir : [1, 0];
      g.toppling.push({
        pivot,
        axis: [d[1], 0, -d[0]],
        angle: 0,
        speed: 0.5,
        parts: boxes.map((box) => {
          const c = [box.x + box.w / 2, box.y + box.h / 2, box.z + box.d / 2];
          return { box, from: c, c, v: null };
        }),
      });
    }
    if (count) say(count === 1 ? "It toppled!" : `${count} boxes toppled!`, true);
  }

  // Rotate a vector around a level axis.
  function spin(v, axis, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const d = (axis[0] * v[0] + axis[2] * v[2]) * (1 - c);
    return [
      v[0] * c - axis[2] * v[1] * s + axis[0] * d,
      v[1] * c + (axis[2] * v[0] - axis[0] * v[2]) * s,
      v[2] * c + axis[0] * v[1] * s + axis[2] * d,
    ];
  }

  function corners(c, w, h, d, axis, angle) {
    const out = [];
    for (let i = 0; i < 8; i++) {
      let v = [(i & 1 ? w : -w) / 2, (i & 2 ? h : -h) / 2, (i & 4 ? d : -d) / 2];
      if (axis) v = spin(v, axis, angle);
      out.push([c[0] + v[0], c[1] + v[1], c[2] + v[2]]);
    }
    return out;
  }

  const partCorners = (group, p) => corners(p.c, p.box.w, p.box.h, p.box.d, group.axis, group.angle);

  function moveToppling(dt) {
    for (const t of g.toppling) {
      if (!t.loose) t.speed += (2.5 + 9 * Math.sin(t.angle)) * dt;
      t.angle += t.speed * dt;
      for (const p of t.parts) {
        if (t.loose) {
          p.v[1] -= 22 * dt;
          p.c = p.c.map((x, i) => x + p.v[i] * dt);
        } else {
          const r = spin(p.from.map((x, i) => x - t.pivot[i]), t.axis, t.angle);
          p.c = r.map((x, i) => x + t.pivot[i]);
        }
      }
      const low = Math.min(...t.parts.flatMap((p) => partCorners(t, p).map((c) => c[1])));
      if (!t.loose && (t.angle > 1.1 || low < 0)) {
        t.loose = true;
        for (const p of t.parts) {
          const r = p.c.map((x, i) => x - t.pivot[i]);
          p.v = [-t.axis[2] * r[1] * t.speed, (t.axis[2] * r[0] - t.axis[0] * r[2]) * t.speed, t.axis[0] * r[1] * t.speed];
        }
      }
      // Loose boxes break on the floor or on whatever they hit.
      if (t.loose)
        t.parts = t.parts.filter((p) => {
          const hit = p.c[1] < 0.5 || g.world.at(...p.c.map(Math.floor));
          if (hit) smash(p);
          return !hit;
        });
    }
    g.toppling = g.toppling.filter((t) => t.parts.length);
  }

  function moveBits(dt) {
    for (const b of g.bits) {
      b.life -= dt;
      b.v[1] -= 14 * dt;
      b.p = b.p.map((x, i) => x + b.v[i] * dt);
      if (b.p[1] < 0.05) {
        b.p[1] = 0.05;
        b.v = [b.v[0] * 0.5, -b.v[1] * 0.35, b.v[2] * 0.5];
      }
    }
    g.bits = g.bits.filter((b) => b.life > 0);
  }

  function step(dt) {
    g.time += dt;
    g.shake = Math.max(0, g.shake - dt * 1.6);
    if (g.falling) {
      const f = g.falling;
      f.v += 60 * dt;
      f.y = Math.max(f.to, f.y - f.v * dt);
      if (f.y <= f.to) land(f);
    }
    moveToppling(dt);
    moveBits(dt);

    const box = heldBox();
    const highest = g.world.height();
    const ease = (rate) => 1 - Math.exp(-rate * dt);
    crane.x += (box.x + box.w / 2 - crane.x) * ease(18);
    crane.z += (box.z + box.d / 2 - crane.z) * ease(18);
    // Moving the aim must not change the framing under the pointer.
    const clearance = Math.max(4, highest + box.h + 0.8);
    crane.y += (clearance - crane.y) * ease(9);
    // Leave room for the hook above tall builds without moving the pivot.
    view.top += (Math.max(H, clearance + box.h + 1) - view.top) * ease(4);
    const follow = calm.matches ? 1 : ease(12);
    view.yaw += (view.yawTo - view.yaw) * follow;
    view.pitch += (view.pitchTo - view.pitch) * follow;
  }

  // ---------------------------------------------------------------- drawing

  // Corner numbers are bits: 1 = far x, 2 = up, 4 = far z.
  const FACES = [
    { axis: 1, at: [2, 3, 7, 6] },
    { axis: 1, at: [0, 1, 5, 4] },
    { axis: 0, at: [0, 4, 6, 2] },
    { axis: 0, at: [1, 5, 7, 3] },
    { axis: 2, at: [0, 1, 3, 2] },
    { axis: 2, at: [4, 5, 7, 6] },
  ];
  const middle = (pts) => [0, 1, 2].map((i) => pts.reduce((s, p) => s + p[i], 0) / pts.length);

  function drawBox(pts, box, selected = false) {
    const look = LOOKS[box.kind];
    const centre = middle(pts);
    const base = boxInk + box.paint * 4;
    for (const face of FACES) {
      const p = face.at.map((i) => pts[i]);
      const m = middle(p);
      const facing = view.overhead ? m[1] - centre[1] :
        [0, 1, 2].reduce((s, i) => s + (m[i] - centre[i]) * (screen.eye[i] - m[i]), 0);
      if (facing <= 0) continue;
      const tone = face.axis === 1 ? 0 : face.axis === 0 ? 1 : 2;
      const c = code(look.faces[tone]);
      screen.quad(p, 1, 1, () => c, base + tone, selected ? TINT.pick : boxPaper + box.paint * 3 + tone);
      for (let i = 0; i < 4; i++) screen.line(p[i], p[(i + 1) % 4], selected ? INK.pick : base + 3,
        selected ? { ch: code("#"), paper: TINT.pick, lift: 0.65 } : undefined);
    }
  }

  function standing(box, y = box.y) {
    return corners([box.x + box.w / 2, y + box.h / 2, box.z + box.d / 2], box.w, box.h, box.d);
  }

  function drawRoom() {
    const { world } = g;
    const slosh = calm.matches ? 0 : g.time;
    for (let z = 0; z < N; z++)
      for (let x = 0; x < N; x++) {
        const wet = world.isWater(x, z);
        const wave = (u, v) =>
          Math.sin((x + u) * 2.3 + slosh * 1.4) + Math.sin((z + v) * 3.1 - slosh + (x + u)) > 0.1 ? 126 : 32;
        const p = square(x, 0, z);
        screen.quad(p, 1, 1, wet ? wave : () => 32, INK.water);
        if (wet) {
          if (x && !world.isWater(x - 1, z)) screen.line(p[0], p[3], INK.shore);
          if (x < N - 1 && !world.isWater(x + 1, z)) screen.line(p[1], p[2], INK.shore);
          if (z && !world.isWater(x, z - 1)) screen.line(p[0], p[1], INK.shore);
          if (z < N - 1 && !world.isWater(x, z + 1)) screen.line(p[3], p[2], INK.shore);
        }
      }
    // A straight-down grid makes it possible to count the span of a plank.
    if (view.overhead) {
      for (let i = 0; i <= N; i++) {
        const every = i === 0 || i === N ? 1 : 2;
        screen.line([i, 0, 0], [i, 0, N], INK.grid, { ch: code("|"), every });
        screen.line([0, 0, i], [N, 0, i], INK.grid, { ch: code("-"), every });
      }
      for (let z = 0; z <= N; z++)
        for (let x = 0; x <= N; x++) screen.dot([x, 0, z], "+", INK.wall, 0.4);
      return;
    }
    // Mark the corners where four dry squares meet.
    for (let z = 1; z < N; z++)
      for (let x = 1; x < N; x++) {
        const dry = [[x, z], [x - 1, z], [x, z - 1], [x - 1, z - 1]].every(([a, b]) => !world.isWater(a, b));
        if (dry) screen.dot([x, 0, z], "+", INK.grid, 0.1);
      }

    const e = screen.eye;
    const walls = [];
    if (e[0] > 0) walls.push([[0, 0], [0, N]]);
    if (e[0] < N) walls.push([[N, 0], [N, N]]);
    if (e[2] > 0) walls.push([[0, 0], [N, 0]]);
    if (e[2] < N) walls.push([[0, N], [N, N]]);
    for (const [a, b] of walls) {
      for (const [x, z] of [a, b]) screen.line([x, 0, z], [x, H, z], INK.wall);
      screen.line([a[0], H, a[1]], [b[0], H, b[1]], INK.wall);
    }
    for (const [a, b] of [[[0, 0], [N, 0]], [[N, 0], [N, N]], [[N, N], [0, N]], [[0, N], [0, 0]]])
      screen.line([a[0], 0, a[1]], [b[0], 0, b[1]], INK.wall);

    // Height marks up the left-hand edge, with a star beside heights that need one.
    const left = [[0, 0], [N, 0], [N, N], [0, N]]
      .map(([x, z]) => ({ x, z, at: screen.project([x, H, z]) }))
      .sort((p, q) => p.at.x - q.at.x)[0];
    const col = Math.floor(left.at.x) - 4;
    // At steep angles several heights can share an ASCII row. Prefer stars.
    const marks = new Map();
    for (let y = 1; y <= H; y++) {
      const wanted = world.stars.some((s) => !s.got && s.y + 1 === y);
      const row = Math.floor(screen.project([left.x, y - 0.5, left.z]).y);
      if (!marks.get(row)?.wanted) marks.set(row, { y, wanted });
    }
    for (const [row, { y, wanted }] of marks) {
      const label = (wanted ? "*" : " ") + String(y).padStart(2);
      for (let i = 0; i < label.length; i++)
        screen.put(col + i, row, 1, code(label[i]), wanted ? INK.star : INK.wall);
    }
  }

  function square(x, y, z) {
    return [[x, y, z], [x + 1, y, z], [x + 1, y, z + 1], [x, y, z + 1]];
  }

  function drawStar(s) {
    // Keep the target on the build surface as the tower grows beneath it.
    const floor = g.world.topAt(s.x, s.z);
    const base = [s.x + 0.5, floor, s.z + 0.5];
    const p = square(s.x, floor + 0.04, s.z);
    if (!view.overhead || (!floor && !g.world.isWater(s.x, s.z)))
      screen.quad(p, 1, 1, () => code("."), INK.star, TINT.star);
    for (let i = 0; i < 4; i++)
      screen.line(p[i], p[(i + 1) % 4], INK.star, { lift: 0.45, paper: TINT.star });
    if (view.overhead) return;

    // Swing around the camera's up axis so the star stays visible when tilted.
    const spinBy = calm.matches ? 0 : Math.sin(g.time * 2.2 + s.x) * 0.9;
    const c = [s.x + 0.5, s.y + 0.5 + (calm.matches ? 0 : Math.sin(g.time * 2 + s.z) * 0.08), s.z + 0.5];
    const across = screen.right.map((v, i) => v * Math.cos(spinBy) - screen.fwd[i] * Math.sin(spinBy));
    const tip = (i) => {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 0.38 : 0.92;
      return c.map((v, j) => v + r * (Math.cos(a) * across[j] + Math.sin(a) * screen.up[j]));
    };
    const mid = screen.project(c);
    for (let i = 0; i < 10; i++) {
      const a = screen.project(tip(i)), b = screen.project(tip(i + 1));
      if (mid && a && b) screen.tri(mid, a, b, [0, 0], [0, 0], [0, 0], () => 42, i % 2 ? INK.shine : INK.star);
    }
    if (s.y > floor) screen.line([c[0], s.y, c[2]], base, INK.star, { ch: code(":"), paper: TINT.star });
    screen.text(base, "[*]", INK.star, 1.4, TINT.star);
  }

  // Plan view flattens every height into one square. Keep the star above
  // the crosshair and the surface height or pickup key below it.
  function drawTopLabels() {
    const { box } = g.guide.pickup;
    const compact = screen.cam.topScale < 3.5;
    const { x, z } = g.cell;
    const active = !g.won && !g.falling;
    if (!compact && g.world.boxes.length) {
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const b = g.world.topBoxAt(i, j);
          if (!b || (active && i === x && j === z)) continue;
          const height = b.y + b.h;
          screen.text([i + 0.5, height, j + 0.77], String(height), boxInk + b.paint * 4 + 3, H + 2, boxPaper + b.paint * 3);
        }
      }
    }
    for (const s of g.world.stars) {
      if (s.got) continue;
      const aimed = active && s.x === x && s.z === z;
      const label = compact && aimed ? "*" : `*${s.y + 1}*`;
      screen.text([s.x + (compact && aimed ? 0.18 : 0.5), s.y, s.z + (compact ? 0.5 : 0.24)], label, INK.star, H + 3, TINT.star);
    }
    if (box && active)
      screen.text([x + (compact ? 0.83 : 0.5), box.y + box.h, z + (compact ? 0.5 : 0.77)], compact ? "X" : "[X]", INK.pick, H + 3, TINT.pick);
  }

  function drawCrane(box) {
    const { w, h, d } = box;
    const { x, y, z } = crane;
    drawBox(corners([x, y + h / 2, z], w, h, d), box);

    const hook = [x, y + h + 0.9, z];
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
      screen.line([x + (sx * w) / 2, y + h, z + (sz * d) / 2], hook, INK.cable);
    screen.line(hook, [x, y + h + 30, z], INK.cable, { ch: 124 });
    screen.text(hook, "(J)", INK.cable, 0.6);
  }

  function drawGuide() {
    if (g.won) return;
    if (g.falling) return drawBox(standing(g.falling.box, g.falling.y), g.falling.box);
    const { box, preview, trouble, pickup } = g.guide;
    const { x, z } = g.cell;
    if (pickup.box && !view.overhead) {
      const b = pickup.box;
      // Put the pickup key on the visible side of the very box X would lift.
      const face = [b.x + b.w / 2, b.y + b.h / 2, b.z + b.d / 2];
      const side = Math.abs(screen.fwd[0]) * b.d > Math.abs(screen.fwd[2]) * b.w ? 0 : 2;
      face[side] -= Math.sign(screen.fwd[side]) * (side === 0 ? b.w : b.d) / 2;
      screen.text(face, "[X]", INK.pick, 0.8, TINT.pick);
    }
    if (!preview) {
      if (!pickup.box) screen.text([x + 0.5, 0, z + 0.5], "[+]", INK.ghost, 1.6, TINT.ghost);
      return;
    }
    if (!view.overhead) drawCrane(box);

    // Stamp each square at the actual landing plane. Hatch the contacts,
    // leaving the gaps open so water and lower boxes remain visible.
    const ink = trouble ? INK.alarm : INK.ghost;
    const paper = trouble ? TINT.alarm : TINT.ghost;
    const y = preview.y + 0.08;
    for (const [i, j] of footprint(box)) {
      const contact = preview.supports.some(([a, b]) => a === i && b === j);
      const p = square(i, y, j);
      if (contact) screen.quad(p, 1, 1, (u, v, cx, cy) => (cx + cy) % 2 ? code(":") : 32, ink, paper);
      for (let k = 0; k < 4; k++) screen.line(p[k], p[(k + 1) % 4], ink, { paper, lift: 0.55 });
      if (i !== x || j !== z) screen.text([i + 0.5, y, j + 0.5], contact ? "+" : "o", ink, 1.6, paper);
    }
    const mark = trouble ? "!" : "+";
    screen.text([x + 0.5, y, z + 0.5], view.overhead && screen.cam.topScale < 3.5 ? mark : `[${mark}]`, ink, 1.8, paper);
    if (view.overhead) return;

    const p = standing(box, preview.y);
    for (const [a, b] of [[2, 3], [3, 7], [7, 6], [6, 2]])
      screen.line(p[a], p[b], ink, { every: 2, paper });
    for (const [a, b] of [[0, 2], [1, 3], [4, 6], [5, 7]])
      screen.line(p[a], p[b], ink, { ch: code(":"), paper });
    if (trouble) screen.text([crane.x, crane.y - 0.6, crane.z], ` ${trouble.toLowerCase()} `, ink, 30, paper);
  }

  function aim() {
    const cam = screen.cam;
    cam.yaw = view.yaw;
    cam.pitch = view.pitch;
    cam.dist = screen.orbitDistance(N / Math.SQRT2, view.top, 8, 3.5) * view.zoom;
    cam.shiftY = 1.5; // leave space for the level hint
    const room = Math.max(1, Math.min((screen.cols - 4) / screen.aspect, screen.rows - 7));
    cam.topScale = view.overhead ? room / (N * view.topZoom) : 0;
    if (g.shake) cam.shiftY += Math.sin(g.time * 60) * g.shake * 2;
  }

  function draw() {
    aim();
    screen.begin();
    drawRoom();
    const selected = !g.falling && !g.won && g.guide.pickup.box;
    for (const b of g.world.boxes) drawBox(standing(b), b, b === selected);
    for (const t of g.toppling) for (const p of t.parts) drawBox(partCorners(t, p), p.box);
    for (const s of g.world.stars) if (!s.got) drawStar(s);
    drawGuide();
    for (const b of g.bits) screen.dot(b.p, b.ch, b.ink);
    if (view.overhead) drawTopLabels();
    screen.flush();
  }

  // ------------------------------------------------------------- side panel

  function say(words, bad = false) {
    $("note").textContent = words;
    $("note").classList.toggle("bad", bad);
  }

  function starGuide(aligned, height, trouble, hits = []) {
    if (hits.length) return hits.length === 1 ? "Reaches the star!" : `Reaches ${hits.length} stars!`;
    if (!aligned.length) return "Off target";
    if (trouble) return "Aligned";
    const above = aligned.filter((s) => s.y >= height);
    if (!above.length) return "Above the star";
    const short = Math.min(...above.map((s) => s.y + 1)) - height;
    return `Aligned, ${short} short`;
  }

  // Only run the balance trial when the aim, piece or build changes.
  // The ASCII markers and the readout use the same result.
  function updateGuide() {
    const pickup = g.world.pickupAt(g.cell.x, g.cell.z);
    const box = heldBox();
    const ready = !g.falling && !g.won;
    const preview = ready && g.left[g.kind] ? g.world.preview(box) : null;
    const trouble = preview?.splash ? "Will sink" : preview?.tooHigh ? "Too high" : preview?.tips ? "Will tip" : "";
    g.guide = { box, preview, trouble, pickup };

    let landing = g.won ? "All stars reached!" : g.falling ? "Dropping..." : `No ${box.kind}s left`;
    let alignment = "";
    if (preview) {
      const area = box.w * box.d;
      const height = preview.y + box.h;
      const count = `${preview.supports.length}/${area}`;
      const support = area > 1 ? ` on ${count} squares` : "";
      landing = trouble ? `[!] ${trouble}` : `[+] Supported${support} · Height ${height}`;
      if (trouble && area > 1 && !preview.tooHigh) landing += ` · ${count} supported`;
      if (g.mode === "stars") alignment = `[*] ${starGuide(preview.aligned, height, trouble, preview.hits)}`;
    } else if (ready && pickup.box) {
      // An empty kit is often when players most need to diagnose a miss.
      const b = pickup.box;
      alignment = `[*] ${starGuide(g.world.starsInFootprint(b), b.y + b.h)}`;
    }

    let action = "Aim to pick up the top box";
    if (pickup.box) {
      const b = pickup.box;
      const name = KINDS[b.kind].name;
      action = pickup.blocked ? `${name} blocked. Remove top boxes first.` : `Pick up ${name} at height ${b.y + b.h}`;
    }
    $("landing").classList.toggle("bad", !!trouble);
    $("pickup").classList.toggle("target", ready && !!pickup.box);
    // Avoid repeating identical live announcements as the pointer crosses the floor.
    for (const [id, value] of [["landing", landing], ["alignment", alignment], ["pickup", ready ? `[X] ${action}` : ""]]) {
      if ($(id).textContent !== value) $(id).textContent = value;
    }
  }

  function refresh() {
    const stars = g.mode === "stars";
    $("mode-stars").setAttribute("aria-pressed", stars);
    $("mode-free").setAttribute("aria-pressed", !stars);
    $("prev").hidden = $("next").hidden = !stars;
    $("prev").disabled = g.level === 0;
    $("next").disabled = g.level >= save.open;
    if (stars) {
      const got = g.world.stars.filter((s) => s.got).length;
      $("title").textContent = `${g.level + 1}. ${LEVELS[g.level].name}`;
      $("tally").textContent = `Stars ${got} of ${g.world.stars.length}`;
    } else {
      $("title").textContent = "Build anything";
      $("tally").textContent = `Height ${g.world.height()}  Boxes ${g.world.boxes.length}  Best ${save.best}`;
    }
    $("onward").hidden = !g.won;
    $("onward").textContent = g.level + 1 < LEVELS.length ? "Next level" : "Build anything";
    $("mute").firstChild.textContent = `Sound: ${Sound.on ? "on" : "off"}`;
    const long = KINDS[g.kind].w !== KINDS[g.kind].d;
    $("orientation").textContent = long ? (g.turned ? "Top view ^v" : "Top view <->") : "";

    const kit = $("kit");
    if (kit.dataset.kinds !== g.kinds.join()) {
      kit.dataset.kinds = g.kinds.join();
      kit.replaceChildren(
        ...g.kinds.map((kind, i) => {
          const b = document.createElement("button");
          b.type = "button";
          for (const [cls, words] of [["key", i + 1], ["icon", LOOKS[kind].icon], ["name", KINDS[kind].name],
            ["base", ""], ["height", KINDS[kind].h], ["left", ""]]) {
            const s = document.createElement("span");
            s.className = cls;
            s.textContent = words;
            b.append(s);
          }
          b.addEventListener("click", () => pick(kind));
          return b;
        })
      );
    }
    g.kinds.forEach((kind, i) => {
      const b = kit.children[i];
      const n = g.left[kind];
      const { w, d, h } = makeBox(kind, 0, 0, g.turned);
      b.title = `${w} wide, ${d} deep, ${h} tall`;
      b.setAttribute("aria-pressed", kind === g.kind);
      b.setAttribute("aria-label", `${i + 1}. ${KINDS[kind].name}, ${b.title}, ${n === Infinity ? "unlimited" : n + " left"}`);
      b.classList.toggle("none", !n);
      b.querySelector(".base").textContent = `${w}x${d}`;
      b.querySelector(".left").textContent = n === Infinity ? "∞" : `x${n}`;
      b.querySelector(".icon").style.color = PAINTS[g.paint ?? LOOKS[kind].paint].css;
    });
    updateGuide();
  }

  // --------------------------------------------------------------- controls

  function topView(on) {
    view.overhead = on;
    $("top-view").setAttribute("aria-pressed", on);
  }

  function orbit(yaw, pitch) {
    if (view.overhead) topView(false);
    view.yawTo += yaw;
    view.pitchTo = clamp(view.pitchTo + pitch, 0.12, 1.35);
  }

  function zoom(amount) {
    const key = view.overhead ? "topZoom" : "zoom";
    view[key] = clamp(view[key] * Math.exp(amount), 0.5, 1.6);
  }

  function resetView() {
    topView(false);
    view.topZoom = 1;
    // Discard whole turns so the camera takes the short way home.
    const circle = Math.PI * 2;
    view.yaw -= Math.round((view.yaw - home.yaw) / circle) * circle;
    view.yawTo = home.yaw;
    view.pitchTo = home.pitch;
    view.zoom = home.zoom;
  }

  const KEYS = {
    arrowleft: () => nudge(-1, 0), a: () => nudge(-1, 0),
    arrowright: () => nudge(1, 0), d: () => nudge(1, 0),
    arrowup: () => nudge(0, 1), w: () => nudge(0, 1),
    arrowdown: () => nudge(0, -1), s: () => nudge(0, -1),
    " ": () => (g.won ? onward() : drop()),
    enter: () => (g.won ? onward() : drop()),
    q: (repeat) => orbit(repeat ? -0.06 : -Math.PI / 4, 0),
    e: (repeat) => orbit(repeat ? 0.06 : Math.PI / 4, 0),
    i: (repeat) => orbit(0, repeat ? 0.03 : Math.PI / 12),
    k: (repeat) => orbit(0, repeat ? -0.03 : -Math.PI / 12),
    "-": () => zoom(0.12), "+": () => zoom(-0.12), "=": () => zoom(-0.12),
    "0": resetView, v: () => topView(!view.overhead),
    r: turn, x: grab, c: repaint, t: restart, m: mute,
  };
  const HOLDABLE = /^(arrow|[wasdqeik+=-]$)/;

  addEventListener("keydown", (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const key = ev.key.toLowerCase();
    // A button reached with Tab keeps its own Space and Enter.
    if ((key === " " || key === "enter") && ev.target.closest?.("button")) return;
    const act = KEYS[key] || (/^[1-9]$/.test(key) && (() => pick(g.kinds[key - 1])));
    if (!act) return;
    ev.preventDefault();
    if (!ev.repeat || HOLDABLE.test(key)) act(ev.repeat);
  });

  const buttons = {
    "mode-stars": () => g.mode === "stars" || startLevel(g.level),
    "mode-free": () => g.mode === "free" || startFree(),
    prev: () => startLevel(g.level - 1),
    next: () => startLevel(g.level + 1),
    drop, turn, grab, restart, mute, onward,
    paint: repaint,
    "orbit-left": KEYS.q, "orbit-right": KEYS.e,
    "tilt-up": KEYS.i, "tilt-down": KEYS.k,
    "zoom-out": KEYS["-"], "zoom-in": KEYS["+"], "reset-view": resetView, "top-view": KEYS.v,
  };
  for (const [id, act] of Object.entries(buttons)) $(id).addEventListener("click", () => act());
  // After a mouse click, hand the keyboard back to the game.
  document.addEventListener("click", (ev) => {
    if (ev.detail) ev.target.closest?.("button")?.blur();
  });

  // Follow the pointer's ray to the first box or floor square it meets.
  function cellUnder(ev) {
    const r = canvas.getBoundingClientRect();
    const cx = ((ev.clientX - r.left) / r.width) * (canvas.width / screen.cw);
    const cy = ((ev.clientY - r.top) / r.height) * (canvas.height / screen.ch);
    const { origin, direction } = screen.pickRay(cx, cy);
    if (screen.cam.topScale) {
      const x = Math.floor(origin[0]), z = Math.floor(origin[2]);
      return x >= 0 && z >= 0 && x < N && z < N ? { x, z } : null;
    }
    for (let t = 1; t < 200; t += 0.05) {
      const [x, y, z] = direction.map((v, i) => Math.floor(origin[i] + v * t));
      const inside = x >= 0 && z >= 0 && x < N && z < N;
      if (inside && y >= 0 && g.world.at(x, y, z)) return { x, z };
      if (y < 0) return inside ? { x, z } : null;
    }
    return null;
  }

  function point(ev) {
    const cell = cellUnder(ev);
    if (cell) setCell(cell.x, cell.z);
    return !!cell;
  }

  let press = null;
  canvas.addEventListener("pointerdown", (ev) => {
    if (press) return;
    press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, looking: false, button: ev.button };
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!press) return void point(ev);
    if (ev.pointerId !== press.id) return;
    const dx = ev.clientX - press.x, dy = ev.clientY - press.y;
    if (!press.looking && Math.hypot(dx, dy) < 6) return;
    press.looking = true;
    canvas.classList.add("looking");
    orbit(-dx * 0.008, dy * 0.006);
    press.x = ev.clientX;
    press.y = ev.clientY;
  });
  const release = (ev) => {
    if (!press || ev.pointerId !== press.id) return;
    const { looking, button } = press;
    press = null;
    canvas.classList.remove("looking");
    if (looking || ev.type !== "pointerup" || !point(ev)) return;
    if (button === 2) grab();
    else if (ev.pointerType !== "touch") drop(); // touch: tap aims, the button drops
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", release);
  canvas.addEventListener("contextmenu", (ev) => ev.preventDefault());
  canvas.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    zoom(ev.deltaY * 0.001);
  }, { passive: false });

  // ------------------------------------------------------------------- go

  function fit() {
    const r = canvas.getBoundingClientRect();
    if (r.width && r.height) screen.resize(r.width, r.height, devicePixelRatio || 1);
  }

  let before = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - before) / 1000);
    before = now;
    if (screen.cols) {
      step(dt);
      draw();
    }
    requestAnimationFrame(frame);
  }

  Sound.on = save.sound;
  save.open = clamp(save.open | 0, 0, LEVELS.length - 1);
  startLevel(save.open);
  new ResizeObserver(fit).observe(canvas);
  fit();
  requestAnimationFrame(frame);
})();
