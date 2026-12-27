// The rules of the world: where boxes land, what balances, what topples.
// No drawing in here, so test.js can run it on its own.
(function (root) {
  "use strict";

  const N = 9; // the floor is N x N squares
  const H = 10; // the walls are H squares tall
  const EPS = 1e-6;

  // The kit. Sizes are in squares: w = along x, h = up, d = along z.
  const KINDS = {
    cube: { name: "Cube", w: 1, h: 1, d: 1 },
    post: { name: "Post", w: 1, h: 3, d: 1 },
    plank: { name: "Plank", w: 3, h: 1, d: 1 },
    beam: { name: "Beam", w: 5, h: 1, d: 1 },
    slab: { name: "Slab", w: 3, h: 1, d: 3 },
    crate: { name: "Crate", w: 2, h: 2, d: 2 },
  };

  class World {
    // map: N strings of N characters. "~" is water, anything else is floor.
    // stars: list of [x, y, z] squares.
    constructor({ map = null, stars = [] } = {}) {
      this.water = [];
      for (let z = 0; z < N; z++)
        for (let x = 0; x < N; x++)
          this.water.push(!!map && map[z][x] === "~");
      this.stars = stars.map(([x, y, z]) => ({ x, y, z, got: false }));
      this.boxes = [];
      this.grid = new Map(); // "x,y,z" -> box
    }

    isWater(x, z) {
      return this.water[z * N + x];
    }

    at(x, y, z) {
      return this.grid.get(x + "," + y + "," + z) || null;
    }

    // Height of the topmost box surface on a square (0 = bare floor or water).
    topAt(x, z) {
      for (let y = H - 1; y >= 0; y--) if (this.at(x, y, z)) return y + 1;
      return 0;
    }

    topBoxAt(x, z) {
      const top = this.topAt(x, z);
      return top ? this.at(x, top - 1, z) : null;
    }

    // Aim at one square, but check the whole box for anything resting on it.
    pickupAt(x, z) {
      const box = this.topBoxAt(x, z);
      return { box, blocked: !!box && this.hasBoxOnTop(box) };
    }

    height() {
      return this.boxes.reduce((m, b) => Math.max(m, b.y + b.h), 0);
    }

    // Where a box would come to rest. splash = nothing but water under it.
    landing(box) {
      let y = 0;
      let dry = false;
      for (const [x, z] of footprint(box)) {
        y = Math.max(y, this.topAt(x, z));
        if (!this.isWater(x, z)) dry = true;
      }
      return { y, splash: y === 0 && !dry, tooHigh: y + box.h > H };
    }

    add(box) {
      this.boxes.push(box);
      for (const [x, z] of footprint(box))
        for (let y = box.y; y < box.y + box.h; y++)
          this.grid.set(x + "," + y + "," + z, box);
    }

    remove(box) {
      this.boxes = this.boxes.filter((b) => b !== box);
      for (const [x, z] of footprint(box))
        for (let y = box.y; y < box.y + box.h; y++)
          this.grid.delete(x + "," + y + "," + z);
    }

    hasBoxOnTop(box) {
      return footprint(box).some(([x, z]) => this.at(x, box.y + box.h, z));
    }

    starsInFootprint(box) {
      return this.stars.filter((s) => !s.got && s.x >= box.x && s.x < box.x + box.w &&
        s.z >= box.z && s.z < box.z + box.d);
    }

    // Distinguish a star in the drop path from one the box will actually reach.
    preview(box) {
      const landing = this.landing(box);
      const { y, splash, tooHigh } = landing;
      const cells = footprint(box);
      const supports = cells.filter(([x, z]) => y ? this.at(x, y - 1, z) : !this.isWater(x, z));
      const aligned = this.starsInFootprint(box);
      const tips = !splash && !tooHigh && !this.wouldHold(box, landing);
      const hits = splash || tooHigh || tips ? [] : aligned.filter((s) => y <= s.y && s.y < y + box.h);
      return { ...landing, tips, supports, aligned, hits };
    }

    // Try the real balance check on a copy so aiming never changes the build.
    wouldHold(box, { y, splash, tooHigh } = this.landing(box)) {
      if (splash || tooHigh) return false;
      const trial = Object.create(this);
      trial.boxes = this.boxes.slice();
      trial.grid = new Map(this.grid);
      trial.add({ ...box, y });
      return !trial.findToppling();
    }

    // Knock down whatever does not balance, until everything left does.
    // Returns the groups that fell.
    settle() {
      const fallen = [];
      let group;
      while ((group = this.findToppling())) {
        group.boxes.forEach((b) => this.remove(b));
        fallen.push(group);
      }
      return fallen;
    }

    // Slice the world at every height, top down. Each clump of boxes above the
    // slice must have its centre of weight over the squares holding it up.
    findToppling() {
      const levels = [...new Set(this.boxes.map((b) => b.y))].sort((a, b) => b - a);
      for (const level of levels) {
        for (const clump of this.clumpsFrom(level)) {
          if (!clump.some((b) => b.y === level)) continue; // checked higher up
          const members = new Set(clump);
          const corners = [];
          let pivotY = Infinity;
          for (const b of clump) {
            for (const [x, z] of footprint(b)) {
              const below = b.y > 0 ? this.at(x, b.y - 1, z) : null;
              const held = b.y === 0 ? !this.isWater(x, z) : below && !members.has(below);
              if (!held) continue;
              corners.push([x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]);
              pivotY = Math.min(pivotY, b.y);
            }
          }
          const centre = centreOfWeight(clump);
          if (!corners.length)
            return { boxes: clump, pivot: [centre[0], level, centre[1]], dir: [0, 0] };
          const edge = nearestInHull(convexHull(corners), centre);
          const dx = centre[0] - edge[0];
          const dz = centre[1] - edge[1];
          const off = Math.hypot(dx, dz);
          if (off > EPS)
            return { boxes: clump, pivot: [edge[0], pivotY, edge[1]], dir: [dx / off, dz / off] };
        }
      }
      return null;
    }

    // Boxes at or above a level, grouped by which rest on each other.
    clumpsFrom(level) {
      const todo = new Set(this.boxes.filter((b) => b.y >= level));
      const clumps = [];
      while (todo.size) {
        const first = todo.values().next().value;
        todo.delete(first);
        const clump = [first];
        for (let i = 0; i < clump.length; i++) {
          const b = clump[i];
          for (const [x, z] of footprint(b))
            for (const other of [this.at(x, b.y + b.h, z), this.at(x, b.y - 1, z)])
              if (other && todo.delete(other)) clump.push(other);
        }
        clumps.push(clump);
      }
      return clumps;
    }

    // Collect every star that now has a box in its square.
    collectStars() {
      const got = this.stars.filter((s) => !s.got && this.at(s.x, s.y, s.z));
      got.forEach((s) => (s.got = true));
      return got;
    }

    allStars() {
      return this.stars.every((s) => s.got);
    }
  }

  function footprint(b) {
    const cells = [];
    for (let z = b.z; z < b.z + b.d; z++)
      for (let x = b.x; x < b.x + b.w; x++) cells.push([x, z]);
    return cells;
  }

  function centreOfWeight(boxes) {
    let m = 0, cx = 0, cz = 0;
    for (const b of boxes) {
      const v = b.w * b.h * b.d;
      m += v;
      cx += v * (b.x + b.w / 2);
      cz += v * (b.z + b.d / 2);
    }
    return [cx / m, cz / m];
  }

  function cross(o, a, b) {
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  }

  // Andrew's monotone chain, counter-clockwise.
  function convexHull(points) {
    const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => {
      const out = [];
      for (const q of list) {
        while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
        out.push(q);
      }
      out.pop();
      return out;
    };
    return half(p).concat(half(p.reverse()));
  }

  // The point itself when it is inside the hull, else the closest edge point.
  function nearestInHull(hull, p) {
    let inside = true;
    let best = null;
    let bestD = Infinity;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i];
      const b = hull[(i + 1) % hull.length];
      if (cross(a, b, p) < 0) inside = false;
      const ex = b[0] - a[0], ez = b[1] - a[1];
      let t = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / (ex * ex + ez * ez);
      t = Math.max(0, Math.min(1, t));
      const q = [a[0] + ex * t, a[1] + ez * t];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < bestD) (bestD = d), (best = q);
    }
    return inside ? p : best;
  }

  // Make a box of a kind, turned a quarter if asked.
  function makeBox(kind, x, z, turned = false) {
    const k = KINDS[kind];
    return { kind, x, y: 0, z, w: turned ? k.d : k.w, h: k.h, d: turned ? k.w : k.d };
  }

  const api = { N, H, KINDS, World, makeBox, footprint };
  if (typeof module !== "undefined") module.exports = api;
  else root.Rules = api;
})(this);
