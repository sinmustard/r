function ocMul() {
  const g = game;
  if (g.overclock > 0) return CONFIG.overclock.boostMul;
  if (g.recoil > 0) return CONFIG.overclock.recoilMul;
  return 1;
}

function scrapCost(base, skill) {
  return Math.max(1, Math.ceil(base * mm(skill, "cost") - 1e-9));
}

function payScrap(n, x, y) {
  const g = game;
  if (g.scrap < n) {
    addText(x, y, "고철 부족 (" + n + "개 필요)", "#ff9a9a");
    return false;
  }
  g.scrap -= n;
  g.scrapPulse = 0.4;
  return true;
}

function compressScrap() {
  const g = game;
  const k = CONFIG.cube;
  const p = g.player;
  if (g.cubeCooldown > 0) return;
  const cost = scrapCost(k.cost, "compress");
  if (!payScrap(cost, p.x, p.y - 50)) return;
  if (modOn("compress", "special")) absorbScrap();
  const a = p.aim;
  const x = clamp(p.x + Math.cos(a) * (p.r + k.radius + 18), k.radius, W - k.radius);
  const y = clamp(p.y + Math.sin(a) * (p.r + k.radius + 18), k.radius, H - k.radius);
  g.cubes.push({ kind: "cube", x, y, r: k.radius, hp: k.hp, maxHp: k.hp, life: k.life * mm("compress", "duration"), dmg: k.throwDamage * mm("compress", "damage"), flash: 0, angle: 0 });
  const free = g.cubes.filter(c => !c.held && !c.thrown && !c.dead);
  if (free.length > k.max) {
    free[0].dead = true;
    burst(free[0].x, free[0].y, "#9aa3ad", 10, 140);
  }
  g.cubeCooldown = k.cooldown * mm("compress", "cooldown");
  burst(x, y, "#9aa3ad", 12, 160);
  addText(x, y - 30, "-" + cost + " 고철", "#cfd6e0");
  sfx("press");
}

function cubeImpact(c) {
  const g = game;
  sfx("impact");
  const furnaceHit = blockIntoFurnace(c);
  const k = CONFIG.cube;
  c.thrown = null;
  c.dead = true;
  const dmg = c.dmg || k.throwDamage;
  const hitOwners = new Set();
  for (const e of g.enemies) {
    if (e.dead || e.held || furnaceHit && (e === furnaceHit.boss || e === furnaceHit.part)) continue;
    if (e.type === "part" && dist(e, c) > e.r + c.r) continue;
    const d = dist(e, c);
    if (d <= k.throwRadius + e.r) {
      damageEnemy(e, dmg, "scrapThrow", { hitOwners });
      if (isBossLike(e)) continue;
      e.stun = Math.max(e.stun || 0, CONFIG.claw.stun);
      if (d > 0) {
        e.x += ((e.x - c.x) / d) * 30;
        e.y += ((e.y - c.y) / d) * 30;
      }
    }
  }
  g.rings.push({ x: c.x, y: c.y, r: 0, max: k.throwRadius, life: 0.3, total: 0.3, color: "#cfd6e0" });
  burst(c.x, c.y, "#9aa3ad", 24, 260);
  g.shake = Math.min(8, g.shake + 5);
}

function placeMine() {
  const g = game;
  const k = CONFIG.mine;
  const p = g.player;
  if (g.mineCooldown > 0) return;
  if (g.mines.length >= k.max) {
    addText(p.x, p.y - 50, "지뢰는 " + k.max + "개까지", "#ff9a9a");
    return;
  }
  const cost = scrapCost(k.cost, "mine");
  if (!payScrap(cost, p.x, p.y - 50)) return;
  const at = mechPoint(p, MECH.shutter[0], MECH.shutter[1] + 12);
  g.mines.push({ x: at.x, y: at.y, r: k.radius, arm: k.armTime, blink: 0, dmg: k.damage * mm("mine", "damage"), radius: k.blastRadius * mm("mine", "range"), slow: modOn("mine", "slow") });
  g.mineCooldown = k.cooldown * mm("mine", "cooldown");
  addText(at.x, at.y - 24, "-" + cost + " 고철", "#cfd6e0");
  sfx("place");
}

function explodeMine(m) {
  const g = game;
  const k = CONFIG.mine;
  if (m.dead) return;
  m.dead = true;
  const radius = m.radius || k.blastRadius;
  const dmg = m.dmg || k.damage;
  const hitOwners = new Set();
  for (const e of g.enemies) {
    if (e.dead) continue;
    const d = dist(e, m);
    if (d <= radius + e.r) {
      damageEnemy(e, dmg, "mine", { hitOwners });
      if (m.slow) applySlow(e);
      if (isBossLike(e)) continue;
      e.stun = Math.max(e.stun || 0, 0.4);
      if (!e.held && d > 0) {
        e.x += ((e.x - m.x) / d) * 36;
        e.y += ((e.y - m.y) / d) * 36;
      }
    }
  }
  g.rings.push({ x: m.x, y: m.y, r: 0, max: radius, life: 0.35, total: 0.35, color: "#ffb347" });
  sfx("explode");
  burst(m.x, m.y, "#ffb347", 26, 300);
  burst(m.x, m.y, "#6b707a", 14, 160);
  g.shake = Math.min(10, g.shake + 6);
}

function startBoost() {
  const g = game;
  const k = CONFIG.boost;
  if (g.boostCooldown > 0) return;
  g.boost = k.duration * mm("boost", "duration");
  g.boostFx = { damage: mm("boost", "damage"), speed: mm("boost", "moveSpeed"), sweep: modOn("boost", "special") };
  g.boostCooldown = k.cooldown * mm("boost", "cooldown");
  for (const r of g.cleaners) burst(r.x, r.y, "#5ff0c8", 6, 100);
  addText(g.player.x, g.player.y - 50, "청소 가속!", "#5ff0c8");
  sfx("power");
}

function startOverclock() {
  const g = game;
  const k = CONFIG.overclock;
  if (g.overclockCooldown > 0 || g.overclock > 0 || g.recoil > 0) return;
  g.overclock = k.duration * mm("overclock", "duration");
  g.shield = modOn("overclock", "shield") ? g.player.maxHp * MODULE_TYPES.shield.ratio : 0;
  g.ocSteam = modOn("overclock", "special");
  g.overclockCooldown = k.cooldown * mm("overclock", "cooldown");
  burst(g.player.x, g.player.y, "#ff9a3c", 24, 240);
  addText(g.player.x, g.player.y - 50, "오버클럭! (무리하는 중…)", "#ff9a3c");
  sfx("power");
  g.shake = Math.min(8, g.shake + 3);
}

function updateSkills(dt) {
  const g = game;
  g.cubeCooldown = Math.max(0, g.cubeCooldown - dt);
  g.mineCooldown = Math.max(0, g.mineCooldown - dt);
  g.boostCooldown = Math.max(0, g.boostCooldown - dt);
  g.overclockCooldown = Math.max(0, g.overclockCooldown - dt);
  g.boost = Math.max(0, g.boost - dt);
  if (g.overclock > 0) {
    g.overclock -= dt;
    if (g.overclock <= 0) {
      g.overclock = 0;
      g.recoil = CONFIG.overclock.recoil;
      g.shield = 0;
      addText(g.player.x, g.player.y - 50, "털썩… (과열 반동)", "#9aa3ad");
      sfx("clunk");
      if (g.ocSteam) emergencySteam();
    }
  } else {
    g.recoil = Math.max(0, g.recoil - dt);
  }
  for (const c of g.cubes) {
    c.flash = Math.max(0, c.flash - dt);
    if (c.held || c.thrown || c.dead) continue;
    if (c.hot > 0) {
      c.hot -= dt;
      c.burnCd = (c.burnCd || 0) - dt;
      if (c.burnCd <= 0 && dist(c, g.player) < c.r + g.player.r) {
        c.burnCd = 0.5;
        hitTarget(g.player, 6);
      }
    }
    c.life -= dt;
    if (c.life <= 0) {
      c.dead = true;
      burst(c.x, c.y, "#9aa3ad", 10, 120);
    }
  }
  for (const m of g.mines) {
    if (m.dead) continue;
    m.arm -= dt;
    m.blink += dt;
    if (m.arm > 0) continue;
    for (const e of g.enemies) {
      if (!e.dead && !e.held && dist(e, m) < CONFIG.mine.trigger + e.r) {
        explodeMine(m);
        break;
      }
    }
  }
  if (g.eDownAt !== null && keyHeld("mine") && g.time - g.eDownAt >= CONFIG.mine.detonateHold) {
    g.eDownAt = null;
    detonateAll();
  }
  updatePuddles(dt);
  for (const r of g.rings) {
    r.life -= dt;
    r.r = r.max * (1 - r.life / r.total);
  }
}

function cleanupSkills() {
  const g = game;
  g.cubes = g.cubes.filter(c => !c.dead);
  g.mines = g.mines.filter(m => !m.dead);
  g.rings = g.rings.filter(r => r.life > 0);
}

function drawCube(c) {
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.angle);
  const s = c.r * 1.7;
  if (c.look === "car") {
    ctx.fillStyle = "#3a3640";
    for (const [x, y] of [[-14, -15], [8, -15], [-14, 11], [8, 11]]) ctx.fillRect(x, y, 8, 4);
    ctx.fillStyle = c.flash > 0 ? "#ffffff" : "#8a929c";
    ctx.fillRect(-20, -12, 40, 24);
    ctx.fillStyle = "#6f7680";
    ctx.fillRect(-16, -8, 10, 16);
    ctx.strokeStyle = "#1e1c21";
    ctx.lineWidth = 2;
    ctx.strokeRect(-20, -12, 40, 24);
    ctx.restore();
    return;
  }
  if (c.look === "barrel") {
    ctx.fillStyle = c.flash > 0 ? "#ffffff" : "#5fbf3a";
    ctx.beginPath();
    ctx.arc(0, 0, c.r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1e1c21";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#e8b931";
    ctx.fillRect(-c.r * 0.8, -2, c.r * 1.6, 4);
    ctx.restore();
    return;
  }
  ctx.fillStyle = c.flash > 0 ? "#ffffff" : c.hot > 0 ? "#ff7a1a" : c.look === "block" ? "#6b717c" : "#8d939c";
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.fillStyle = "#6b717c";
  ctx.fillRect(-s / 2 + 4, -s / 2 + 4, s / 2 - 4, s / 2 - 4);
  ctx.fillStyle = "#a9afb8";
  ctx.fillRect(2, 2, s / 2 - 6, s / 2 - 6);
  ctx.fillStyle = "#b5523b";
  ctx.fillRect(-s / 2 + 5, 4, 7, 5);
  ctx.fillStyle = "#e8b931";
  ctx.fillRect(4, -s / 2 + 5, 6, 4);
  ctx.strokeStyle = "#1e1c21";
  ctx.lineWidth = 2;
  ctx.strokeRect(-s / 2, -s / 2, s, s);
  ctx.restore();
  if (c.hp < c.maxHp && !c.thrown && !c.held) drawHpBar(c.x, c.y + c.r + 4, c.r * 2, c.hp / c.maxHp);
}

function drawCubes() {
  for (const c of game.cubes) if (!c.held && !c.thrown) drawCube(c);
}

function drawMines() {
  for (const m of game.mines) {
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.fillStyle = "#3a3640";
    ctx.beginPath();
    ctx.arc(0, 0, m.r + 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e8b931";
    ctx.beginPath();
    ctx.arc(0, 0, m.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1e1c21";
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, m.r, (i * Math.PI) / 2, (i * Math.PI) / 2 + Math.PI / 4);
      ctx.closePath();
      ctx.fill();
    }
    const on = m.arm > 0 ? Math.floor(m.blink * 10) % 2 === 0 : Math.floor(m.blink * 3) % 2 === 0;
    ctx.fillStyle = on ? "#ff4b4b" : "#7a2020";
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#1e1c21";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, m.r + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawRings() {
  for (const r of game.rings) {
    ctx.globalAlpha = clamp(r.life / r.total, 0, 1);
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function pressMine() {
  if (modOn("mine", "special")) game.eDownAt = game.time;
  else placeMine();
}

function releaseMine() {
  const g = game;
  if (g.eDownAt === null) return;
  g.eDownAt = null;
  placeMine();
}

function detonateAll() {
  const g = game;
  const list = g.mines.filter(m => !m.dead);
  if (!list.length) {
    addText(g.player.x, g.player.y - 50, "터뜨릴 지뢰가 없음", "#9aa3ad");
    return;
  }
  for (const m of list) explodeMine(m);
  addText(g.player.x, g.player.y - 50, "예약 기폭!", "#ffb347");
}

function absorbScrap() {
  const g = game;
  const p = g.player;
  let n = 0;
  for (const s of g.scraps) {
    if (s.dead || dist(s, p) > CONFIG.player.pickupRange * CONFIG.absorb.pickupMul) continue;
    s.dead = true;
    n++;
    const life = 0.35;
    g.particles.push({ x: s.x, y: s.y, vx: (p.x - s.x) / life, vy: (p.y - s.y) / life, life, max: life, color: "#cfd6e0", size: 5 });
  }
  if (n > 0) {
    g.scrap += n;
    g.scrapPulse = 0.4;
    addText(p.x, p.y - 70, "+" + n + " 고철 흡수", "#ffe27a");
  }
}

function emergencySteam() {
  const g = game;
  const k = CONFIG.steam;
  const p = g.player;
  const range = CONFIG.player.pickupRange * k.pickupMul;
  for (const e of g.enemies) {
    if (e.dead || e.held || !CONFIG.enemies[e.type] || !CONFIG.enemies[e.type].small) continue;
    const d = dist(e, p);
    if (d > range + e.r || d === 0) continue;
    e.x = p.x + ((e.x - p.x) / d) * (range + e.r + 4);
    e.y = p.y + ((e.y - p.y) / d) * (range + e.r + 4);
    e.x = clamp(e.x, e.r, W - e.r);
    e.y = clamp(e.y, e.r, H - e.r);
    e.stun = Math.max(e.stun || 0, k.stun);
  }
  const cp = mechPoint(p, MECH.chimney[0], MECH.chimney[1]);
  for (let i = 0; i < 30; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = rand(80, 260);
    const life = rand(0.5, 1);
    g.particles.push({ x: cp.x, y: cp.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color: "#e6e8ec", size: rand(6, 12) });
  }
  g.rings.push({ x: p.x, y: p.y, r: 0, max: range, life: 0.4, total: 0.4, color: "#e6e8ec" });
  addText(p.x, p.y - 70, "비상 배기!", "#e6e8ec");
}

function spawnPuddle(b) {
  const t = rand(0.15, 1);
  game.puddles.push({ x: b.sx + (b.ex - b.sx) * t + rand(-8, 8), y: b.sy + (b.ey - b.sy) * t + rand(-8, 8), r: CONFIG.puddle.radius * mm("sludge", "range") * rand(0.8, 1.2), life: CONFIG.puddle.life, total: CONFIG.puddle.life });
}

function inPuddle(e) {
  for (const pd of game.puddles) if (dist(e, pd) < pd.r + e.r * 0.5) return true;
  return false;
}

function applySlow(e) {
  e.slowT = MODULE_TYPES.slow.time;
}

function slowMul(e) {
  let m = 1;
  if (e.slowT > 0) m = Math.min(m, 1 - MODULE_TYPES.slow.amount);
  if (inPuddle(e)) m = Math.min(m, CONFIG.puddle.slow);
  return m;
}

function updateCleanerSpecials(dt, dmgMul) {
  const g = game;
  const f = CONFIG.fusion;
  if (modOn("cleaner", "special")) {
    const pool = g.cleaners.filter(r => !r.dead && !r.fused && r.mode === "work" && r.launch <= 0);
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const a = pool[i];
        const b = pool[j];
        if (a.dead || b.dead || a.fused || b.fused || dist(a, b) > a.r + b.r + 2) continue;
        a.fused = true;
        a.r = f.radius;
        a.maxHp += b.maxHp;
        a.hp += b.hp;
        a.carry += b.carry;
        a.carryMax += b.carryMax;
        a.dmg += b.dmg;
        a.interval = (a.interval + b.interval) / 2;
        a.speed = (a.speed + b.speed) / 2;
        a.sight = Math.max(a.sight, b.sight);
        a.reach = Math.max(a.reach, b.reach);
        a.x = (a.x + b.x) / 2;
        a.y = (a.y + b.y) / 2;
        a.slotIds = (a.slotIds || []).concat(b.slotIds || []);
        if (g.cleanerCommand && g.cleanerCommand.selected.has(b)) { g.cleanerCommand.selected.delete(b); g.cleanerCommand.selected.add(a); }
        if (g.selectedCleaner === b) { a.role = b.role; a.order = b.order; g.selectedCleaner = a; }
        b.dead = true;
        burst(a.x, a.y, "#e8b931", 16, 180);
        addText(a.x, a.y - 26, "융합!", "#e8b931");
      }
    }
  }
  for (const r of g.cleaners) {
    if (!r.fused || r.dead) continue;
    r.spinTimer = (r.spinTimer || 0) - dt;
    r.spinFx = Math.max(0, (r.spinFx || 0) - dt);
    if (r.mode !== "work" || r.spinTimer > 0) continue;
    const range = (r.r + r.reach) * f.spinRangeMul;
    const near = g.enemies.filter(e => cleanerCanHit(e) && !e.held && !e.thrown && dist(e, r) <= range + e.r);
    if (near.length < 2) continue;
    const hitOwners = new Set();
    for (const e of near) damageEnemy(e, r.dmg * dmgMul, "cleaner", { hitOwners });
    r.spinTimer = f.spinInterval;
    r.spinFx = 0.25;
    burst(r.x, r.y, "#e8b931", 8, 160);
  }
  for (const r of g.cleaners) {
    if (r.dead || !r.sweep || r.mode !== "return") continue;
    for (const s of g.scraps) {
      if (r.carry >= r.carryMax) break;
      if (!s.dead && dist(r, s) < r.r + CONFIG.emergency.range) {
        s.dead = true;
        r.carry++;
      }
    }
  }
}

function updatePuddles(dt) {
  const g = game;
  for (const pd of g.puddles) pd.life -= dt;
  g.puddles = g.puddles.filter(pd => pd.life > 0);
}

function drawPuddles() {
  for (const pd of game.puddles) {
    ctx.globalAlpha = clamp(pd.life / pd.total, 0, 1) * 0.55;
    ctx.fillStyle = "#6f8f22";
    ctx.beginPath();
    ctx.ellipse(pd.x, pd.y, pd.r, pd.r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#a9c84a";
    ctx.beginPath();
    ctx.ellipse(pd.x - pd.r * 0.2, pd.y - pd.r * 0.15, pd.r * 0.45, pd.r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
