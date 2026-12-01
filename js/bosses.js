const BOSS_DEFS = {};

function addHazard(o) {
  const h = Object.assign({ t: 0, warn: 0, active: 0, damage: 0, dps: 0, hitsCleaners: true, color: "#ff4b4b", hit: false, started: false }, o);
  const b = game.boss;
  if (b && !b.dead && b.kind === "chemical-factory" && !o.owner) h.chemBoss = true;
  game.hazards.push(h);
  return h;
}

function hurtPlayer(amount) {
  const g = game;
  const p = g.player;
  if (g.shield > 0) {
    const soak = Math.min(g.shield, amount);
    g.shield -= soak;
    amount -= soak;
  }
  p.hp -= amount;
  p.flash = Math.max(p.flash, 0.05);
}

function stackKey(h) {
  for (const k of CONFIG.bossGimmick.stackKeys) if (h[k]) return k;
  return h;
}

function hazardMul(h) {
  const b = game.boss;
  if (b && b.kind === "steel-factory" && h.molten && !b.furnaceBroken && b.furnaceTemp >= CONFIG.bossGimmick.heatThreshold) return CONFIG.bossGimmick.heatDamageMul;
  if (!h.chemBoss || !b) return 1;
  const id = h.tankId || (h.chem === 2 ? "purple" : "green");
  const tank = game.enemies.find(e => e.owner === b && e.tankId === id && !e.dead);
  return tank ? CONFIG.bossGimmick.chemDiluteMul + tank.strength * (1 - CONFIG.bossGimmick.chemDiluteMul) : 1;
}

function circleHit(h, o, pad) {
  return dist(o, h) < h.r + pad;
}

function rectHit(h, o, pad) {
  const c = Math.cos(-h.angle);
  const s = Math.sin(-h.angle);
  const dx = o.x - h.x;
  const dy = o.y - h.y;
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  return Math.abs(lx) <= h.len / 2 + pad && Math.abs(ly) <= h.width / 2 + pad;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

function hazardHits(h, o) {
  const pad = (o.r || 0) * 0.6;
  if (h.shape === "circle") return circleHit(h, o, pad);
  if (h.shape === "rect") return rectHit(h, o, pad);
  if (h.shape === "cone") {
    const d = dist(o, h);
    const radius = o.r || 0;
    if (d > h.len + radius) return false;
    if (d <= radius || angleDiff(Math.atan2(o.y - h.y, o.x - h.x), h.angle) <= h.spread / 2) return true;
    return [-1, 1].some(side => {
      const a = h.angle + side * h.spread / 2;
      return distToSegment(o.x, o.y, h.x, h.y, h.x + Math.cos(a) * h.len, h.y + Math.sin(a) * h.len) <= radius;
    });
  }
  if (h.shape === "ring") {
    const d = dist(o, h);
    if (Math.abs(d - h.radius) > h.thick / 2 + pad) return false;
    return h.gapWidth <= 0 || angleDiff(Math.atan2(o.y - h.y, o.x - h.x), h.gap) > h.gapWidth / 2;
  }
  if (h.shape === "flood") return !h.safe.some(s => dist(o, s) < s.r - pad * 0.5);
  if (h.shape === "outside") return o.x < h.sx || o.x > h.sx + h.sw || o.y < h.sy || o.y > h.sy + h.sh;
  if (h.shape === "wall") return Math.abs(o.x - h.x) < h.thick / 2 + pad && (o.y < h.gapY - h.gapH / 2 || o.y > h.gapY + h.gapH / 2);
  return false;
}

function lineHazard(x, y, angle, len, width, extra) {
  return addHazard(Object.assign({ shape: "rect", x: x + Math.cos(angle) * len / 2, y: y + Math.sin(angle) * len / 2, angle, len, width }, extra));
}

function updateHazards(dt) {
  const g = game;
  const p = g.player;
  const playerDot = new Map();
  const cleanerDot = new Map();
  for (const h of g.hazards) {
    if (h.dead) continue;
    if (h.floodOwner && (h.floodOwner.dead || h.floodOwner.t >= h.floodOwner.warn + h.floodOwner.active)) { h.dead = true; continue; }
    const o = h.owner;
    if (o && !h.started && (o.dead || o.hp <= 0 || o.held || o.thrown || o.stun > 0)) {
      h.dead = true;
      continue;
    }
    const previousTime = h.t;
    h.t += dt;
    if (h.move) h.move(h, dt);
    if (h.dead) continue;
    const live = h.t >= h.warn;
    const activeDt = Math.max(0, Math.min(h.t, h.warn + h.active) - Math.max(previousTime, h.warn));
    if (live && !h.started) {
      h.started = true;
      if (h.onStart) h.onStart(h);
      if (h.dead) continue;
    }
    const mul = hazardMul(h);
    if (live && hazardHits(h, p)) {
      if (h.damage && !h.hit) {
        h.hit = true;
        hitTarget(p, h.damage * mul);
      }
      if (h.dps && activeDt > 0) {
        const key = stackKey(h);
        playerDot.set(key, Math.max(playerDot.get(key) || 0, h.dps * mul * activeDt));
      }
      if (h.push) {
        p.x = clamp(p.x + h.push.x * dt, p.r, W - p.r);
        p.y = clamp(p.y + h.push.y * dt, p.r, H - p.r);
      }
    }
    if (live && h.hitsCleaners && (h.damage || h.dps)) {
      if (!h.cleanerHits) h.cleanerHits = new Set();
      for (const r of g.cleaners) {
        if (r.dead || !hazardHits(h, r)) continue;
        if (h.damage && !h.cleanerHits.has(r)) {
          h.cleanerHits.add(r);
          hitTarget(r, h.damage * mul);
        }
        if (!r.dead && h.dps && activeDt > 0) {
          if (!cleanerDot.has(r)) cleanerDot.set(r, new Map());
          const m = cleanerDot.get(r);
          const key = stackKey(h);
          m.set(key, Math.max(m.get(key) || 0, h.dps * mul * activeDt));
        }
      }
    }
    if (live && h.push) {
      for (const r of g.cleaners.concat(g.cubes, g.scraps, g.bossShots.filter(s => s.mode === "line" && s.kind === "car"))) {
        if (r.held || r.thrown || r.dead || !hazardHits(h, r)) continue;
        r.x = clamp(r.x + h.push.x * dt, r.r, W - r.r);
        r.y = clamp(r.y + h.push.y * dt, r.r, H - r.r);
      }
    }
    if (h.t >= h.warn + h.active) {
      h.dead = true;
      if (h.onEnd) h.onEnd(h);
    }
  }
  let dot = 0;
  for (const v of playerDot.values()) dot += v;
  if (dot > 0) hurtPlayer(dot);
  for (const [r, m] of cleanerDot) {
    if (r.dead) continue;
    let sum = 0;
    for (const v of m.values()) sum += v;
    r.hp -= sum;
    r.flash = Math.max(r.flash || 0, 0.05);
    if (r.hp <= 0) hitTarget(r, 0);
  }
  g.hazards = g.hazards.filter(h => !h.dead);
}

function cleanerEscape(r) {
  const pad = cleanerPad(r);
  if (pad) return pad;
  const o = { x: r.x, y: r.y, r: r.r + 14 };
  const pick = list => list.find(t => cleanerSafeAt(r, t.x, t.y)) || list[0];
  for (const h of game.hazards) {
    if (!cleanerThreat(h, r, o)) continue;
    const pad2 = r.r + 16;
    const opts = [];
    const fit = (x, y) => ({ x: clamp(x, r.r, W - r.r), y: clamp(y, r.r, H - r.r) });
    if (h.shape === "outside") opts.push(fit(h.sx + h.sw / 2, h.sy + h.sh / 2));
    else if (h.shape === "ring") {
      const d = Math.max(h.radius + h.thick, dist(r, h));
      opts.push(fit(h.x + Math.cos(h.gap) * d, h.y + Math.sin(h.gap) * d));
    } else if (h.shape === "wall") opts.push(fit(r.x, h.gapY));
    else if (h.shape === "circle" || h.shape === "cone") {
      const d = Math.max(1, dist(r, h));
      const out = (h.shape === "circle" ? h.r : h.len) + pad2;
      opts.push(fit(h.x + (r.x - h.x) / d * out, h.y + (r.y - h.y) / d * out));
    } else if (h.shape === "rect") {
      const c = Math.cos(h.angle);
      const s = Math.sin(h.angle);
      const ly = -(r.x - h.x) * s + (r.y - h.y) * c;
      for (const side of ly >= 0 ? [1, -1] : [-1, 1]) {
        const off = h.width / 2 + pad2 - Math.abs(ly) * side * Math.sign(ly || 1);
        opts.push(fit(r.x - s * side * off, r.y + c * side * off));
      }
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      opts.push(fit(r.x + Math.cos(a) * 110, r.y + Math.sin(a) * 110));
    }
    return pick(opts);
  }
  return null;
}

function lobShot(from, to, flight, kind, onLand, extra) {
  game.bossShots.push(Object.assign({ mode: "lob", sx: from.x, sy: from.y, tx: to.x, ty: to.y, x: from.x, y: from.y, t: 0, flight, kind, onLand, r: 16 }, extra));
}

function straightShot(from, angle, speed, kind, damage, onLand, extra) {
  game.bossShots.push(Object.assign({ mode: "line", x: from.x, y: from.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, kind, damage, onLand, r: 16, hit: false, angle }, extra));
}

function hitCleanersNear(o, damage, hits) {
  for (const r of game.cleaners) {
    if (r.dead || hits.has(r) || dist(o, r) >= o.r + r.r) continue;
    hits.add(r);
    hitTarget(r, damage);
  }
}

function updateShots(dt) {
  const g = game;
  const p = g.player;
  for (const s of g.bossShots) {
    if (s.dead || s.held) continue;
    if (s.mode === "lob") {
      s.t += dt;
      const k = clamp(s.t / s.flight, 0, 1);
      s.x = s.sx + (s.tx - s.sx) * k;
      s.y = s.sy + (s.ty - s.sy) * k;
      s.z = Math.sin(Math.PI * k) * 90;
      if (k >= 1) {
        s.dead = true;
        if (s.onLand) s.onLand(s);
      }
    } else {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (!s.hit && dist(s, p) < s.r + p.r * 0.7) {
        s.hit = true;
        hitTarget(p, s.damage);
      }
      if (s.dead || s.held) continue;
      if (!s.cleanerHits) s.cleanerHits = new Set();
      hitCleanersNear(s, s.damage, s.cleanerHits);
      if (s.x < s.r || s.x > W - s.r || s.y < s.r || s.y > H - s.r) {
        s.x = clamp(s.x, s.r + 2, W - s.r - 2);
        s.y = clamp(s.y, s.r + 2, H - s.r - 2);
        s.dead = true;
        if (s.onLand) s.onLand(s);
      }
    }
  }
  g.bossShots = g.bossShots.filter(s => !s.dead);
}

function dropBossObject(x, y, look, hot) {
  const k = CONFIG.cube;
  const hp = k.hp;
  game.cubes.push({ kind: "cube", look, x: clamp(x, k.radius, W - k.radius), y: clamp(y, k.radius, H - k.radius), r: k.radius, hp, maxHp: hp, life: CONFIG.boss.objectLife, flash: 0, angle: rand(-0.3, 0.3), hot: hot || 0, burnCd: 0 });
}

function makeAct(dur, events, update) {
  return { t: 0, dur, events: events.map(e => ({ at: e[0], fn: e[1], done: false })), update };
}

function stepAct(act, dt, b, p) {
  act.t += dt;
  for (const e of act.events) {
    if (!e.done && act.t >= e.at) {
      e.done = true;
      e.fn(b, p);
    }
  }
  if (act.update) act.update(dt, b, p, act.t);
  return act.t >= act.dur;
}

function aim(b, p) {
  return Math.atan2(p.y - b.y, p.x - b.x);
}

function chargeSteps(b, count, speed, windup, runTime, damage, recover) {
  const events = [];
  const span = windup + runTime;
  let runs = [];
  for (let i = 0; i < count; i++) {
    const t0 = i * span;
    events.push([t0, (bb, pp) => {
      const a = aim(bb, pp);
      runs[i] = { a, from: t0 + windup, to: t0 + span, hit: false, cleanerHits: new Set() };
      bb.windup = windup;
      lineHazard(bb.x, bb.y, a, speed * runTime + bb.r, bb.r * 2, { warn: windup, active: 0, color: "#ff4b4b" });
    }]);
  }
  return makeAct(count * span + recover, events, (dt, bb, pp, t) => {
    bb.windup = Math.max(0, bb.windup - dt);
    for (const r of runs) {
      if (r && t >= r.from && t < r.to) {
        bb.x = clamp(bb.x + Math.cos(r.a) * speed * dt, bb.r, W - bb.r);
        bb.y = clamp(bb.y + Math.sin(r.a) * speed * dt, bb.r, H - bb.r);
        hitCleanersNear(bb, damage, r.cleanerHits);
        if (!r.hit && dist(bb, pp) < bb.r + pp.r) {
          r.hit = true;
          hitTarget(pp, damage);
          game.shake = Math.min(12, game.shake + 8);
        }
      }
    }
    if (t >= count * span) bb.vulnerable = Math.max(bb.vulnerable || 0, 0.1);
  });
}

function furnaceOverheat(b) {
  const k = CONFIG.steelWave;
  const charge = chargeSteps(b, 1, 460, 0.8, 0.6, 40, 0.6);
  const begin = charge.dur + 0.6;
  const span = k.warn + (k.maxRadius - b.r) / k.speed + 0.2;
  const duration = begin + span * 3;
  let centerFrom = null;
  b.invulnerable = true;
  b.furnaceTemp = 100;
  const events = [[0, () => showBanner("용광로 과열")]];
  for (let i = 0; i < 3; i++) events.push([begin + span * i, (bb, p) => {
    addHazard({ shape: "ring", x: bb.x, y: bb.y, radius: bb.r, thick: k.thickness, gap: aim(bb, p) + k.gapOffset * (i % 2 ? -1 : 1), gapWidth: k.gapWidth, warn: k.warn, active: (k.maxRadius - bb.r) / k.speed, damage: k.damage, color: "#ff7a1a", move: (h, dt) => { if (h.t >= h.warn) h.radius = Math.min(k.maxRadius, h.radius + k.speed * Math.min(dt, h.t - h.warn)); } });
  }]);
  events.push([duration, bb => {
    bb.invulnerable = false;
    bb.furnaceTemp = 40;
    staggerBoss(bb, CONFIG.bossGimmick.overheatRecover);
    burst(bb.x, bb.y, "#d7e1e5", 30, 200);
    showBanner("과열 종료 · 용광로 노출");
  }]);
  return makeAct(duration, events, (dt, bb, p, t) => {
    if (t <= charge.dur) stepAct(charge, dt, bb, p);
    else if (t < begin) {
      if (!centerFrom) centerFrom = {x:bb.x,y:bb.y};
      const u = clamp((t - charge.dur) / 0.6, 0, 1);
      bb.x = centerFrom.x + (W / 2 - centerFrom.x) * u;
      bb.y = centerFrom.y + (H / 2 - 40 - centerFrom.y) * u;
    }
  });
}

BOSS_DEFS["steel-factory"] = {
  phases: [0.5],
  idle: [1.4, 0.9],
  onPhase: b => {
    if (b.phase !== 1) return;
    if (!b.furnaceBroken && b.furnaceTemp >= CONFIG.bossGimmick.heatThreshold) b.act = furnaceOverheat(b);
    else { b.invulnerable = false; b.overheatPrevented = true; showBanner(b.furnaceBroken ? "용광로 파괴 · 과열 방지" : "냉각 성공 · 과열 방지"); }
  },
  onPattern: b => { if (!b.furnaceBroken) b.furnaceTemp = Math.min(100, (b.furnaceTemp || 0) + CONFIG.bossGimmick.heatPerPattern); },
  onStart: b => {
    b.furnaceTemp = 0;
    const e = addBossPart(b, "furnace", { name: "용광로", hp: b.maxHp * CONFIG.bossGimmick.furnaceHp, ox: 0, oy: b.r * 0.8, r: 20 });
    e.onDeath = () => {
      b.furnaceBroken = true;
      b.furnaceTemp = 0;
      if (b.invulnerable) { b.invulnerable = false; staggerBoss(b, CONFIG.bossGimmick.blockStagger); }
      showBanner("용광로 파괴 · 쇳물이 새어 나옵니다");
      sfx("explode");
    };
  },
  update: (b, dt) => {
    if (!b.furnaceBroken) {
      if (!b.invulnerable) b.furnaceTemp = Math.max(0, (b.furnaceTemp || 0) - CONFIG.bossGimmick.heatDecay * dt);
      return;
    }
    b.leak = (b.leak || 0) - dt;
    if (b.leak > 0) return;
    b.leak = CONFIG.bossGimmick.furnaceTrail;
    addHazard({ shape: "circle", x: b.x + rand(-12, 12), y: b.y + b.r * 0.6, r: 26, active: 4, dps: 25 * CONFIG.bossGimmick.furnaceDpsMul, color: "#c8642a", molten: true });
  },
  when: {
    roll: (b, p) => dist(b, p) > 140,
    pour: b => !b.furnaceBroken && game.hazards.filter(h => h.molten).length < 12,
    exhaust: (b, p) => dist(b, p) < 280
  },
  patterns: {
    roll: b => chargeSteps(b, b.phase > 0 ? 2 : 1, 460, 0.8, 0.6, 40, 1.4),
    pour: () => makeAct(3.2, [], (dt, b, p, t) => {
      moveToward(b, p.x, p.y, 150 * slowMul(b) * dt);
      b.trail = (b.trail || 0) - dt;
      if (b.trail <= 0) {
        b.trail = 0.14;
        addHazard({ shape: "circle", x: b.x + rand(-10, 10), y: b.y + b.r * 0.6, r: 26, active: 4, dps: 25, color: "#ff7a1a", molten: true });
      }
    }),
    blocks: b => {
      const ev = [];
      for (let i = 0; i < 3; i++) {
        ev.push([0.2 + i * 0.45, (bb, pp) => {
          const to = { x: clamp(pp.x + rand(-20, 20), 30, W - 30), y: clamp(pp.y + rand(-20, 20), 30, H - 30) };
          addHazard({ shape: "circle", x: to.x, y: to.y, r: 38, warn: 0.8, active: 0.05, damage: 30 });
          lobShot(bb, to, 0.8, "block", s => {
            burst(s.x, s.y, "#ff9a3c", 14, 200);
            dropBossObject(s.x, s.y, "block", b.phase > 0 ? 1 : 2);
          });
        }]);
      }
      return makeAct(1.8, ev);
    },
    wave: () => {
      const k = CONFIG.steelWave;
      return makeAct(k.warn + k.maxRadius / k.speed + 0.4, [[0, (b, p) => {
        addHazard({ shape: "ring", x: b.x, y: b.y, radius: b.r, thick: k.thickness, gap: aim(b, p) + k.gapOffset, gapWidth: k.gapWidth, warn: k.warn, active: Math.max(0, (k.maxRadius - b.r) / k.speed), damage: k.damage, color: "#ffb347", move: (h, dt) => { if (h.t >= h.warn) h.radius = Math.min(k.maxRadius, h.radius + k.speed * Math.min(dt, h.t - h.warn)); } });
      }]]);
    },
    exhaust: () => makeAct(1.9, [[0, b => {
      addHazard({
        shape: "circle", x: b.x, y: b.y, r: 200, warn: 1.2, active: 0.35, damage: 30, color: "#cfd6e0",
        onStart: h => {
          const p = game.player;
          const d = dist(p, h);
          if (d < h.r && d > 0) {
            p.x = clamp(p.x + (p.x - h.x) / d * 80, p.r, W - p.r);
            p.y = clamp(p.y + (p.y - h.y) / d * 80, p.r, H - p.r);
          }
          for (let i = 0; i < 30; i++) {
            const a = Math.random() * Math.PI * 2;
            const life = rand(0.5, 1);
            game.particles.push({ x: h.x, y: h.y, vx: Math.cos(a) * rand(120, 320), vy: Math.sin(a) * rand(120, 320), life, max: life, color: "#e6e8ec", size: rand(6, 12) });
          }
        }
      });
    }]], (dt, b, p, t) => {
      if (t < 1.2 && Math.random() < 0.4) {
        const life = rand(0.6, 1);
        game.particles.push({ x: b.x + rand(-20, 20), y: b.y - b.r, vx: rand(-15, 15), vy: rand(-80, -40), life, max: life, color: "#8a8f99", size: rand(6, 10) });
      }
    })
  }
};

function beltLanes() {
  const k = CONFIG.autoBelt;
  const lh = (k.bottom - k.top) / k.lanes;
  return Array.from({ length: k.lanes }, (_, i) => ({ i, y: k.top + lh * (i + 0.5), h: lh, dir: i % 2 ? -1 : 1 }));
}

function ensureBelts() {
  if (game.hazards.some(h => h.lane && !h.dead)) return;
  for (const l of beltLanes()) addHazard({ shape: "rect", x: W / 2, y: l.y, angle: 0, len: W, width: l.h, warn: 0, active: 1e9, push: { x: l.dir * CONFIG.autoBelt.speed, y: 0 }, lane: l.dir, laneIndex: l.i, scroll: 0, color: "#262a31" });
}

function carShot(x, y, angle, speed) {
  straightShot({ x, y }, angle, speed, "car", 25, s => {
    burst(s.x, s.y, "#cfd6e0", 10, 160);
    dropBossObject(s.x, s.y, "car", 0);
  });
}

function spawnBeltBox(b) {
  const lanes = beltLanes();
  const l = lanes[Math.floor(Math.random() * lanes.length)];
  const e = addBossPart(b, "powerbox", { name: "배전함", hp: CONFIG.bossGimmick.powerboxHp * (1 + (game.zone - 1) * 0.3), x: l.dir > 0 ? -24 : W + 24, y: l.y, r: 22, cleanerOnly: true, fixed: true });
  e.dir = l.dir;
  e.laneIndex = l.i;
  e.taskStart = game.time || 0;
  e.onDeath = () => {
    b.beltStop = CONFIG.autoBelt.stopTime;
    b.jobsDone = (b.jobsDone || 0) + 1;
    for (const h of game.hazards) {
      if (h.lane) { h.push.x = 0; h.stopped = true; }
      if (h.laneCarWarn) h.dead = true;
    }
    for (const r of game.cleaners) if (!r.dead && r.workTarget === e) { r.workTarget = null; r.taskCompleted = (r.taskCompleted || 0)+1; }
    showBanner("배전함 파괴 · 컨베이어 " + CONFIG.autoBelt.stopTime + "초 정지", "전기세 절약에 협조해 주셔서 감사합니다");
    sfx("explode");
  };
  if (!b.boxSeen) showBanner("배전함이 컨베이어를 타고 지나갑니다 · 청소 로봇으로 부수세요");
  b.boxSeen = true;
  sfx("alarm");
}

BOSS_DEFS["auto-factory"] = {
  phases: [0.5],
  idle: [1.3, 0.9],
  still: true,
  pairs: [["laneCars", "dropCars", "both"], ["press", "laneCars", "both"]],
  onStart: b => {
    ensureBelts();
    b.y = CONFIG.autoBelt.bossY;
    b.jobsDone = 0;
    b.jobsMissed = 0;
    b.stoppedTime = 0;
    b.boxTimer = rand(CONFIG.autoBelt.boxEvery[0] * 0.5, CONFIG.autoBelt.boxEvery[0]);
  },
  update: (b, dt) => {
    const k = CONFIG.autoBelt;
    const speed = k.railSpeed * (b.phase > 0 ? k.railPhase2Mul : 1);
    const targetX = clamp(game.player.x, k.railMargin, W-k.railMargin);
    const dx = targetX-b.x;
    b.x += Math.sign(dx)*Math.min(Math.abs(dx),speed*dt);
    b.y = k.bossY;
    ensureBelts();
    b.stoppedTime = (b.stoppedTime || 0) + Math.min(dt,b.beltStop || 0);
    b.beltStop = Math.max(0, (b.beltStop || 0) - dt);
    const on = b.beltStop <= 0;
    for (const h of game.hazards) {
      if (!h.lane) continue;
      h.push.x = on ? h.lane * k.speed : 0;
      h.stopped = !on;
      if (on) h.scroll += h.lane * k.speed * dt;
    }
    const box = game.enemies.find(e => e.type === "part" && e.part === "powerbox" && e.owner === b && !e.dead && e.hp > 0);
    if (box) {
      box.x += box.dir * k.speed * dt;
      if (box.x < -40 || box.x > W + 40) {
        box.dead = true;
        box.noReward = true;
        b.jobsMissed = (b.jobsMissed || 0) + 1;
        showBanner("배전함이 지나갔습니다 · 다음 작업 기회를 기다리세요");
      }
    } else if (on) {
      b.boxTimer = (b.boxTimer || 0) - dt;
      if (b.boxTimer <= 0) {
        b.boxTimer = rand(k.boxEvery[0], k.boxEvery[1]);
        spawnBeltBox(b);
      }
    }
  },
  when: {
    laneCars: b => !(b.beltStop > 0)
  },
  patterns: {
    press: b => {
      const n = b.phase > 0 ? 5 : 3;
      const ev = [];
      for (let i = 0; i < n; i++) ev.push([i * 0.35, (bb, pp) => addHazard({ shape: "circle", x: pp.x, y: pp.y, r: 55, warn: 0.75, active: 0.12, damage: 30, color: "#ffb347" })]);
      return makeAct(n * 0.35 + 1, ev);
    },
    laneCars: b => {
      const k = CONFIG.autoBelt;
      const lanes = beltLanes().sort(() => Math.random() - 0.5).slice(0, b.phase > 0 ? 2 : 1);
      const waves = b.phase > 0 ? 2 : 1;
      const ev = [[0, () => {
        for (const l of lanes) lineHazard(l.dir > 0 ? 0 : W, l.y, l.dir > 0 ? 0 : Math.PI, W, 76, { warn: k.carWarn, active: 0, color: "#ff4b4b", laneCarWarn: true });
      }]];
      for (let w = 0; w < waves; w++) {
        ev.push([k.carWarn + w * 0.55, bb => {
          if (bb.beltStop > 0) return;
          for (const l of lanes) carShot(l.dir > 0 ? 18 : W - 18, l.y, l.dir > 0 ? 0 : Math.PI, k.carSpeed);
        }]);
      }
      return makeAct(k.carWarn + waves * 0.55 + 0.8, ev);
    },
    dropCars: b => {
      const k = CONFIG.autoBelt;
      const n = b.phase > 0 ? 3 : 1;
      const xs = [];
      const ev = [];
      for (let i = 0; i < n; i++) {
        ev.push([i * 0.45, (bb, pp) => {
          xs[i] = clamp(pp.x, 40, W - 40);
          lineHazard(xs[i], 20, Math.PI / 2, H - 20, 80, { warn: k.carWarn, active: 0, color: "#ff4b4b" });
        }]);
        ev.push([i * 0.45 + k.carWarn, () => carShot(xs[i], 20, Math.PI / 2, k.dropSpeed)]);
      }
      return makeAct((n - 1) * 0.45 + k.carWarn + 1.2, ev);
    },
    weld: () => makeAct(2.6, [[0, (b, p) => {
      const n = 10;
      const side = Math.random() < 0.5 ? -1 : 1;
      const a = aim(b, p);
      const mx = (b.x + p.x) / 2 + Math.cos(a + Math.PI / 2) * 120 * side;
      const my = (b.y + p.y) / 2 + Math.sin(a + Math.PI / 2) * 120 * side;
      const ex = p.x + Math.cos(a) * 120;
      const ey = p.y + Math.sin(a) * 120;
      for (let i = 0; i < n; i++) {
        const k = (i + 1) / n;
        const x = (1 - k) * (1 - k) * b.x + 2 * (1 - k) * k * mx + k * k * ex;
        const y = (1 - k) * (1 - k) * b.y + 2 * (1 - k) * k * my + k * k * ey;
        addHazard({ shape: "circle", x: clamp(x, 0, W), y: clamp(y, 0, H), r: 28, warn: 0.9 + i * 0.08, active: 2, dps: 30, color: "#ffd24d", spark: true });
      }
    }]])
  }
};

function drawBelts() {
  if (game.boss && game.boss.kind === "auto-factory") {
    const y = CONFIG.autoBelt.bossY + 42;
    ctx.save();
    ctx.fillStyle = "#252b34";
    for(let x=30;x<W-20;x+=36)ctx.fillRect(x,y-23,12,60);
    for(const dy of [-13,19]) {
      ctx.fillStyle="#65727f";ctx.fillRect(20,y+dy,W-40,7);
      ctx.fillStyle="#a5b3bd";ctx.fillRect(20,y+dy,W-40,2);
    }
    ctx.fillStyle="#d4a426";
    for(const x of [20,W-36])ctx.fillRect(x,y-25,16,63);
    ctx.restore();
  }
  for (const h of game.hazards) {
    if (!h.lane || h.dead) continue;
    const top = h.y - h.width / 2;
    ctx.save();
    ctx.fillStyle = "#23262c";
    ctx.fillRect(0, top, W, h.width);
    ctx.beginPath();
    ctx.rect(0, top + 6, W, h.width - 12);
    ctx.clip();
    const off = ((h.scroll % 48) + 48) % 48;
    ctx.strokeStyle = "#2f333a";
    ctx.lineWidth = 6;
    for (let x = -48 + off; x < W + 48; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + h.width);
      ctx.stroke();
    }
    ctx.strokeStyle = h.stopped ? "rgba(255,90,70,0.25)" : "rgba(232,185,49,0.28)";
    ctx.lineWidth = 5;
    const step = 96;
    const aoff = (((h.scroll * 1) % step) + step) % step;
    for (let x = -step + aoff; x < W + step; x += step) {
      ctx.beginPath();
      ctx.moveTo(x - h.lane * 12, h.y - 20);
      ctx.lineTo(x + h.lane * 12, h.y);
      ctx.lineTo(x - h.lane * 12, h.y + 20);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "#3a3f4a";
    ctx.fillRect(0, top, W, 6);
    ctx.fillRect(0, top + h.width - 6, W, 6);
    ctx.fillStyle = "#5d646e";
    for (let x = 12; x < W; x += 40) {
      ctx.fillRect(x, top + 2, 3, 2);
      ctx.fillRect(x, top + h.width - 4, 3, 2);
    }
    if (h.stopped) {
      ctx.fillStyle = "rgba(255,80,60,0.06)";
      ctx.fillRect(0, top, W, h.width);
    }
  }
}

function inChem(x, y) {
  return game.hazards.some(h => h.chem && h.t >= h.warn && h.shape === "circle" && Math.hypot(x - h.x, y - h.y) < h.r);
}

function chemPuddle(x, y, r, type) {
  addHazard({ shape: "circle", x: clamp(x, 0, W), y: clamp(y, 0, H), r, active: 3.5, dps: 18, color: type === 2 ? "#a55bd6" : "#7ad13a", chem: type || 1 });
}

function chemBlast(x, y, r, damage) {
  addHazard({ shape: "circle", x, y, r, active: 0.15, damage, color: "#ffe27a" });
  burst(x, y, "#ffe27a", 22, 260);
  burst(x, y, "#7ad13a", 12, 200);
  game.shake = Math.min(10, game.shake + 5);
}

function throwBarrel(b, to, explodeAlways) {
  addHazard({ shape: "circle", x: to.x, y: to.y, r: 70, warn: 0.9, active: 0, color: "#7ad13a", barrelMark: true });
  lobShot(b, to, 0.9, "barrel", s => {
    if (explodeAlways || inChem(s.x, s.y)) chemBlast(s.x, s.y, 70, 40);
    else dropBossObject(s.x, s.y, "barrel", 0);
  });
}

BOSS_DEFS["chemical-factory"] = {
  phases: [0.5],
  idle: [1.3, 0.8],
  onStart: b => {
    for (const [id, ox, oy, name] of [["green", -b.r * 0.7, 0, "초록 약품 탱크"], ["purple", b.r * 0.7, 0, "보라 약품 탱크"], ["central", 0, -b.r * 0.7, "중앙 배출 탱크"]]) {
      const part = addBossPart(b, "tank", { name, hp: 1, ox, oy, r: 16 });
      part.tankId = id;
      part.strength = 1;
      part.washDelay = 0;
    }
  },
  when: {
    spray: (b, p) => dist(b, p) < 340,
    flood: b => !game.hazards.some(h => h.shape === "flood")
  },
  patterns: {
    spray: () => {
      const ev = [];
      for (let i = 0; i < 3; i++) {
        ev.push([i * 0.4, (b, p) => {
          const a = aim(b, p) + (i - 1) * 0.5;
          const type = b.phase > 0 ? 1 + (i % 2) : 1;
          addHazard({
            shape: "cone", x: b.x, y: b.y, angle: a, spread: 0.85, len: 280, tankId: type === 2 ? "purple" : "green", warn: 0.5, active: 0.3, damage: 18, color: type === 2 ? "#a55bd6" : "#7ad13a",
            onStart: h => {
              for (const d of [100, 180, 255]) chemPuddle(h.x + Math.cos(h.angle) * d, h.y + Math.sin(h.angle) * d, 26 + d * 0.06, type);
            }
          });
        }]);
      }
      return makeAct(1.9, ev, (dt, b, p) => moveToward(b, p.x, p.y, 40 * slowMul(b) * dt));
    },
    waves: b => {
      const n = b.phase > 0 ? 3 : 2;
      const ev = [];
      let gap = Math.random() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const g0 = gap;
        gap += Math.PI * (0.6 + Math.random() * 0.6);
        ev.push([i * 1.0, bb => addHazard({
          shape: "ring", x: bb.x, y: bb.y, radius: bb.r, thick: 26, gap: g0, gapWidth: 1.0, warn: 0.5, active: 2.8, damage: 30, color: "#9fd8c0",
          move: (h, dt) => { if (h.t >= h.warn) h.radius += 300 * dt; }
        })]);
      }
      return makeAct(n * 1.0 + 2.5, ev);
    },
    barrels: () => {
      const ev = [];
      for (let i = 0; i < 3; i++) {
        ev.push([i * 0.3, (b, p) => throwBarrel(b, { x: clamp(p.x + rand(-80, 80), 30, W - 30), y: clamp(p.y + rand(-80, 80), 30, H - 30) }, false)]);
      }
      return makeAct(1.9, ev);
    },
    pipes: () => {
      const ev = [];
      const dir = Math.random() < 0.5 ? -1 : 1;
      for (let i = 0; i < 4; i++) {
        ev.push([i * 0.35, (b, p) => {
          const a = aim(b, p) + dir * i * (Math.PI / 2) + dir * 0.3;
          lineHazard(b.x, b.y, a, 430, 44, { warn: 0.5, active: 0.5, dps: 60, color: "#e6e8ec" });
        }]);
      }
      return makeAct(2.4, ev);
    },
    flood: b => {
      const safe = floodPads(b);
      if (!safe) return makeAct(0.5, []);
      const target = safe[0], p = game.player;
      for (const h of game.hazards) {
        if (h.dead || !(h.damage || h.dps)) continue;
        for (let i = 0; i <= 12; i++) if (hazardHits(h, { x:p.x+(target.x-p.x)*i/12,y:p.y+(target.y-p.y)*i/12,r:p.r })) { h.dead=true; break; }
      }
      const ev = [[0, () => {
        const flood = addHazard({ shape: "flood", safe, warn: 3, active: 5 * (CONFIG.bossGimmick.floodNeutralizedDuration + (1 - CONFIG.bossGimmick.floodNeutralizedDuration) * tankStrength(b, "central")), tankId: "central", dps: 30, color: "#7ad13a" });
        flood.barrage = 0;
        flood.move = (h, dt) => {
          if (h.t < h.warn || h.t >= h.warn + h.active) return;
          h.barrage -= dt;
          if (h.barrage > 0) return;
          h.barrage = CONFIG.bossGimmick.floodBulletEvery;
          const side = (h.volley = (h.volley || 0) + 1) % 2 ? 1 : -1;
          for (const pad of h.safe) addHazard({shape:"circle",x:pad.x + side * 24,y:pad.y,r:CONFIG.bossGimmick.floodBulletRadius,warn:CONFIG.bossGimmick.floodBulletWarn,active:0.12,damage:16,color:"#bd8ae3",floodOwner:h});
        };
        showBanner("긴급 배출 · 발판으로 피하세요");
      }]];
      b.floods = (b.floods || 0) + 1;
      return makeAct(8.2, ev);
    }
  },
  update: (b, dt) => {
    let dilution = 0;
    for (const tank of game.enemies.filter(e => e.owner === b && e.tankId)) {
      tank.washDelay = Math.max(0, tank.washDelay - dt);
      if (tank.washDelay <= 0) tank.strength = Math.min(1, tank.strength + dt / CONFIG.bossGimmick.tankRecoverTime);
      dilution += 1 - tank.strength;
    }
    if (dilution > 0) {
      damageEnemy(b, CONFIG.bossGimmick.chemDiluteDps * dilution / 3 * dt, "sludge");
      b.flash = 0;
    }
    if (b.phase < 1) return;
    const list = game.hazards.filter(h => h.chem && h.t >= h.warn && !h.dead);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const c = list[j];
        if (a.chem !== c.chem && !a.dead && !c.dead && !a.reacting && !c.reacting && dist(a, c) < a.r + c.r) {
          a.reacting = true;
          c.reacting = true;
          a.color = c.color = "#ffe27a";
          const x = (a.x + c.x) / 2;
          const y = (a.y + c.y) / 2;
          addHazard({ shape: "circle", x, y, r: 60, warn: CONFIG.bossGimmick.reactWarn, active: 0.15, damage: 35, tankId: "purple", color: "#ffe27a", react: true, onStart: () => {
            a.dead = true;
            c.dead = true;
            if (!b.dead && dist(b, {x, y}) <= 60 + b.r) damageEnemy(b, CONFIG.bossGimmick.reactionBossDamage, "reaction");
            burst(x, y, "#ffe27a", 22, 260);
            burst(x, y, "#7ad13a", 12, 200);
            game.shake = Math.min(10, game.shake + 5);
            sfx("explode");
          } });
        }
      }
    }
  }
};

function safeSpot(b, pick) {
  const zones = b.safeZones || [];
  let s = pick();
  for (let i = 0; i < 12 && zones.some(z => Math.abs(s.y - z.y) < z.h / 2 + 56); i++) s = pick();
  return zones.some(z => Math.abs(s.y - z.y) < z.h / 2 + 56) ? null : s;
}

BOSS_DEFS.executioner = {
  phases: [0.5],
  idle: [1.4, 1.0],
  when: {
    crush: (b, p) => dist(b, p) > 200
  },
  combos2: [["barrage", "barrier"], ["burn", "crush"], ["barrage", "burn"]],
  patterns: {
    barrage: b => {
      const n = b.phase > 0 ? 12 : 8;
      const ev = [];
      for (let i = 0; i < n; i++) {
        ev.push([i * 0.18, (bb, pp) => {
          const s = safeSpot(bb, () => ({ x: clamp(pp.x + rand(-200, 200), 20, W - 20), y: clamp(pp.y + rand(-200, 200), 20, H - 20) }));
          if (s) addHazard({ shape: "circle", x: s.x, y: s.y, r: 52, warn: 0.8, active: 0.12, damage: 28, color: "#ff6b3c" });
        }]);
      }
      return makeAct(n * 0.18 + 1.1, ev);
    },
    barrier: () => makeAct(3.8, [[0, b => {
      const gapY = barrierGap(game.player);
      b.safeZones = (b.safeZones || []).concat([{ y: gapY, h: 130 }]);
      for (const side of [-1, 1]) {
        addHazard({
          shape: "wall", x: side < 0 ? 13 : W - 13, thick: 26, gapY, gapH: 130, warn: 0.6, active: 3, damage: 30, color: "#b44ad8", side,
          move: (h, dt) => { if (h.t >= h.warn) h.x += -h.side * (W / 2 - 13) / 3 * dt; }
        });
      }
    }]]),
    burn: () => {
      const rows = 6;
      const all = Array.from({ length: rows }, (_, i) => i).sort(() => Math.random() - 0.5);
      const order = all.slice(0, rows - 1);
      const safeRow = clamp(Math.floor(game.player.y / (H / rows)), 0, rows - 1);
      order.splice(0, order.length, ...all.filter(row => row !== safeRow));
      const ev = [[0, b => { b.safeZones = (b.safeZones || []).concat([{ y: (safeRow + 0.5) * H / rows, h: H / rows }]); }]].concat(order.map((row, i) => [i * 0.45, () => addHazard({ shape: "rect", x: W / 2, y: (row + 0.5) * H / rows, angle: 0, len: W, width: H / rows - 4, warn: 0.8, active: 1.0, dps: 45, color: "#ff7a1a", molten: true })]));
      return makeAct(order.length * 0.45 + 1.9, ev);
    },
    crush: () => makeAct(3.4, [[0, (b, p) => {
      b.crushA = aim(b, p);
      b.windup = 1;
      b.crushHit = false;
      b.crushCleanerHits = new Set();
      lineHazard(b.x, b.y, b.crushA, 1600, b.r * 2 + 10, { warn: 1, active: 0, color: "#ff4b4b" });
    }]], (dt, b, p, t) => {
      b.windup = Math.max(0, b.windup - dt);
      if (t > 1 && t < 2.4) {
        const nx = b.x + Math.cos(b.crushA) * 760 * dt;
        const ny = b.y + Math.sin(b.crushA) * 760 * dt;
        if (nx < b.r || nx > W - b.r || ny < b.r || ny > H - b.r) {
          if (!b.crushStop) {
            b.crushStop = true;
            game.shake = Math.min(12, game.shake + 8);
            b.vulnerable = Math.max(b.vulnerable || 0, CONFIG.bossGimmick.armorOpen);
            b.armorOpen = CONFIG.bossGimmick.armorOpen;
            showBanner("벽 충돌 · 장갑 개방! 반격하세요");
            addText(b.x, b.y - b.r - 30, "산재 신청 중…", "#ffd24d");
            sfx("impact");
          }
          staggerBoss(b, CONFIG.bossGimmick.armorOpen);
          return;
        } else {
          b.x = nx;
          b.y = ny;
        }
        hitCleanersNear(b, 45, b.crushCleanerHits);
        if (!b.crushHit && dist(b, p) < b.r + p.r) {
          b.crushHit = true;
          hitTarget(p, 45);
        }
      }
      if (t >= 2.4) {
        b.crushStop = false;
        b.vulnerable = Math.max(b.vulnerable || 0, 0.1);
      }
    })
  }
};

function spawnClone(b, x, y) {
  const d = CONFIG.enemies.clone;
  const hp = d.hp * (1 + (game.zone - 1) * 0.3);
  const c = { type: "clone", sprite: b.sprite, kind: b.kind, phase: b.phase, alpha: 0.5, x, y, r: d.radius, hp, maxHp: hp, speed: 0, damage: d.damage, attackTimer: 0, flash: 0, angle: 0, life: 4.2 };
  game.enemies.push(c);
  burst(x, y, "#ff3b6b", 14, 180);
  return c;
}

function updateClones(dt) {
  const p = game.player;
  for (const c of game.enemies) {
    if (c.type !== "clone" || c.dead) continue;
    c.life -= dt;
    if (c.life <= 0) {
      c.dead = true;
      c.hp = 0;
      c.noReward = true;
      burst(c.x, c.y, "#ff3b6b", 10, 140);
      continue;
    }
    if (c.charge) {
      c.x = clamp(c.x + c.charge.vx * dt, c.r, W - c.r);
      c.y = clamp(c.y + c.charge.vy * dt, c.r, H - c.r);
      c.charge.t -= dt;
      if (!c.charge.cleanerHits) c.charge.cleanerHits = new Set();
      hitCleanersNear(c, c.damage, c.charge.cleanerHits);
      if (!c.charge.hit && dist(c, p) < c.r + p.r) {
        c.charge.hit = true;
        hitTarget(p, c.damage);
      }
      if (c.charge.t <= 0) c.charge = null;
    }
  }
}

function securityTiles(share, warn) {
  const size = 160;
  for (let x = 0; x < W; x += size) {
    for (let y = 0; y < H; y += size) {
      if (Math.random() < share) addHazard({ shape: "rect", x: x + size / 2, y: y + size / 2, angle: 0, len: size - 6, width: size - 6, warn, active: 0.4, damage: 35, color: "#ff3b6b" });
    }
  }
}

BOSS_DEFS["central-ai"] = {
  phases: [2 / 3, 1 / 3],
  idle: [1.4, 1.1, 0.9],
  still: true,
  phasePatterns: [["security", "trace"], ["clone", "security", "trace"], ["collapse", "clone", "trace", "security"]],
  links: { 2: { collapse: "trace" } },
  patterns: {
    trace: () => {
      const ev = [];
      for (let i = 0; i < 6; i++) ev.push([i * 0.32, (b, p) => addHazard({ shape: "circle", x: p.x, y: p.y, r: 48, warn: 0.75, active: 0.12, damage: 24, color: "#5ff0c8" })]);
      return makeAct(6 * 0.32 + 1, ev);
    },
    security: () => {
      const token = {};
      return makeAct(2.6, [[0, () => {
        securityTiles(0.35, 1.2);
        for (let i = 0; i < 2; i++) {
          const a = Math.random() < 0.5 ? 0 : Math.PI / 2;
          addHazard({shape:"rect",x:rand(200,W-200),y:rand(180,H-180),angle:a,len:380,width:22,warn:0.6,active:2,damage:20,color:"#5ff0c8",securityToken:token});
        }
      }], [2.6, () => { for (const h of game.hazards) if (h.securityToken === token) h.dead = true; }]]);
    },
    clone: b => {
      const spots = [[180, 200], [W - 180, 200], [W / 2, H - 170]];
      const ev = [[0, bb => {
        bb.clones = spots.map(([x, y]) => spawnClone(bb, x, y));
        bb.cloneHp0 = bb.hp;
        bb.cloneBroken = false;
        bb.cloneInterrupted = false;
        bb.cloneSignalActive = true;
      }]];
      for (let i = 0; i < 3; i++) {
        ev.push([0.9 + i * 0.7, (bb, pp) => {
          const c = bb.clones[i];
          if (!c || c.dead || bb.cloneBroken) return;
          for (let k = 0; k < 8; k++) {
            const t = k / 8;
            const life = 0.4;
            game.particles.push({ x: bb.x + (c.x - bb.x) * t, y: bb.y + (c.y - bb.y) * t, vx: 0, vy: 0, life, max: life, color: "#ff3b6b", size: 5 });
          }
          c.aimA = aim(c, pp);
          lineHazard(c.x, c.y, c.aimA, 600 * 0.5 + c.r, c.r * 2, { warn: 0.6, active: 0, color: "#ff3b6b", owner: c, cloneWarn: true });
        }]);
        ev.push([1.5 + i * 0.7, () => {
          const c = b.clones[i];
          if (!c || c.dead || b.cloneBroken) return;
          c.charge = { vx: Math.cos(c.aimA) * 600, vy: Math.sin(c.aimA) * 600, t: 0.5, hit: false };
        }]);
      }
      return makeAct(4.2, ev, (dt, bb, pp, t) => {
        if (t > 1.5 + 2 * 0.7) { bb.cloneSignalActive = false; return; }
        if (bb.cloneBroken || !bb.cloneInterrupted && bb.hp > bb.cloneHp0 - bb.maxHp * CONFIG.bossGimmick.cloneBreak) return;
        bb.cloneBroken = true;
        bb.vulnerable = Math.max(bb.vulnerable || 0, 1.5);
        for (const c of bb.clones || []) {
          if (c.dead) continue;
          c.charge = null;
          c.life = Math.min(c.life, 0.5);
          for (const h of game.hazards) if (h.owner === c && !h.started) h.dead = true;
        }
        showBanner("복제 신호 차단!");
        sfx("impact");
      });
    },
    collapse: () => makeAct(8, [[0, () => {
      showBanner("시스템 붕괴 · 가운데로 모이세요");
      addHazard({
        shape: "outside", sx: 0, sy: 0, sw: W, sh: H, warn: 1, active: 6, dps: 35, color: "#ff3b6b",
        move: h => {
          const k = clamp((h.t - h.warn) / 3, 0, 1) * 0.45;
          h.sw = W * (1 - k);
          h.sh = H * (1 - k);
          h.sx = (W - h.sw) / 2;
          h.sy = (H - h.sh) / 2;
        }
      });
    }], [3.5, () => securityTiles(0.15, 1)], [5.5, () => securityTiles(0.15, 1)], [7.2, b => {
      b.vulnerable = 3.5;
      showBanner("코어 노출!");
      burst(b.x, b.y, "#ffe27a", 30, 260);
    }]])
  },
  update: (b, dt) => {
    b.hover = (b.hover || 0) + dt;
    b.x += (W / 2 + Math.sin(b.hover * 0.6) * 180 - b.x) * Math.min(1, dt * 1.5);
    b.y += (170 - b.y) * Math.min(1, dt * 1.5);
  }
};

BOSS_DEFS.basic = {
  phases: [],
  idle: [1.5],
  patterns: {
    charge: b => chargeSteps(b, 1, 420, 0.7, 0.55, 45, 1)
  }
};

function bossDef(b) {
  return BOSS_DEFS[b.kind] || BOSS_DEFS.basic;
}

function patternOk(b, def, name) {
  return !!def.patterns[name] && (!def.when || !def.when[name] || def.when[name](b, game.player));
}

function pickPattern(b, def) {
  const candidates = def.phasePatterns ? def.phasePatterns[b.phase] || [] : Object.keys(def.patterns);
  const all = candidates.filter(n => patternOk(b, def, n));
  const fresh = all.filter(n => n !== b.lastPattern);
  const names = fresh.length ? fresh : all;
  if (!names.length) return null;
  const name = names[Math.floor(Math.random() * names.length)];
  b.lastPattern = name;
  return name;
}

function staggerBoss(b, duration) {
  b.stagger = Math.max(b.stagger || 0, duration);
  b.vulnerable = Math.max(b.vulnerable || 0, duration);
  b.act = null;
  b.act2 = null;
  b.queue = [];
  b.windup = 0;
  b.idle = 0.2;
  b.invulnerable = false;
  b.cloneSignalActive = false;
}

function advanceBossActions(b, def, dt) {
  if (!b.act && !b.act2) return false;
  for (const key of ["act", "act2"]) {
    const act = b[key];
    if (act && stepAct(act, dt, b, game.player) && b[key] === act) b[key] = null;
    if (b.stagger > 0) return true;
  }
  if (b.act || b.act2) return true;
  while (b.queue && b.queue.length) {
    const name = b.queue.shift();
    if (!patternOk(b, def, name)) continue;
    b.act = def.patterns[name](b);
    b.lastPattern = name;
    return true;
  }
  b.idle = def.idle[Math.min(b.phase, def.idle.length - 1)];
  return true;
}

function phaseShift(b, def) {
  sfx("alarm");
  showBanner(b.name + " · " + (b.phase + 1) + "페이즈 · " + (b.phase === 1 ? "야근 모드" : "주말 특근 모드"));
  burst(b.x, b.y, "#ff4b4b", 30, 260);
  game.shake = Math.min(12, game.shake + 8);
  if (def.onPhase) def.onPhase(b);
}

function startBossTransition(b, sheet) {
  const g = game;
  g.hazards = [];
  g.bossShots = [];
  g.beam = null;
  if (g.held && g.held !== b) {
    g.held.held = false;
    g.held = null;
  }
  for (const c of g.enemies) {
    if (c.type !== "clone") continue;
    c.dead = true;
    c.noReward = true;
  }
  b.transition = { t: 0, frame: -1, zoom: 1, fromX: b.x, fromY: b.y, sheet };
}

function updateBossTransition(dt) {
  const g = game;
  syncBossParts();
  const b = g.boss;
  const a = CONFIG.bossAnim;
  const tr = b.transition;
  tr.t += dt;
  const play = a.frameTime * 6;
  const tx = W / 2;
  const ty = b.kind === "auto-factory" ? CONFIG.autoBelt.bossY : H / 2 - 40;
  if (tr.t < a.moveTime) {
    const k = tr.t / a.moveTime;
    const e = k * k * (3 - 2 * k);
    b.x = tr.fromX + (tx - tr.fromX) * e;
    b.y = tr.fromY + (ty - tr.fromY) * e;
    tr.zoom = 1 + (a.zoom - 1) * e;
    b.moveT = (b.moveT || 0) + dt;
    const p = g.player;
    const need = b.r + p.r + 70;
    const d = Math.hypot(p.x - tx, p.y - ty);
    if (d < need) {
      const ang = d > 1 ? Math.atan2(p.y - ty, p.x - tx) : Math.PI / 2;
      p.x = clamp(p.x + Math.cos(ang) * Math.min(need - d, 400 * dt), p.r, W - p.r);
      p.y = clamp(p.y + Math.sin(ang) * Math.min(need - d, 400 * dt), p.r, H - p.r);
    }
    b.dir = 0;
    return;
  }
  b.x = tx;
  b.y = ty;
  b.px = tx;
  b.py = ty;
  b.moveT = 0;
  b.dir = 0;
  const pt = tr.t - a.moveTime;
  if (pt < play) {
    const f = Math.floor(pt / a.frameTime);
    if (f !== tr.frame) {
      tr.frame = f;
      g.shake = Math.min(10, g.shake + 3);
      burst(b.x, b.y, "#ff4b4b", 10, 200);
    }
    tr.zoom = a.zoom;
    return;
  }
  tr.frame = 6;
  const back = pt - play;
  if (back < a.holdTime) {
    tr.zoom = a.zoom - (a.zoom - 1) * (back / a.holdTime);
    return;
  }
  b.transition = null;
  phaseShift(b, bossDef(b));
}

function updateBoss(dt) {
  const g = game;
  const b = g.boss;
  const p = g.player;
  if (!b || b.dead) {
    updateHazards(dt);
    updateShots(dt);
    updateClones(dt);
    return;
  }
  const def = bossDef(b);
  syncBossParts();
  b.vulnerable = Math.max(0, (b.vulnerable || 0) - dt);
  b.armorOpen = Math.max(0, (b.armorOpen || 0) - dt);
  const staggered = b.stagger > 0;
  b.stagger = Math.max(0, (b.stagger || 0) - dt);
  b.contactCd = (b.contactCd || 0) - dt;
  if (!staggered && dist(b, p) < b.r + p.r && b.contactCd <= 0) {
    b.contactCd = 0.8;
    hitTarget(p, CONFIG.boss.contactDamage);
  }
  updateHazards(dt);
  updateShots(dt);
  updateClones(dt);
  if (staggered) return;
  if (!b.entered) {
    if (b.y < CONFIG.boss.enterY) { b.y += 140 * dt; return; }
    b.entered = true;
  }
  if (!b.started) {
    b.started = true;
    bossMail(b.kind, b.name);
    if (def.onStart) def.onStart(b);
  }
  const ratio = b.hp / b.maxHp;
  if (b.phase < def.phases.length && ratio <= def.phases[b.phase]) {
    b.phase++;
    b.cloneSignalActive = false;
    b.act = null;
    b.act2 = null;
    b.queue = [];
    b.idle = 1.2;
    b.windup = 0;
    const trKey = b.phase === 1 ? "trans-" : b.phase === 2 ? "trans3-" : "";
    if (trKey && SPRITES[trKey + b.kind] && !stationSprite(b)) {
      startBossTransition(b, trKey);
      return;
    }
    phaseShift(b, def);
  }
  if (def.update) def.update(b, dt);
  if (advanceBossActions(b, def, dt)) return;
  b.idle -= dt;
  const d = dist(b, p);
  if (!def.still) {
    if (d > 300) moveToward(b, p.x, p.y, 70 * slowMul(b) * dt);
    else if (d < 170) moveToward(b, b.x * 2 - p.x, b.y * 2 - p.y, 50 * slowMul(b) * dt);
    b.x = clamp(b.x, b.r, W - b.r);
    b.y = clamp(b.y, b.r, H - b.r);
  }
  if (b.idle <= 0) {
    b.safeZones = [];
    const name = pickPattern(b, def);
    if (!name) { b.idle = 0.4; return; }
    if (def.onPattern) def.onPattern(b, name);
    const pairs = def.pairs && b.phase > 0 ? def.pairs.filter(([x, y]) => patternOk(b, def, x) && patternOk(b, def, y)) : [];
    const combos = def.combos2 && b.phase > 0 ? def.combos2.filter(pair => pair.every(n => patternOk(b, def, n))) : [];
    const link = def.links && def.links[b.phase] && def.links[b.phase][name];
    if (pairs.length && Math.random() < 0.7) {
      const [x, y, how] = pairs[Math.floor(Math.random() * pairs.length)];
      b.act = def.patterns[x](b);
      if (how === "both") b.act2 = def.patterns[y](b); else b.queue = [y];
    } else if (link && patternOk(b, def, link)) {
      b.act = def.patterns[name](b);
      b.act2 = def.patterns[link](b);
    } else if (combos.length) {
      const pair = combos[Math.floor(Math.random() * combos.length)];
      b.act = def.patterns[pair[0]](b);
      if (pair.includes("burn") && pair.includes("crush")) b.queue = [pair[1]];
      else b.act2 = def.patterns[pair[1]](b);
    } else b.act = def.patterns[name](b);
  }
}

function drawHazard(h) {
  const live = h.t >= h.warn;
  const warnK = h.warn > 0 ? clamp(h.t / h.warn, 0, 1) : 1;
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 70);
  ctx.save();
  ctx.fillStyle = h.color;
  ctx.strokeStyle = h.color;
  ctx.globalAlpha = live ? (h.dps || h.push ? 0.38 : 0.6) : 0.08 + 0.22 * warnK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (h.shape === "circle") ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
  else if (h.shape === "rect") {
    ctx.translate(h.x, h.y);
    ctx.rotate(h.angle);
    ctx.rect(-h.len / 2, -h.width / 2, h.len, h.width);
  } else if (h.shape === "cone") {
    ctx.moveTo(h.x, h.y);
    ctx.arc(h.x, h.y, h.len, h.angle - h.spread / 2, h.angle + h.spread / 2);
    ctx.closePath();
  } else if (h.shape === "ring") {
    ctx.lineWidth = h.thick;
    ctx.arc(h.x, h.y, Math.max(1, h.radius), h.gap + h.gapWidth / 2, h.gap - h.gapWidth / 2 + Math.PI * 2);
    ctx.globalAlpha = live ? 0.7 : 0.25;
    ctx.stroke();
    ctx.restore();
    return;
  } else if (h.shape === "flood") {
    ctx.rect(0, 0, W, H);
    for (const s of h.safe) {
      ctx.moveTo(s.x + s.r, s.y);
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2, true);
    }
  } else if (h.shape === "outside") {
    ctx.rect(0, 0, W, H);
    ctx.moveTo(h.sx, h.sy);
    ctx.lineTo(h.sx, h.sy + h.sh);
    ctx.lineTo(h.sx + h.sw, h.sy + h.sh);
    ctx.lineTo(h.sx + h.sw, h.sy);
    ctx.closePath();
  } else if (h.shape === "wall") {
    ctx.rect(h.x - h.thick / 2, 0, h.thick, h.gapY - h.gapH / 2);
    ctx.rect(h.x - h.thick / 2, h.gapY + h.gapH / 2, h.thick, H - h.gapY - h.gapH / 2);
  }
  ctx.fill("evenodd");
  if (!live) {
    ctx.globalAlpha = 0.5 + 0.5 * pulse;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (h.shape === "flood") {
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([]);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#e8b931";
    for (const s of h.safe) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
  if (live && (h.molten || h.spark) && Math.random() < 0.15) {
    const life = rand(0.2, 0.4);
    game.particles.push({ x: h.x + rand(-h.r, h.r) * 0.6, y: h.y + rand(-h.r, h.r) * 0.6, vx: rand(-30, 30), vy: rand(-60, -20), life, max: life, color: h.spark ? "#fff2a8" : "#ffb347", size: rand(2, 4) });
  }
}

function drawShot(s) {
  ctx.save();
  if (s.mode === "lob") {
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, s.r, s.r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(s.x, s.y - (s.z || 0));
  } else {
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle || 0);
  }
  if (s.draw) {
    s.draw(s);
    ctx.restore();
    return;
  }
  if (s.kind === "block") {
    ctx.fillStyle = "#ff7a1a";
    ctx.fillRect(-14, -14, 28, 28);
    ctx.fillStyle = "#ffd24d";
    ctx.fillRect(-8, -8, 16, 16);
  } else if (s.kind === "car") {
    ctx.fillStyle = "#3a3640";
    for (const [x, y] of [[-12, -13], [8, -13], [-12, 9], [8, 9]]) ctx.fillRect(x, y, 8, 4);
    ctx.fillStyle = "#9aa3ad";
    ctx.fillRect(-18, -10, 36, 20);
    ctx.fillStyle = "#6fa8dc";
    ctx.fillRect(2, -7, 9, 14);
  } else if (s.kind === "barrel") {
    ctx.fillStyle = "#5fbf3a";
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e8b931";
    ctx.fillRect(-13, -2, 26, 4);
  }
  ctx.strokeStyle = "#1e1c21";
  ctx.lineWidth = 2;
  ctx.restore();
}

function drawBossTelegraph() {
  const g = game;
  for (const h of g.hazards) if (!h.lane) drawHazard(h);
  for (const s of g.bossShots) drawShot(s);
}

function addBossPart(b, part, o) {
  const e = { type: "part", part, owner: b, name: o.name, x: o.x || b.x, y: o.y || b.y, ox: o.ox || 0, oy: o.oy || 0, r: o.r, hp: o.hp, maxHp: o.hp, speed: 0, damage: 0, attackTimer: 0, flash: 0, angle: 0, passive: true, anchored: true, fixed: !!o.fixed, cleanerOnly: !!o.cleanerOnly };
  game.enemies.push(e);
  return e;
}

function syncBossParts() {
  for (const e of game.enemies) {
    if (e.type !== "part" || e.fixed || !e.owner) continue;
    const a = [0, Math.PI, Math.PI / 2, -Math.PI / 2][e.owner.dir || 0];
    e.x = e.owner.x + e.ox * Math.cos(a) - e.oy * Math.sin(a);
    e.y = e.owner.y + e.ox * Math.sin(a) + e.oy * Math.cos(a);
  }
}

function tankStrength(b, id) {
  const tank = game.enemies.find(e => e.owner === b && e.tankId === id && !e.dead);
  return tank ? tank.strength : 1;
}

function bossSprayed(target, dt) {
  if (target.part === "furnace" && target.owner && !target.owner.furnaceBroken) {
    target.owner.furnaceTemp = Math.max(0, (target.owner.furnaceTemp || 0) - CONFIG.bossGimmick.heatCooling * dt);
    return;
  }
  if (!target.tankId || !target.owner || target.owner.kind !== "chemical-factory") return;
  const previous = target.strength;
  target.strength = Math.max(0, target.strength - dt / CONFIG.bossGimmick.tankNeutralizeTime);
  target.washDelay = CONFIG.bossGimmick.tankRecoverDelay;
  if (previous > 0 && target.strength === 0) addText(target.x, target.y - 30, "약품 중화", "#9fd8c0");
}

function blockIntoFurnace(c) {
  const b = game.boss;
  if (c.look !== "block" || !b || b.dead || b.furnaceBroken || b.kind !== "steel-factory" || b.transition) return null;
  syncBossParts();
  const part = game.enemies.find(e => e.owner === b && e.part === "furnace" && !e.dead && e.hp > 0 && dist(c, e) <= c.r + e.r);
  if (!part) return null;
  const k = CONFIG.bossGimmick;
  const damage = c.dmg || CONFIG.cube.throwDamage;
  damageEnemy(part, damage, "scrapThrow");
  damageEnemy(b, damage * k.blockMul, "scrapThrow", { ignoreVulnerability: true });
  staggerBoss(b, k.blockStagger);
  showBanner("용광로 직격 · 경직!");
  burst(part.x, part.y, "#ff9a3c", 24, 260);
  return { boss: b, part };
}

function drawBossPart(e) {
  if (e.tankId) {
    ctx.save();
    ctx.strokeStyle = e.tankId === "purple" ? "#bd8ae3" : e.tankId === "green" ? "#a6d77b" : "#77cbd9";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.globalAlpha = 0.2 + e.strength * 0.5;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.font = "bold 11px " + FONT;
    ctx.fillText(Math.round(e.strength * 100) + "%", e.x, e.y + 4);
    ctx.restore();
    return;
  }
  const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 160);
  ctx.save();
  if (e.part.startsWith("powerbox")) {
    ctx.fillStyle = e.flash > 0 ? "#ffffff" : "#3a3f4a";
    ctx.fillRect(e.x - 20, e.y - 24, 40, 48);
    ctx.strokeStyle = "#1e1c21";
    ctx.lineWidth = 3;
    ctx.strokeRect(e.x - 20, e.y - 24, 40, 48);
    ctx.fillStyle = "#e8b931";
    ctx.beginPath();
    ctx.moveTo(e.x + 4, e.y - 16);
    ctx.lineTo(e.x - 8, e.y + 2);
    ctx.lineTo(e.x, e.y + 2);
    ctx.lineTo(e.x - 4, e.y + 16);
    ctx.lineTo(e.x + 8, e.y - 2);
    ctx.lineTo(e.x, e.y - 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(111,168,220," + (0.3 + pulse * 0.4) + ")";
    ctx.lineWidth = 2;
    ctx.strokeRect(e.x - 26, e.y - 30, 52, 60);
  } else {
    ctx.strokeStyle = "rgba(255,154,60," + (0.4 + pulse * 0.5) + ")";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r + 4 + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = e.flash > 0 ? "rgba(255,255,255,0.6)" : "rgba(255,120,30,0.25)";
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 12px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(e.name + (e.cleanerOnly ? " · 청소 로봇만" : ""), e.x, e.y - (e.part.startsWith("powerbox") ? 34 : e.r + 10));
  ctx.restore();
  drawHpBar(e.x, e.y + (e.part === "powerbox" ? 30 : e.r + 8), 44, e.hp / e.maxHp);
}

function captureBossCar(shot) {
  shot.dead = true;
  const k = CONFIG.cube;
  const cube = { kind: "cube", look: "car", x: shot.x, y: shot.y, r: k.radius, hp: k.hp, maxHp: k.hp, life: CONFIG.boss.objectLife, flash: 0, angle: shot.angle || 0, hot: 0 };
  game.cubes.push(cube);
  return cube;
}

function cleanerThreat(h, r, o) {
  if (h.dead || h.hitsCleaners === false || !(h.damage || h.dps)) return false;
  const live = h.t >= h.warn;
  if (live && h.damage && !h.dps && (h.t >= h.warn + h.active || (h.cleanerHits && h.cleanerHits.has(r)))) return false;
  if (h.shape === "ring") {
    if (h.gapWidth > 0 && angleDiff(Math.atan2(o.y - h.y, o.x - h.x), h.gap) <= h.gapWidth / 2 - 0.1) return false;
    const d = dist(o, h);
    return d > h.radius - h.thick / 2 - o.r && d < h.radius + h.thick / 2 + o.r + 140;
  }
  if (h.shape === "wall") {
    if (Math.abs(o.y - h.gapY) < h.gapH / 2 - o.r) return false;
    const ahead = h.side ? -h.side * (o.x - h.x) : 0;
    return Math.abs(o.x - h.x) < h.thick / 2 + o.r || (ahead > 0 && ahead < 180);
  }
  return hazardHits(h, o);
}

function cleanerSafeAt(r, x, y) {
  const o = { x, y, r: r.r + 10 };
  return !game.hazards.some(h => h.shape !== "flood" && cleanerThreat(h, r, o));
}

function cleanerPad(r) {
  const flood = game.hazards.find(h => h.shape === "flood" && !h.dead && h.t < h.warn + h.active);
  if (!flood) {
    r.pad = null;
    return null;
  }
  const ok = s => cleanerSafeAt(r, s.x, s.y);
  if (!r.pad || !flood.safe.includes(r.pad) || !ok(r.pad)) {
    const list = flood.safe.filter(ok);
    const from = list.length ? list : flood.safe;
    r.pad = from.reduce((a, c) => (dist(c, r) < dist(a, r) ? c : a), from[0]);
  }
  if (!r.pad) return null;
  const options = [[0,0],[-45,0],[45,0],[0,-45],[0,45]].map(([x,y])=>({x:r.pad.x+x,y:r.pad.y+y,pad:true}));
  return options.find(o=>cleanerSafeAt(r,o.x,o.y)) || options[0];
}

function floodPadOk(b, s, pads, gap) {
  if (s.x < 100 || s.x > W - 100 || s.y < 120 || s.y > H - 120) return false;
  if (dist(s, b) < b.r + s.r + 10) return false;
  if (pads.some(o => dist(o, s) < gap)) return false;
  if (game.hazards.some(h => !h.dead && h.shape === "circle" && (h.react || h.barrelMark) && dist(h, s) < h.r + s.r)) return false;
  return !game.bossShots.some(t => t.kind === "barrel" && Math.hypot(t.tx - s.x, t.ty - s.y) < 70 + s.r);
}

function floodRoute(b, to) {
  const p = game.player, step = 40;
  const valid = o => o.x >= p.r && o.x <= W-p.r && o.y >= p.r && o.y <= H-p.r && dist(o,b) > b.r+p.r+8;
  const key = o => Math.round(o.x/step) + ":" + Math.round(o.y/step);
  const start = {x:clamp(Math.round(p.x/step)*step,p.r,W-p.r),y:clamp(Math.round(p.y/step)*step,p.r,H-p.r)};
  const queue = [start], seen = new Set([key(start)]);
  for (let i=0;i<queue.length;i++) {
    const at=queue[i];
    if (dist(at,to)<to.r-p.r*.5) { const path=[]; for(let o=at;o;o=o.prev)path.push(o); return path.reverse(); }
    for(const [dx,dy] of [[step,0],[-step,0],[0,step],[0,-step]]) {
      const next={x:at.x+dx,y:at.y+dy,prev:at};
      if(!valid(next)||seen.has(key(next)))continue;
      seen.add(key(next));queue.push(next);
    }
  }
  return null;
}

function floodPads(b) {
  const p=game.player, cells=[];
  for(let x=140;x<=W-140;x+=100)for(let y=160;y<=H-120;y+=100)if(dist({x,y},b)>b.r+90)cells.push({x,y,r:80});
  cells.sort((a,c)=>dist(a,p)-dist(c,p));
  const safe=[];
  for(const s of cells) {
    if(safe.some(o=>dist(o,s)<180))continue;
    const path=floodRoute(b,s);
    if(!path)continue;
    let length=dist(p,path[0]);for(let i=1;i<path.length;i++)length+=dist(path[i-1],path[i]);
    if(!safe.length && length>CONFIG.player.speed*3*.8)continue;
    safe.push(s);
    if(safe.length===3)break;
  }
  if(safe.length<3)return null;
  const path=floodRoute(b,safe[0]);
  for(const h of game.hazards) {
    if(h.dead||!(h.damage||h.dps||h.barrelMark))continue;
    if(safe.some(s=>hazardHits(h,{x:s.x,y:s.y,r:s.r}))||path.some(o=>hazardHits(h,{x:o.x,y:o.y,r:p.r+30})))h.dead=true;
  }
  for(const shot of game.bossShots)if(shot.kind==="barrel")shot.dead=true;
  return safe;
}

function barrierGap(p) {
  const k = CONFIG.player.speed * 0.8;
  const edge = Math.min(p.x, W - p.x) - 26 - p.r * 0.6;
  const time = 0.6 + Math.max(0, edge) / ((W / 2 - 13) / 3);
  const reach = Math.max(0, k * time + 65 - p.r * 0.6);
  for (let i = 0; i < 20; i++) {
    const y = rand(130, H - 130);
    if (Math.abs(y - p.y) <= reach) return y;
  }
  return clamp(p.y, 130, H - 130);
}

function crushBlocks(b, p, y) {
  if (!b.combo || !b.combo.includes("crush") || b.crushA === undefined) return false;
  const w = b.r + 5 + p.r;
  const reach = CONFIG.player.speed * 0.85;
  for (let x = 60; x <= W - 60; x += 20) {
    if (Math.hypot(x - p.x, y - p.y) > reach) continue;
    const d = Math.abs(-(x - b.x) * Math.sin(b.crushA) + (y - b.y) * Math.cos(b.crushA));
    const along = (x - b.x) * Math.cos(b.crushA) + (y - b.y) * Math.sin(b.crushA);
    if (d > w || along < -b.r) return false;
  }
  return true;
}

function burnPlan(b, p, rows) {
  const rh = H / rows;
  const pr = clamp(Math.floor(p.y / rh), 0, rows - 1);
  let list = [];
  for (let r = 0; r < rows; r++) if (Math.abs(r - pr) <= 3 && !crushBlocks(b, p, (r + 0.5) * rh)) list.push(r);
  if (!list.length) for (let r = 0; r < rows; r++) if (Math.abs(r - pr) <= 3) list.push(r);
  const safe = list[Math.floor(Math.random() * list.length)];
  const path = [];
  for (let r = pr; r !== safe; r += Math.sign(safe - pr)) path.push(r);
  const rest = [];
  for (let r = 0; r < rows; r++) if (r !== safe && !path.includes(r)) rest.push(r);
  rest.sort(() => Math.random() - 0.5);
  return { safe, order: rest.concat(path) };
}

function factoryWorkInfo() {
  const b=game.boss;if(!b || b.dead || b.hp<=0 || b.kind!=="auto-factory")return null;
  const box=game.enemies.find(e=>e.owner===b&&e.part==="powerbox"&&!e.dead&&e.hp>0);
  const workers=box?game.cleaners.filter(r=>!r.dead&&r.mode!=="return"&&!r.evading&&r.workTarget===box&&dist(r,box)<=r.r+box.r+r.reach).length:0;
  return {boss:b,box,workers,progress:box?clamp(1-box.hp/box.maxHp,0,1):0,remaining:box?Math.max(0,(box.dir>0?W+40-box.x:box.x+40)/CONFIG.autoBelt.speed):0};
}

function factoryWorkText() {
  const job=factoryWorkInfo();if(!job)return "";
  const b=job.boss;
  if(b.beltStop>0)return "컨베이어 정지 "+b.beltStop.toFixed(1)+"초 · 차량 줄 출고 중단 · 재배치 가능";
  if(job.box)return "배전함 작업 "+Math.round(job.progress*100)+"% · 작업 중 "+job.workers+"대 · 통과까지 "+job.remaining.toFixed(1)+"초";
  return "다음 배전함까지 "+Math.ceil(Math.max(0,b.boxTimer || 0))+"초 · 설비 로봇은 대기합니다";
}

function drawFactoryWork() {
  const info=factoryWorkInfo();if(!info)return;
  ctx.save();ctx.fillStyle="rgba(10,20,27,0.88)";ctx.fillRect(W/2-258,105,516,40);
  ctx.fillStyle=info.boss.beltStop>0?"#8ff5d3":"#ffe27a";ctx.textAlign="center";ctx.textBaseline="top";ctx.font="12px "+FONT;
  ctx.fillText(factoryWorkText(),W/2,109);
  ctx.fillStyle="#c1ced8";ctx.font="11px "+FONT;
  ctx.fillText("G 지휘 · 설비 작업은 선택 사항 · 성공 "+(info.boss.jobsDone || 0)+" / 놓침 "+(info.boss.jobsMissed || 0),W/2,128);ctx.restore();
}
