// Small made-up sounds, no audio files.
(function (root) {
  "use strict";

  let ctx = null;
  let on = true;

  // Browsers only allow sound after a key press or click, so start late.
  function ready() {
    if (!on) return false;
    const Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx) return false;
    ctx = ctx || new Ctx();
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }

  function fade(volume, start, length) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + length);
    g.connect(ctx.destination);
    return g;
  }

  function tone(from, to, length, volume, type = "sine", wait = 0) {
    const t = ctx.currentTime + wait;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    o.connect(fade(volume, t, length));
    o.start(t);
    o.stop(t + length);
  }

  function noise(cutoff, length, volume) {
    const t = ctx.currentTime;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(cutoff / 6, t + length);
    src.connect(filter);
    filter.connect(fade(volume, t, length));
    src.start(t);
  }

  root.Sound = {
    // Bigger boxes land with a deeper thud.
    thud(size) {
      if (!ready()) return;
      const pitch = 210 / Math.cbrt(size);
      tone(pitch, pitch * 0.5, 0.16, 0.35);
      noise(900, 0.07, 0.18);
    },
    crash() {
      if (!ready()) return;
      noise(2600, 0.5, 0.35);
      tone(120, 40, 0.4, 0.3, "triangle");
    },
    splash() {
      if (ready()) noise(1500, 0.6, 0.3);
    },
    tick() {
      if (ready()) tone(520, 420, 0.04, 0.05, "square");
    },
    no() {
      if (ready()) tone(170, 130, 0.14, 0.12, "square");
    },
    star() {
      if (!ready()) return;
      [660, 880, 1320].forEach((f, i) => tone(f, f, 0.25, 0.16, "triangle", i * 0.08));
    },
    win() {
      if (!ready()) return;
      [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.35, 0.16, "triangle", 0.25 + i * 0.1));
    },
    get on() {
      return on;
    },
    set on(v) {
      on = v;
    },
  };
})(this);
