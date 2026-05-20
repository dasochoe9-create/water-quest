'use strict';

const GOAL     = 2000;
const KEY      = 'hydrate_v1';
const HIST_KEY = 'hydrate_hist_v1';

let state = { date: today(), total: 0, log: [], shown: false };
let hist  = {}; // { 'YYYY/M/D': totalMl }

/* ── DOM ── */
const $ = id => document.getElementById(id);
const amountEl  = $('amount');
const percentEl = $('percent');
const logListEl = $('log-list');
const overlayEl = $('celebration-overlay');
const customIn  = $('custom-ml');
const liqRect   = $('liq-rect');
const liqInner  = $('liq-inner');
const wave1Path = $('wave1-path');
const wave2Path = $('wave2-path');
const arcEl     = $('arc-progress');
const arcDot    = $('arc-dot');
const doneRing  = $('done-ring');

const ARC_CIRCUM = 2 * Math.PI * 125;
const LIQ_H = 280;

/* ─────────────────────────────────────────
   Liquid & wave animation state
   currentY: visual clip rect.y (280=empty, 0=full)
   targetY:  where we're animating toward
   currentAmp / targetAmp: wave crest height (px above baseline)
   BASE_AMP: resting amplitude
───────────────────────────────────────── */
const BASE_AMP = 18;
let currentY   = LIQ_H;
let targetY    = LIQ_H;
let currentAmp = BASE_AMP;
let targetAmp  = BASE_AMP;
let rafId      = null;

/* ─────────────────────────────────────────
   Wave path builder
   amp: crest height (px above the baseline)
   baseline1 / baseline2: Y of each wave's trough-crossing
   fillY: Y of the bottom fill for each wave
───────────────────────────────────────── */
function buildWave(amp, baselineY, fillY) {
  const crest = baselineY - amp;
  return (
    `M-280,${baselineY} Q-252,${crest} -224,${baselineY}` +
    ` T-168,${baselineY} T-112,${baselineY} T-56,${baselineY}` +
    ` T0,${baselineY} T56,${baselineY} T112,${baselineY}` +
    ` T168,${baselineY} T224,${baselineY} T280,${baselineY}` +
    ` T336,${baselineY} T392,${baselineY} T448,${baselineY}` +
    ` T504,${baselineY} T560,${baselineY}` +
    ` L560,${fillY} L-280,${fillY} Z`
  );
}

function applyWaves(amp) {
  wave1Path.setAttribute('d', buildWave(amp,       -22, 38));
  wave2Path.setAttribute('d', buildWave(amp * 0.6, -12, 48));
}

function applyLiquid(y) {
  liqRect.setAttribute('y', y);
  liqRect.setAttribute('height', Math.max(0, LIQ_H - y + 60));
}

function liquidY(total) {
  return LIQ_H * (1 - Math.min(1, total / GOAL));
}

/* ── rAF tick: lerp both level and wave amplitude ── */
function tick() {
  const yDiff   = targetY   - currentY;
  const ampDiff = targetAmp - currentAmp;

  const yDone   = Math.abs(yDiff)   < 0.12;
  const ampDone = Math.abs(ampDiff) < 0.4;

  if (yDone && ampDone) {
    currentY   = targetY;
    currentAmp = targetAmp;
    applyLiquid(currentY);
    applyWaves(currentAmp);
    rafId = null;
    return;
  }

  currentY   += yDiff   * 0.09;
  currentAmp += ampDiff * 0.08;

  applyLiquid(currentY);
  applyWaves(currentAmp);
  rafId = requestAnimationFrame(tick);
}

function startRaf() {
  if (!rafId) rafId = requestAnimationFrame(tick);
}

/* ── Init ── */
loadState();
loadHist();

// Snapshot initial level instantly (no animation)
currentY = liquidY(state.total);
targetY  = currentY;
applyLiquid(currentY);
applyWaves(BASE_AMP);

renderNumbers();
renderArc(state.total);
doneRing.classList.toggle('show', state.total >= GOAL);
renderLog();

// Calendar initial state
let calYear  = new Date().getFullYear();
let calMonth = new Date().getMonth(); // 0-indexed
renderCalendar();

/* ── Events ── */
$('btn-120').addEventListener('click', e => add(120, e));
$('btn-250').addEventListener('click', e => add(250, e));
$('btn-500').addEventListener('click', e => add(500, e));
$('btn-custom').addEventListener('click', handleCustom);
$('btn-reset').addEventListener('click', handleReset);
$('btn-close').addEventListener('click', () => overlayEl.classList.remove('show'));
overlayEl.addEventListener('click', e => { if (e.target === overlayEl) overlayEl.classList.remove('show'); });
customIn.addEventListener('keydown', e => e.key === 'Enter' && handleCustom());
$('cal-prev').addEventListener('click', () => { shiftMonth(-1); });
$('cal-next').addEventListener('click', () => { shiftMonth(1); });

/* ── Core: add water ── */
function add(ml, evt) {
  if (!ml || ml <= 0) return;
  state.total += ml;
  state.log.push({ ml, t: nowTime() });

  const justDone = state.total >= GOAL && !state.shown;
  if (justDone) state.shown = true;

  saveState();
  saveHist();
  renderNumbers();
  renderArc(state.total);
  doneRing.classList.toggle('show', state.total >= GOAL);
  renderLog();
  renderCalendar(); // update today's cell

  /* Wave-rise animation:
     1. Overshoot level slightly upward
     2. Spike wave amplitude proportional to how much water was added
     3. After 300ms settle to true level, decay amplitude, trigger slosh */
  const newY    = liquidY(state.total);
  const rise    = Math.max(0, targetY - newY); // how far level moves
  const velFact = Math.min(1, rise / LIQ_H);
  const ampSpike = BASE_AMP + velFact * 60 + (ml / GOAL) * 40;

  targetY   = Math.max(0, newY - rise * 0.3); // overshoot
  targetAmp = Math.min(70, ampSpike);
  startRaf();

  setTimeout(() => {
    targetY   = newY;
    targetAmp = BASE_AMP;
    triggerSlosh();
  }, 280);

  if (evt) { ripple(evt); floatLabel(ml, evt); }
  if (justDone) setTimeout(() => { confetti(); overlayEl.classList.add('show'); }, 550);
}

function handleCustom() {
  const v = parseInt(customIn.value, 10);
  if (!v || v <= 0 || v > 5000) { shake(customIn); return; }
  add(v);
  customIn.value = '';
}

function handleReset() {
  if (!confirm('오늘 기록을 초기화할까요?')) return;
  state.total = 0; state.log = []; state.shown = false;
  doneRing.classList.remove('show');
  saveState();
  saveHist();
  renderNumbers();
  renderArc(0);
  renderLog();
  renderCalendar();
  targetY = LIQ_H; targetAmp = BASE_AMP + 20;
  startRaf();
  setTimeout(() => { targetAmp = BASE_AMP; }, 400);
}

/* ── Slosh ── */
function triggerSlosh() {
  liqInner.classList.remove('slosh');
  void liqInner.offsetWidth;
  liqInner.classList.add('slosh');
  liqInner.addEventListener('animationend', () => liqInner.classList.remove('slosh'), { once: true });
}

/* ── Render: numbers ── */
function renderNumbers() {
  const pct = Math.min(100, (state.total / GOAL) * 100);
  amountEl.textContent  = state.total.toLocaleString();
  percentEl.textContent = Math.round(pct) + '%';
  amountEl.classList.remove('pop');
  void amountEl.offsetWidth;
  amountEl.classList.add('pop');
}

/* ── Render: arc ── */
function renderArc(total) {
  const pct = Math.min(100, (total / GOAL) * 100);
  arcEl.style.strokeDashoffset = ARC_CIRCUM - (pct / 100) * ARC_CIRCUM;
  arcDot.style.opacity = pct > 2 ? '1' : '0';
  arcDot.setAttribute('transform', `rotate(${(pct / 100) * 360} 140 140)`);
}

/* ── Render: log ── */
function renderLog() {
  logListEl.innerHTML = '';
  [...state.log].reverse().slice(0, 20).forEach(item => {
    const li = document.createElement('li');
    li.className = 'log-item';
    li.innerHTML = `<span class="log-ml">+${item.ml.toLocaleString()} ml</span><span class="log-time">${item.t}</span>`;
    logListEl.appendChild(li);
  });
}

/* ── Calendar ── */
function shiftMonth(delta) {
  calMonth += delta;
  if (calMonth < 0)  { calMonth = 11; calYear--; }
  if (calMonth > 11) { calMonth = 0;  calYear++; }
  renderCalendar();
}

function renderCalendar() {
  const lbl    = $('cal-month-lbl');
  const grid   = $('cal-grid');
  const nowD   = new Date();
  const todayStr = today();

  lbl.textContent = `${calYear}년 ${calMonth + 1}월`;

  const firstDay = new Date(calYear, calMonth, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

  grid.innerHTML = '';

  // Empty cells before first day
  for (let i = 0; i < firstDay; i++) {
    const empty = document.createElement('div');
    empty.className = 'cal-day empty';
    grid.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${calYear}/${calMonth + 1}/${d}`;
    const total   = hist[dateStr] ?? (dateStr === todayStr ? state.total : null);
    const pct     = total !== null ? Math.min(1, total / GOAL) : 0;

    const cell = document.createElement('div');
    cell.className = 'cal-day';
    if (dateStr === todayStr) cell.classList.add('today');
    if (total !== null && total >= GOAL) cell.classList.add('done');

    // Fill bar
    if (total !== null && total > 0) {
      const fill = document.createElement('div');
      fill.className = 'cal-fill';
      fill.style.height = `${Math.round(pct * 100)}%`;
      cell.setAttribute('data-pct', total >= GOAL ? 'done' : 'partial');
      cell.appendChild(fill);
    }

    // Done dot
    if (total !== null && total >= GOAL) {
      const dot = document.createElement('div');
      dot.className = 'cal-dot';
      cell.appendChild(dot);
    }

    // Day number
    const num = document.createElement('span');
    num.className = 'cal-day-num';
    num.textContent = d;
    cell.appendChild(num);

    // ml label — show if there's data
    if (total !== null && total > 0) {
      const mlLbl = document.createElement('span');
      mlLbl.className = 'cal-ml';
      // Show as "1.2L" to fit small cells; "2L" when done
      mlLbl.textContent = total >= 1000
        ? (total / 1000).toFixed(total % 1000 === 0 ? 0 : 1) + 'L'
        : total + '';
      cell.appendChild(mlLbl);
    }

    grid.appendChild(cell);
  }
}

/* ── Storage ── */
function saveState() { localStorage.setItem(KEY, JSON.stringify(state)); }
function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (s.date === today()) state = s;
    else saveState();
  } catch (_) {}
}

function saveHist() {
  hist[state.date] = state.total;
  localStorage.setItem(HIST_KEY, JSON.stringify(hist));
}
function loadHist() {
  try { hist = JSON.parse(localStorage.getItem(HIST_KEY) || '{}'); } catch (_) {}
}

/* ── Visual effects ── */
function ripple(e) {
  const btn  = e.currentTarget;
  const rect = btn.getBoundingClientRect();
  const el   = document.createElement('span');
  const size = Math.max(rect.width, rect.height);
  el.className = 'ripple';
  el.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX-rect.left-size/2}px;top:${e.clientY-rect.top-size/2}px`;
  btn.appendChild(el);
  setTimeout(() => el.remove(), 600);
}

function floatLabel(ml, e) {
  const el = document.createElement('div');
  el.className = 'float-label';
  el.textContent = `+${ml}`;
  el.style.left = e.clientX + 'px';
  el.style.top  = (e.clientY - 8) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 950);
}

function shake(el) {
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = 'shk 0.4s ease';
  el.addEventListener('animationend', () => el.style.animation = '', { once: true });
}

(function injectKeyframes() {
  const s = document.createElement('style');
  s.textContent = `@keyframes shk{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}`;
  document.head.appendChild(s);
})();

function confetti() {
  const palette = ['#22d3ee','#38bdf8','#818cf8','#a78bfa','#f0abfc','#34d399','#fbbf24'];
  for (let i = 0; i < 80; i++) {
    setTimeout(() => {
      const el = document.createElement('div');
      const sz = 5 + Math.random() * 9;
      el.className = 'cf';
      el.style.cssText = `left:${Math.random()*100}vw;width:${sz}px;height:${sz*(Math.random()>0.5?0.45:1)}px;background:${palette[Math.floor(Math.random()*palette.length)]};border-radius:${Math.random()>0.4?'50%':'2px'};animation-duration:${2+Math.random()*2.5}s;`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 5000);
    }, i * 22);
  }
}

/* ── Helpers ── */
function today() {
  const d = new Date();
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
function nowTime() { return new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }); }
