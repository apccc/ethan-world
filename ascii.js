// A tiny 3D renderer whose pixels are typed characters.
// It keeps a grid of characters with a depth for each one, then prints the
// characters that changed onto a canvas.
(function (root) {
  "use strict";

  const code = (c) => c.charCodeAt(0);
  // Pull a depth (1 / distance) this many squares toward the eye, so marks win
  // over the surface they are drawn on but stay hidden behind other things.
  const closer = (w, lift) => w / Math.max(0.05, 1 - lift * w);
  const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';

  class Ascii {
    // inks: list of CSS colours. papers: list of CSS colours for the cell behind.
    constructor(canvas, inks, papers, paperFor) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.inks = inks;
      this.papers = papers;
      this.paperFor = paperFor; // (row) -> paper index for an empty cell
      // topScale is rows per square in the overhead view, or 0 for perspective.
      this.cam = { yaw: 0.6, pitch: 0.45, dist: 24, target: [0, 0, 0], shiftY: 0, topScale: 0 };
      this.cols = this.rows = 0;
    }

    resize(cssW, cssH, dpr) {
      const rowsWanted = Math.max(44, Math.min(78, cssH / 11));
      const size = Math.min(cssH / rowsWanted, cssW / 100 / 0.56); // at least 100 across
      this.ch = Math.max(8, Math.round(size * dpr));
      this.cw = Math.round(this.ch * 0.56);
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.cols = Math.ceil(this.canvas.width / this.cw);
      this.rows = Math.ceil(this.canvas.height / this.ch);
      this.aspect = this.ch / this.cw;
      this.focal = this.rows * 2.6;
      const n = this.cols * this.rows;
      this.chars = new Uint8Array(n);
      this.ink = new Uint8Array(n);
      this.paper = new Uint8Array(n);
      this.depth = new Float32Array(n); // 1 / distance, bigger is nearer
      this.shown = new Int32Array(n).fill(-1);
      this.makeAtlas();
    }

    makeAtlas() {
      const a = (this.atlas = document.createElement("canvas"));
      a.width = this.cw * 128;
      a.height = this.ch * this.inks.length;
      const g = a.getContext("2d");
      g.font = `600 ${this.ch * 0.9}px ${FONT}`;
      const squeeze = Math.min(1.1, (this.cw / g.measureText("M").width) * 1.02);
      g.textBaseline = "middle";
      g.textAlign = "center";
      this.inks.forEach((css, i) => {
        g.fillStyle = css;
        for (let c = 33; c < 127; c++) {
          g.save();
          g.beginPath();
          g.rect(c * this.cw, i * this.ch, this.cw, this.ch);
          g.clip();
          g.translate((c + 0.5) * this.cw, (i + 0.52) * this.ch);
          g.scale(squeeze, 1);
          g.fillText(String.fromCharCode(c), 0, 0);
          g.restore();
        }
      });
    }

    begin() {
      this.chars.fill(32);
      this.ink.fill(0);
      this.depth.fill(0);
      for (let y = 0; y < this.rows; y++)
        this.paper.fill(this.paperFor(y), y * this.cols, (y + 1) * this.cols);
      this.place();
    }

    // Fit the cylinder swept out by the room's corners during a full orbit.
    // Its radius is constant, so turning past a corner never changes the zoom.
    orbitDistance(radius, height, marginX, marginY) {
      const { pitch, target } = this.cam;
      const c = Math.cos(pitch), s = Math.sin(pitch);
      const fx = this.focal * this.aspect / Math.max(1, this.cols / 2 - marginX);
      const fy = this.focal / Math.max(1, this.rows / 2 - marginY);
      const top = height - target[1];
      // Across the screen, the widest silhouette is tangent to the cylinder.
      let dist = top * s + radius * Math.hypot(c, fx);
      // Vertically, check the near and far edges at the floor and ceiling.
      for (const y of [-target[1], top])
        for (const z of [-radius, radius])
          dist = Math.max(dist, y * s + z * c + Math.abs(y * c - z * s) * fy);
      return dist;
    }

    // Work out where the camera stands and which way it faces.
    place() {
      const { yaw, pitch, dist, target } = this.cam;
      this.midX = this.cols / 2;
      this.midY = this.rows / 2 + this.cam.shiftY;
      if (this.cam.topScale) {
        this.eye = [target[0], target[1] + dist, target[2]];
        this.fwd = [0, -1, 0];
        this.right = [1, 0, 0];
        this.up = [0, 0, -1];
        return;
      }
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      this.eye = [target[0] + dist * sy * cp, target[1] + dist * sp, target[2] + dist * cy * cp];
      this.fwd = [-sy * cp, -sp, -cy * cp];
      this.right = [cy, 0, -sy];
      this.up = [-sy * sp, cp, -cy * sp];
    }

    // World point -> { x, y } in cells, w = 1 / distance. null when behind us.
    project(p) {
      const dx = p[0] - this.eye[0], dy = p[1] - this.eye[1], dz = p[2] - this.eye[2];
      const z = dx * this.fwd[0] + dy * this.fwd[1] + dz * this.fwd[2];
      if (z < 0.5) return null;
      const w = 1 / z;
      const x = dx * this.right[0] + dz * this.right[2];
      const y = dx * this.up[0] + dy * this.up[1] + dz * this.up[2];
      const scale = this.cam.topScale || this.focal * w;
      return { x: this.midX + scale * this.aspect * x, y: this.midY - scale * y, w };
    }

    // Direction of the ray through a cell, for picking with the mouse.
    ray(cx, cy) {
      if (this.cam.topScale) return this.fwd;
      const a = (cx - this.midX) / (this.focal * this.aspect);
      const b = (this.midY - cy) / this.focal;
      return [0, 1, 2].map((i) => this.fwd[i] + this.right[i] * a + this.up[i] * b);
    }

    // Overhead rays start directly above each square and stay parallel.
    pickRay(cx, cy) {
      const scale = this.cam.topScale;
      const origin = scale ? [
        this.eye[0] + (cx - this.midX) / (scale * this.aspect),
        this.eye[1],
        this.eye[2] + (cy - this.midY) / scale,
      ] : this.eye;
      return { origin, direction: this.ray(cx, cy) };
    }

    put(x, y, w, ch, ink, paper) {
      if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
      const i = y * this.cols + x;
      if (w < this.depth[i]) return;
      this.depth[i] = w;
      this.chars[i] = ch;
      this.ink[i] = ink;
      if (paper !== undefined) this.paper[i] = paper;
    }

    // Fill a flat four-sided shape. shade(u, v) gives the character code, with
    // u and v running from 0 to uLen and 0 to vLen across the shape.
    quad(pts, uLen, vLen, shade, ink, paper) {
      const p = pts.map((q) => this.project(q));
      if (p.some((q) => !q)) return;
      const uv = [[0, 0], [uLen, 0], [uLen, vLen], [0, vLen]];
      this.tri(p[0], p[1], p[2], uv[0], uv[1], uv[2], shade, ink, paper);
      this.tri(p[0], p[2], p[3], uv[0], uv[2], uv[3], shade, ink, paper);
    }

    tri(a, b, c, ta, tb, tc, shade, ink, paper) {
      const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (Math.abs(area) < 1e-6) return;
      const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
      const x1 = Math.min(this.cols - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
      const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
      const y1 = Math.min(this.rows - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5;
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5;
          const wa = ((b.x - px) * (c.y - py) - (b.y - py) * (c.x - px)) / area;
          const wb = ((c.x - px) * (a.y - py) - (c.y - py) * (a.x - px)) / area;
          const wc = 1 - wa - wb;
          if (wa < 0 || wb < 0 || wc < 0) continue;
          const w = wa * a.w + wb * b.w + wc * c.w;
          if (w < this.depth[y * this.cols + x]) continue;
          const u = (wa * a.w * ta[0] + wb * b.w * tb[0] + wc * c.w * tc[0]) / w;
          const v = (wa * a.w * ta[1] + wb * b.w * tb[1] + wc * c.w * tc[1]) / w;
          const ch = shade(u, v, x, y);
          if (ch) this.put(x, y, w, ch, ink, paper);
        }
      }
    }

    // Draw a line, choosing characters that follow its slope.
    // opts: ch = always use this character, every = only each n-th cell,
    // lift = how many squares to pull it toward the eye, paper.
    line(p, q, ink, { ch = 0, every = 1, lift = 0.3, paper } = {}) {
      const a = this.project(p), b = this.project(q);
      if (!a || !b) return;
      const dx = b.x - a.x, dy = b.y - a.y;
      const slope = Math.atan2(Math.abs(dy) * this.ch, Math.abs(dx) * this.cw);
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
      const slash = dx * dy < 0 ? 47 : 92;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = Math.floor(a.x + dx * t);
        const fy = a.y + dy * t;
        const y = Math.floor(fy);
        const along = Math.abs(dy) > Math.abs(dx) ? y : x;
        if (every > 1 && along % every) continue;
        let c = ch;
        if (!c) {
          if (slope > 1.2) c = 124; // |
          else if (slope > 0.62) c = slash;
          else c = fy - y < 0.3 ? 39 : fy - y < 0.7 ? 45 : 95; // ' - _
        }
        this.put(x, y, closer(a.w + (b.w - a.w) * t, lift), c, ink, paper);
      }
    }

    // One character floating in the world.
    dot(p, ch, ink, lift = 0.3) {
      const a = this.project(p);
      if (a) this.put(Math.floor(a.x), Math.floor(a.y), closer(a.w, lift), code(ch), ink);
    }

    // Words pinned to a point in the world.
    text(p, str, ink, lift = 0.3, paper) {
      const a = this.project(p);
      if (!a) return;
      const x = Math.round(a.x - str.length / 2);
      for (let i = 0; i < str.length; i++)
        this.put(x + i, Math.floor(a.y), closer(a.w, lift), code(str[i]), ink, paper);
    }

    flush() {
      const { ctx, cw, ch, cols, rows } = this;
      for (let y = 0, i = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++, i++) {
          const key = this.chars[i] | (this.ink[i] << 8) | (this.paper[i] << 16);
          if (key === this.shown[i]) continue;
          this.shown[i] = key;
          ctx.fillStyle = this.papers[this.paper[i]];
          ctx.fillRect(x * cw, y * ch, cw, ch);
          if (this.chars[i] !== 32)
            ctx.drawImage(this.atlas, this.chars[i] * cw, this.ink[i] * ch, cw, ch, x * cw, y * ch, cw, ch);
        }
      }
    }
  }

  root.Ascii = Ascii;
})(this);
