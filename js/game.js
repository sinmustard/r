const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const W = CONFIG.width;
const H = CONFIG.height;
const FONT = "'Pretendard', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif";

const MECH = {
  scale: 0.095,
  spriteScale: 0.25,
  anchor: [780, 520],
  body: [82, 132],
  legLeft: [448, 836],
  legRight: [876, 836],
  shoulder: [41, -1],
  pipeSegments: 3,
  pipeSegment: 11,
  nozzle: 11,
  pipeLength: 48,
  chimney: [31, -20],
  shutter: [0, 27],
  claw: [-59.85, 27.34],
  clawShoulder: [-50.35, 6.46],
  craneFrames: [[104,153,104,265],[98,153,98,265],[78,153,185,231],[66,153,240,217],[80,145,240,205],[74,145,249,170],[66,145,248,166],[65,145,257,156],[80,142,177,150],[75,139,216,178],[72,138,210,197],[66,136,169,222],[91,134,109,217],[80,134,217,192],[70,130,238,186],[84,131,85,236]]
};

const SPRITES = {};

const FILTERED = new Map();

function filtered(img, filter) {
  if (!filter || !img || !img.naturalWidth) return img;
  let byFilter = FILTERED.get(img);
  if (!byFilter) {
    byFilter = new Map();
    FILTERED.set(img, byFilter);
  }
  let out = byFilter.get(filter);
  if (!out) {
    out = document.createElement("canvas");
    out.width = img.naturalWidth;
    out.height = img.naturalHeight;
    out.naturalWidth = img.naturalWidth;
    out.naturalHeight = img.naturalHeight;
    const c = out.getContext("2d");
    c.filter = filter;
    c.drawImage(img, 0, 0);
    byFilter.set(filter, out);
  }
  return out;
}

function loadSprite(name, src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      SPRITES[name] = img;
      resolve();
    };
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rand = (a, b) => a + Math.random() * (b - a);

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function nearest(list, from, range) {
  let best = null;
  let bestDist = range;
  for (const o of list) {
    if (o.dead) continue;
    const d = dist(o, from);
    if (d < bestDist) {
      bestDist = d;
      best = o;
    }
  }
  return best;
}

function moveToward(o, tx, ty, step) {
  const dx = tx - o.x;
  const dy = ty - o.y;
  const d = Math.hypot(dx, dy);
  if (d <= step || d === 0) {
    o.x = tx;
    o.y = ty;
    return;
  }
  o.x += (dx / d) * step;
  o.y += (dy / d) * step;
}

function separate(list, strength) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = a.r + b.r;
      if (d > 0 && d < min) {
        const push = ((min - d) / 2) * strength;
        const ha = a.type === "boss";
        const hb = b.type === "boss";
        const ka = ha && !hb ? 0 : hb && !ha ? 2 : 1;
        a.x -= (dx / d) * push * ka;
        a.y -= (dy / d) * push * ka;
        b.x += (dx / d) * push * (2 - ka);
        b.y += (dy / d) * push * (2 - ka);
      }
    }
  }
}

function pushOut(o, from) {
  const dx = o.x - from.x;
  const dy = o.y - from.y;
  const d = Math.hypot(dx, dy);
  const min = o.r + from.r;
  if (d > 0 && d < min) {
    o.x = from.x + (dx / d) * min;
    o.y = from.y + (dy / d) * min;
  }
}

function shoveAside(o, e) {
  const vx = e.x - (e.lastX === undefined ? e.x : e.lastX);
  const vy = e.y - (e.lastY === undefined ? e.y : e.lastY);
  e.lastX = e.x;
  e.lastY = e.y;
  const dx = o.x - e.x;
  const dy = o.y - e.y;
  const min = o.r + e.r;
  if (dx * dx + dy * dy >= min * min) return;
  const v = Math.hypot(vx, vy);
  if (v > 2) {
    const ux = vx / v;
    const uy = vy / v;
    const along = dx * ux + dy * uy;
    const side = -dx * uy + dy * ux;
    const s = side >= 0 ? 1 : -1;
    const off = Math.sqrt(Math.max(0, min * min - Math.min(along * along, min * min * 0.5)));
    o.x = e.x + ux * along - uy * s * off;
    o.y = e.y + uy * along + ux * s * off;
  } else pushOut(o, e);
  o.x = clamp(o.x, o.r, W - o.r);
  o.y = clamp(o.y, o.r, H - o.r);
}

function resize() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = W * s + "px";
  canvas.style.height = H * s + "px";
  canvas.width = Math.round(W * s * dpr);
  canvas.height = Math.round(H * s * dpr);
}
window.addEventListener("resize", resize);
resize();

const keys = new Set();
const mouse = { x: W / 2, y: H / 2, spray: false };
let state = "title";
let overAt = 0;
let game = newGame();

function newGame() {
  return {
    player: { x: W / 2, y: H / 2, r: CONFIG.player.radius, hp: CONFIG.player.hp, maxHp: CONFIG.player.hp, aim: 0, facing: 1, moving: false, flash: 0, walk: 0, smoke: 0 },
    tank: CONFIG.sludge.tank,
    tankLocked: false,
    held: null,
    clawCooldown: 0,
    cubes: [],
    mines: [],
    rings: [],
    cubeCooldown: 0,
    mineCooldown: 0,
    boost: 0,
    boostFx: { damage: 1, speed: 1, sweep: false },
    boostCooldown: 0,
    shield: 0,
    ocSteam: false,
    overclock: 0,
    recoil: 0,
    overclockCooldown: 0,
    cartridges: newCartridges(),
    puddles: [],
    hazards: [],
    bossShots: [],
    puddleTimer: 0,
    eDownAt: null,
    refillWait: 0,
    beam: null,
    cleaners: [],
    autoEject: true,
    cleanerSlots: [],
    enemies: [],
    scraps: [],
    particles: [],
    texts: [],
    ejectCooldown: 0,
    scrap: 0,
    scrapPulse: 0,
    kills: 0,
    zone: 1,
    lastZone: finalZone(),
    step: 0,
    node: null,
    lastNode: null,
    level: 0,
    boss: null,
    toSpawn: 0,
    spawnTimer: 0,
    clearTimer: -1,
    banner: 0,
    bannerText: "",
    shake: 0,
    time: 0
  };
}

function startGame() {
  if (!tutorialDone()) {
    startGuide(true);
    return;
  }
  game = newGame();
  state = "play";
  mouse.spray = false;
  openRoute();
}

function finalZone() {
  return clearCount() >= CONFIG.unlockZone5 ? CONFIG.bosses.length : CONFIG.bosses.length - 1;
}

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (e) {
    return null;
  }
  return null;
}

const KEY_ACTIONS = [
  ["up", "위로 이동"],
  ["down", "아래로 이동"],
  ["left", "왼쪽으로 이동"],
  ["right", "오른쪽으로 이동"],
  ["claw", "집게팔"],
  ["spray", "오염 폐수"],
  ["cleaner", "청소 로봇 사출"],
  ["recall", "청소 로봇 회수"],
  ["order", "로봇 지휘창"],
  ["guard", "로봇 호위 · 자동"],
  ["mine", "압축 지뢰"],
  ["compress", "고철 압축"],
  ["boost", "청소 가속"],
  ["overclock", "오버클럭"],
  ["autoAim", "오토에임"],
  ["pause", "일시정지"]
];

const DEFAULT_KEYS = {
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  claw: ["KeyJ", null],
  spray: ["KeyK", null],
  cleaner: ["KeyQ", null],
  recall: ["KeyR", null],
  order: ["KeyG", null],
  guard: ["KeyH", null],
  mine: ["KeyE", null],
  compress: ["KeyF", null],
  boost: ["ShiftLeft", "ShiftRight"],
  overclock: ["Space", null],
  autoAim: ["KeyT", null],
  pause: ["KeyP", null]
};

const settings = Object.assign({ shake: true, volume: 100, autoAim: false }, JSON.parse(store("factory-settings") || "{}"));
if (settings.sound === false && settings.volume === 100) settings.volume = 0;
delete settings.sound;
settings.keys = loadKeys(settings.keys);

function loadKeys(saved) {
  const out = {};
  for (const [a] of KEY_ACTIONS) {
    const v = saved && Array.isArray(saved[a]) ? saved[a] : DEFAULT_KEYS[a];
    out[a] = [0, 1].map(i => (typeof v[i] === "string" ? v[i] : null));
  }
  return out;
}

function saveSettings() {
  store("factory-settings", JSON.stringify(settings));
}

function keyIs(action, code) {
  return settings.keys[action].includes(code);
}

function keyHeld(action) {
  return settings.keys[action].some(c => c && keys.has(c));
}

const KEY_SYMBOLS = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Space: "Space", Enter: "Enter", Tab: "Tab", Backspace: "Backspace", CapsLock: "Caps", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/" };

function keyName(code, side) {
  if (!code) return "-";
  if (KEY_SYMBOLS[code]) return KEY_SYMBOLS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return "Num" + code.slice(6);
  const m = code.match(/^(Shift|Control|Alt|Meta)(Left|Right)$/);
  if (m) return (side ? (m[2] === "Left" ? "왼쪽 " : "오른쪽 ") : "") + { Shift: "Shift", Control: "Ctrl", Alt: "Alt", Meta: "Meta" }[m[1]];
  return code;
}

function keyLabel(action) {
  const names = [...new Set(settings.keys[action].filter(Boolean).map(c => keyName(c)))];
  return names.length ? names.join("/") : "없음";
}

function cartKey(cart) {
  const map = { cleaner: "cleaner", sludge: "spray", claw: "claw", compress: "compress", mine: "mine", boost: "boost", overclock: "overclock" };
  const label = map[cart.id] ? keyLabel(map[cart.id]) : "";
  if (cart.id === "claw") return label + "·좌클릭";
  if (cart.id === "sludge") return label + "·우클릭";
  return label;
}

function setVolume(v) {
  settings.volume = clamp(Math.round(v / 5) * 5, 0, 100);
  saveSettings();
  if (typeof sfxVolume === "function") sfxVolume();
}

function clearCount() {
  try {
    return Number(localStorage.getItem("factory-clears")) || 0;
  } catch (e) {
    return 0;
  }
}

function addClear() {
  const n = clearCount() + 1;
  try {
    localStorage.setItem("factory-clears", String(n));
  } catch (e) {
    return n;
  }
  return n;
}

function canRestart() {
  return state === "over" && performance.now() - overAt > 800;
}

function resultButtonRects() {
  return [
    { x: W / 2 - 270, y: 420, w: 250, h: 62 },
    { x: W / 2 + 20, y: 420, w: 250, h: 62 }
  ];
}

function goTitle() {
  routeEl.hidden = true;
  upgradeEl.hidden = true;
  state = "title";
  titleView = "menu";
  titleIndex = 0;
  mouse.spray = false;
}

let titleView = "menu";
let titleIndex = 0;
let keyCol = 0;
let keyWait = null;
let sliderDrag = false;

function setView(v, index) {
  titleView = v;
  titleIndex = index || 0;
  keyCol = 0;
  keyWait = null;
}

function titleBack() {
  if (titleView === "keys") setView("settings", 4);
  else if (titleView === "aimConfirm") setView("settings", 1);
  else setView("menu");
}

function titleButtonsFor(view) {
  if (view === "settings") {
    return [
      { label: "소리", slider: true, value: settings.volume, action: () => setVolume(settings.volume > 0 ? 0 : 100) },
      { label: "오토에임 · " + (settings.autoAim ? "켜짐" : "꺼짐"), action: () => (settings.autoAim ? toggleAutoAim() : setView("aimConfirm", 1)) },
      { label: "화면 흔들림 · " + (settings.shake ? "켜짐" : "꺼짐"), action: () => { settings.shake = !settings.shake; saveSettings(); } },
      { label: "전체 화면 · " + (document.fullscreenElement ? "켜짐" : "꺼짐"), action: toggleFullscreen },
      { label: "키 변경", action: () => setView("keys") },
      { label: "돌아가기", action: () => setView("menu", 3) }
    ];
  }
  if (view === "aimConfirm") {
    return [
      { label: "예", action: () => { toggleAutoAim(); setView("settings", 1); } },
      { label: "아니요", action: () => setView("settings", 1) }
    ];
  }
  if (view === "keys") {
    return KEY_ACTIONS.map(([a, name]) => ({ label: name, keyRow: a, action: () => { keyWait = { action: a, col: keyCol }; } })).concat([
      { label: "기본값으로", action: () => { settings.keys = loadKeys(null); saveSettings(); } },
      { label: "돌아가기", action: titleBack }
    ]);
  }
  if (view === "reset") {
    return [
      { label: "기록 지우기", action: () => { store("factory-clears", null); setView("menu"); } },
      { label: "취소", action: () => setView("menu") }
    ];
  }
  return [
    { label: "게임 시작", action: () => startGame() },
    { label: "게임 설명", action: () => startGuide(false, true) },
    { label: "튜토리얼", action: () => startGuide(false) },
    { label: "설정", action: () => setView("settings") },
    { label: "기록 초기화", action: () => setView("reset") }
  ];
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => {});
}
const titleScene = {
  t: 0,
  scale: 2.4,
  mech: { x: 860, y: 470, r: 34, aim: 0, facing: 1, moving: false, flash: 0, walk: 0 },
  drones: [],
  particles: [],
  spawn: 0,
  fire: 1.5,
  beam: null,
  smoke: 0
};

function titleButtonRect(i) {
  if (titleView === "keys") {
    const n = KEY_ACTIONS.length;
    if (i < n) return { x: 120, y: 112 + i * 31, w: 560, h: 28 };
    return { x: 120 + (i - n) * 290, y: 616, w: 270, h: 40 };
  }
  if (titleView === "settings") return { x: 120, y: 392 + i * 46, w: 340, h: 40 };
  return { x: 120, y: 392 + i * 52, w: 300, h: 42 };
}

function keyCellRect(i, col) {
  const r = titleButtonRect(i);
  return { x: r.x + 260 + col * 150, y: r.y + 3, w: 138, h: r.h - 6 };
}

function sliderRect(r) {
  return { x: r.x + 110, y: r.y + r.h / 2 - 6, w: 150, h: 12 };
}

function sliderSet(x) {
  const t = sliderRect(titleButtonRect(0));
  setVolume(((x - t.x) / t.w) * 100);
  sfx("ui");
}

function inRect(r, x, y) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function titleHover() {
  if (sliderDrag) {
    sliderSet(mouse.x);
    return true;
  }
  if (keyWait) return false;
  const titleButtons = titleButtonsFor(titleView);
  for (let i = 0; i < titleButtons.length; i++) {
    if (inRect(titleButtonRect(i), mouse.x, mouse.y)) {
      titleIndex = i;
      if (titleButtons[i].keyRow) for (const col of [0, 1]) if (inRect(keyCellRect(i, col), mouse.x, mouse.y)) keyCol = col;
      return true;
    }
  }
  return false;
}

function titleClick() {
  if (keyWait) {
    keyWait = null;
    return;
  }
  const titleButtons = titleButtonsFor(titleView);
  for (let i = 0; i < titleButtons.length; i++) {
    const r = titleButtonRect(i);
    if (!inRect(r, mouse.x, mouse.y)) continue;
    const b = titleButtons[i];
    titleIndex = i;
    if (b.slider) {
      const t = sliderRect(r);
      if (mouse.x >= t.x - 12) {
        sliderDrag = true;
        sliderSet(mouse.x);
        return;
      }
    }
    if (b.keyRow) {
      const col = [0, 1].find(c => inRect(keyCellRect(i, c), mouse.x, mouse.y));
      if (col === undefined) return;
      keyCol = col;
    }
    sfx("ui");
    b.action();
    return;
  }
}

function bindKey(code) {
  const { action, col } = keyWait;
  keyWait = null;
  if (code === "Escape") return;
  if (code === "Delete" || code === "Backspace") {
    settings.keys[action][col] = null;
    saveSettings();
    return;
  }
  const old = settings.keys[action][col];
  for (const [a] of KEY_ACTIONS) {
    const list = settings.keys[a];
    for (let i = 0; i < 2; i++) {
      if (list[i] !== code || (a === action && i === col)) continue;
      list[i] = a === action || list[1 - i] === old ? null : old;
    }
  }
  settings.keys[action][col] = code;
  const other = settings.keys[action][1 - col];
  if (other === code) settings.keys[action][1 - col] = null;
  saveSettings();
  sfx("ui");
}

function titleKey(code) {
  if (keyWait) {
    bindKey(code);
    return;
  }
  if (titleView !== "menu" && (code === "Escape" || code === "Backspace")) {
    titleBack();
    return;
  }
  const titleButtons = titleButtonsFor(titleView);
  const n = titleButtons.length;
  const b = titleButtons[titleIndex];
  if (code === "KeyW" || code === "ArrowUp") titleIndex = (titleIndex + n - 1) % n;
  if (code === "KeyS" || code === "ArrowDown") titleIndex = (titleIndex + 1) % n;
  if (code === "KeyA" || code === "ArrowLeft" || code === "KeyD" || code === "ArrowRight") {
    const dir = code === "KeyA" || code === "ArrowLeft" ? -1 : 1;
    if (b.slider) {
      setVolume(settings.volume + dir * 10);
      sfx("ui");
    } else if (b.keyRow) keyCol = dir < 0 ? 0 : 1;
    else if (titleView === "keys" && titleIndex >= KEY_ACTIONS.length) titleIndex = KEY_ACTIONS.length + (dir < 0 ? 0 : 1);
  }
  if (code === "Delete" && b.keyRow) {
    settings.keys[b.keyRow][keyCol] = null;
    saveSettings();
  }
  if (code === "Space" || code === "Enter") {
    sfx("ui");
    b.action();
  }
}

window.addEventListener("keydown", e => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code) || keyWait) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  onPress(e.code);
});
window.addEventListener("keyup", e => {
  keys.delete(e.code);
  if (state === "play" && keyIs("mine", e.code)) releaseMine();
});
window.addEventListener("blur", () => {
  keys.clear();
  mouse.spray = false;
  if (state === "play") state = "pause";
});
window.addEventListener("mousemove", e => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - rect.left) / rect.width) * W;
  mouse.y = ((e.clientY - rect.top) / rect.height) * H;
  canvas.style.cursor = state === "title" && titleHover() ? "pointer" : "crosshair";
});
window.addEventListener("mousedown", e => {
  if (e.target.closest && e.target.closest("#cleaner-command")) return;
  if (e.button === 2) {
    if (state === "play") mouse.spray = true;
    return;
  }
  if (e.button !== 0) return;
  if (state === "title") {
    titleClick();
    return;
  }
  if (state === "guide") {
    guideNext();
    return;
  }
  if (state === "over") {
    if (!canRestart()) return;
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width * W;
    const y = (e.clientY - rect.top) / rect.height * H;
    const buttons = resultButtonRects();
    if (inRect(buttons[0], x, y)) startGame();
    else if (inRect(buttons[1], x, y)) goTitle();
    return;
  }
  if (state === "pause") {
    state = "play";
    return;
  }
  if (state === "play") useClaw();
});
window.addEventListener("mouseup", e => {
  sliderDrag = false;
  if (e.button === 2) mouse.spray = false;
});
window.addEventListener("contextmenu", e => e.preventDefault());

function toggleAutoAim() {
  settings.autoAim = !settings.autoAim;
  saveSettings();
  if (state === "play" || state === "pause") addText(game.player.x, game.player.y - 70, settings.autoAim ? "오토에임 켜짐" : "오토에임 꺼짐", "#e8b931");
}

function selectedCleaner() {
  const list = game.cleaners.filter(r => !r.dead);
  if (!list.includes(game.selectedCleaner)) game.selectedCleaner = list[0] || null;
  return game.selectedCleaner;
}

function cycleCleaner() {
  const list = game.cleaners.filter(r => !r.dead);
  const at = list.indexOf(game.selectedCleaner);
  game.selectedCleaner = list.length ? list[(at + 1) % list.length] : null;
}

function cleanerOrder(r) {
  return r.order || (r.order = { mode: r.role || "auto", target: null });
}

function setCleanerOrder(mode) {
  const r = selectedCleaner();
  if (!r) return;
  let target = null;
  if (mode === "target") {
    const point = settings.autoAim ? r : mouse;
    target = nearest(game.enemies.filter(e => !e.dead && e.hp > 0 && !e.held && !e.thrown), point, settings.autoAim ? Infinity : 110);
    if (!target) { addText(r.x, r.y - 30, "지정할 대상이 없음", "#bfc7cc"); return; }
  }
  if (mode !== "target") { r.role = mode; rememberCleanerRole(r); }
  r.order = { mode, target };
  r.mode = "work";
  addText(r.x, r.y - 30, mode === "target" ? "목표 지정" : mode === "guard" ? "본체 호위" : "자율 행동", "#76dacb");
}

function cleanerTarget(r, sight) {
  const order = cleanerOrder(r);
  if (order.target && !order.target.dead && order.target.hp > 0 && !order.target.held && !order.target.thrown) return order.target;
  if (order.target || order.mode === "target") { order.mode = r.role || "auto"; order.target = null; }
  const list = game.enemies.filter(e => !e.dead && e.hp > 0 && !e.held && !e.thrown);
  if (order.mode === "collect") return null;
  if (order.mode === "facility") return nearest(list.filter(e => e.cleanerOnly), r, Infinity);
  return nearest(list.filter(e => !e.cleanerOnly && (order.mode !== "guard" || dist(e, game.player) <= 230)), r, sight);
}

function cleanerRole() {
  for (const role of ["attack", "facility", "guard", "collect"]) if (modOn("cleaner", "role_" + role)) return role;
  return "auto";
}

function cleanerLimit() {
  return CONFIG.cleaner.max + (modOn("cleaner", "capacity") ? MODULE_TYPES.capacity.add : 0);
}

function freeCleanerSlot() {
  const used = new Set(game.cleaners.filter(r=>!r.dead).flatMap(r=>r.slotIds || []));
  for(let i=0;i<cleanerLimit();i++)if(!used.has(i))return i;
  return -1;
}

function rememberCleanerRole(r, save = true) {
  if (!save) return;
  game.cleanerSlots = game.cleanerSlots || [];
  for(const i of r.slotIds || [])game.cleanerSlots[i] = r.role || "auto";
}

function updateAutoCleaners() {
  if(state !== "play" || !game.node || game.clearTimer >= 0 || game.tutorial || !game.autoEject) return;
  if(game.ejectCooldown <= 0 && cleanerCount() < cleanerLimit()) ejectCleaner();
}

function cleanerRoleLabel(role) {
  return ({auto:"자율",attack:"공격",facility:"설비 작업",guard:"호위",collect:"수집",target:"목표 공격"})[role] || "자율";
}

function openCleanerCommand(robot = selectedCleaner(), automatic = false) {
  const g=game;
  if(automatic && g.commandIntroduced && !(g.cleanerCommand && g.cleanerCommand.open))return;
  g.commandIntroduced=true;
  if(!g.cleanerCommand)g.cleanerCommand={open:false,selected:new Set()};
  const panel=g.cleanerCommand;
  if(!panel.open) { panel.selected.clear(); if(robot)panel.selected.add(robot); }
  panel.open=true; panel.last=0;
  mouse.spray=false;
}

function closeCleanerCommand() {
  if(!game.cleanerCommand)return;
  game.cleanerCommand.open=false;
  for(const r of game.cleaners)if(r.unassigned) { r.unassigned=false;rememberCleanerRole(r); }
}

function toggleCleanerCommand() {
  if(game.cleanerCommand && game.cleanerCommand.open)closeCleanerCommand();else openCleanerCommand();
}

function commandCleaners(role, target) {
  const panel=game.cleanerCommand;
  if(!panel)return;
  for(const r of panel.selected) {
    if(r.dead)continue;
    if(role) { r.role=role;r.order={mode:role,target:null}; }
    else r.order={mode:r.role || "auto",target:target || null};
    r.mode="work"; r.unassigned=false;rememberCleanerRole(r);
  }
  panel.last=0;
}

function renderCleanerCommand() {
  let el=document.getElementById("cleaner-command");
  if(!el) {
    el=document.createElement("section");el.id="cleaner-command";el.setAttribute("aria-label","청소 로봇 지휘");document.body.appendChild(el);
    el.addEventListener("mousedown",e=>e.stopPropagation());
    el.addEventListener("pointerdown",e=>e.stopPropagation());
    el.addEventListener("click",e=>{
      e.stopPropagation();
      const panel=game.cleanerCommand;if(!panel)return;
      const btn=e.target.closest("button");if(!btn)return;
      if(btn.dataset.close)closeCleanerCommand();
      if(btn.dataset.all)panel.selected=new Set(game.cleaners.filter(r=>!r.dead));
      if(btn.dataset.robot!==undefined) {
        const r=game.cleaners[Number(btn.dataset.robot)];if(!r||r.dead)return;
        if(panel.selected.has(r))panel.selected.delete(r);else panel.selected.add(r);
        game.selectedCleaner=r;
      }
      if(btn.dataset.role)commandCleaners(btn.dataset.role);
      if(btn.dataset.target!==undefined)commandCleaners(null,game.enemies[Number(btn.dataset.target)]);
      if(btn.dataset.clearTarget)commandCleaners(null,null);
      panel.last=0;canvas.focus();
    });
  }
  const panel=game.cleanerCommand;
  el.hidden=state!=="play" || !panel || !panel.open;
  if(el.hidden)return;
  const now=performance.now();if(panel.last && now-panel.last<200)return;panel.last=now;
  for(const r of panel.selected)if(r.dead||!game.cleaners.includes(r))panel.selected.delete(r);
  const esc=t=>String(t).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;");
  const rows=game.cleaners.map((r,i)=>r.dead?"":'<button type="button" data-robot="'+i+'" aria-pressed="'+panel.selected.has(r)+'">'+((r.slotIds || [i]).map(n=>n+1).join("+"))+'번 · '+Math.ceil(r.hp)+'/'+Math.ceil(r.maxHp)+' · '+cleanerRoleLabel(r.role)+(r.unassigned?' · 미지정':'')+'<small>'+(r.evading?'대피 중':r.mode==='return'?'회수 중':cleanerOrder(r).target?'목표: '+esc(cleanerOrder(r).target.name || '지정 적'):r.role==='facility'?(r.workTarget?'설비 접근 중':'다음 설비 대기'):'역할 수행 중')+'</small></button>').join("");
  const roles=['auto','attack','facility','guard','collect'].map(role=>'<button type="button" data-role="'+role+'">'+cleanerRoleLabel(role)+'</button>').join("");
  const targets=game.enemies.map((e,i)=>!e.dead&&e.hp>0&&!e.held&&!e.thrown?'<button type="button" data-target="'+i+'">'+esc(e.name || CONFIG.enemies[e.type]?.name || '적')+(e.cleanerOnly?' · 설비 · '+Math.round((1-e.hp/e.maxHp)*100)+'%':'')+'</button>':'').join("");
  el.innerHTML='<header><b>청소 로봇 지휘</b><button type="button" data-close="1">닫기 · '+keyLabel('order')+'</button></header><p>이동·전투는 계속됩니다 · 선택 '+panel.selected.size+'대</p><p>출동 '+cleanerCount()+'/'+cleanerLimit()+' · 자동 사출 '+(game.autoEject?'ON':'정지')+' · 대기 '+Math.max(0,game.ejectCooldown).toFixed(1)+'초</p>'+ (typeof factoryWorkText==='function'&&factoryWorkText()?'<p class="cc-factory">'+factoryWorkText()+'</p>':'')+'<button type="button" data-all="1">전체 선택</button><div class="cc-robots">'+(rows||'<p>로봇이 없습니다</p>')+'</div><b>1. 역할 변경</b><div class="cc-roles">'+roles+'</div><b>2. 특정 목표 지정</b><div class="cc-targets">'+(targets||'<p>지정할 대상이 없습니다</p>')+'</div><button type="button" data-clear-target="1">목표 해제 · 현재 역할 유지</button>';
}

function autoAimTarget() {
  return nearest(game.enemies.filter(e => !e.dead && e.hp > 0 && !e.held && !e.thrown && !e.cleanerOnly), game.player, Infinity);
}

function aimDirectionFrom(origin) {
  const target = settings.autoAim ? autoAimTarget() : mouse;
  return target && Math.hypot(target.x - origin.x, target.y - origin.y) > 1 ? Math.atan2(target.y - origin.y, target.x - origin.x) : game.player.aim;
}

function onPress(code) {
  if (state === "title" && (keyWait || titleView === "keys")) {
    titleKey(code);
    return;
  }
  if (keyIs("autoAim", code) && ["title", "play", "pause"].includes(state)) {
    toggleAutoAim();
    return;
  }
  if (state === "title") {
    titleKey(code);
    return;
  }
  if (state === "guide") {
    guideKey(code);
    return;
  }
  if (state === "pause" && code === "Backspace" && game.tutorial && !game.tutorial.required) {
    goTitle();
    return;
  }
  if (state === "upgrade") {
    if (code === "Enter" && !upgradeEl.contains(document.activeElement)) closeUpgrade();
    return;
  }
  if (state === "route" || state === "event") {
    routeKey(code);
    return;
  }
  if (state === "over") {
    if (!canRestart()) return;
    if (code === "Space" || code === "Enter") startGame();
    if (code === "Escape") goTitle();
    return;
  }
  if (code === "Escape" || keyIs("pause", code)) {
    state = state === "play" ? "pause" : "play";
    mouse.spray = false;
    for (const c of settings.keys.spray) keys.delete(c);
    return;
  }
  if (state !== "play") return;
  if (code === "Tab") cycleCleaner();
  if (keyIs("order", code)) toggleCleanerCommand();
  if (keyIs("guard", code)) setCleanerOrder(selectedCleaner() && cleanerOrder(selectedCleaner()).mode === "guard" ? "auto" : "guard");
  if (keyIs("claw", code)) useClaw();
  if (keyIs("cleaner", code)) { if (game.tutorial) ejectCleaner(); else game.autoEject = !game.autoEject; }
  if (keyIs("recall", code)) recallCleaners();
  if (keyIs("mine", code)) pressMine();
  if (keyIs("compress", code)) compressScrap();
  if (keyIs("boost", code)) startBoost();
  if (keyIs("overclock", code)) startOverclock();
}

function addText(x, y, text, color) {
  game.texts.push({ x, y, text, color, life: 1 });
}

function burst(x, y, color, n, speed, list = game.particles) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * rand(0.3, 1);
    const life = rand(0.3, 0.7);
    list.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, max: life, color, size: rand(2, 5) });
  }
}

function dropScrap(x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = rand(40, 140);
    game.scraps.push({ x, y, r: CONFIG.scrap.radius, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: CONFIG.scrap.life, spin: Math.random() * Math.PI });
  }
}

function spawnEnemy(force) {
  const g = game;
  const bc = CONFIG.battle;
  const type = force || pickEnemyType();
  const d = CONFIG.enemies[type];
  const side = Math.floor(Math.random() * 4);
  let x;
  let y;
  if (side === 0) {
    x = Math.random() * W;
    y = -d.radius;
  } else if (side === 1) {
    x = W + d.radius;
    y = Math.random() * H;
  } else if (side === 2) {
    x = Math.random() * W;
    y = H + d.radius;
  } else {
    x = -d.radius;
    y = Math.random() * H;
  }
  const hp = type === "boss"
    ? d.hp * (1 + (g.zone - 1) * CONFIG.boss.hpPerZone)
    : d.hp * (1 + g.level * bc.hpPerLevel) * (g.node === "elite" ? bc.eliteHp : 1);
  const e = { type, x, y, r: d.radius, hp, maxHp: hp, speed: d.speed, damage: d.damage, attackTimer: 0, flash: 0, angle: 0 };
  g.enemies.push(e);
  return e;
}

function ejectCleaner() {
  const g = game;
  const c = CONFIG.cleaner;
  const p = g.player;
  if (g.ejectCooldown > 0 || cleanerCount() >= cleanerLimit()) return;
  const slot = freeCleanerSlot();
  if(slot < 0)return;
  const remembered = (g.cleanerSlots || [])[slot];
  const role = cleanerRole() !== "auto" ? cleanerRole() : remembered || "auto";
  const hp = c.hp * mm("cleaner", "summonHp");
  const reachMul = mm("cleaner", "range");
  const a = p.aim;
  const door = mechPoint(p, MECH.shutter[0], MECH.shutter[1]);
  g.cleaners.push({
    x: door.x,
    y: door.y,
    r: c.radius,
    vx: Math.cos(a) * c.launchSpeed,
    vy: Math.sin(a) * c.launchSpeed,
    launch: c.launchTime,
    hp,
    maxHp: hp,
    carry: 0,
    carryMax: c.carryMax + (modOn("cleaner", "carry") ? MODULE_TYPES.carry.add : 0),
    dmg: c.damage * mm("cleaner", "damage"),
    sight: c.sightRange * reachMul,
    reach: c.attackRange * reachMul,
    speed: c.speed * mm("cleaner", "moveSpeed"),
    interval: c.attackInterval,
    slotIds: [slot],
    role,
    unassigned: !remembered && cleanerRole() === "auto",
    order: { mode: role, target: null },
    mode: "work",
    attackTimer: 0,
    bump: 0,
    flash: 0,
    angle: a
  });
  const robot = g.cleaners[g.cleaners.length-1];
  rememberCleanerRole(robot, !robot.unassigned);
  if (robot.unassigned && !g.tutorial) openCleanerCommand(robot, true);
  g.ejectCooldown = c.cooldown * mm("cleaner", "cooldown");
  burst(door.x, door.y, "#e8b931", 6, 120);
  sfx("launch");
}

function useClaw() {
  const g = game;
  const k = CONFIG.claw;
  const p = g.player;
  if (g.held) {
    const e = g.held;
    if (e.pull > 0 || g.clawThrow) return;
    g.clawThrow = { elapsed: 0, target: e, released: false };
    return;
  }
  if (g.clawCooldown > 0 || g.clawThrow) return;
  let target = clawTarget();
  if (target && target.mode === "line" && target.kind === "car") target = captureBossCar(target);
  if (target && settings.autoAim) p.aim = Math.atan2(target.y - p.y, target.x - p.x);
  g.clawCooldown = k.cooldown * mm("claw", "cooldown");
  if (!target) {
    addText(p.x, p.y - 50, "잡을 적이 없음", "#9aa3ad");
    return;
  }
  target.held = true;
  if (target.ai) target.ai = "move";
  target.windup = 0;
  target.pull = k.extendTime + k.grabTime + k.pullTime;
  target.craneOrigin = { x: target.x, y: target.y };
  target.stun = 0;
  g.held = target;
  sfx("grab");
  g.clawCooldown = 0;
}

function clawCandidates() {
  const reach = CONFIG.claw.reach * mm("claw", "range");
  return game.enemies.concat(game.cubes, (game.bossShots || []).filter(s => s.mode === "line" && s.kind === "car")).filter(e => !e.dead && !e.thrown && !e.held && !(e.hot > 0) && !isBossLike(e) && dist(e, game.player) <= reach);
}

function clawTarget() {
  const g = game;
  const k = CONFIG.claw;
  const p = g.player;
  const reach = k.reach * mm("claw", "range");
  let target = null;
  let best = Infinity;
  for (const e of clawCandidates()) {
    const d = dist(e, p);
    const angle = Math.atan2(e.y - p.y, e.x - p.x) - p.aim;
    if (!settings.autoAim && Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) > k.halfAngle) continue;
    if (d < best) {
      best = d;
      target = e;
    }
  }
  return target;
}

function clawImpact(e) {
  const g = game;
  const k = CONFIG.claw;
  const depth = e.thrown && e.thrown.chain ? e.thrown.chain : 0;
  const hits = e.thrown && e.thrown.hits ? e.thrown.hits : new Set();
  const chain = modOn("claw", "special") && depth < CONFIG.chain.depth;
  const dmg = mm("claw", "damage") * ocMul() * Math.pow(CONFIG.chain.falloff, depth);
  const stun = k.stun * mm("claw", "duration");
  const push = mm("claw", "knockback");
  const slow = modOn("claw", "slow");
  e.thrown = null;
  e.stun = stun;
  if (!hits.has(e)) {
    hits.add(e);
    damageEnemy(e, k.selfDamage * dmg);
    if (slow) applySlow(e);
  }
  const hitOwners = new Set();
  for (const o of g.enemies) {
    if (o === e || o.dead || o.held || hits.has(o)) continue;
    const d = dist(o, e);
    if (d <= k.impactRadius * mm("claw", "range") + o.r) {
      hits.add(o);
      damageEnemy(o, k.impactDamage * dmg, "claw", { hitOwners });
      if (slow) applySlow(o);
      if (isBossLike(o)) continue;
      o.stun = Math.max(o.stun || 0, stun);
      if (chain && d > 0 && !o.thrown) {
        o.thrown = { vx: ((o.x - e.x) / d) * CONFIG.chain.speed * push, vy: ((o.y - e.y) / d) * CONFIG.chain.speed * push, t: CONFIG.chain.time, chain: depth + 1, ignore: e, hits };
      } else if (d > 0) {
        o.x += ((o.x - e.x) / d) * 24 * push;
        o.y += ((o.y - e.y) / d) * 24 * push;
      }
    }
  }
  burst(e.x, e.y, "#cfd6e0", 18, 220);
  burst(e.x, e.y, "#e8b931", 8, 160);
  g.shake = Math.min(8, g.shake + 3);
  sfx("impact");
  if (e.onImpact) e.onImpact(e);
}

function updateClaw(dt) {
  const g = game;
  const k = CONFIG.claw;
  g.clawCooldown = Math.max(0, g.clawCooldown - dt);
  if (g.clawThrow) {
    const action = g.clawThrow;
    action.elapsed += dt;
    if (!action.released && action.elapsed >= k.throwAnimTime * 0.5) {
      const e = action.target;
      action.released = true;
      if (g.held === e && !e.dead) {
        const p = g.player;
        const a = settings.autoAim ? aimDirectionFrom(e) : Math.hypot(mouse.x - e.x, mouse.y - e.y) > 30 ? Math.atan2(mouse.y - e.y, mouse.x - e.x) : p.aim;
        e.held = false;
        e.pull = 0;
        e.thrown = { vx: Math.cos(a) * k.throwSpeed, vy: Math.sin(a) * k.throwSpeed, t: k.throwTime };
        g.held = null;
        g.clawCooldown = k.cooldown * mm("claw", "cooldown");
        burst(e.x, e.y, "#e8b931", 6, 140);
        sfx("throw");
      }
    }
    if (action.elapsed >= k.throwAnimTime) g.clawThrow = null;
  }
  const e = g.held;
  if (e) {
    const hold = mechPoint(g.player, MECH.claw[0], MECH.claw[1]);
    if (e.pull > 0) {
      e.pull = Math.max(0, e.pull - dt);
      const elapsed = k.extendTime + k.grabTime + k.pullTime - e.pull;
      if (elapsed >= k.extendTime + k.grabTime) {
        const u = Math.min(1, (elapsed - k.extendTime - k.grabTime) / k.pullTime);
        const ease = u * u * (3 - 2 * u);
        e.x = e.craneOrigin.x + (hold.x - e.craneOrigin.x) * ease;
        e.y = e.craneOrigin.y + (hold.y - e.craneOrigin.y) * ease;
      }
    } else {
      e.x = hold.x;
      e.y = hold.y;
    }
  }
  for (const t of g.enemies.concat(g.cubes)) {
    if (!t.thrown || t.dead) continue;
    t.x += t.thrown.vx * dt;
    t.y += t.thrown.vy * dt;
    t.thrown.t -= dt;
    t.angle += dt * 20;
    let hit = t.x < t.r || t.x > W - t.r || t.y < t.r || t.y > H - t.r;
    if (!hit) {
      for (const o of g.enemies) {
        if (o !== t && o !== t.thrown.ignore && !o.dead && !o.held && !o.thrown && dist(o, t) < o.r + t.r) {
          hit = true;
          break;
        }
      }
    }
    t.x = clamp(t.x, t.r, W - t.r);
    t.y = clamp(t.y, t.r, H - t.r);
    if (t.kind === "cube" && (hit || t.thrown.t <= 0)) cubeImpact(t);
    else if (hit) clawImpact(t);
    else if (t.thrown.t <= 0) {
      t.thrown = null;
      t.stun = k.stun;
    }
  }
}

function recallCleaners() {
  const g = game;
  g.autoEject = false;
  for (const r of g.cleaners) {
    r.mode = "return";
    if (g.boost > 0 && g.boostFx.sweep) r.sweep = true;
  }
}

function cleanerCount() {
  return game.cleaners.reduce((n, r) => n + (r.dead ? 0 : r.slotIds ? r.slotIds.length : r.fused ? 2 : 1), 0);
}

function isBossLike(e) {
  return e.type === "boss" || e.type === "clone" || e.type === "part" || e.miniboss === true;
}

function hitTarget(t, dmg) {
  const g = game;
  if (t === g.player && g.shield > 0) {
    const soak = Math.min(g.shield, dmg);
    g.shield -= soak;
    dmg -= soak;
    burst(t.x, t.y, "#5ab0ff", 6, 120);
  }
  t.hp -= dmg;
  t.flash = 0.12;
  if (t === g.player) {
    if (dmg > 0) gagHit(t);
    sfx("hurt");
    g.shake = Math.min(8, g.shake + 4);
    burst(t.x, t.y, "#ffb347", 6, 140);
  } else if (t.kind === "cube") {
    if (t.hp <= 0 && !t.dead) {
      t.dead = true;
      burst(t.x, t.y, "#9aa3ad", 14, 160);
    }
  } else if (t.hp <= 0 && !t.dead) {
    t.dead = true;
    dropScrap(t.x, t.y, t.carry);
    burst(t.x, t.y, "#4fc3a1", 12, 160);
    addText(t.x, t.y - 20, "청소 로봇 파괴", "#ff7b7b");
  }
}

function damageEnemy(e, amount, source = "", options = {}) {
  if (e.transition || e.invulnerable || e.dead || e.hp <= 0) return;
  if (e.tankId && e.owner) { damageEnemy(e.owner, amount, source, options); return; }
  if (e.kind === "chemical-factory" && options.hitOwners) {
    if (options.hitOwners.has(e)) return;
    options.hitOwners.add(e);
  }
  if (e.cleanerOnly && source !== "cleaner") return;
  amount *= enemyDamageMul(e);
  if (e.miniboss && source === "cleaner") amount *= CONFIG.miniboss.cleanerDamageMul;
  if (e.miniboss && e.phase > 0 && source === "scrapThrow") amount *= CONFIG.miniboss.phase2ScrapDamageMul;
  if (e.kind === "central-ai" && e.cloneSignalActive && (source === "scrapThrow" || source === "claw")) e.cloneInterrupted = true;
  e.hp -= amount * (!options.ignoreVulnerability && e.vulnerable > 0 ? CONFIG.boss.vulnerableMul : 1);
  if (e.type === "part" && e.hp <= 0 && e.onDeath) {
    const onDeath = e.onDeath;
    e.onDeath = null;
    onDeath(e);
  }
  e.flash = 0.08;
}

function update(dt) {
  const g = game;
  g.time += dt;
  if (g.boss && g.boss.transition) {
    updateBossTransition(dt);
    g.shake = Math.max(0, g.shake - dt * 20);
    updateEffects(dt);
    cleanup();
    return;
  }
  g.ejectCooldown = Math.max(0, g.ejectCooldown - dt);
  g.shake = Math.max(0, g.shake - dt * 20);
  g.banner = Math.max(0, g.banner - dt);
  g.scrapPulse = Math.max(0, g.scrapPulse - dt);
  updateBattle(dt);
  updateAutoCleaners();
  updatePlayer(dt);
  updateClaw(dt);
  updateSkills(dt);
  updateSludge(dt);
  updateCleaners(dt);
  updateBoss(dt);
  updateEnemies(dt);
  syncBossParts();
  updateScraps(dt);
  updateEffects(dt);
  updateGag(dt);
  cleanup();
  if (g.tutorial) updateTutorial(dt);
  if (g.player.hp <= 0) {
    g.player.hp = 0;
    g.beam = null;
    sfxLoop("spray", false);
    sfx("lose");
    state = "over";
    overAt = performance.now();
  }
}

function updatePlayer(dt) {
  const p = game.player;
  const c = CONFIG.player;
  let dx = 0;
  let dy = 0;
  if (keyHeld("up")) dy -= 1;
  if (keyHeld("down")) dy += 1;
  if (keyHeld("left")) dx -= 1;
  if (keyHeld("right")) dx += 1;
  if (p.jam > 0) {
    p.jam -= dt;
    dx = 0;
    dy = 0;
  }
  const len = Math.hypot(dx, dy);
  p.moving = len > 0;
  const st = c.stomp;
  const burst = st.period * st.move;
  if (p.moving) {
    let t = p.stepT || 0;
    let left = dt;
    let moveDt = 0;
    while (left > 1e-9) {
      const seg = Math.min(left, st.period - t);
      const end = t + seg;
      moveDt += Math.max(0, Math.min(end, burst) - Math.min(t, burst));
      if (t < burst && end >= burst) stompLand(p);
      t = end;
      left -= seg;
      if (t >= st.period - 1e-9) {
        t = 0;
        p.stompLeg = -(p.stompLeg || 1);
      }
    }
    p.stepT = t;
    const v = (c.speed * ocMul() / st.move) * moveDt;
    p.x += (dx / len) * v;
    p.y += (dy / len) * v;
    p.walk += dt;
  } else p.stepT = 0;
  p.stompLift = p.moving && p.stepT < burst ? Math.sin((p.stepT / burst) * Math.PI) * st.lift : 0;
  p.squash = Math.max(0, (p.squash || 0) - dt);
  p.x = clamp(p.x, p.r, W - p.r);
  p.y = clamp(p.y, p.r, H - p.r);
  if (p.moving) p.moveAim = Math.atan2(dy, dx);
  if (settings.autoAim) {
    const target = autoAimTarget();
    p.aim = target ? Math.atan2(target.y - p.y, target.x - p.x) : p.moveAim === undefined ? p.aim : p.moveAim;
  } else p.aim = Math.atan2(mouse.y - p.y, mouse.x - p.x);
  updateFacing(p);
  p.flash = Math.max(0, p.flash - dt);
  p.smoke -= dt;
  if (p.smoke <= 0) {
    const weak = p.hp / p.maxHp < 0.3;
    p.smoke = weak ? 0.07 : 0.18;
    const life = rand(0.8, 1.2) * (weak ? 1.4 : 1);
    const cp = mechPoint(p, MECH.chimney[0], MECH.chimney[1]);
    game.particles.push({ x: cp.x, y: cp.y, vx: rand(-10, 10), vy: rand(-40, -25), life, max: life, color: weak ? "#26272b" : "#6b707a", size: rand(4, 7) * (weak ? 1.5 : 1) });
  }
}

function updateSludge(dt) {
  const g = game;
  const s = CONFIG.sludge;
  const p = g.player;
  const spraying = mouse.spray || keyHeld("spray");
  if (g.tankLocked && !spraying) g.tankLocked = false;
  const firing = spraying && !g.tankLocked && g.tank > 0;
  sfxLoop("spray", firing && state === "play");
  if (!firing) {
    g.beam = null;
    if (g.refillWait > 0) g.refillWait -= dt;
    else g.tank = Math.min(s.tank, g.tank + (s.refillPerSec / mm("sludge", "cooldown")) * ocMul() * dt);
    return;
  }
  g.tank = Math.max(0, g.tank - s.drainPerSec * mm("sludge", "cost") * dt);
  g.refillWait = s.refillDelay * mm("sludge", "cooldown");
  if (g.tank <= 0) g.tankLocked = true;
  const nozzle = mechNozzle(p);
  const aimAt = settings.autoAim ? aimDirectionFrom(nozzle) : Math.hypot(mouse.x - nozzle.x, mouse.y - nozzle.y) > 30 ? Math.atan2(mouse.y - nozzle.y, mouse.x - nozzle.x) : p.aim;
  const cos = Math.cos(aimAt);
  const sin = Math.sin(aimAt);
  const sx = nozzle.x;
  const sy = nozzle.y;
  const reach = mm("sludge", "range");
  const width = s.width * reach;
  const ex = sx + cos * s.length * reach;
  const ey = sy + sin * s.length * reach;
  g.beam = { sx, sy, ex, ey, w: width };
  if (modOn("sludge", "special")) {
    g.puddleTimer -= dt;
    if (g.puddleTimer <= 0) {
      g.puddleTimer = CONFIG.puddle.interval;
      spawnPuddle(g.beam);
    }
  }
  const hits = g.enemies.filter(e => !e.dead && distToSegment(e.x, e.y, sx, sy, ex, ey) <= width / 2 + e.r);
  const parts = hits.filter(e => e.type === "part" && !e.cleanerOnly);
  const owners = new Set(parts.map(e => e.owner));
  const damaged = new Set();
  for (const e of hits) {
    if (e.type === "boss" && owners.has(e)) continue;
    if (e.cleanerOnly) continue;
    bossSprayed(e, dt);
    const key = e.tankId ? e.owner : e;
    if (!damaged.has(key)) {
      damageEnemy(e, s.dps * mm("sludge", "damage") * ocMul() * dt, "sludge");
      damaged.add(key);
    }
    if (!e.held && !isBossLike(e)) {
      e.x += cos * s.push * mm("sludge", "knockback") * dt;
      e.y += sin * s.push * mm("sludge", "knockback") * dt;
    }
  }

}

function cleanerCanHit(e) {
  return !e.dead && !(e.pressMini && e.pressHeight > 12);
}

function updateCleaners(dt) {
  const g = game;
  const c = CONFIG.cleaner;
  const p = g.player;
  const boosted = g.boost > 0;
  const quick = boosted ? CONFIG.boost.speedMul : 1;
  const moveMul = boosted ? CONFIG.boost.speedMul * g.boostFx.speed : 1;
  const dmgMul = boosted ? g.boostFx.damage : 1;
  g.cleaners.forEach((r, i) => {
    const speed = r.speed * moveMul;
    const interval = r.interval / quick;
    const damage = r.dmg * dmgMul;
    const sight = r.sight;
    const reach = r.reach;
    r.flash = Math.max(0, r.flash - dt);
    r.bump = Math.max(0, r.bump - dt);
    r.attackTimer -= dt;
    if (cleanerOrder(r).mode === "collect" && r.carry >= r.carryMax) r.mode = "return";
    if (r.launch > 0) {
      r.launch -= dt;
      r.x = clamp(r.x + r.vx * dt, r.r, W - r.r);
      r.y = clamp(r.y + r.vy * dt, r.r, H - r.r);
      return;
    }
    let tx = null;
    let ty = null;
    const order = cleanerOrder(r);
    r.workTarget = null;
    const escape = cleanerEscape(r);
    r.evading = !!escape;
    if (escape) {
      tx = escape.x;
      ty = escape.y;
    } else if (r.mode === "return") {
      tx = p.x;
      ty = p.y;
      if (dist(r, p) < p.r + r.r + 6) {
        r.dead = true;
        g.delivered = (g.delivered || 0) + r.carry;
        if (r.carry > 0) {
          g.scrap += r.carry;
          sfx("pick");
          g.scrapPulse = 0.4;
          addText(p.x, p.y - 50, "+" + r.carry + " 고철", "#cfd6e0");
        }
        return;
      }
    } else {
      const enemy = cleanerTarget(r, sight);
      r.workTarget = enemy;
      const nearScrap = r.carry < r.carryMax ? nearest(g.scraps, r, c.grabRange) : null;
      if ((order.mode === "auto" || order.mode === "collect") && nearScrap && (!enemy || dist(r, enemy) > dist(r, nearScrap) + 40)) {
        tx = nearScrap.x;
        ty = nearScrap.y;
      } else if (enemy) {
        r.angle = Math.atan2(enemy.y - r.y, enemy.x - r.x);
        if (dist(r, enemy) <= enemy.r + r.r + reach) {
          if (r.attackTimer <= 0 && cleanerCanHit(enemy)) {
            damageEnemy(enemy, damage, "cleaner");
            r.attackTimer = interval;
            r.bump = 0.12;
            burst(enemy.x, enemy.y, "#e8f0f2", 3, 90);
          }
        } else {
          tx = enemy.x;
          ty = enemy.y;
        }
      } else if (order.mode === "facility") {
        tx = clamp(p.x + (i % 2 ? 80 : -80),r.r,W-r.r);
        ty = clamp(p.y + 50,r.r,H-r.r);
      } else if (order.mode === "guard") {
        tx = p.x + Math.cos(i * 1.7) * 70;
        ty = p.y + Math.sin(i * 1.7) * 70;
      } else {
        const s = r.carry < r.carryMax ? nearest(g.scraps, r, sight) : null;
        if (s) {
          tx = s.x;
          ty = s.y;
        } else {
          const a = g.time * 0.8 + (i * Math.PI * 2) / c.max;
          tx = p.x + Math.cos(a) * 80;
          ty = p.y + Math.sin(a) * 80;
        }
      }
    }
    if (tx !== null) {
      r.angle = Math.atan2(ty - r.y, tx - r.x);
      moveToward(r, tx, ty, speed * dt);
    }
    if (r.carry < r.carryMax) {
      for (const s of g.scraps) {
        if (!s.dead && dist(r, s) < r.r + s.r + 4) {
          s.dead = true;
          r.carry++;
          if (Math.random() < 0.04) {
            sfx("nyam");
            addText(r.x, r.y - 18, "냠", "#cfd6e0");
          }
          if (r.carry >= r.carryMax) break;
        }
      }
    }
  });
  updateCleanerSpecials(dt, dmgMul);
  separate(g.cleaners.filter(r => !r.dead), 0.5);
  for (const r of g.cleaners) {
    pushOut(r, p);
    r.x = clamp(r.x, r.r, W - r.r);
    r.y = clamp(r.y, r.r, H - r.r);
  }
}

function updateEnemies(dt) {
  const g = game;
  const p = g.player;
  for (const e of g.enemies) {
    e.flash = Math.max(0, e.flash - dt);
    if (e.slowT > 0) e.slowT -= dt;
    if (e.kind) trackBossMove(e, dt);
    if (e.held || e.thrown) continue;
    if (e.pressMini) {
      e.stun = 0;
      updatePressMini(e, dt);
      continue;
    }
    if (e.type === "boss" || e.type === "clone") {
      e.stun = 0;
      continue;
    }
    if (e.stun > 0) {
      e.stun -= dt;
      e.angle += dt * 8;
      if (e.ai && e.ai !== "move") e.ai = "move";
      e.windup = 0;
      continue;
    }
    if (e.passive) {
      e.angle = Math.atan2(p.y - e.y, p.x - e.x);
      continue;
    }
    if (runEnemyAi(e, dt)) continue;
    e.attackTimer -= dt;
    let target = p;
    let best = dist(e, p) - p.r;
    for (const r of g.cleaners.concat(g.cubes)) {
      if (r.launch > 0 || r.dead || r.held || r.thrown) continue;
      const d = dist(e, r) - r.r;
      if (d < best) {
        best = d;
        target = r;
      }
    }
    e.angle = Math.atan2(target.y - e.y, target.x - e.x);
    if (best - e.r > 3) {
      moveToward(e, target.x, target.y, e.speed * slowMul(e) * dt);
    } else if (e.attackTimer <= 0) {
      e.attackTimer = CONFIG.enemyAttackInterval;
      hitTarget(target, e.damage);
    }
  }
  const free = g.enemies.filter(e => !e.held && !e.thrown && !e.pressMini && !e.anchored);
  separate(free, 0.5);
  for (const e of free) {
    const heavy = e.type === "boss";
    if (heavy) shoveAside(p, e);
    else pushOut(e, p);
    for (const c of g.cubes) {
      if (c.held || c.thrown || c.dead) continue;
      if (!heavy) {
        pushOut(e, c);
        continue;
      }
      pushOut(c, e);
      c.x = clamp(c.x, c.r, W - c.r);
      c.y = clamp(c.y, c.r, H - c.r);
    }
  }
}

function updateScraps(dt) {
  const g = game;
  const p = g.player;
  const friction = Math.pow(0.02, dt);
  for (const s of g.scraps) {
    if (s.dead) continue;
    s.life -= dt;
    if (s.life <= 0) {
      s.dead = true;
      continue;
    }
    s.x = clamp(s.x + s.vx * dt, s.r, W - s.r);
    s.y = clamp(s.y + s.vy * dt, s.r, H - s.r);
    s.vx *= friction;
    s.vy *= friction;
    const d = dist(s, p);
    if (d < CONFIG.player.pickupRange) moveToward(s, p.x, p.y, 420 * dt);
    if (dist(s, p) < p.r) {
      s.dead = true;
      g.scrap++;
      sfx("pick");
      g.scrapPulse = 0.4;
    }
  }
}

function updateParticles(list, dt) {
  const friction = Math.pow(0.05, dt);
  for (const pt of list) {
    pt.life -= dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= friction;
    pt.vy *= friction;
  }
}

function updateEffects(dt) {
  updateParticles(game.particles, dt);
  for (const t of game.texts) {
    t.life -= dt;
    t.y -= 30 * dt;
  }
}

function cleanup() {
  const g = game;
  for (const e of g.enemies) {
    if (e.dead && e.noReward) continue;
    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      if (e.onDeath) e.onDeath(e);
      g.kills++;
      dropScrap(e.x, e.y, CONFIG.enemies[e.type].scrap);
      burst(e.x, e.y, CONFIG.enemies[e.type].color, 14, 180);
    }
  }
  if (g.held && g.held.dead) g.held = null;
  if (g.boss && g.boss.dead) {
    for (const e of g.enemies) {
      if (!e.anchored) continue;
      e.dead = true;
      e.noReward = true;
    }
    g.boss = null;
    g.hazards = [];
    g.bossShots = [];
  }
  cleanupSkills();
  g.enemies = g.enemies.filter(e => !e.dead);
  g.cleaners = g.cleaners.filter(r => !r.dead);
  g.scraps = g.scraps.filter(s => !s.dead);
  g.particles = g.particles.filter(pt => pt.life > 0);
  g.texts = g.texts.filter(t => t.life > 0);
}

function drawFloor() {
  ctx.fillStyle = "#171a20";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#20242c";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 40) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
  }
  for (let y = 0; y <= H; y += 40) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
  }
  ctx.stroke();
  ctx.strokeStyle = "#3a3f4a";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);
}

function drawHpBar(x, y, w, ratio) {
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x - w / 2, y, w, 4);
  ctx.fillStyle = ratio > 0.4 ? "#7fd37f" : "#ff6b6b";
  ctx.fillRect(x - w / 2, y, w * clamp(ratio, 0, 1), 4);
}

function drawScraps() {
  for (const s of game.scraps) {
    if (s.life < 4 && Math.floor(s.life * 8) % 2 === 0) continue;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.spin + game.time * 2);
    ctx.fillStyle = "#9aa3ad";
    ctx.fillRect(-s.r * 0.7, -s.r * 0.7, s.r * 1.4, s.r * 1.4);
    ctx.strokeStyle = "#5d646e";
    ctx.lineWidth = 2;
    ctx.strokeRect(-s.r * 0.7, -s.r * 0.7, s.r * 1.4, s.r * 1.4);
    ctx.restore();
  }
}

function drawCleaners() {
  for (const r of game.cleaners) {
    ctx.save();
    ctx.translate(r.x, r.y);
    if (selectedCleaner() === r) { ctx.strokeStyle = "#76dacb"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r.r + 9, 0, Math.PI * 2); ctx.stroke(); }
    ctx.rotate(r.angle);
    const f = r.bump > 0 ? 3 : 0;
    const spin = game.time * 18;
    ctx.lineWidth = 2;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(r.r * 0.45 + f, side * r.r * 0.85);
      ctx.fillStyle = "#e8b931";
      ctx.strokeStyle = "#1e1c21";
      ctx.beginPath();
      ctx.arc(0, 0, r.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.rotate(spin * side);
      ctx.strokeStyle = "#7a5f12";
      ctx.beginPath();
      ctx.moveTo(-r.r * 0.35, 0);
      ctx.lineTo(r.r * 0.35, 0);
      ctx.moveTo(0, -r.r * 0.35);
      ctx.lineTo(0, r.r * 0.35);
      ctx.stroke();
      ctx.restore();
    }
    if (r.fused) {
      ctx.strokeStyle = r.spinFx > 0 ? "#ffe27a" : "rgba(232,185,49,0.7)";
      ctx.lineWidth = r.spinFx > 0 ? 4 : 2;
      ctx.beginPath();
      ctx.arc(0, 0, r.spinFx > 0 ? r.r + ((r.r + r.reach) * CONFIG.fusion.spinRangeMul - r.r) * (1 - r.spinFx / 0.25) : r.r + 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (game.boost > 0) {
      ctx.strokeStyle = "rgba(95,240,200,0.6)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r.r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r.r, 0, Math.PI * 2);
    ctx.fillStyle = r.flash > 0 ? "#ffffff" : "#b9b2bd";
    ctx.fill();
    ctx.strokeStyle = "#1e1c21";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r.r * 0.68, 0, Math.PI * 2);
    ctx.strokeStyle = r.mode === "return" ? "#5ff0c8" : "#9fd8c0";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r.r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = "#dcd7df";
    ctx.fill();
    ctx.fillStyle = "#e8b931";
    ctx.fillRect(r.r * 0.55, -2, 4, 4);
    ctx.restore();
    ctx.fillStyle = "#b9e6dc"; ctx.font = "11px " + FONT; ctx.textAlign = "center";
    ctx.fillText((game.cleaners.indexOf(r)+1) + " · " + (r.evading ? "대피" : r.mode === "return" ? "회수" : ({auto:"자동",target:"목표",attack:"공격",facility:"설비",guard:"호위",collect:"수집"}[cleanerOrder(r).mode] || "자동")), r.x, r.y-r.r-13);
    for (let i = 0; i < r.carry; i++) {
      ctx.fillStyle = "#cfd6e0";
      ctx.fillRect(r.x - r.carry * 3 + i * 6, r.y - r.r - 9, 4, 4);
    }
    if (r.hp < r.maxHp) drawHpBar(r.x, r.y + r.r + 4, 22, r.hp / r.maxHp);
  }
}

function drawEnemies() {
  for (const e of game.enemies) if (!e.held && !e.thrown) drawEnemy(e);
  const target = settings.autoAim ? autoAimTarget() : null;
  if (target) {
    ctx.save();
    ctx.strokeStyle = "#66e0d0";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.arc(target.x, target.y, target.r + 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function bossFrame(e) {
  const k = e.kind;
  const tr = e.transition;
  if (tr && tr.frame >= 0 && SPRITES[tr.sheet + k]) return { img: SPRITES[tr.sheet + k], cols: 3, rows: 2, i: Math.min(5, tr.frame) };
  const sheet = (e.phase > 1 && SPRITES["move3-" + k]) || SPRITES[(e.phase > 0 ? "move2-" : "move-") + k];
  if (!sheet) return null;
  const row = e.moveT > 0 ? Math.floor(e.moveT / CONFIG.bossAnim.step) % 2 : 0;
  return { img: sheet, cols: 4, rows: 2, i: row * 4 + (e.dir || 0) };
}

function trackBossMove(e, dt) {
  const vx = e.x - (e.px === undefined ? e.x : e.px);
  const vy = e.y - (e.py === undefined ? e.y : e.py);
  e.px = e.x;
  e.py = e.y;
  const sp = Math.hypot(vx, vy) / Math.max(dt, 0.001);
  let ax = vx;
  let ay = vy;
  if (sp > CONFIG.bossAnim.minSpeed) e.moveT = (e.moveT || 0) + dt;
  else {
    e.moveT = 0;
    ax = game.player.x - e.x;
    ay = game.player.y - e.y;
  }
  if (e.transition) e.dir = 0;
  else e.dir = Math.abs(ax) > Math.abs(ay) ? (ax < 0 ? 1 : 2) : ay < 0 ? 3 : 0;
}

function stationSprite(e) {
  return e.type === "boss" ? SPRITES["station-" + e.kind] : null;
}

function drawBossSprite(e) {
  const img = SPRITES[e.sprite];
  const station = stationSprite(e);
  const fr = station ? null : bossFrame(e);
  const size = station ? CONFIG.autoBelt.bossW * station.naturalHeight / station.naturalWidth : e.r * CONFIG.bossDrawScale;
  ctx.save();
  ctx.translate(e.x, e.y);
  if (!station) {
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(0, size * 0.38, size * 0.42, size * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const shake = e.windup > 0 ? rand(-2, 2) : 0;
  if (e.phase > 0) {
    ctx.shadowColor = "rgba(255,60,40,0.9)";
    ctx.shadowBlur = 16 + Math.sin(performance.now() / 120) * 6;
  }
  if (e.alpha) ctx.globalAlpha = e.alpha;
  let fx = "";
  if (e.flash > 0) fx = "brightness(2.2)";
  else if (e.vulnerable > 0 && Math.floor(performance.now() / 120) % 2 === 0) fx = "brightness(1.6) saturate(0.6)";
  else if (e.windup > 0 && Math.floor(performance.now() / 80) % 2 === 0) fx = "sepia(1) saturate(5) hue-rotate(-25deg)";
  if (station) {
    const w = CONFIG.autoBelt.bossW;
    ctx.drawImage(filtered(station, fx), -w / 2 + shake, -size / 2, w, size);
  } else if (fr) {
    const fw = fr.img.naturalWidth / fr.cols;
    const fh = fr.img.naturalHeight / fr.rows;
    ctx.drawImage(filtered(fr.img, fx), (fr.i % fr.cols) * fw, Math.floor(fr.i / fr.cols) * fh, fw, fh, -size / 2 + shake, -size / 2, size, size);
  } else ctx.drawImage(filtered(img, fx), -size / 2 + shake, -size / 2, size, size);
  ctx.shadowBlur = 0;
  ctx.restore();
  if (e.stagger > 0) {
    const t = performance.now() / 300;
    for (let i = 0; i < 3; i++) {
      const a = t + (i * Math.PI * 2) / 3;
      drawStunMark(e.x + Math.cos(a) * e.r * 0.8, e.y - size * 0.42 + Math.sin(a) * 8);
    }
  }
}

function drawEnemy(e) {
  if (e.type === "part") {
    drawBossPart(e);
    return;
  }
  if (e.pressMini) {
    drawPressMini(e);
    return;
  }
  if ((e.type === "boss" || e.type === "clone") && e.sprite && (SPRITES[e.sprite] || bossFrame(e))) {
    drawBossSprite(e);
    return;
  }
  if (drawRobotEnemy(e)) return;
  const color = e.flash > 0 ? "#ffffff" : CONFIG.enemies[e.type].color;
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.angle);
  ctx.beginPath();
  if (e.type === "boss") {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      ctx.lineTo(Math.cos(a) * e.r, Math.sin(a) * e.r);
    }
  } else if (e.type === "drone") {
    ctx.moveTo(e.r, 0);
    ctx.lineTo(-e.r * 0.8, e.r * 0.8);
    ctx.lineTo(-e.r * 0.4, 0);
    ctx.lineTo(-e.r * 0.8, -e.r * 0.8);
  } else {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.lineTo(Math.cos(a) * e.r, Math.sin(a) * e.r);
    }
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#2a0f14";
  ctx.stroke();
  if (e.type === "boss") {
    ctx.fillStyle = "#5a1a1a";
    ctx.fillRect(-e.r * 0.55, -e.r * 0.55, e.r * 1.1, e.r * 1.1);
    ctx.strokeStyle = "#2a0f14";
    ctx.strokeRect(-e.r * 0.55, -e.r * 0.55, e.r * 1.1, e.r * 1.1);
    ctx.fillStyle = e.windup > 0 ? "#ffffff" : "#ff4b4b";
    ctx.beginPath();
    ctx.arc(e.r * 0.35, 0, e.r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e8b931";
    for (const y of [-e.r * 0.75, e.r * 0.6]) ctx.fillRect(-e.r * 0.4, y, e.r * 0.8, e.r * 0.15);
  }
  if (e.type === "guard") {
    ctx.fillStyle = "#ffdf6b";
    ctx.beginPath();
    ctx.arc(e.r * 0.35, 0, e.r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (e.hp < e.maxHp && e.type !== "boss") drawHpBar(e.x, e.y - e.r - 9, e.r * 2, e.hp / e.maxHp);
}

function drawBeam(b = game.beam, w = (b && b.w) || CONFIG.sludge.width) {
  if (!b) return;
  const length = Math.hypot(b.ex - b.sx, b.ey - b.sy);
  if (length < 1) return;
  const t = performance.now() / 1000;
  ctx.save();
  ctx.translate(b.sx, b.sy);
  ctx.rotate(Math.atan2(b.ey - b.sy, b.ex - b.sx));
  ctx.lineCap = "round";
  for (let lane = 0; lane < 7; lane++) {
    const offset = (lane / 6 - 0.5) * w * 0.65;
    ctx.beginPath();
    for (let i = 0; i <= 70; i++) {
      const u = i / 70;
      const x = u * length;
      const y = offset * (0.6 + u * 0.4) + Math.sin(x / 27 - t * 17 + lane * 0.8) * w * 0.06;
      ctx.lineTo(x, y);
    }
    const water = ctx.createLinearGradient(0, 0, length, 0);
    water.addColorStop(0, "rgba(103,139,111,0.65)");
    water.addColorStop(0.65, "rgba(145,181,153,0.8)");
    water.addColorStop(1, "rgba(214,232,207,0)");
    ctx.strokeStyle = water;
    ctx.lineWidth = w * 0.18;
    ctx.stroke();
  }
  for (let i = 0; i < 100; i++) {
    const u = (i / 100 + t * (0.9 + i % 3 * 0.12)) % 1;
    const x = u * length;
    const lane = Math.sin(i * 12.4);
    const y = lane * w * 0.33 + Math.sin(x / 27 - t * 17 + i) * w * 0.06;
    ctx.globalAlpha = Math.sin(Math.PI * u) * 0.85;
    ctx.strokeStyle = i % 3 ? "#bfd7bc" : "#eef2db";
    ctx.lineWidth = 0.8 + (i % 3) * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 4, y + Math.sin(i) * 1.5, Math.min(length, x + 5 + i % 11), y);
    ctx.stroke();
  }
  for (let i = 0; i < 65; i++) {
    const age = (t * 2.1 + i * 0.137) % 1;
    const side = Math.sin(i * 9.7);
    const start = length - Math.min(length * 0.12, w * 1.5);
    const x = start + age * (length - start + w * 0.25);
    const y = side * w * (0.2 + age * 0.35);
    ctx.globalAlpha = Math.sin(Math.PI * age) * 0.8;
    ctx.fillStyle = i % 3 ? "#dae6ce" : "#f1f4e3";
    ctx.beginPath();
    ctx.ellipse(x, y, 1 + Math.sin(Math.PI * age) * 2.8, 0.8 + Math.sin(Math.PI * age) * 1.5, side * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
function drawPipeArm(flash) {
  const fill = flash ? "#ffffff" : "#9a8f9e";
  const light = flash ? "#ffffff" : "#b4aab8";
  const shade = "#655f6a";
  const line = "#1e1c21";
  ctx.lineWidth = 2;
  ctx.strokeStyle = line;
  for (let i = 0; i < MECH.pipeSegments; i++) {
    const x = 4 + i * MECH.pipeSegment;
    const h = 15 + i * 1.5;
    ctx.fillStyle = fill;
    ctx.fillRect(x, -h / 2, MECH.pipeSegment + 1, h);
    ctx.strokeRect(x, -h / 2, MECH.pipeSegment + 1, h);
    ctx.fillStyle = light;
    ctx.fillRect(x + 2, -h / 2 + 2, MECH.pipeSegment - 3, 3);
    ctx.fillStyle = shade;
    ctx.fillRect(x + 2, h / 2 - 5, MECH.pipeSegment - 3, 3);
  }
  const nx = 4 + MECH.pipeSegments * MECH.pipeSegment;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(nx, -13, MECH.nozzle, 26, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#3a3640";
  ctx.beginPath();
  ctx.roundRect(nx + MECH.nozzle - 6, -9, 5, 18, 2);
  ctx.fill();
  ctx.fillStyle = "#6f6874";
  for (const y of [-5, 0, 5]) ctx.fillRect(nx + MECH.nozzle - 5, y - 1, 3, 2);
  ctx.fillStyle = flash ? "#ffffff" : "#5a5560";
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#8a828e";
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();
}

function drawPlayer(p = game.player, scale = 1) {
  const k = MECH.scale / MECH.spriteScale;
  const moving = p.moving ? 1 : 0;
  const stiff = p.stepT !== undefined;
  const step = stiff ? (p.stompLeg || 1) * 4 * moving : Math.sin(p.walk * 12) * 2.2 * moving;
  const bob = stiff ? -(p.stompLift || 0) : -Math.abs(Math.sin(p.walk * 12)) * 1.2 * moving;
  const local = Math.PI / 2;
  const lift = stiff ? 1 + (p.stompLift || 0) * 0.012 - (p.squash || 0) * 0.45 : 1;
  const jam = p.jam > 0 ? 1 : 0;
  const slump = p === game.player && state !== "title" && game.recoil > 0 ? 0.9 : 1;
  const nod = p.dozing ? Math.sin(performance.now() / 500) * 0.08 : 0;
  ctx.save();
  ctx.translate(p.x + rand(-2.5, 2.5) * jam, p.y + rand(-2.5, 2.5) * jam + (slump < 1 ? 4 : 0));
  ctx.rotate(p.aim - Math.PI / 2 + rand(-0.06, 0.06) * jam + nod);
  ctx.scale(scale * lift * slump, scale * lift * slump);
  const hot = p === game.player && state !== "title" ? game.overclock > 0 : false;
  const cold = p === game.player && state !== "title" ? game.recoil > 0 : false;
  if (hot) {
    ctx.shadowColor = "rgba(255,140,40,0.95)";
    ctx.shadowBlur = 18 + Math.sin(performance.now() / 60) * 6;
  }
  const fx = p.flash > 0 ? "brightness(2.5)" : cold ? "grayscale(0.8) brightness(0.8)" : "";
  for (const [leg0, leg, dy] of [[SPRITES.legLeft, MECH.legLeft, step], [SPRITES.legRight, MECH.legRight, -step]]) {
    const img = filtered(leg0, fx);
    ctx.drawImage(img, (leg[0] - MECH.anchor[0]) * MECH.scale, (leg[1] - MECH.anchor[1]) * MECH.scale + dy, img.width * k, img.height * k);
  }
  const b = filtered(SPRITES.body, fx);
  ctx.save();
  if (p === game.player && state !== "title") {
    const bx = (MECH.body[0] - MECH.anchor[0]) * MECH.scale;
    const by = (MECH.body[1] - MECH.anchor[1]) * MECH.scale + bob;
    ctx.beginPath();
    ctx.rect(bx, by, b.width * k, b.height * k);
    ctx.rect(bx, by + 82 * k, 51 * k, (b.height - 82) * k);
    ctx.clip("evenodd");
  }
  ctx.drawImage(b, (MECH.body[0] - MECH.anchor[0]) * MECH.scale, (MECH.body[1] - MECH.anchor[1]) * MECH.scale + bob, b.width * k, b.height * k);
  ctx.restore();
  ctx.filter = "none";
  ctx.shadowBlur = 0;
  ctx.translate(MECH.shoulder[0], MECH.shoulder[1] + bob);
  ctx.rotate(local);
  drawPipeArm(p.flash > 0);
  ctx.restore();
}

function mechPoint(p, lx, ly, scale = 1) {
  const angle = p.aim - Math.PI / 2;
  return {
    x: p.x + (lx * Math.cos(angle) - ly * Math.sin(angle)) * scale,
    y: p.y + (lx * Math.sin(angle) + ly * Math.cos(angle)) * scale
  };
}

function mechNozzle(p, scale = 1) {
  const local = Math.PI / 2;
  const len = MECH.pipeLength + 2;
  return mechPoint(p, MECH.shoulder[0] + Math.cos(local) * len, MECH.shoulder[1] + Math.sin(local) * len, scale);
}

const STOMP_QUIPS = [["삐걱", "creak"], ["덜컹", "clunk"], ["끼익", "squeal"], ["철컥", "latch"]];

function stompLand(p) {
  p.squash = 0.12;
  game.shake = Math.min(3, game.shake + 1.2);
  sfx("stomp");
  for (let i = 0; i < 5; i++) {
    const a = Math.random() * Math.PI * 2;
    const life = rand(0.25, 0.45);
    game.particles.push({ x: p.x + Math.cos(a) * p.r * 0.7, y: p.y + Math.sin(a) * p.r * 0.7, vx: Math.cos(a) * rand(40, 90), vy: Math.sin(a) * rand(40, 90), life, max: life, color: "#8a8172", size: rand(3, 6) });
  }
  if (p === game.player && Math.random() < CONFIG.player.stomp.quip * (p.hp / p.maxHp < 0.3 ? 3 : 1)) jamPlayer(p);
}

function jamPlayer(p) {
  const [word, sound] = STOMP_QUIPS[Math.floor(Math.random() * STOMP_QUIPS.length)];
  p.jam = CONFIG.player.stomp.jam;
  p.stepT = 0;
  addText(p.x + rand(-24, 24), p.y - 56, word, "#e8b931");
  sfx(sound);
  for (let i = 0; i < 6; i++) {
    const life = rand(0.3, 0.6);
    game.particles.push({ x: p.x + rand(-14, 14), y: p.y + rand(-14, 14), vx: rand(-30, 30), vy: rand(-70, -30), life, max: life, color: i % 2 ? "#ffd24d" : "#6b707a", size: rand(2, 5) });
  }
}

function updateFacing(p) {
  const c = Math.cos(p.aim);
  if (c > 0.2) p.facing = 1;
  else if (c < -0.2) p.facing = -1;
}

function drawHeld(o) {
  if (o.kind === "cube") drawCube(o);
  else drawEnemy(o);
}

function drawClaw() {
  const g = game;
  for (const t of g.enemies.concat(g.cubes)) if (t.thrown) drawHeld(t);
  const e = g.held;
  const p = g.player;
  const sh = mechPoint(p, MECH.clawShoulder[0], MECH.clawShoulder[1]);
  const rest = mechPoint(p, MECH.claw[0], MECH.claw[1]);
  let tip = rest;
  let frame = 0;
  if (g.clawThrow) {
    frame = 12 + Math.min(3, Math.floor(g.clawThrow.elapsed / CONFIG.claw.throwAnimTime * 4));
  } else if (e) {
    const k = CONFIG.claw;
    const elapsed = k.extendTime + k.grabTime + k.pullTime - e.pull;
    if (elapsed < k.extendTime) {
      const u = clamp(elapsed / k.extendTime, 0, 1);
      const ease = u * u * (3 - 2 * u);
      frame = 2 + Math.min(3, Math.floor(u * 4));
      tip = { x: rest.x + (e.x - rest.x) * ease, y: rest.y + (e.y - rest.y) * ease };
    } else if (elapsed < k.extendTime + k.grabTime) {
      frame = 6 + Math.min(1, Math.floor((elapsed - k.extendTime) / k.grabTime * 2));
      tip = e;
    } else {
      frame = 8 + Math.min(3, Math.floor((elapsed - k.extendTime - k.grabTime) / k.pullTime * 4));
      tip = e;
    }
  }
  if (e) drawHeld(e);
  const [ax, ay, gx, gy] = MECH.craneFrames[frame];
  const dx = tip.x - sh.x;
  const dy = tip.y - sh.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const len = Math.hypot(gx - ax, gy - ay);
  const base = CONFIG.claw.armScale;
  const sc = Math.max(base * 0.6, Math.min(base, dist / len));
  const extra = Math.max(0, dist - len * sc);
  const ang = Math.atan2(dy, dx);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(sh.x, sh.y);
  ctx.rotate(ang);
  if (extra > 0) {
    ctx.fillStyle = "#1e1c21";
    ctx.fillRect(-2, -4, extra + 4, 8);
    ctx.fillStyle = "#9aa3ad";
    ctx.fillRect(0, -2.5, extra, 5);
    ctx.fillStyle = "#e8b931";
    for (let x = 6; x < extra - 4; x += 14) ctx.fillRect(x, -2.5, 5, 5);
  }
  ctx.translate(extra, 0);
  ctx.scale(sc, sc);
  ctx.rotate(-Math.atan2(gy - ay, gx - ax));
  const cellWidth = SPRITES.crane.width / 4;
  const cellHeight = SPRITES.crane.height / 4;
  ctx.drawImage(SPRITES.crane, frame % 4 * cellWidth, Math.floor(frame / 4) * cellHeight, cellWidth, cellHeight, -ax, -ay, 320, 320);
  ctx.restore();
  if (state === "play" && !e && g.clawCooldown <= 0) {
    const p = g.player;
    const reach = CONFIG.claw.reach * mm("claw", "range");
    ctx.save();
    ctx.fillStyle = "rgba(232,185,49,0.06)";
    ctx.strokeStyle = "rgba(232,185,49,0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, reach, p.aim - CONFIG.claw.halfAngle, p.aim + CONFIG.claw.halfAngle);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    const best = clawTarget();
    if (best) {
      ctx.strokeStyle = "rgba(232,185,49,0.7)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(best.x, best.y, best.r + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawParticles(list = game.particles) {
  for (const pt of list) {
    ctx.globalAlpha = clamp(pt.life / pt.max, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;
}

function drawTexts() {
  ctx.font = `bold 16px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const t of game.texts) {
    ctx.globalAlpha = clamp(t.life, 0, 1);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;
}

function drawBar(x, y, w, h, ratio, color, label, value) {
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = "#2a2e36";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * clamp(ratio, 0, 1), h);
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 13px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(label, x + 8, y + h / 2 + 1);
  ctx.textAlign = "right";
  ctx.fillText(value, x + w - 8, y + h / 2 + 1);
}

function drawSlot(x, y, key, name, info, cooldown, active) {
  const w = 150;
  const h = 54;
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.fillRect(x, y, w, h);
  if (cooldown > 0) {
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(x, y, w * cooldown, h);
  }
  ctx.strokeStyle = active || "#3a3f4a";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.font = `bold 12px ${FONT}`;
  const kw = ctx.measureText(key).width + 12;
  ctx.fillStyle = "#e8b931";
  ctx.fillRect(x + 8, y + 8, kw, 18);
  ctx.fillStyle = "#171a20";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(key, x + 8 + kw / 2, y + 18);
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillText(name, x + kw + 14, y + 18);
  ctx.fillStyle = "#9aa3ad";
  ctx.font = `11px ${FONT}`;
  ctx.fillText(info, x + 10, y + 40);
}

function drawHud() {
  const g = game;
  const p = g.player;
  const c = CONFIG.cleaner;
  ctx.textAlign = "left";
  ctx.font = "13px " + FONT;
  ctx.fillStyle = "#f2c65b";
  ctx.fillText(keyLabel("autoAim") + " · 오토에임 " + (settings.autoAim ? "켜짐" : "꺼짐") + " / " + keyLabel("claw") + " 집게 / " + keyLabel("spray") + " 폐수", 20, 84);
  const selected = selectedCleaner();
  ctx.fillText("Tab 로봇 선택 / " + keyLabel("order") + " 지휘 / " + keyLabel("guard") + " 호위 · " + (selected ? (g.cleaners.indexOf(selected) + 1) + "번 " + ({auto:"자동",target:"목표 공격",guard:"호위",attack:"공격",facility:"설비",collect:"수집"}[cleanerOrder(selected).mode] || "자동") + (selected.evading ? " · 대피 중" : selected.mode === "return" ? " · 회수 중" : "") : "로봇 없음"), 20, 102);
  drawBar(20, 20, 260, 22, p.hp / p.maxHp, p.hp / p.maxHp > 0.3 ? "#4caf6a" : "#e05252", "내구도", Math.ceil(p.hp) + " / " + p.maxHp + (g.shield > 0 ? " + 보호막 " + Math.ceil(g.shield) : ""));
  if (g.shield > 0) {
    ctx.fillStyle = "rgba(90, 176, 255, 0.75)";
    ctx.fillRect(20, 38, 260 * clamp(g.shield / p.maxHp, 0, 1), 4);
  }
  drawBar(20, 50, 260, 16, g.tank / CONFIG.sludge.tank, g.tank <= 0 || g.tankLocked ? "#5b6170" : "#8fa832", g.tankLocked ? "폐수 탱크 (버튼을 뗐다가 다시)" : "폐수 탱크", Math.floor(g.tank) + "%");

  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.font = `bold 20px ${FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("구역 " + g.zone, W - 20, 18);
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillStyle = "#cfd6e0";
  const where = g.node === "boss" ? "보스전" : Math.min(g.step, CONFIG.route.nodesPerZone) + " / " + CONFIG.route.nodesPerZone + "칸";
  ctx.fillText(where + " · 남은 적 " + (g.toSpawn + g.enemies.length), W - 20, 46);
  ctx.fillText("처치 " + g.kills, W - 20, 68);
  ctx.fillStyle = g.scrapPulse > 0 ? "#ffe27a" : "#cfd6e0";
  ctx.fillText(scrapWord() + " " + g.scrap, W - 20, 90);

  const carrying = g.cleaners.reduce((n, r) => n + r.carry, 0);
  const y = H - 74;
  const secs = t => Math.ceil(t) + "초";
  const ready = (cd, total) => (cd > 0 ? "대기 " + secs(cd) : "준비");
  const slots = [
    [keyLabel("claw") + "·좌클릭", "집게팔", g.held ? "잡는 중 · 클릭해 던지기" : "적 · 큐브 잡기", g.clawCooldown / (CONFIG.claw.cooldown * mm("claw", "cooldown")), g.held ? "#e8b931" : null],
    [keyLabel("spray") + "·우클릭", "오염 폐수", "누르고 있기 · " + Math.floor(g.tank) + "%", 0, g.beam ? "#8fa832" : null],
    [keyLabel("cleaner"), "청소 로봇", "출동 " + cleanerCount() + " / " + cleanerLimit() + (g.autoEject ? " · 자동 ON" : " · 정지"), g.ejectCooldown / (c.cooldown * mm("cleaner", "cooldown")), null],
    [keyLabel("recall"), "로봇 회수", "고철 " + carrying + "개 수거 중", 0, null],
    [keyLabel("mine"), "압축 지뢰", "고철 " + scrapCost(CONFIG.mine.cost, "mine") + " · 설치 " + g.mines.length + "/" + CONFIG.mine.max, g.mineCooldown / (CONFIG.mine.cooldown * mm("mine", "cooldown")), null],
    [keyLabel("compress"), "고철 압축", "고철 " + scrapCost(CONFIG.cube.cost, "compress") + " · 큐브 " + g.cubes.length + "/" + CONFIG.cube.max, g.cubeCooldown / (CONFIG.cube.cooldown * mm("compress", "cooldown")), null],
    [keyLabel("boost"), "청소 가속", g.boost > 0 ? "가속 중 " + secs(g.boost) : ready(g.boostCooldown), g.boost > 0 ? 0 : g.boostCooldown / (CONFIG.boost.cooldown * mm("boost", "cooldown")), g.boost > 0 ? "#5ff0c8" : null],
    [keyLabel("overclock"), "오버클럭", g.overclock > 0 ? "강화 " + secs(g.overclock) : g.recoil > 0 ? "반동 " + secs(g.recoil) : ready(g.overclockCooldown), g.overclock > 0 ? 0 : g.overclockCooldown / (CONFIG.overclock.cooldown * mm("overclock", "cooldown")), g.overclock > 0 ? "#ff9a3c" : g.recoil > 0 ? "#6b717c" : null]
  ];
  slots.forEach((sl, i) => drawSlot(20 + i * 156, y, sl[0], sl[1], sl[2], sl[3], sl[4]));

  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.font = `12px ${FONT}`;
  ctx.fillStyle = "#5d646e";
  ctx.fillText("v" + VERSION, W - 12, H - 10);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawBossBar();
  drawMail();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (g.banner > 0) {
    ctx.globalAlpha = clamp(g.banner, 0, 1);
    ctx.font = `900 44px ${FONT}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(g.bannerText, W / 2, 150);
    if (g.bannerSub) {
      ctx.font = `bold 18px ${FONT}`;
      ctx.fillStyle = "#cfd6e0";
      ctx.fillText(g.bannerSub, W / 2, 192);
    }
    ctx.globalAlpha = 1;
  }
  if (state === "play" && g.clearTimer >= 0) {
    ctx.font = `bold 18px ${FONT}`;
    ctx.fillStyle = "#cfd6e0";
    ctx.fillText("고철을 모으세요 · " + Math.max(1, Math.ceil(g.clearTimer)) + "초 뒤 다음 목적지", W / 2, 40);
  }
}

function drawOverlay() {
  ctx.fillStyle = "rgba(10,12,16,0.82)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
}

function drawPrompt(text, y) {
  ctx.globalAlpha = 0.6 + Math.sin(performance.now() / 250) * 0.4;
  ctx.font = `bold 20px ${FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, W / 2, y);
  ctx.globalAlpha = 1;
}

function controlsList() {
  return [
    [["up", "left", "down", "right"].map(a => keyName(settings.keys[a][0])).join(""), "이동"],
    ["마우스", "조준"],
    [keyLabel("autoAim"), "오토에임 켜기 · 끄기"],
    [keyLabel("order"), "청소 로봇 지휘창"],
    [keyLabel("guard"), "본체 호위 / 자동 전환"],
    [keyLabel("claw") + "·좌클릭", "집게팔 잡기 · 던지기"],
    [keyLabel("spray") + "·우클릭", "오염 폐수 (누르고 있기)"],
    [keyLabel("cleaner"), "청소 로봇 사출"],
    [keyLabel("recall"), "청소 로봇 회수"],
    [keyLabel("mine"), "압축 지뢰 설치"],
    [keyLabel("compress"), "고철 압축 (큐브)"],
    [keyLabel("boost"), "청소 가속화"],
    [keyLabel("overclock"), "오버클럭"],
    ["Esc/" + keyLabel("pause"), "일시정지"]
  ];
}

function updateTitle(dt) {
  const s = titleScene;
  const m = s.mech;
  s.t += dt;
  s.spawn -= dt;
  if (s.spawn <= 0) {
    s.spawn = rand(0.5, 1.1);
    s.drones.push({ type: "drone", x: W + 20, y: rand(130, H - 150), r: 13, hp: 1, maxHp: 1, flash: 0, angle: Math.PI, speed: rand(50, 90), wobble: Math.random() * 6 });
  }
  for (const d of s.drones) {
    d.x -= d.speed * dt;
    d.y += Math.sin(s.t * 2 + d.wobble) * 20 * dt;
  }
  let target = null;
  let best = Infinity;
  for (const d of s.drones) {
    const dd = dist(d, m);
    if (d.x > m.x + 140 && dd < best) {
      best = dd;
      target = d;
    }
  }
  if (target) {
    const want = Math.atan2(target.y - m.y, target.x - m.x);
    m.aim += (want - m.aim) * Math.min(1, dt * 4);
  }
  updateFacing(m);
  s.fire -= dt;
  if (s.fire <= 0) s.fire = 2.4;
  s.beam = null;
  if (s.fire < 0.9 && target) {
    const cos = Math.cos(m.aim);
    const sin = Math.sin(m.aim);
    const nozzle = mechNozzle(m, s.scale);
    const sx = nozzle.x;
    const sy = nozzle.y;
    s.beam = { sx, sy, ex: sx + cos * 560, ey: sy + sin * 560 };
    for (const d of s.drones) {
      if (!d.dead && distToSegment(d.x, d.y, s.beam.sx, s.beam.sy, s.beam.ex, s.beam.ey) < 44) {
        d.dead = true;
        burst(d.x, d.y, CONFIG.enemies.drone.color, 14, 180, s.particles);
      }
    }
    for (let i = 0; i < 4; i++) {
      const t = Math.random();
      const side = rand(-1, 1) * 120;
      const life = rand(0.2, 0.4);
      s.particles.push({ x: sx + (s.beam.ex - sx) * t, y: sy + (s.beam.ey - sy) * t, vx: -sin * side + cos * 80, vy: cos * side + sin * 80, life, max: life, color: "#9fb83a", size: rand(3, 6) });
    }
  }
  s.smoke -= dt;
  if (s.smoke <= 0) {
    s.smoke = 0.12;
    const life = rand(1.2, 1.8);
    const cp = mechPoint(m, MECH.chimney[0], MECH.chimney[1], s.scale);
    s.particles.push({ x: cp.x, y: cp.y, vx: rand(-15, 15), vy: rand(-70, -45), life, max: life, color: "#6b707a", size: rand(8, 14) });
  }
  s.drones = s.drones.filter(d => !d.dead && d.x > -40);
  updateParticles(s.particles, dt);
  s.particles = s.particles.filter(pt => pt.life > 0);
}

function drawStripes(y, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y, W, h);
  ctx.clip();
  ctx.fillStyle = "#e8b931";
  ctx.fillRect(0, y, W, h);
  ctx.fillStyle = "#171a20";
  const off = (titleScene.t * 30) % 40;
  for (let x = -40 - h + off; x < W + h; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + 20, y + h);
    ctx.lineTo(x + 20 + h, y);
    ctx.lineTo(x + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawTitleButton(r, label, selected) {
  ctx.fillStyle = selected ? "#e8b931" : "rgba(23,26,32,0.85)";
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = selected ? "#e8b931" : "#3a3f4a";
  ctx.lineWidth = 2;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = selected ? "#171a20" : "#d7dce3";
  ctx.font = `bold 22px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText((selected ? "▶  " : "    ") + label, r.x + 22, r.y + r.h / 2 + 1);
}

const TRASH_BITS = [
  { at: 0.08, kind: "can", c: "#9aa3ad" },
  { at: 0.22, kind: "paper", c: "#e6e1d3" },
  { at: 0.37, kind: "bottle", c: "#5fbf7a" },
  { at: 0.52, kind: "bolt", c: "#c0c6cf" },
  { at: 0.66, kind: "can", c: "#c0392b" },
  { at: 0.8, kind: "paper", c: "#d9cfa8" },
  { at: 0.93, kind: "bottle", c: "#6fa8dc" }
];

function drawTrashBit(kind, x, y, a, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = color;
  ctx.strokeStyle = "#1e1c21";
  ctx.lineWidth = 1;
  if (kind === "can") {
    ctx.fillRect(-4, -2.5, 8, 5);
    ctx.strokeRect(-4, -2.5, 8, 5);
    ctx.fillStyle = "#e6e8ec";
    ctx.fillRect(-1.5, -2.5, 3, 5);
  } else if (kind === "bottle") {
    ctx.fillRect(-4, -2, 6, 4);
    ctx.fillRect(2, -1, 3, 2);
    ctx.strokeRect(-4, -2, 6, 4);
  } else if (kind === "paper") {
    ctx.beginPath();
    ctx.moveTo(-3, -3);
    ctx.lineTo(2, -3.5);
    ctx.lineTo(3.5, 0);
    ctx.lineTo(1, 3);
    ctx.lineTo(-3.5, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) ctx.lineTo(Math.cos(i * Math.PI / 3) * 3, Math.sin(i * Math.PI / 3) * 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawTrashCan(x, y, open) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(0, 12, 10, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5d646e";
  ctx.strokeStyle = "#1e1c21";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-8, -6);
  ctx.lineTo(8, -6);
  ctx.lineTo(6, 12);
  ctx.lineTo(-6, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#3a3f4a";
  ctx.lineWidth = 1.5;
  for (const lx of [-3, 0, 3]) {
    ctx.beginPath();
    ctx.moveTo(lx, -3);
    ctx.lineTo(lx * 0.8, 10);
    ctx.stroke();
  }
  if (open > 0.05) {
    ctx.fillStyle = "#8fa832";
    ctx.fillRect(-7, -8, 14, 3);
    ctx.fillStyle = "#c0392b";
    ctx.fillRect(-4, -10, 4, 3);
    ctx.fillStyle = "#e6e1d3";
    ctx.fillRect(1, -9, 4, 2);
  }
  ctx.save();
  ctx.translate(-9, -6);
  ctx.rotate(-open * 0.7);
  ctx.fillStyle = "#7a8290";
  ctx.strokeStyle = "#1e1c21";
  ctx.lineWidth = 2;
  ctx.fillRect(0, -4, 18, 4);
  ctx.strokeRect(0, -4, 18, 4);
  ctx.fillRect(7, -7, 4, 3);
  ctx.restore();
  if (open > 0.6) {
    const t = performance.now() / 400;
    ctx.strokeStyle = "rgba(143,168,50,0.8)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) ctx.lineTo(-3 + i * 6 + Math.sin(t + k + i * 2) * 2, -14 - k * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawVolumeButton(r, b, selected) {
  drawTitleButton(r, b.label, selected);
  const t = sliderRect(r);
  const k = b.value / 100;
  const now = performance.now() / 1000;
  const fill = t.w * k;
  ctx.save();
  ctx.fillStyle = "#2b231c";
  ctx.strokeStyle = "#140f0b";
  ctx.lineWidth = 2;
  ctx.fillRect(t.x - 4, t.y - 3, t.w + 8, t.h + 6);
  ctx.strokeRect(t.x - 4, t.y - 3, t.w + 8, t.h + 6);
  ctx.fillStyle = "#6b4a2b";
  for (const px of [t.x - 4, t.x + t.w + 4]) {
    ctx.fillRect(px - 3, t.y - 5, 6, t.h + 10);
    ctx.strokeRect(px - 3, t.y - 5, 6, t.h + 10);
  }
  ctx.beginPath();
  ctx.rect(t.x, t.y, t.w, t.h);
  ctx.clip();
  ctx.fillStyle = "#17130f";
  ctx.fillRect(t.x, t.y, t.w, t.h);
  if (fill > 0) {
    const g = ctx.createLinearGradient(0, t.y, 0, t.y + t.h);
    g.addColorStop(0, "#8fa832");
    g.addColorStop(1, "#4f5f1d");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(t.x, t.y + t.h);
    for (let x = 0; x <= fill; x += 4) ctx.lineTo(t.x + x, t.y + 2.5 + Math.sin(now * 4 + x * 0.15) * 1.2);
    ctx.lineTo(t.x + fill, t.y + t.h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(220,240,160,0.55)";
    for (let i = 0; i < 6; i++) {
      const bx = ((i * 37 + now * 18) % t.w);
      if (bx > fill) continue;
      const by = t.y + t.h - ((now * 9 + i * 5) % t.h);
      ctx.beginPath();
      ctx.arc(t.x + bx, by, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const bit of TRASH_BITS) {
      const bx = bit.at * t.w;
      if (bx > fill - 4) continue;
      drawTrashBit(bit.kind, t.x + bx, t.y + t.h / 2 + Math.sin(now * 2 + bit.at * 9), Math.sin(now * 1.3 + bit.at * 7) * 0.5, bit.c);
    }
  }
  ctx.restore();
  drawTrashCan(t.x + fill, t.y + t.h / 2 - 2, k);
  ctx.font = `bold 18px ${FONT}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = selected ? "#171a20" : "#d7dce3";
  ctx.fillText(b.value > 0 ? b.value + "%" : "끔", r.x + r.w - 14, r.y + r.h / 2 + 1);
}

function drawKeyRow(i, b, selected) {
  const r = titleButtonRect(i);
  ctx.fillStyle = selected ? "rgba(232,185,49,0.16)" : "rgba(23,26,32,0.85)";
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = selected ? "#e8b931" : "#3a3f4a";
  ctx.lineWidth = 2;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.font = `bold 17px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = selected ? "#e8b931" : "#d7dce3";
  ctx.fillText((selected ? "▶ " : "   ") + b.label, r.x + 14, r.y + r.h / 2 + 1);
  for (const col of [0, 1]) {
    const c = keyCellRect(i, col);
    const on = selected && keyCol === col;
    const wait = keyWait && keyWait.action === b.keyRow && keyWait.col === col;
    ctx.fillStyle = wait ? "#ff9a3c" : on ? "#e8b931" : "#20242c";
    ctx.fillRect(c.x, c.y, c.w, c.h);
    ctx.strokeStyle = on || wait ? "#ffffff" : "#4a505c";
    ctx.strokeRect(c.x, c.y, c.w, c.h);
    ctx.textAlign = "center";
    ctx.font = `bold 15px ${FONT}`;
    const code = settings.keys[b.keyRow][col];
    ctx.fillStyle = on || wait ? "#171a20" : code ? "#ffffff" : "#5d646e";
    ctx.fillText(wait ? "키를 누르세요" : keyName(code, true), c.x + c.w / 2, c.y + c.h / 2 + 1);
  }
}

function drawTitle() {
  const s = titleScene;
  ctx.fillStyle = "#13161b";
  ctx.fillRect(0, 0, W, H);
  const off = (s.t * 20) % 40;
  ctx.strokeStyle = "#1e2229";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -off; x <= W; x += 40) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
  }
  for (let y = 0; y <= H; y += 40) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
  }
  ctx.stroke();

  for (const d of s.drones) drawEnemy(d);
  drawBeam(s.beam, CONFIG.sludge.width * 1.6);
  drawPlayer(s.mech, s.scale);
  drawParticles(s.particles);

  const shade = ctx.createLinearGradient(0, 0, 760, 0);
  shade.addColorStop(0, "rgba(13,15,19,0.97)");
  shade.addColorStop(0.6, "rgba(13,15,19,0.85)");
  shade.addColorStop(1, "rgba(13,15,19,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 760, H);

  drawStripes(0, 14);
  drawStripes(H - 14, 14);

  if (titleView === "keys") {
    drawKeysView();
    return;
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#e8b931";
  ctx.font = `bold 16px ${FONT}`;
  ctx.fillText("중앙 AI 대응 프로젝트", 124, 150);
  ctx.font = `900 120px ${FONT}`;
  ctx.fillStyle = "#7a5f12";
  ctx.fillText("공장장", 126, 268);
  ctx.fillStyle = "#e8b931";
  ctx.fillText("공장장", 120, 262);
  ctx.font = `20px ${FONT}`;
  ctx.fillStyle = "#9aa3ad";
  ctx.fillText("(가제)", 500, 262);
  ctx.font = `18px ${FONT}`;
  ctx.fillStyle = "#d7dce3";
  ctx.fillText("중앙 AI가 인간을 말살하려 한다.", 124, 318);
  ctx.fillText("쓰레기 처리공장이 거대 로봇으로 변신해 맞선다.", 124, 346);

  if (titleView === "aimConfirm") {
    ctx.fillStyle = "#e8b931";
    ctx.font = `bold 24px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.fillText("에이 설마? 이거 킬 정도로 어려워요? 진짜로?", 124, 370);
  }
  if (titleView === "reset") {
    ctx.fillStyle = "#ff9a9a";
    ctx.font = `bold 18px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.fillText("그동안의 노력(출근 " + clearCount() + "일)을 다 지운다고요? 진심? 되돌릴 수 없어요.", 124, 372);
  }
  titleButtonsFor(titleView).forEach((b, i) => (b.slider ? drawVolumeButton : drawTitleButton)(titleButtonRect(i), b.slider ? b : b.label, i === titleIndex));

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = "#6b717c";
  const hint = titleView === "menu" ? "W/S 또는 마우스로 고르고, 스페이스나 클릭으로 결정" : "W/S로 고르고 스페이스로 결정 · Esc로 돌아가기";
  ctx.fillText(hint, 124, H - 40);
  ctx.textAlign = "right";
  ctx.fillText("v" + VERSION, W - 24, H - 40);
  const clears = clearCount();
  const open = clears >= CONFIG.unlockZone5;
  ctx.fillStyle = "#e8b931";
  ctx.font = `bold 15px ${FONT}`;
  ctx.fillText("누적 출근 일수 " + clears + "일", W - 24, H - 88);
  ctx.fillStyle = open ? "#7fd37f" : "#9aa3ad";
  ctx.font = `14px ${FONT}`;
  ctx.fillText(open ? "5구역 · 중앙 AI 열림" : "5구역 잠김 · 출근 " + clears + " / " + CONFIG.unlockZone5 + "일 후 열림", W - 24, H - 64);
}

function drawKeysView() {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#e8b931";
  ctx.font = `900 34px ${FONT}`;
  ctx.fillText("키 변경", 120, 54);
  ctx.font = `15px ${FONT}`;
  ctx.fillStyle = "#9aa3ad";
  ctx.fillText("기능마다 키를 2개까지 쓸 수 있어요. 마우스 좌클릭 · 우클릭과 Esc(일시정지)는 바꿀 수 없어요.", 120, 80);
  ctx.font = `bold 13px ${FONT}`;
  ctx.fillStyle = "#6b717c";
  ctx.textAlign = "center";
  ctx.fillText("1번 키", keyCellRect(0, 0).x + 69, 104);
  ctx.fillText("2번 키", keyCellRect(0, 1).x + 69, 104);
  titleButtonsFor("keys").forEach((b, i) => (b.keyRow ? drawKeyRow(i, b, i === titleIndex) : drawTitleButton(titleButtonRect(i), b.label, i === titleIndex)));
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = keyWait ? "#ff9a3c" : "#6b717c";
  ctx.fillText(keyWait ? "새 키를 누르세요 · Delete/Backspace 비우기 · Esc 취소" : "↑↓ 기능 고르기 · ←→ 1번/2번 키 · Enter나 클릭으로 바꾸기 · Delete 비우기 · Esc 돌아가기", 124, H - 40);
  ctx.textAlign = "right";
  ctx.fillText("v" + VERSION, W - 24, H - 40);
}

function drawGameOver() {
  const g = game;
  drawOverlay();
  ctx.fillStyle = g.won ? "#e8b931" : "#ff6b6b";
  ctx.font = `900 72px ${FONT}`;
  ctx.fillText(g.won ? bossInfo(g.lastZone).name + " 격파!" : "공장 정지", W / 2, 250);
  ctx.fillStyle = "#d7dce3";
  ctx.font = `20px ${FONT}`;
  ctx.fillText(g.won ? "모든 구역 돌파  ·  처치 " + g.kills + "  ·  고철 " + g.scrap : "구역 " + g.zone + " · " + Math.max(1, g.step) + "번째 칸  ·  처치 " + g.kills + "  ·  고철 " + g.scrap, W / 2, 330);
  ctx.fillStyle = "#e8b931";
  ctx.font = `bold 18px ${FONT}`;
  ctx.fillText("누적 출근 일수 " + clearCount() + "일", W / 2, 370);
  ctx.font = `bold 18px ${FONT}`;
  if (!g.won) {
    ctx.fillStyle = "#ff9a9a";
    ctx.fillText("사유: " + (g.cause || "원인 불명 · 서류 분실"), W / 2, 300);
  } else {
    ctx.font = `13px ${FONT}`;
    ctx.fillStyle = "#9aa3ad";
    ctx.fillText("※ 수리비는 청구됩니다", W / 2, 560);
  }
  if (canRestart()) {
    const buttons = resultButtonRects();
    drawTitleButton(buttons[0], "다시 시작", inRect(buttons[0], mouse.x, mouse.y));
    drawTitleButton(buttons[1], "메인화면", inRect(buttons[1], mouse.x, mouse.y));
    ctx.font = `15px ${FONT}`;
    ctx.fillStyle = "#9aa3ad";
    ctx.fillText("Space / Enter 다시 시작 · Esc 메인화면", W / 2, 516);
  }
}

function drawPause() {
  drawOverlay();
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 56px ${FONT}`;
  ctx.fillText("일시정지", W / 2, 300);
  drawPrompt("클릭하거나 Esc를 눌러 계속", 380);
  if (game.tutorial && !game.tutorial.required) {
    ctx.font = `15px ${FONT}`;
    ctx.fillStyle = "#9aa3ad";
    ctx.fillText("Backspace를 누르면 튜토리얼을 그만두고 시작 화면으로", W / 2, 424);
  }
}

function draw() {
  renderCleanerCommand();
  const g = game;
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  if (state === "title") {
    drawTitle();
    return;
  }
  if (state === "guide") {
    drawGuide();
    return;
  }
  ctx.save();
  if (state === "play" && g.shake > 0 && settings.shake) ctx.translate(rand(-1, 1) * g.shake, rand(-1, 1) * g.shake);
  const zoom = g.boss && g.boss.transition ? g.boss.transition.zoom : 1;
  if (zoom > 1) {
    const b = g.boss;
    ctx.translate(b.x, b.y);
    ctx.scale(zoom, zoom);
    ctx.translate(-b.x, -b.y);
  }
  drawFloor();
  drawBelts();
  drawPuddles();
  drawMines();
  drawScraps();
  drawJunk();
  drawCubes();
  drawCleaners();
  drawBossTelegraph();
  drawEnemies();
  drawBeam();
  drawPlayer();
  if (game.shield > 0) {
    const p = game.player;
    ctx.strokeStyle = "rgba(90, 176, 255, " + (0.45 + Math.sin(game.time * 6) * 0.15) + ")";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 16, 0, Math.PI * 2);
    ctx.stroke();
  }
  drawClaw();
  drawParticles();
  drawRings();
  drawTexts();
  ctx.restore();
  drawHud();
  if (g.tutorial) drawTutorial();
  if (state === "pause") drawPause();
  else if (state === "over") drawGameOver();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === "play") update(dt);
  else if (state === "title") updateTitle(dt);
  if (state !== "play") sfxLoop("spray", false);
  draw();
  requestAnimationFrame(frame);
}

Promise.all([
  loadSprite("body", "assets/mech-body.png"),
  loadSprite("crane", "assets/mech-crane-sheet.png"),
  loadSprite("mini-press-0", "assets/enemies/game/mini-press-jump-phase1.png"),
  loadSprite("mini-press-1", "assets/enemies/game/mini-press-jump-phase2.png"),
  loadSprite("legLeft", "assets/mech-leg-left.png"),
  loadSprite("legRight", "assets/mech-leg-right.png"),
  ...CONFIG.bosses.map(b => loadSprite("boss-" + b.sprite, "assets/bosses/game/" + b.sprite + ".png")),
  ...CONFIG.bosses.filter(b => b.station).map(b => loadSprite("station-" + b.sprite, "assets/bosses/game/" + b.station + ".png").catch(() => {}))
]).then(() => window.GAME_SCRIPTS_READY).then(() => {
  for (const b of CONFIG.bosses) {
    const sets = [["move-", "move/"], ["move2-", "move2/"], ["trans-", "transition/"]];
    if (b.phase3) sets.push(["move3-", "move3/"], ["trans3-", "transition3/"]);
    for (const [key, dir] of sets) loadSprite(key + b.sprite, "assets/bosses/game/" + dir + b.sprite + ".png").catch(() => {});
  }
  for (const d of Object.values(CONFIG.enemies)) {
    if (!d.sheet) continue;
    for (const dir of d.dirs ? ["", "-up", "-left", "-right"] : [""]) loadSprite("enemy-" + d.sheet + dir, "assets/enemies/game/" + d.sheet + dir + ".png").catch(() => {});
  }
  last = performance.now();
  requestAnimationFrame(frame);
});
