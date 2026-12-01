const SFX = {
  ctx: null,
  master: null,
  noise: null,
  last: {},
  loops: {}
};

const SFX_GAP = { nyam: 0.6, pick: 0.05, hurt: 0.12, impact: 0.06, hit: 0.08, explode: 0.05, ui: 0.03 };

function soundOn() {
  return typeof settings === "undefined" || settings.volume > 0;
}

function sfxVolume() {
  if (SFX.master) SFX.master.gain.value = CONFIG.sound.volume * (typeof settings === "undefined" ? 1 : settings.volume / 100);
}

function sfxInit() {
  if (SFX.ctx) {
    if (SFX.ctx.state === "suspended") SFX.ctx.resume().catch(() => {});
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  SFX.ctx = new AC();
  if (window.speechSynthesis) speechSynthesis.getVoices();
  SFX.master = SFX.ctx.createGain();
  sfxVolume();
  SFX.master.connect(SFX.ctx.destination);
  const len = SFX.ctx.sampleRate;
  SFX.noise = SFX.ctx.createBuffer(1, len, SFX.ctx.sampleRate);
  const data = SFX.noise.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
}

function tone(type, from, to, dur, vol, delay = 0) {
  const c = SFX.ctx;
  const t = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g);
  g.connect(SFX.master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq, q = 1, delay = 0, kind = "lowpass") {
  const c = SFX.ctx;
  const t = c.currentTime + delay;
  const s = c.createBufferSource();
  s.buffer = SFX.noise;
  const f = c.createBiquadFilter();
  f.type = kind;
  f.frequency.setValueAtTime(freq, t);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f);
  f.connect(g);
  g.connect(SFX.master);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.02);
}

function formantVoice(steps, vol, pitch) {
  const c = SFX.ctx;
  const t = c.currentTime;
  const dur = steps[steps.length - 1][0];
  const o = c.createOscillator();
  o.type = "sawtooth";
  o.frequency.setValueAtTime(pitch * 1.08, t);
  o.frequency.linearRampToValueAtTime(pitch * 1.12, t + dur * 0.4);
  o.frequency.linearRampToValueAtTime(pitch * 0.86, t + dur);
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.linearRampToValueAtTime(vol * steps[0][4], t + 0.02);
  for (const [at, , , , amp] of steps.slice(1)) out.gain.linearRampToValueAtTime(vol * amp, t + at);
  out.gain.linearRampToValueAtTime(0.0001, t + dur + 0.04);
  const lip = c.createBiquadFilter();
  lip.type = "lowpass";
  lip.Q.value = 0.7;
  lip.frequency.setValueAtTime(steps[0][5], t);
  for (const [at, , , , , cut] of steps.slice(1)) lip.frequency.linearRampToValueAtTime(cut, t + at);
  const bands = [[1, 9, 1], [2, 12, 0.55], [3, 14, 0.25]].map(([k, q, g]) => {
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = q;
    f.frequency.setValueAtTime(steps[0][k], t);
    for (const st of steps.slice(1)) f.frequency.linearRampToValueAtTime(st[k], t + st[0]);
    const gg = c.createGain();
    gg.gain.value = g * 3;
    o.connect(f);
    f.connect(gg);
    gg.connect(lip);
    return f;
  });
  lip.connect(out);
  out.connect(SFX.master);
  o.start(t);
  o.stop(t + dur + 0.06);
  return bands;
}

function nyamVoice() {
  const vol = typeof settings === "undefined" ? 1 : settings.volume / 100;
  const synth = window.speechSynthesis;
  const voice = synth && synth.getVoices().find(v => /^ko/i.test(v.lang));
  if (voice) {
    const u = new SpeechSynthesisUtterance("냠");
    u.voice = voice;
    u.lang = voice.lang;
    u.pitch = 1.8;
    u.rate = 1.3;
    u.volume = Math.min(1, vol * 0.6);
    synth.speak(u);
    return;
  }
  formantVoice([
    [0.0, 260, 1700, 2600, 0.3, 700],
    [0.06, 280, 2100, 2900, 0.45, 900],
    [0.12, 780, 1250, 2600, 1, 3500],
    [0.22, 760, 1200, 2550, 1, 3500],
    [0.28, 300, 1000, 2400, 0.4, 600],
    [0.36, 250, 900, 2300, 0.2, 450]
  ], 0.2, 290 + Math.random() * 50);
}

const SFX_LIB = {
  ui: () => tone("square", 660, 880, 0.06, 0.08),
  buy: () => {
    tone("square", 520, 520, 0.07, 0.08);
    tone("square", 780, 780, 0.1, 0.08, 0.07);
  },
  grab: () => {
    tone("square", 180, 90, 0.08, 0.12);
    noise(0.05, 0.12, 2500, 2, 0, "bandpass");
  },
  throw: () => noise(0.22, 0.18, 900, 0.7, 0, "bandpass"),
  impact: () => {
    tone("sine", 140, 45, 0.18, 0.35);
    noise(0.12, 0.25, 700);
  },
  hit: () => noise(0.05, 0.08, 1800, 1, 0, "bandpass"),
  nyam: nyamVoice,
  creak: () => {
    tone("sawtooth", 260, 420, 0.12, 0.17);
    tone("sawtooth", 420, 230, 0.16, 0.17, 0.11);
    tone("square", 1300, 1100, 0.05, 0.05, 0.05);
  },
  clunk: () => {
    tone("square", 110, 55, 0.08, 0.18);
    noise(0.07, 0.16, 600);
    tone("square", 85, 45, 0.1, 0.2, 0.12);
    noise(0.09, 0.2, 450, 1, 0.12);
  },
  squeal: () => {
    tone("sine", 1700, 2500, 0.22, 0.13);
    tone("triangle", 1750, 2400, 0.22, 0.08, 0.01);
    noise(0.2, 0.1, 3200, 6, 0, "bandpass");
  },
  latch: () => {
    noise(0.03, 0.22, 3200, 3, 0, "bandpass");
    tone("square", 900, 600, 0.03, 0.06);
    noise(0.04, 0.25, 2200, 3, 0.08, "bandpass");
    tone("square", 160, 90, 0.08, 0.12, 0.08);
  },
  stomp: () => {
    tone("square", 95 + Math.random() * 20, 45, 0.09, 0.16);
    noise(0.06, 0.1, 400);
    tone("square", 1200 + Math.random() * 400, 900, 0.03, 0.025, 0.02);
  },
  hurt: () => {
    tone("sawtooth", 220, 90, 0.16, 0.15);
    noise(0.1, 0.12, 1200);
  },
  explode: () => {
    tone("sine", 110, 30, 0.45, 0.45);
    noise(0.5, 0.45, 900);
  },
  launch: () => tone("triangle", 300, 700, 0.1, 0.12),
  place: () => {
    tone("square", 260, 260, 0.04, 0.08);
    tone("square", 390, 390, 0.05, 0.08, 0.05);
  },
  press: () => {
    noise(0.12, 0.22, 500);
    tone("square", 120, 70, 0.12, 0.12);
  },
  pick: () => tone("triangle", 900 + Math.random() * 200, 1300, 0.05, 0.06),
  power: () => {
    tone("sawtooth", 200, 800, 0.35, 0.1);
    tone("square", 400, 1200, 0.35, 0.05);
  },
  alarm: () => {
    for (let i = 0; i < 3; i++) tone("square", 440, 330, 0.14, 0.1, i * 0.18);
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone("square", f, f, 0.16, 0.1, i * 0.13)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone("triangle", f, f * 0.98, 0.25, 0.14, i * 0.18))
};

function sfx(name) {
  if (!SFX.ctx || !soundOn() || SFX.ctx.state !== "running") return;
  const now = SFX.ctx.currentTime;
  if (now - (SFX.last[name] || -1) < (SFX_GAP[name] || 0)) return;
  SFX.last[name] = now;
  SFX_LIB[name]();
}

function sfxLoop(name, on) {
  const cur = SFX.loops[name];
  if (!on || !SFX.ctx || !soundOn() || SFX.ctx.state !== "running") {
    if (cur) {
      cur.g.gain.setTargetAtTime(0, SFX.ctx.currentTime, 0.05);
      cur.s.stop(SFX.ctx.currentTime + 0.3);
      SFX.loops[name] = null;
    }
    return;
  }
  if (cur) return;
  const c = SFX.ctx;
  const s = c.createBufferSource();
  s.buffer = SFX.noise;
  s.loop = true;
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 650;
  const g = c.createGain();
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.setTargetAtTime(0.16, c.currentTime, 0.05);
  s.connect(f);
  f.connect(g);
  g.connect(SFX.master);
  s.start();
  SFX.loops[name] = { s, g };
}

window.addEventListener("keydown", sfxInit);
window.addEventListener("pointerdown", sfxInit);
