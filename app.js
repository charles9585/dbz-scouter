(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const video = $('video'), lens = $('lens'), hud = $('hud'), reticle = $('reticle');
const SVGNS = 'http://www.w3.org/2000/svg';

const state = {
  facing: 'environment', stream: null, mirror: false,
  phase: 'idle', // idle | focusing | scanning | locked
  lastIdx: -1, sound: true, run: 0, demo: false,
  L: null, // lens geometry
};

/* ---------------- Lens geometry ----------------
   Landscape layout: big lens on the left/centre, button column on the right.
   Rounded rectangle with the BOTTOM-LEFT corner cut off diagonally (缺角), as Charles specified. */
function lensGeom() {
  const W = window.innerWidth, H = window.innerHeight;
  const portrait = H >= W;
  const RATIO = 1.9; // wide landscape lens filling the space left of the buttons
  // right edge stops before the button column
  const barLeft = $('bar').getBoundingClientRect().left;
  const cs = getComputedStyle(document.documentElement);
  const safeL = parseFloat(cs.getPropertyValue('--safe-l')) || 0;
  const safeT = parseFloat(cs.getPropertyValue('--safe-t')) || 0;
  const safeB = parseFloat(cs.getPropertyValue('--safe-b')) || 0;
  const left = Math.max(8, safeL + 6);
  const right = Math.max(left + 100, barLeft - 12);
  const top = Math.max(6, safeT + 4), bottom = H - Math.max(6, safeB + 4);
  let w = right - left, h = bottom - top;
  if (w / h > RATIO) w = h * RATIO;
  if (h > w / 1.5) h = w / 1.5; // never taller than a 1.5:1 lens on very narrow screens
  // placed in the area left of the buttons, vertically centred so the reticle stays mid-screen
  const x = left + ((right - left) - w) / 2;
  const y = Math.max(top, Math.min(H / 2 - h / 2, bottom - h));
  const r = h * 0.11;   // moderately rounded corners
  const cut = h * 0.24; // diagonal 缺角 at the bottom-left
  return { W, H, x, y, w, h, r, cut, portrait };
}

function lensPath(L) {
  const { x, y, w, h, r, cut } = L;
  const R = x + w, B = y + h;
  const k = cut * 0.25; // slight rounding where the chamfer meets the edges
  return [
    'M ' + (x + r) + ' ' + y,
    'L ' + (R - r) + ' ' + y,
    'A ' + r + ' ' + r + ' 0 0 1 ' + R + ' ' + (y + r),
    'L ' + R + ' ' + (B - r),
    'A ' + r + ' ' + r + ' 0 0 1 ' + (R - r) + ' ' + B,
    'L ' + (x + cut + k) + ' ' + B,
    'Q ' + (x + cut) + ' ' + B + ' ' + (x + cut - k * 0.7) + ' ' + (B - k * 0.7),
    'L ' + (x + k * 0.7) + ' ' + (B - cut + k * 0.7),
    'Q ' + x + ' ' + (B - cut) + ' ' + x + ' ' + (B - cut - k),
    'L ' + x + ' ' + (y + r),
    'A ' + r + ' ' + r + ' 0 0 1 ' + (x + r) + ' ' + y,
    'Z'
  ].join(' ');
}

function el(name, attrs) { const e = document.createElementNS(SVGNS, name); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }

function layout() {
  const L = state.L = lensGeom();
  const d = lensPath(L);
  const { W, H, x, y, w, h } = L;

  // dark mask outside the lens
  const mask = $('maskSvg');
  mask.setAttribute('viewBox', `0 0 ${W} ${H}`);
  mask.innerHTML = '';
  mask.appendChild(el('path', { d: `M0 0H${W}V${H}H0Z ` + d, fill: 'rgba(0,0,0,0.62)', 'fill-rule': 'evenodd' }));

  // clip interior layers
  const clip = `path('${d}')`;
  lens.style.clipPath = clip; lens.style.webkitClipPath = clip;

  // outline
  const out = $('outlineSvg');
  out.setAttribute('viewBox', `0 0 ${W} ${H}`);
  out.innerHTML = '';
  out.appendChild(el('path', { d, fill: 'none', stroke: 'rgba(90,255,110,0.35)', 'stroke-width': 9, 'stroke-linejoin': 'round' }));
  out.appendChild(el('path', { d, fill: 'none', stroke: '#9dff9f', 'stroke-width': 2.6, 'stroke-linejoin': 'round' }));

  hud.setAttribute('viewBox', `0 0 ${W} ${H}`);
  drawDeco(L);
  placeReticle(L);
  placeText(L);
}

// alien-looking HUD glyphs like the ones drawn on the scouter display
function drawDeco(L) {
  const g = $('deco'); g.innerHTML = '';
  const { x, y, w, h } = L;
  const s = Math.max(0.6, Math.min(1.3, h / 250));
  const stroke = '#7dff86';
  const add = (n, a) => { a.fill = a.fill || 'none'; if (n !== 'circle' || a.stroke) a.stroke = a.stroke || stroke; a['stroke-width'] = a['stroke-width'] || 3 * s; a['stroke-linecap'] = 'square'; g.appendChild(el(n, a)); };
  // top row: ▶▶ ▮▮  (right of centre, clear of the status text and the chamfer)
  const ty = y + h * 0.11, tx = x + w * 0.56;
  for (let i = 0; i < 2; i++) { const px = tx + i * 22 * s; add('path', { d: 'M ' + px + ' ' + (ty - 9 * s) + ' L ' + (px + 14 * s) + ' ' + ty + ' L ' + px + ' ' + (ty + 9 * s) + ' Z', fill: stroke, stroke: 'none' }); }
  add('rect', { x: tx + 50 * s, y: ty - 11 * s, width: 4.5 * s, height: 22 * s, fill: stroke, stroke: 'none' });
  add('rect', { x: tx + 59 * s, y: ty - 11 * s, width: 4.5 * s, height: 22 * s, fill: stroke, stroke: 'none' });
  // left middle: ▮ ▶ arrow block
  const ly = y + h * 0.47, lx = x + w * 0.05;
  add('rect', { x: lx, y: ly - 18 * s, width: 11 * s, height: 36 * s, fill: stroke, stroke: 'none' });
  add('path', { d: 'M ' + (lx + 17 * s) + ' ' + (ly - 14 * s) + ' L ' + (lx + 37 * s) + ' ' + ly + ' L ' + (lx + 17 * s) + ' ' + (ly + 14 * s) + ' Z', fill: stroke, stroke: 'none' });
  // right middle: ◀ triangle
  const rmx = x + w * 0.95, rmy = y + h * 0.47;
  add('path', { d: 'M ' + rmx + ' ' + (rmy - 14 * s) + ' L ' + (rmx - 21 * s) + ' ' + rmy + ' L ' + rmx + ' ' + (rmy + 14 * s) + ' Z', fill: stroke, stroke: 'none' });
  // bottom right: ▲
  const bx = x + w * 0.86, by = y + h * 0.88;
  add('path', { d: 'M ' + bx + ' ' + (by - 12 * s) + ' L ' + (bx + 13 * s) + ' ' + (by + 8 * s) + ' L ' + (bx - 13 * s) + ' ' + (by + 8 * s) + ' Z', fill: stroke, stroke: 'none' });
  g.setAttribute('opacity', '0.85');
}

let center = { cx: 0, cy: 0, size: 80 };
function placeReticle(L) {
  const { x, y, w, h, W: W0, H: H0 } = L;
  // centred on the lens centre
  const cx = x + w / 2, cy = y + h / 2;
  const size = Math.min(w * 0.2, h * 0.3);
  center = { cx, cy, size };
  const bk = size / 2, arm = size * 0.22;
  const paths = {
    tl: `M ${-bk + arm} ${-bk} H ${-bk} V ${-bk + arm}`,
    tr: `M ${bk - arm} ${-bk} H ${bk} V ${-bk + arm}`,
    bl: `M ${-bk + arm} ${bk} H ${-bk} V ${bk - arm}`,
    br: `M ${bk - arm} ${bk} H ${bk} V ${bk - arm}`,
  };
  document.querySelectorAll('#brackets .bk').forEach(p => p.setAttribute('d', paths[p.dataset.c]));
  const lines = $('cross').querySelectorAll('line');
  const gap = size * 0.08, len = size * 0.12;
  const seg = [[-gap - len, 0, -gap, 0], [gap, 0, gap + len, 0], [0, -gap - len, 0, -gap], [0, gap, 0, gap + len]];
  lines.forEach((l, i) => { l.setAttribute('x1', seg[i][0]); l.setAttribute('y1', seg[i][1]); l.setAttribute('x2', seg[i][2]); l.setAttribute('y2', seg[i][3]); });
  $('lockRing').setAttribute('r', size * 0.40);
  const lm = $('lockMarks'); lm.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, rr = size * 0.5;
    lm.appendChild(el('rect', { x: Math.cos(a) * rr - 3, y: Math.sin(a) * rr - 3, width: 6, height: 6, transform: `rotate(45 ${Math.cos(a) * rr} ${Math.sin(a) * rr})` }));
  }
  lm.style.display = reticle.classList.contains('locked') ? '' : 'none';
  reticle.setAttribute('transform', `translate(${cx} ${cy})`);
  applyBracketScale(bracketScale);
}

let bracketScale = 1;
function applyBracketScale(s) {
  bracketScale = s;
  $('brackets').setAttribute('transform', `scale(${s})`);
}

function placeText(L) {
  const { x, y, w, h } = L;
  const st = $('status');
  st.style.left = (x + w * 0.05) + 'px';
  st.style.top = (y + h * 0.1 - 9) + 'px';
  st.style.fontSize = Math.round(Math.max(11, Math.min(17, h * 0.045))) + 'px';
  const hint = $('hint');
  hint.style.left = x + 'px'; hint.style.right = 'auto'; hint.style.width = w + 'px'; hint.style.textAlign = 'center';
  hint.style.fontSize = Math.round(Math.max(12, Math.min(18, h * 0.05))) + 'px';
  hint.style.top = (y + h * 0.86) + 'px';
  // readout: along the bottom of the lens, starting to the right of the bottom-left chamfer, below the reticle
  const ro = $('readout');
  ro.classList.add('compact');
  ro.classList.remove('side');
  const inset = L.cut + h * 0.05;
  ro.style.left = (x + inset) + 'px';
  ro.style.width = 'auto';
  ro.style.maxWidth = (w - inset - w * 0.04) + 'px';
  ro.style.top = 'auto';
  ro.style.bottom = (L.H - (y + h) + h * 0.04) + 'px';
  const k = h / 360;
  $('rLabel').style.fontSize = Math.round(Math.max(11, 14 * k)) + 'px';
  $('rPower').style.fontSize = Math.round(Math.max(22, Math.min(50, 42 * k))) + 'px';
  $('rName').style.fontSize = Math.round(Math.max(15, Math.min(30, 25 * k))) + 'px';
  $('rNote').style.fontSize = Math.round(Math.max(10, Math.min(15, 13 * k))) + 'px';
}

/* ---------------- Camera ---------------- */
async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('此瀏覽器不支援鏡頭（請確認用 https 連結開啟）');
  stopCamera();
  const f = state.facing;
  const tries = [
    { video: { facingMode: { ideal: f }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
    { video: { facingMode: f }, audio: false },
    { video: true, audio: false },
  ];
  let stream = null, err = null;
  for (const c of tries) { try { stream = await navigator.mediaDevices.getUserMedia(c); break; } catch (e) { err = e; if (e && e.name === 'NotAllowedError') break; } }
  if (!stream) throw err || new Error('無法開啟鏡頭');
  state.stream = stream;
  video.srcObject = stream;
  try { await video.play(); } catch (e) {}
  const st = stream.getVideoTracks()[0].getSettings ? stream.getVideoTracks()[0].getSettings() : {};
  state.mirror = st.facingMode ? st.facingMode === 'user' : f === 'user';
  video.classList.toggle('mirror', state.mirror);
  $('nocam').hidden = true;
}

function stopCamera() {
  if (state.stream) { state.stream.getTracks().forEach(t => t.stop()); state.stream = null; }
}

/* ---------------- Sound (Web Audio synthesis of 「カッ ピピピピ…」) ---------------- */
let actx = null;
function audio() {
  if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); }
  if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}
function beep(t, freq, dur, gain, type) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
  g.gain.setValueAtTime(gain, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
// returns duration in seconds
function playScanSound() {
  if (!state.sound || !audio()) return 1.6;
  const t0 = actx.currentTime + 0.02;
  // 「カッ」: short noisy click + a falling blip
  const n = Math.floor(actx.sampleRate * 0.05), buf = actx.createBuffer(1, n, actx.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = actx.createBufferSource(); src.buffer = buf;
  const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 1.2;
  const ng = actx.createGain(); ng.gain.value = 0.5;
  src.connect(bp).connect(ng).connect(actx.destination); src.start(t0);
  const o = actx.createOscillator(), og = actx.createGain();
  o.type = 'square'; o.frequency.setValueAtTime(900, t0); o.frequency.exponentialRampToValueAtTime(420, t0 + 0.06);
  og.gain.setValueAtTime(0.18, t0); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
  o.connect(og).connect(actx.destination); o.start(t0); o.stop(t0 + 0.08);
  // 「ピピピピ…」: rapid high beeps, rising slightly in pitch groups
  let t = t0 + 0.17; const step = 0.072, count = 18;
  for (let i = 0; i < count; i++) {
    const f = 2300 + (i % 6) * 90 + Math.floor(i / 6) * 160;
    beep(t, f, 0.042, 0.11, 'square');
    beep(t, f * 2, 0.03, 0.025, 'sine');
    t += step;
  }
  return (t - t0) + 0.05;
}
function playLockSound() {
  if (!state.sound || !audio()) return;
  const t0 = actx.currentTime + 0.01;
  beep(t0, 1500, 0.09, 0.14, 'square');
  beep(t0 + 0.11, 3000, 0.22, 0.14, 'square');
}
function playTick() {
  if (!state.sound || !actx) return;
  beep(actx.currentTime, 3600, 0.02, 0.03, 'square');
}

/* ---------------- Scan sequence ---------------- */
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function setStatus(txt, jp) { const s = $('status'); s.textContent = txt; s.classList.toggle('jp', !!jp); }
function setReticle(cls) { reticle.classList.remove('idle', 'focusing', 'locked'); if (cls) reticle.classList.add(cls); $('lockMarks').style.display = cls === 'locked' ? '' : 'none'; }

function animateScale(from, to, ms, run) {
  return new Promise(res => {
    const t0 = performance.now();
    const step = (now) => {
      if (run !== state.run) return res();
      const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
      applyBracketScale(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}

function pickCharacter() {
  const list = window.SCOUTER_CHARACTERS;
  let i;
  do { i = Math.floor(Math.random() * list.length); } while (list.length > 1 && (i === state.lastIdx || (state.lastIdx >= 0 && list[i].name === list[state.lastIdx].name)));
  state.lastIdx = i;
  return list[i];
}

function fmt(n) { return n.toLocaleString('en-US'); }

async function countUp(c, run) {
  const out = $('rPower'); out.classList.add('counting');
  const target = c.power, ms = 900, t0 = performance.now();
  let lastTick = 0;
  return new Promise(res => {
    const step = (now) => {
      if (run !== state.run) return res();
      const p = Math.min(1, (now - t0) / ms);
      let v = Math.round(target * (1 - Math.pow(1 - p, 2)));
      if (p < 1 && target > 50) { const mag = Math.pow(10, Math.max(0, String(target).length - 3)); v = Math.round(v / mag) * mag; }
      out.textContent = (c.prefix ? c.prefix + ' ' : '') + fmt(v);
      if (now - lastTick > 70) { playTick(); lastTick = now; }
      if (p < 1) requestAnimationFrame(step); else { out.textContent = (c.prefix ? c.prefix + ' ' : '') + fmt(target); out.classList.remove('counting'); res(); }
    };
    requestAnimationFrame(step);
  });
}

async function scan() {
  if (state.phase === 'focusing' || state.phase === 'scanning') return;
  audio();
  const run = ++state.run;
  cancelAutoClear();
  $('readout').hidden = true; $('readout').classList.remove('show');
  $('hint').hidden = true;
  $('scanBtn').disabled = true;

  // 1. 對焦
  state.phase = 'focusing';
  lens.classList.remove('locked'); lens.classList.add('scanning');
  setReticle('focusing'); setStatus('對焦中…', true);
  applyBracketScale(1.9);
  await animateScale(1.9, 1.25, 380, run);
  await animateScale(1.25, 1.45, 160, run);
  await animateScale(1.45, 1.0, 300, run);
  if (run !== state.run) return;

  // 2. 掃描聲 「カッ ピピピピ…」
  state.phase = 'scanning';
  setStatus('掃描中　ピッ…', true);
  const dur = playScanSound();
  await animateScale(1.0, 0.92, 120, run);
  await sleep(dur * 1000 - 120);
  if (run !== state.run) return;

  // 3. 鎖定
  state.phase = 'locked';
  lens.classList.remove('scanning'); lens.classList.add('locked');
  setReticle('locked'); setStatus('LOCK　鎖定', true);
  playLockSound();
  await animateScale(0.92, 1.0, 120, run);
  await sleep(420);
  if (run !== state.run) return;

  // 4. 戰鬥力 + 名稱
  const c = pickCharacter();
  const ro = $('readout');
  $('rPower').textContent = '0';
  $('rName').textContent = c.name + (c.alt ? '（' + c.alt + '）' : '');
  $('rNote').textContent = c.form || '';
  ro.hidden = false; ro.classList.add('show');
  markSeen(c.name); // collected as soon as the result appears
  await countUp(c, run);
  if (run !== state.run) return;
  setStatus('LOCKED　已鎖定', true);
  $('scanBtn').disabled = false;
  $('hint').hidden = true;
  scheduleAutoClear(run);
}

/* ---------------- Auto-clear (v5) ----------------
   5 s after the result is fully shown, the detected info blinks 5 times (0.4 s each), then back to idle. */
const HOLD_MS = 5000, BLINK_MS = 400, BLINKS = 5;
let clearTimers = [];
function cancelAutoClear() {
  clearTimers.forEach(clearTimeout); clearTimers = [];
  [$('readout'), $('lockRing'), $('lockMarks')].forEach(e => e.classList.remove('blinkOff'));
}
function setBlink(off) { [$('readout'), $('lockRing'), $('lockMarks')].forEach(e => e.classList.toggle('blinkOff', off)); }
function scheduleAutoClear(run) {
  cancelAutoClear();
  const at = (ms, fn) => clearTimers.push(setTimeout(() => { if (run === state.run) fn(); }, ms));
  for (let i = 0; i < BLINKS; i++) {
    at(HOLD_MS + i * BLINK_MS, () => setBlink(true));                 // off
    at(HOLD_MS + i * BLINK_MS + BLINK_MS / 2, () => setBlink(false));  // on
  }
  at(HOLD_MS + BLINKS * BLINK_MS, () => resetIdle());
}

/* ---------------- Collection (v5) ---------------- */
const SEEN_KEY = 'dbz-scouter-seen-v1';
function roster() { // unique characters, in the order they first appear in the data
  const seen = new Set(), out = [];
  for (const c of window.SCOUTER_CHARACTERS) if (!seen.has(c.name)) { seen.add(c.name); out.push(c); }
  return out;
}
function loadSeen() {
  try { const a = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); return new Set(Array.isArray(a) ? a : []); }
  catch (e) { return new Set(); }
}
const seenChars = loadSeen();
function markSeen(name) {
  if (seenChars.has(name)) return;
  seenChars.add(name);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seenChars])); } catch (e) {}
}
function renderCollection() {
  const list = roster(), grid = $('collectGrid');
  grid.innerHTML = '';
  let n = 0;
  for (const c of list) {
    const got = seenChars.has(c.name); if (got) n++;
    const d = document.createElement('div');
    d.className = 'cItem ' + (got ? 'seen' : 'unseen');
    d.dataset.name = c.name;
    if (got) { const m = document.createElement('span'); m.className = 'mk'; m.textContent = '✓'; d.appendChild(m); }
    const t = document.createElement('span'); t.textContent = c.name + (c.alt ? '（' + c.alt + '）' : ''); d.appendChild(t);
    grid.appendChild(d);
  }
  $('collectCount').textContent = '已收集 ' + n + '／' + list.length;
}
function openCollection() { renderCollection(); $('collectGrid').scrollTop = 0; $('collectPanel').hidden = false; }
function closeCollection() { $('collectPanel').hidden = true; }

function resetIdle() {
  state.run++;
  cancelAutoClear();
  state.phase = 'idle';
  setReticle('idle'); applyBracketScale(1.35);
  setStatus('STANDBY');
  lens.classList.remove('scanning', 'locked');
  $('readout').hidden = true;
  $('hint').textContent = '㩒一下畫面開始掃描'; $('hint').hidden = false;
  $('scanBtn').disabled = false;
}

/* ---------------- UI events ---------------- */
// Best effort: go fullscreen and lock to landscape with the phone top (camera) on the left.
// Not supported on iPhone Safari, so the rotate prompt is the real fallback.
async function tryLandscapeLock() {
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen && matchMedia('(pointer: coarse)').matches) {
      await el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
    const so = screen.orientation;
    if (so && so.lock) {
      // landscape-primary = counter-clockwise quarter turn on most phones: top of the phone to the left
      await so.lock('landscape-primary').catch(() => so.lock('landscape').catch(() => {}));
    }
  } catch (e) {}
}

async function begin(useCam) {
  audio(); // unlock audio on user gesture (iOS)
  tryLandscapeLock();
  $('startMsg').textContent = '';
  if (useCam) {
    $('startBtn').disabled = true;
    try { await startCamera(); }
    catch (e) {
      $('startBtn').disabled = false;
      const name = e && e.name;
      $('startMsg').textContent = name === 'NotAllowedError' ? '未獲准使用相機。請喺瀏覽器設定允許相機，或者揀「唔用鏡頭」。'
        : '開唔到鏡頭：' + ((e && e.message) || name || '未知錯誤');
      return;
    }
  } else {
    state.demo = true;
    $('nocam').hidden = false; $('nocam').querySelector('p').firstChild.nodeValue = '示範模式'; $('nocamMsg').textContent = '（冇使用鏡頭）';
    $('switchBtn').disabled = true;
  }
  $('startScreen').hidden = true;
  layout(); resetIdle();
}

$('startBtn').addEventListener('click', () => begin(true));
$('noCamBtn').addEventListener('click', () => begin(false));
$('scanBtn').addEventListener('click', (e) => { e.stopPropagation(); scan(); });
$('app').addEventListener('click', (e) => {
  if (!$('startScreen').hidden) return;
  if (e.target.closest('#bar') || e.target.closest('#startScreen') || e.target.closest('#collectPanel')) return;
  scan();
});
$('switchBtn').addEventListener('click', async (e) => {
  e.stopPropagation();
  if (state.demo) return;
  state.facing = state.facing === 'environment' ? 'user' : 'environment';
  try { await startCamera(); } catch (err) { $('nocam').hidden = false; $('nocamMsg').textContent = '切換鏡頭失敗'; }
});
$('collectBtn').addEventListener('click', (e) => { e.stopPropagation(); openCollection(); });
$('collectClose').addEventListener('click', (e) => { e.stopPropagation(); closeCollection(); });
$('collectPanel').addEventListener('click', (e) => {
  e.stopPropagation();
  if (e.target === $('collectPanel')) closeCollection(); // tap the dark margin around the card
});
$('soundBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  state.sound = !state.sound;
  $('soundBtn').setAttribute('aria-pressed', String(state.sound));
  $('soundBtn').firstChild.nodeValue = state.sound ? '🔊' : '🔇';
  if (state.sound) audio();
});
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 250));
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', () => setTimeout(layout, 250));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('startScreen').hidden === false && !state.demo && state.stream) {
    const live = state.stream.getVideoTracks().some(t => t.readyState === 'live');
    if (!live) startCamera().catch(() => {});
    else video.play().catch(() => {});
  }
});
// stop double-tap zoom
document.addEventListener('dblclick', (e) => e.preventDefault());

layout();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
window.__scouter = { state, scan, layout, roster, seenChars };
})();
