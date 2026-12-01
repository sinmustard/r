const GAG = {
  hitLines: ["보증기간 만료", "A/S 불가", "부품 단종", "리콜 대상", "중고 매물 등록"],
  okLines: ["오… 됐네요", "네 잘하시네요…", "통과요", "음 그럭저럭"],
  mail: {
    "steel-factory": "금일 용광로 가동률 120% 달성 예정. 공장장님은 재료로 투입 바랍니다.",
    "auto-factory": "금일 생산 목표: 플레이어 1대 폐차.",
    "chemical-factory": "신제품 시음회를 개최합니다. 참석은 강제입니다.",
    executioner: "인사평가 결과를 알려 드립니다. 해고. 즉시 집행합니다.",
    "central-ai": "전 직원에게: 인류 말살 프로젝트 마감은 오늘입니다. 야근 수당 없음.",
    basic: "출근하셨군요. 퇴근은 없습니다.",
    press: "출근 도장 찍으러 왔습니다. 꾹."
  },
  bossCause: {
    "steel-factory": "철강공장과 정면으로 결재 충돌",
    "auto-factory": "자동차공장 설비 점검 중 끼임",
    "chemical-factory": "화학공장에 너무 가까이 붙어 있다 녹음",
    executioner: "집행자에게 직접 해고 통보 받음",
    "central-ai": "중앙 AI에게 업데이트당함"
  },
  shotCause: { car: "불량 차량에 치여 폐차 처리됨", block: "강철 블록에 깔려 납작해짐", barrel: "약품통에 맞고 시음회 강제 참석" }
};

function gagPick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function deathCause() {
  const g = game;
  const p = g.player;
  const b = g.boss;
  if (b && !b.dead && dist(b, p) < b.r + p.r + 6) return GAG.bossCause[b.kind] || "보스와 정면으로 결재 충돌";
  const shot = (g.bossShots || []).find(s => dist(s, p) < (s.r || 16) + p.r + 12);
  if (shot) return GAG.shotCause[shot.kind] || "날아온 무언가에 맞음";
  const hits = (g.hazards || []).filter(h => !h.dead && !h.lane && h.t >= h.warn && (h.damage || h.dps) && hazardHits(h, p));
  if (hits.some(h => h.shape === "flood")) return "범람에 휩쓸려 배수구로 퇴근함";
  if (hits.some(h => h.shape === "outside")) return "시스템 붕괴 구역에서 야근하다 실종";
  if (hits.some(h => h.molten)) return "쇳물에 발 담그고 퇴근 못 함";
  if (hits.some(h => h.chem)) return "약품 시음회에서 과음함";
  if (hits.some(h => h.spark)) return "용접 불꽃에 그을려 바비큐됨";
  if (hits.length) return "바닥 예고를 안 읽음";
  if (b && !b.dead && b.kind === "auto-factory" && (g.hazards || []).some(h => h.lane && hazardHits(h, p))) return "컨베이어에 실려 퇴근함";
  const e = g.enemies.find(o => !o.dead && o !== b && dist(o, p) < (o.r || 16) + p.r + 30);
  if (e) return "로봇 동료에게 텃세당함";
  return "원인 불명 · 서류 분실";
}

function gagHit(p) {
  const g = game;
  g.cause = deathCause();
  if (g.time - (g.gagHitAt === undefined ? -9 : g.gagHitAt) < 1.5 || Math.random() > 0.14) return;
  g.gagHitAt = g.time;
  addText(p.x + rand(-20, 20), p.y - 64, gagPick(GAG.hitLines), "#ff9a9a");
  const a = Math.random() * Math.PI * 2;
  if (!g.junk) g.junk = [];
  g.junk.push({ x: p.x, y: p.y, vx: Math.cos(a) * rand(160, 260), vy: Math.sin(a) * rand(160, 260), rot: 0, spin: rand(-14, 14), life: 8 });
  sfx("latch");
}

function bossMail(kind, from) {
  game.mail = { from, text: GAG.mail[kind] || GAG.mail.basic, t: 5.5 };
  sfx("pick");
}

function updateGag(dt) {
  const g = game;
  const p = g.player;
  if (p.hp < (g.lastHp === undefined ? p.hp : g.lastHp)) g.cause = deathCause();
  g.lastHp = p.hp;
  if (g.mail) {
    g.mail.t -= dt;
    if (g.mail.t <= 0) g.mail = null;
  }
  for (const j of g.junk || []) {
    j.x += j.vx * dt;
    j.y += j.vy * dt;
    const f = Math.pow(0.08, dt);
    j.vx *= f;
    j.vy *= f;
    j.rot += j.spin * dt * Math.min(1, Math.hypot(j.vx, j.vy) / 60 + 0.1);
    if (j.x < 6 || j.x > W - 6) j.vx *= -1;
    if (j.y < 6 || j.y > H - 6) j.vy *= -1;
    j.x = clamp(j.x, 6, W - 6);
    j.y = clamp(j.y, 6, H - 6);
    j.life -= dt;
  }
  if (g.junk) g.junk = g.junk.filter(j => j.life > 0);
  if (p.moving || state !== "play") {
    p.idleT = 0;
    p.dozing = false;
  } else {
    p.idleT = (p.idleT || 0) + dt;
    if (!p.dozing && p.idleT > 6) {
      p.dozing = true;
      p.zzz = 0;
      addText(p.x, p.y - 70, "절전 모드 진입", "#7fd3ff");
    }
    if (p.dozing) {
      p.zzz -= dt;
      if (p.zzz <= 0) {
        p.zzz = 1.6;
        addText(p.x + 26, p.y - 50, "Zzz", "#9aa3ad");
      }
    }
  }
}

function drawJunk() {
  for (const j of game.junk || []) {
    ctx.save();
    ctx.globalAlpha = clamp(j.life, 0, 1);
    ctx.translate(j.x, j.y);
    ctx.rotate(j.rot);
    ctx.fillStyle = "#b8bec7";
    ctx.strokeStyle = "#1e1c21";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) ctx.lineTo(Math.cos(i * Math.PI / 3) * 5, Math.sin(i * Math.PI / 3) * 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#8a8f99";
    ctx.fillRect(4, -1.5, 9, 3);
    ctx.fillStyle = "#1e1c21";
    ctx.fillRect(-0.75, -3.5, 1.5, 7);
    ctx.restore();
  }
}

function drawMail() {
  const m = game.mail;
  if (!m) return;
  const x = 20;
  const y = 118;
  const w = 432;
  const h = 76;
  ctx.save();
  ctx.globalAlpha = clamp(m.t * 2, 0, 1) * clamp((5.5 - m.t) * 4, 0, 1);
  ctx.fillStyle = "rgba(236,238,242,0.96)";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "#1e1c21";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = "#3a6fb0";
  ctx.fillRect(x, y, w, 22);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 10, y + 5, 16, 12);
  ctx.beginPath();
  ctx.moveTo(x + 10, y + 5);
  ctx.lineTo(x + 18, y + 12);
  ctx.lineTo(x + 26, y + 5);
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillText("[업무 메일] 발신: " + m.from + "  ·  수신: 공장장", x + 34, y + 11);
  ctx.fillStyle = "#1e1c21";
  ctx.font = `bold 15px ${FONT}`;
  const words = m.text.split(" ");
  let line = "";
  let ly = y + 38;
  for (const wd of words) {
    const next = line ? line + " " + wd : wd;
    if (ctx.measureText(next).width > w - 24 && line) {
      ctx.fillText(line, x + 12, ly);
      line = wd;
      ly += 20;
    } else line = next;
  }
  ctx.fillText(line, x + 12, ly);
  ctx.restore();
}

function scrapWord() {
  return game.time % 25 > 22 ? "재활용 가능 자원(아마도)" : "고철";
}
