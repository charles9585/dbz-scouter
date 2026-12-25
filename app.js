(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const video = $('video'), lens = $('lens'), hud = $('hud'), reticle = $('reticle');
const SVGNS = 'http://www.w3.org/2000/svg';

const state = {
  facing: 'environment', stream: null, mirror: false,
  phase: 'idle', // idle | focusing | scanning | locked
  lastIdx: -1, lastChar: null, sound: true, run: 0, demo: false,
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
  if (!$('readout').hidden) fitReadout();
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

const collectOf = (c) => c.collect || c.name;
// uniform over scan entries; avoid the same character (collection identity) twice in a row when possible
function pickCharacter() {
  const list = window.SCOUTER_CHARACTERS;
  let i;
  do { i = Math.floor(Math.random() * list.length); } while (list.length > 1 && state.lastChar && collectOf(list[i]) === state.lastChar);
  state.lastIdx = i;
  state.lastChar = collectOf(list[i]);
  return list[i];
}
function powerText(c) { return c.display || fmt(c.power); }

// shrink the power text (and long names) so they stay inside the readout / lens
function fitReadout() {
  const L = state.L; if (!L) return;
  const k = L.h / 360;
  const ro = $('readout');
  const avail = parseFloat(ro.style.maxWidth) || (L.w * 0.8);
  const padX = 28;
  const pw = $('rPower'), lb = $('rLabel');
  let size = Math.round(Math.max(22, Math.min(50, 42 * k)));
  pw.style.fontSize = size + 'px';
  const room = avail - padX - (lb.offsetWidth ? lb.offsetWidth + 10 : 0);
  while (size > 13 && pw.scrollWidth > room) { size -= 1; pw.style.fontSize = size + 'px'; }
  const nm = $('rName');
  let ns = Math.round(Math.max(15, Math.min(30, 25 * k)));
  nm.style.fontSize = ns + 'px';
  nm.style.whiteSpace = 'nowrap';
  const nroom = avail - padX - ($('rNameLabel').offsetWidth + 8);
  while (ns > 11 && nm.scrollWidth > nroom) { ns -= 1; nm.style.fontSize = ns + 'px'; }
}

function fmt(n) { return n.toLocaleString('en-US'); }

async function countUp(c, run) {
  const out = $('rPower'); out.classList.add('counting');
  const target = c.power, ms = 900, t0 = performance.now();
  const finalText = powerText(c);
  // keep 「約」/「+」 while counting only for plain numbers; show the list wording at the end
  let lastTick = 0;
  return new Promise(res => {
    const step = (now) => {
      if (run !== state.run) return res();
      const p = Math.min(1, (now - t0) / ms);
      let v = Math.round(target * (1 - Math.pow(1 - p, 2)));
      if (p < 1 && target > 50) { const mag = Math.pow(10, Math.max(0, String(target).length - 3)); v = Math.round(v / mag) * mag; }
      out.textContent = fmt(v);
      if (now - lastTick > 70) { playTick(); lastTick = now; }
      if (p < 1) requestAnimationFrame(step); else { out.textContent = finalText; out.classList.remove('counting'); fitReadout(); res(); }
    };
    requestAnimationFrame(step);
  });
}

async function scan() {
  if (state.phase === 'focusing' || state.phase === 'scanning') return;
  audio();
  const run = ++state.run;
  cancelAutoClear();
  clearOverload();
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
  $('rName').textContent = c.name;
  $('rNote').textContent = c.form || '';
  markSeen(collectOf(c)); // collected as soon as the result appears (forms count for the base character)
  if (c.overload) {
    await overload(c, run);
    return;
  }
  ro.classList.remove('overload', 'boom');
  $('rLabel').textContent = '戰鬥力';
  $('rPower').textContent = '0';
  ro.hidden = false; ro.classList.add('show');
  fitReadout();
  await countUp(c, run);
  if (run !== state.run) return;
  setStatus('LOCKED　已鎖定', true);
  $('scanBtn').disabled = false;
  $('hint').hidden = true;
  scheduleAutoClear(run);
}

/* ---------------- Overload explosion (v6) ----------------
   Entries without a displayable battle power: after lock the readout shows racing / glitching numbers,
   rapid warning beeps, then the lens flashes, cracks and throws shards + smoke, with 「超載」.
   When the explosion has finished, the normal 5 s hold -> 5 blinks -> idle runs; idle clears the damage. */
const OVERLOAD_RACE_MS = 1500, OVERLOAD_BOOM_MS = 1500;
let fxTimers = [], fxNodes = [], glitchInt = null;

function playOverloadSound(run) {
  if (!state.sound || !audio()) return;
  const t0 = actx.currentTime + 0.02;
  // warning: accelerating high double-beeps, rising in pitch
  let t = t0; const end = t0 + OVERLOAD_RACE_MS / 1000;
  while (t < end) {
    const p = (t - t0) / (end - t0);
    const f = 1500 + p * 1900;
    beep(t, f, 0.045, 0.13, 'square');
    beep(t + 0.055, f * 1.06, 0.04, 0.1, 'square');
    t += 0.2 - p * 0.13;
  }
  // explosion: noise burst + low boom + crackle
  const tb = end;
  const n = Math.floor(actx.sampleRate * 1.1), buf = actx.createBuffer(1, n, actx.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) { const e = i / n; ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - e, 2.2) * (Math.random() < 0.02 ? 1.6 : 1); }
  const src = actx.createBufferSource(); src.buffer = buf;
  const lp = actx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(5200, tb); lp.frequency.exponentialRampToValueAtTime(300, tb + 1.0);
  const ng = actx.createGain(); ng.gain.setValueAtTime(0.9, tb); ng.gain.exponentialRampToValueAtTime(0.001, tb + 1.1);
  src.connect(lp).connect(ng).connect(actx.destination); src.start(tb);
  const o = actx.createOscillator(), og = actx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(140, tb); o.frequency.exponentialRampToValueAtTime(32, tb + 0.7);
  og.gain.setValueAtTime(0.7, tb); og.gain.exponentialRampToValueAtTime(0.001, tb + 0.8);
  o.connect(og).connect(actx.destination); o.start(tb); o.stop(tb + 0.85);
  fxNodes.push(src, o);
}
function stopFxSound() {
  fxNodes.forEach(n => { try { n.stop(); } catch (e) {} });
  fxNodes = [];
}

function buildCracks() {
  const L = state.L, svg = $('cracks');
  svg.setAttribute('viewBox', `0 0 ${L.W} ${L.H}`);
  svg.innerHTML = '';
  // impact point: upper-middle of the lens, away from the readout at the bottom
  const ix = L.x + L.w * 0.56, iy = L.y + L.h * 0.36;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const g = el('g', {});
  const rays = 11;
  const ends = [];
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + rnd(-0.18, 0.18);
    const len = Math.min(L.w, L.h) * rnd(0.42, 0.78);
    let px = ix, py = iy, d = `M ${px.toFixed(1)} ${py.toFixed(1)}`;
    const segs = 4;
    for (let sgm = 1; sgm <= segs; sgm++) {
      const aa = a + rnd(-0.25, 0.25), ll = len / segs;
      px += Math.cos(aa) * ll; py += Math.sin(aa) * ll;
      d += ` L ${px.toFixed(1)} ${py.toFixed(1)}`;
      if (sgm === 2 && i % 2 === 0) { // small branch
        const ba = aa + rnd(0.5, 1.0) * (i % 4 < 2 ? 1 : -1), bl = ll * rnd(0.5, 0.9);
        g.appendChild(el('path', { d: `M ${px.toFixed(1)} ${py.toFixed(1)} L ${(px + Math.cos(ba) * bl).toFixed(1)} ${(py + Math.sin(ba) * bl).toFixed(1)}`, class: 'crack thin' }));
      }
    }
    ends.push({ a, x: px, y: py });
    g.appendChild(el('path', { d, class: 'crack' }));
  }
  // concentric rings joining the rays
  for (const rr of [0.10, 0.22]) {
    let d = '';
    ends.forEach((e, i) => {
      const rad = Math.min(L.w, L.h) * rr * rnd(0.85, 1.15);
      const x = ix + Math.cos(e.a) * rad, y = iy + Math.sin(e.a) * rad;
      d += (i ? ' L ' : 'M ') + x.toFixed(1) + ' ' + y.toFixed(1);
    });
    d += ' Z';
    g.appendChild(el('path', { d, class: 'crack thin' }));
  }
  svg.appendChild(g);
  // shards flying out from the impact
  const sh = $('shards'); sh.innerHTML = '';
  for (let i = 0; i < 16; i++) {
    const p = document.createElement('i');
    const a = Math.random() * Math.PI * 2, dist = Math.min(L.w, L.h) * rnd(0.25, 0.7);
    const sz = rnd(14, 34) * Math.max(0.7, L.h / 360);
    p.style.left = ix + 'px'; p.style.top = iy + 'px';
    p.style.width = sz + 'px'; p.style.height = sz * rnd(0.5, 1) + 'px';
    p.style.setProperty('--dx', (Math.cos(a) * dist).toFixed(1) + 'px');
    p.style.setProperty('--dy', (Math.sin(a) * dist + dist * 0.35).toFixed(1) + 'px');
    p.style.setProperty('--rot', Math.round(rnd(-540, 540)) + 'deg');
    p.style.animationDelay = Math.round(rnd(0, 120)) + 'ms';
    sh.appendChild(p);
  }
  const sm = $('smoke'); sm.innerHTML = '';
  for (let i = 0; i < 7; i++) {
    const p = document.createElement('i');
    const sz = Math.min(L.w, L.h) * rnd(0.22, 0.42);
    p.style.width = p.style.height = sz + 'px';
    p.style.left = (ix - sz / 2 + rnd(-L.w * 0.08, L.w * 0.08)) + 'px';
    p.style.top = (iy - sz / 2 + rnd(-L.h * 0.06, L.h * 0.06)) + 'px';
    p.style.animationDelay = Math.round(rnd(0, 250)) + 'ms';
    sm.appendChild(p);
  }
}

function clearOverload() {
  fxTimers.forEach(clearTimeout); fxTimers = [];
  if (glitchInt) { clearInterval(glitchInt); glitchInt = null; }
  stopFxSound();
  lens.classList.remove('overload', 'boom', 'broken');
  ['cracks', 'shards', 'smoke', 'flashFx'].forEach(id => { const e = $(id); e.classList.remove('on'); });
}

function glitchText() {
  const digits = Math.random() < 0.5 ? 7 : 9;
  let s = '';
  for (let i = 0; i < digits; i++) s += Math.floor(Math.random() * 10);
  return Number(s).toLocaleString('en-US');
}

async function overload(c, run) {
  const ro = $('readout');
  state.phase = 'overload';
  clearOverload();
  lens.classList.add('overload');
  ro.classList.remove('boom'); ro.classList.add('overload');
  $('rLabel').textContent = '戰鬥力';
  $('rPower').textContent = '0';
  ro.hidden = false; ro.classList.add('show');
  fitReadout();
  $('scanBtn').disabled = false; // rescanning is allowed during the explosion
  playOverloadSound(run);
  // racing numbers, getting faster and more erratic
  glitchInt = setInterval(() => {
    if (run !== state.run) return;
    $('rPower').textContent = glitchText();
    ro.classList.toggle('glitchShift', Math.random() < 0.5);
    if (Math.random() < 0.3) playTick();
  }, 55);
  setStatus('WARNING　警告', true);
  await sleep(OVERLOAD_RACE_MS);
  if (run !== state.run) return;
  if (glitchInt) { clearInterval(glitchInt); glitchInt = null; }
  ro.classList.remove('glitchShift');

  // BOOM
  buildCracks();
  lens.classList.add('boom', 'broken');
  ['cracks', 'shards', 'smoke', 'flashFx'].forEach(id => $(id).classList.add('on'));
  ro.classList.add('boom');
  $('rLabel').textContent = '⚠ 超載';
  $('rPower').textContent = 'ERROR';
  setStatus('OVERLOAD　超載爆炸', true);
  fxTimers.push(setTimeout(() => { if (run === state.run) lens.classList.remove('boom'); }, 700));
  await sleep(OVERLOAD_BOOM_MS);
  if (run !== state.run) return;
  // explosion finished: hold 5 s, blink 5 times, back to idle (which repairs the lens)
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
function roster() { // unique characters (forms folded into the base character), in the order they first appear in the data
  const seen = new Set(), out = [];
  for (const c of window.SCOUTER_CHARACTERS) { const n = collectOf(c); if (!seen.has(n)) { seen.add(n); out.push({ name: n }); } }
  return out;
}
// v5 used Hong Kong names; map them to the names in Charles's 2026-12-26 list so progress is kept
const NAME_MIGRATION = {
  '笛子魔童': '比克（短笛）', '笛子魔童（比克）': '比克（短笛）',
  '無限': '克林', '無限（克林）': '克林',
  '阿樂': '飲茶（樂平）', '阿樂（樂平）': '飲茶（樂平）',
  '培植人': '栽培人', '培植人（栽培人）': '栽培人',
  '比達': '貝吉塔', '喬依': '邱夷', '尼路': '內魯', '傑紐隊長': '基紐隊長', '菲利': '弗利沙',
};
function loadSeen() {
  try {
    const a = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
    if (!Array.isArray(a)) return new Set();
    const valid = new Set(roster().map(c => c.name));
    const mapped = a.map(n => NAME_MIGRATION[n] || n).filter(n => valid.has(n));
    const set = new Set(mapped);
    if (JSON.stringify([...set]) !== JSON.stringify(a)) { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...set])); } catch (e) {} }
    return set;
  } catch (e) { return new Set(); }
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
    const t = document.createElement('span'); t.textContent = c.name; d.appendChild(t);
    grid.appendChild(d);
  }
  $('collectCount').textContent = '已收集 ' + n + '／' + list.length;
}
function openCollection() { renderCollection(); $('collectGrid').scrollTop = 0; $('collectPanel').hidden = false; }
function closeCollection() { $('collectPanel').hidden = true; }

function resetIdle() {
  state.run++;
  cancelAutoClear();
  clearOverload();
  state.phase = 'idle';
  setReticle('idle'); applyBracketScale(1.35);
  setStatus('STANDBY');
  lens.classList.remove('scanning', 'locked');
  $('readout').hidden = true;
  $('readout').classList.remove('overload', 'boom');
  $('rLabel').textContent = '戰鬥力';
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
