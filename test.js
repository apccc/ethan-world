// Run with: node test.js
"use strict";
const assert = require("node:assert");
const { test } = require("node:test");
const { Ascii } = require("./ascii.js");
const { N, H, KINDS, World, makeBox } = require("./world.js");
const LEVELS = require("./levels.js");

for (const [width, height] of [[1024, 600], [360, 640]]) {
  test(`the room stays centred and pickable through a full orbit at ${width}x${height}`, () => {
    const screen = new Ascii({ getContext: () => null });
    screen.makeAtlas = () => {}; // Only the projection needs testing.
    screen.resize(width, height, 1);
    const { cam, cols, rows } = screen;
    cam.target = [N / 2, H / 2, N / 2];
    const eps = 1e-8;
    for (const pitch of [0.12, 1.35]) {
      cam.pitch = pitch;
      cam.dist = screen.orbitDistance(N / Math.SQRT2, H, 8, 3.5);
      for (let degrees = 0; degrees <= 360; degrees += 5) {
        cam.yaw = degrees * Math.PI / 180;
        screen.place();
        if (degrees % 90 === 0) {
          const [dx, dz] = [[0, 1], [1, 0], [0, -1], [-1, 0], [0, 1]][degrees / 90];
          const radius = cam.dist * Math.cos(pitch);
          assert.ok(Math.abs(screen.eye[0] - N / 2 - radius * dx) < eps);
          assert.ok(Math.abs(screen.eye[2] - N / 2 - radius * dz) < eps);
        }
        const centre = screen.project(cam.target);
        assert.ok(Math.hypot(centre.x - cols / 2, centre.y - rows / 2) < eps);
        for (const x of [0, N]) for (const y of [0, H]) for (const z of [0, N]) {
          const p = screen.project([x, y, z]);
          assert.ok(Math.abs(p.x - centre.x) <= cols / 2 - 8 + eps);
          assert.ok(Math.abs(p.y - centre.y) <= rows / 2 - 3.5 + eps);
        }

        // Intersect the pointer ray with the floor at y = 0.
        const floor = screen.project([2.5, 0, 6.5]);
        const ray = screen.ray(floor.x, floor.y);
        const t = -screen.eye[1] / ray[1];
        assert.ok(Math.abs(screen.eye[0] + t * ray[0] - 2.5) < eps);
        assert.ok(Math.abs(screen.eye[2] + t * ray[2] - 6.5) < eps);
      }
    }
  });
}

// Drop a box the way the game does. Returns what fell over.
function drop(world, kind, x, z, turned) {
  const box = makeBox(kind, x, z, turned);
  assert.ok(x >= 0 && z >= 0 && x + box.w <= N && z + box.d <= N, `${kind} is off the floor`);
  const { y, splash, tooHigh, tips, hits } = world.preview(box);
  assert.ok(!tooHigh, `${kind} hits the ceiling`);
  if (splash) return "splash";
  box.y = y;
  world.add(box);
  const fallen = world.settle();
  assert.strictEqual(tips, fallen.length > 0, "the landing preview must match what happens");
  assert.deepStrictEqual(hits, world.collectStars(), "the preview must predict which stars are collected");
  return fallen.flatMap((g) => g.boxes.map((b) => b.kind)).sort();
}

test("a tower one square behind First star is off target even at the right height", () => {
  const w = new World(LEVELS[0]);
  for (let i = 0; i < 3; i++) {
    assert.deepStrictEqual(w.preview(makeBox("cube", 4, 3)).aligned, []);
    drop(w, "cube", 4, 3);
  }
  assert.strictEqual(w.height(), 3);
  assert.ok(!w.allStars());
  assert.deepStrictEqual(w.starsInFootprint(w.pickupAt(4, 3).box), []);
  for (let i = 0; i < 3; i++) {
    const { box, blocked } = w.pickupAt(4, 3);
    assert.ok(box && !blocked);
    w.remove(box);
    const next = w.preview(makeBox("cube", 4, 4));
    assert.deepStrictEqual(next.aligned, w.stars);
    assert.strictEqual(next.hits.length, i === 2 ? 1 : 0);
    drop(w, "cube", 4, 4);
  }
  assert.ok(w.allStars());
});

test("a river crossing shows which squares hold up the plank at landing height", () => {
  const w = new World(LEVELS[2]);
  const water = w.preview(makeBox("cube", 4, 4));
  assert.ok(water.splash && !water.tips);
  assert.deepStrictEqual(water.supports, []);
  assert.deepStrictEqual(water.hits, []);

  const plank = makeBox("plank", 3, 4);
  assert.deepStrictEqual(w.preview(plank).supports, [[3, 4], [5, 4]]);
  drop(w, "cube", 3, 4);
  drop(w, "cube", 3, 4);
  const leaning = w.preview(plank);
  assert.deepStrictEqual(leaning.supports, [[3, 4]]);
  assert.ok(leaning.tips);
  assert.deepStrictEqual(leaning.aligned, w.stars);
  assert.deepStrictEqual(leaning.hits, []);

  drop(w, "cube", 5, 4);
  drop(w, "cube", 5, 4);
  const before = structuredClone({ ...w });
  assert.deepStrictEqual(w.preview(plank), {
    y: 2, splash: false, tooHigh: false, tips: false,
    supports: [[3, 4], [5, 4]], aligned: w.stars, hits: w.stars,
  });
  assert.deepStrictEqual({ ...w }, before);
  assert.strictEqual(plank.y, 0);
});

test("turning a piece changes star alignment, and only reachable uncollected stars count", () => {
  const w = new World({ stars: [[4, 0, 3], [4, 0, 5], [5, 0, 4], [4, 1, 4]] });
  const [back, front, side, high] = w.stars;
  const across = makeBox("plank", 3, 4);
  assert.deepStrictEqual(w.preview(across).hits, [side]);
  const turned = w.preview(makeBox("plank", 4, 3, true));
  assert.deepStrictEqual(turned.aligned, [back, front, high]);
  assert.deepStrictEqual(turned.hits, [back, front]);
  drop(w, "plank", 3, 4);
  w.remove(w.topBoxAt(3, 4));
  assert.deepStrictEqual(w.preview(across).aligned, [high]);
  assert.deepStrictEqual(w.preview(across).hits, []);
});

test("pickup targets the top box and detects weight on its other end", () => {
  const w = new World();
  drop(w, "plank", 3, 4);
  drop(w, "cube", 5, 4);
  const [plank, cube] = w.boxes;
  const before = structuredClone({ ...w });
  assert.deepStrictEqual(w.pickupAt(2, 4), { box: null, blocked: false });
  assert.deepStrictEqual(w.pickupAt(3, 4), { box: plank, blocked: true });
  assert.deepStrictEqual(w.pickupAt(5, 4), { box: cube, blocked: false });
  assert.deepStrictEqual({ ...w }, before);
  w.remove(w.pickupAt(5, 4).box);
  assert.deepStrictEqual(w.pickupAt(3, 4), { box: plank, blocked: false });
});

test("boxes land on whatever is highest under them", () => {
  const w = new World();
  drop(w, "cube", 0, 0);
  drop(w, "post", 1, 0);
  assert.strictEqual(w.landing(makeBox("beam", 0, 0)).y, 3);
  assert.strictEqual(w.landing(makeBox("cube", 5, 5)).y, 0);
});

test("a plank balances on its middle but not on its end", () => {
  const w = new World();
  drop(w, "cube", 4, 4);
  assert.deepStrictEqual(drop(w, "plank", 3, 4), []);
  const v = new World();
  drop(v, "cube", 4, 4);
  assert.deepStrictEqual(drop(v, "plank", 4, 4), ["plank"]);
  assert.strictEqual(v.boxes.length, 1);
});

test("a weight on one end tips the plank and the weight", () => {
  const w = new World();
  drop(w, "cube", 4, 4);
  drop(w, "plank", 3, 4);
  // The support ends at x = 5. Weight sits at 4.75, 4.9, 5.0, then 5.07.
  for (let i = 0; i < 3; i++) assert.deepStrictEqual(drop(w, "cube", 5, 4), []);
  assert.deepStrictEqual(drop(w, "cube", 5, 4), ["cube", "cube", "cube", "cube", "plank"]);
});

test("taking away a counterweight can topple the rest", () => {
  const w = new World();
  drop(w, "cube", 4, 4);
  drop(w, "plank", 3, 4);
  drop(w, "cube", 3, 4);
  for (let i = 0; i < 4; i++) drop(w, "cube", 5, 4);
  assert.strictEqual(w.boxes.length, 7);
  w.remove(w.topBoxAt(3, 4));
  assert.strictEqual(w.settle().length, 1);
  assert.strictEqual(w.boxes.length, 1);
});

test("a bridge holds on two towers", () => {
  const w = new World();
  drop(w, "cube", 2, 4);
  drop(w, "cube", 6, 4);
  assert.deepStrictEqual(drop(w, "beam", 2, 4), []);
});

test("water swallows boxes and does not hold them up", () => {
  const w = new World({ map: LEVELS[3].map });
  assert.strictEqual(drop(w, "cube", 6, 4), "splash");
  assert.deepStrictEqual(drop(w, "plank", 4, 4), ["plank"]);
});

test("nothing can be built through the ceiling", () => {
  const w = new World({ stars: [[0, H - 1, 0]] });
  for (let i = 0; i < 3; i++) drop(w, "post", 0, 0);
  const post = w.preview(makeBox("post", 0, 0));
  assert.ok(post.tooHigh && !post.tips);
  assert.deepStrictEqual(post.hits, []);
  assert.deepStrictEqual(w.preview(makeBox("cube", 0, 0)).hits, w.stars);
  assert.strictEqual(w.height(), 9);
});

LEVELS.forEach((level, i) => {
  test(`level ${i + 1}, ${level.name}, can be won with its kit`, () => {
    const w = new World(level);
    const left = { ...level.kit };
    for (const kind of Object.keys(left)) assert.ok(KINDS[kind], `unknown box ${kind}`);
    for (const [x, y, z] of level.stars) assert.ok(x < N && y < H && z < N);
    for (const [kind, x, z, turned] of level.solution) {
      assert.ok(!w.allStars(), "the solution keeps going after the win");
      assert.ok(left[kind]-- > 0, `not enough: ${kind}`);
      assert.deepStrictEqual(drop(w, kind, x, z, turned), [], `${kind} at ${x},${z} fell`);
    }
    assert.ok(w.allStars(), "stars are left over");
  });
});

test("overhead picking stays on one square from floor to ceiling and back to orbit", () => {
  const screen = new Ascii({ getContext: () => null });
  screen.makeAtlas = () => {};
  screen.resize(706, 611, 1);
  const { cam } = screen;
  cam.target = [N / 2, H / 2, N / 2];
  cam.shiftY = 1.5;
  screen.place();
  const point = [2.5, 0, 6.5];
  const before = screen.project(point);
  const ray = screen.pickRay(before.x, before.y);
  assert.deepStrictEqual(ray.origin, screen.eye);
  assert.deepStrictEqual(ray.direction, screen.ray(before.x, before.y));

  cam.topScale = 4.5;
  screen.place();
  for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
    const cx = screen.cols / 2 + (x + 0.5 - N / 2) * cam.topScale * screen.aspect;
    const cy = screen.rows / 2 + cam.shiftY + (z + 0.5 - N / 2) * cam.topScale;
    const { origin, direction } = screen.pickRay(cx, cy);
    assert.deepStrictEqual(direction, [0, -1, 0]);
    assert.strictEqual(Math.floor(origin[0]), x);
    assert.strictEqual(Math.floor(origin[2]), z);
    for (let y = 0; y <= H; y++) {
      const p = screen.project([x + 0.5, y, z + 0.5]);
      assert.ok(Math.hypot(p.x - cx, p.y - cy) < 1e-8);
      assert.strictEqual(p.w, 1 / (origin[1] - y));
    }
  }
  cam.topScale = 0;
  screen.place();
  assert.deepStrictEqual(screen.project(point), before);
  assert.deepStrictEqual(screen.pickRay(before.x, before.y), ray);
});
