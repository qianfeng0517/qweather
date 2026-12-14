/**
 * 天气 App 前端主逻辑
 * 数据全部来自本地代理 /api/*，浏览器端不持有任何 Key。
 */

import { iconFor, chipIcon } from './icons.js';

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, d = 0) => {
  const p = 10 ** d;
  return Math.round(Number(v) * p) / p;
};
const num = (v, fallback = NaN) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** 从和风返回的 "2026-12-12T20:00:00+08:00" 里直接取城市本地时间 */
const hhmm = (s) => (typeof s === 'string' && s.length >= 16 ? s.slice(11, 16) : '--:--');
const hh = (s) => (typeof s === 'string' && s.length >= 13 ? s.slice(11, 13) : '--');

function parseOffsetMs(s) {
  const m = /([+-])(\d{2}):?(\d{2})$/.exec(String(s || ''));
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3])) * 60000;
}
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function weekdayOf(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + parseOffsetMs(iso));
  return WEEK[d.getUTCDay()];
}
function dateKey(iso) {
  return String(iso || '').slice(0, 10);
}
function todayKeyIn(isoLike) {
  return dateKey(isoLike);
}

/* ------------------------------------------------------------------ */
/* 状态                                                                */
/* ------------------------------------------------------------------ */

const LS = {
  saved: 'qw.saved.v1',
  place: 'qw.place.v1',
};

const state = {
  cfg: null,
  place: null,          // { name, lat, lon, adm1, adm2, id }
  data: null,
  saved: [],
  wx: 'cloudy',
  busy: false,
  lastError: null,
  mode: '',             // 'geo' | 'manual' | 'saved'
};

function loadSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS.saved) || '[]');
    if (Array.isArray(raw)) state.saved = raw.filter((c) => c && Number.isFinite(Number(c.lat)));
  } catch { state.saved = []; }
}
function persistSaved() {
  try { localStorage.setItem(LS.saved, JSON.stringify(state.saved.slice(0, 24))); } catch { /* 忽略 */ }
}
function loadPlace() {
  try {
    const p = JSON.parse(localStorage.getItem(LS.place) || 'null');
    if (p && Number.isFinite(Number(p.lat))) return p;
  } catch { /* 忽略 */ }
  return null;
}
function persistPlace(p) {
  try { localStorage.setItem(LS.place, JSON.stringify(p)); } catch { /* 忽略 */ }
}

/* ------------------------------------------------------------------ */
/* 网络                                                                */
/* ------------------------------------------------------------------ */

async function api(path, opts) {
  const res = await fetch(path, { cache: 'no-store', ...opts });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!res.ok) {
    const msg = (body && (body.error || body.message)) || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return body;
}

async function fetchConfig() {
  try {
    state.cfg = await api('/api/config');
  } catch (e) {
    state.cfg = { enabled: false, host: '', hasKey: false, lan: [] };
  }
  renderSettingsStatus();
  return state.cfg;
}

async function fetchWeather(place, { silent = false } = {}) {
  if (!place) return;
  if (state.busy) return;
  state.busy = true;
  document.getElementById('app').classList.add('loading');
  $('refreshBtn').classList.add('spin');
  if (!silent) $('placeName').textContent = place.name || '加载中…';

  try {
    const qs = `lat=${encodeURIComponent(round(place.lat, 2))}&lon=${encodeURIComponent(round(place.lon, 2))}&name=${encodeURIComponent(place.name || '')}`;
    const data = await api(`/api/weather?${qs}`);
    state.data = data;
    state.lastError = null;
    renderAll(data, place);
  } catch (e) {
    state.lastError = e;
    toast(`天气数据获取失败：${e.message}`, { err: true });
    // 断网时尽量用上次缓存的响应兜底
    const cached = await readCacheFallback(place);
    if (cached) {
      state.data = cached;
      renderAll(cached, place);
      toast('已展示上次缓存的数据', {});
    }
  } finally {
    state.busy = false;
    document.getElementById('app').classList.remove('loading');
    $('refreshBtn').classList.remove('spin');
  }
}

async function readCacheFallback(place) {
  try {
    const qs = `lat=${encodeURIComponent(round(place.lat, 2))}&lon=${encodeURIComponent(round(place.lon, 2))}&name=${encodeURIComponent(place.name || '')}`;
    const res = await fetch(`/api/weather?${qs}`, { cache: 'force-cache' });
    if (!res.ok) return null;
    const data = await res.json();
    return data && data.current ? data : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 天气族归类（决定背景主题）                                          */
/* ------------------------------------------------------------------ */

function wxTheme(current, hourly) {
  const code = Number(current?.condition?.code || 0);
  const start = hourly?.hours?.[0]?.forecastTime || current?.validTime || '';
  const h = Number(hh(start));
  const isNight = (code >= 150 && code <= 154) || (h >= 19 || h < 6);

  if (code >= 300 && code <= 399) {
    if (code === 302 || code === 303 || code === 304 || code === 313) return 'thunder';
    if (code >= 307 && code <= 399) return 'heavy-rain';
    return 'rain';
  }
  if (code >= 400 && code <= 499) return 'snow';
  if (code === 500 || code === 501 || code === 509 || code === 510 || code === 514 || code === 515) return 'fog';
  if (code >= 502 && code <= 508) return 'fog';
  if (code === 104) return 'overcast';
  if (code === 103 || code === 153) return isNight ? 'night-clear' : 'cloudy';
  if (code === 101 || code === 102 || code === 151 || code === 152) return isNight ? 'night-clear' : 'partly';
  if (code === 100 || code === 150) return isNight ? 'night-clear' : 'clear';
  return isNight ? 'night-clear' : 'partly';
}

/* ------------------------------------------------------------------ */
/* 渲染：主视图                                                        */
/* ------------------------------------------------------------------ */

function renderAll(data, place) {
  const cur = data.current || {};
  const hours = data.hourly?.hours || [];
  const days = data.daily?.days || [];

  // 主题 & 背景
  const theme = wxTheme(cur, data.hourly);
  state.wx = theme;
  document.body.dataset.wx = theme;
  sky.setMode(theme);

  // 地点
  const city = data.city || {};
  const name = place?.name || city.name || '未知位置';
  $('placeName').textContent = name;
  $('placeSub').textContent = placeSubtitle(place);

  // 英雄区
  const t = num(cur.temperature?.value);
  $('tempNum').textContent = Number.isFinite(t) ? Math.round(t) : '--';
  $('heroCond').textContent = cur.condition?.text || '--';
  const today = days[0] || {};
  const hi = num(today.temperatureMax?.value);
  const lo = num(today.temperatureMin?.value);
  $('heroRange').textContent = Number.isFinite(hi) && Number.isFinite(lo)
    ? `最高 ${Math.round(hi)}° / 最低 ${Math.round(lo)}°` : '';
  const fl = num(cur.feelsLike?.value);
  $('heroFeels').textContent = Number.isFinite(fl) ? `体感 ${Math.round(fl)}°` : '';
  $('heroIcon').innerHTML = iconFor(cur.condition?.code || '100', { size: 78, night: Number(cur.condition?.code) >= 150 && Number(cur.condition?.code) <= 154 });

  // 更新时间 / 数据源
  const valid = cur.validTime || data.generatedAt;
  $('updateTime').textContent = valid ? `${hhmm(valid)} 更新` : '';
  const isDemo = data.source === 'demo';
  const badge = $('srcBadge');
  badge.hidden = !isDemo;
  badge.textContent = isDemo ? '演示数据' : '';

  renderAlerts(data.alerts);
  renderMinutely(data.minutely, data.partial?.minutely);
  renderHourly(hours);
  renderDaily(days);
  renderAir(data.air, data.partial?.air);
  renderIndices(data.indices, data.partial?.indices);
  renderSun(days[0]);

  // 部分接口异常时给一次性提示
  reportPartial(data.partial);
}

function fmtPct(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '--';
  return `${Math.round(n <= 1 ? n * 100 : n)}%`;
}
function fmtWind(wind) {
  if (!wind || !wind.speed) return '--';
  const dir = wind.direction?.compass || '';
  const sp = Number(wind.speed.value);
  const scale = wind.scale != null ? `${wind.scale}级` : '';
  return `${dir} ${Number.isFinite(sp) ? round(sp, 1) : '--'} m/s ${scale}`.trim();
}
function fmtVis(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '--';
  return n >= 1000 ? `${round(n / 1000, 1)} km` : `${Math.round(n)} m`;
}

/**
 * 地点副标题。
 * - 手动选的收藏城市：省 · 市
 * - GPS 定位：标题固定「当前位置」，副标题给出反查到的 省 · 市 · 区县，
 *   让用户一眼确认定位是否落在自己所在的区县。
 */
function placeSubtitle(place) {
  if (!place) return '';
  const parts = [place.adm1, place.adm2];
  if (place.mode === 'geo' && place.district) parts.push(place.district);
  const uniq = [];
  for (const p of parts) {
    const s = String(p || '').trim();
    if (s && s !== place.name && !uniq.includes(s)) uniq.push(s);
  }
  return uniq.join(' · ');
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/* ---------------------------- 预警 ---------------------------- */

function renderAlerts(alerts) {
  const bar = $('alertBar');
  const list = alerts?.alerts || [];
  if (!list.length) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  const a = list[0];
  const color = a.color ? `rgb(${a.color.r},${a.color.g},${a.color.b})` : '#ff7a45';
  bar.hidden = false;
  bar.style.borderColor = `${color}66`;
  bar.style.background = `${color}1f`;
  bar.innerHTML = `
    <span class="a-ico" style="color:${color}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
        <path d="M12 3.6 21 19H3L12 3.6Z" stroke-linejoin="round"/><path d="M12 9.5v4.2"/><circle cx="12" cy="16.6" r=".9" fill="currentColor"/>
      </svg>
    </span>
    <span class="a-text">${escapeHtml(a.headline || a.eventType?.name || '气象预警')}</span>
    <span class="a-more">${list.length > 1 ? `共 ${list.length} 条` : '详情'}</span>`;
  bar.onclick = () => {
    const detail = list.map((x) => `【${x.eventType?.name || '预警'}】${x.headline || ''}`).join('\n');
    toast(`${detail}${a.description ? '\n' + a.description : ''}`.slice(0, 260), {});
  };
}

/* ------------------------- 分钟级降水 ------------------------- */

function renderMinutely(min, partial) {
  const card = $('minutelyCard');
  const box = $('minutelyChart');
  const points = min?.minutely || [];
  if (!points.length) {
    card.hidden = Boolean(partial);
    if (!card.hidden) {
      box.innerHTML = '<div class="m-empty">暂无分钟级降水数据</div>';
      $('minutelySum').textContent = '';
    }
    return;
  }
  card.hidden = false;
  const hasRain = points.some((p) => Number(p.precip) > 0);
  $('minutelySum').textContent = min.summary || (hasRain ? '' : '未来两小时无降水');

  if (!hasRain) {
    box.innerHTML = '<div class="m-empty">未来两小时无降水</div>';
    return;
  }

  const W = Math.max(280, box.clientWidth || 320);
  const H = 112;
  const padB = 18;
  const padT = 14;
  const padR = 26; // 右侧留给「大 / 中 / 小」刻度
  const n = points.length;
  const plotW = W - padR - 2;
  const plotH = H - padB - padT;
  const bw = plotW / n;
  const isSnow = points.some((p) => p.type === 'snow');

  // 固定强度刻度（mm / 5 分钟），刻度不随当天雨量缩放 → 大就是大，小就是小
  const SCALE_MAX = 2.4;
  const levels = [
    { key: '大', v: 2.0 },
    { key: '中', v: 1.2 },
    { key: '小', v: 0.4 },
  ];
  const baseY = H - padB;

  let bars = '';
  for (let i = 0; i < n; i += 1) {
    const v = Number(points[i].precip) || 0;
    const hgt = Math.min(plotH, (plotH * v) / SCALE_MAX);
    const x = 1 + i * bw;
    if (hgt > 0.4) {
      bars += `<rect x="${round(x + bw * 0.14, 1)}" y="${round(baseY - hgt, 1)}" width="${round(bw * 0.72, 1)}" height="${round(hgt, 1)}" rx="${round(Math.min(3, bw * 0.3), 1)}" class="${isSnow ? 'm-bar-snow' : 'm-bar-rain'}"/>`;
    }
  }

  const grid = levels.map((l) => {
    const y = baseY - (plotH * l.v) / SCALE_MAX;
    return `<line x1="0" y1="${round(y, 1)}" x2="${round(plotW, 1)}" y2="${round(y, 1)}" class="m-grid"/>
      <text x="${round(plotW + 7, 1)}" y="${round(y + 3.6, 1)}" class="m-level">${l.key}</text>`;
  }).join('\n      ');

  // 时间轴：现在 / 1小时后 / 2小时后，与图左中右三处对齐
  const axis = [
    { x: 0, anchor: 'start', label: '现在' },
    { x: plotW / 2, anchor: 'middle', label: '1小时后' },
    { x: plotW, anchor: 'end', label: '2小时后' },
  ].map((a) => `<text x="${round(a.x, 1)}" y="${H - 4}" text-anchor="${a.anchor}" class="m-axis">${a.label}</text>`).join('');

  box.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="分钟级降水">
      <defs>
        <linearGradient id="rainGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#a9dcff"/><stop offset="1" stop-color="#3d86d6"/>
        </linearGradient>
        <linearGradient id="snowGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#a9d4f2"/>
        </linearGradient>
      </defs>
      ${grid}
      <line x1="0" y1="${round(baseY, 1)}" x2="${round(plotW, 1)}" y2="${round(baseY, 1)}" stroke="rgba(255,255,255,.16)" stroke-width="1"/>
      ${bars}${axis}
    </svg>`;
}

/* --------------------------- 逐小时 --------------------------- */

let hourlySyncBound = false;

function renderHourly(hours) {
  const cells = $('hourlyScroll');
  const chart = $('hourlyChart');
  if (!hours.length) {
    cells.innerHTML = '<div class="m-empty">暂无逐小时数据</div>';
    chart.innerHTML = '';
    return;
  }

  const list = hours.slice(0, 24);
  const cellW = 62;

  cells.innerHTML = list.map((h, i) => {
    const code = h.condition?.code || '100';
    const night = Number(code) >= 150 && Number(code) <= 154;
    const pop = num(h.precipitation?.probability, 0);
    return `<div class="hour-cell">
      <span class="h-time">${i === 0 ? '现在' : hhmm(h.forecastTime).replace(':00', '时')}</span>
      <span class="h-ico">${iconFor(code, { size: 30, night })}</span>
      <span class="h-cond">${escapeHtml(h.condition?.text || '')}</span>
      <span class="h-wind">${Math.round(num(h.temperature?.value, 0))}°${pop > 0 ? ` · ${Math.round(pop * 100)}%` : ''}</span>
    </div>`;
  }).join('');
  cells.style.setProperty('--cell', `${cellW}px`);

  // 温度折线 + 降水柱：与横向滚动同步
  const W = cellW * list.length;
  const H = 78;
  const padT = 14;
  const padB = 16;
  const temps = list.map((h) => num(h.temperature?.value, 0));
  const tMin = Math.min(...temps);
  const tMax = Math.max(...temps);
  const span = Math.max(1, tMax - tMin);
  const yOf = (v) => round(H - padB - ((v - tMin) / span) * (H - padT - padB), 1);
  const xOf = (i) => round(cellW * i + cellW / 2, 1);

  const pts = temps.map((v, i) => `${xOf(i)},${yOf(v)}`).join(' ');
  const areaPts = `${xOf(0)},${H - padB} ${pts} ${xOf(list.length - 1)},${H - padB}`;

  let popBars = '';
  list.forEach((h, i) => {
    const pop = num(h.precipitation?.probability, 0);
    if (pop > 0.05) {
      const bh = (H - padT - padB) * clamp(pop, 0, 1) * 0.55;
      popBars += `<rect class="h-popbar" x="${round(xOf(i) - 7, 1)}" y="${round(H - padB - bh, 1)}" width="14" height="${round(bh, 1)}" rx="3"/>`;
    }
  });

  // 折线拐点圆点：每 3 格一个，作为读图锚点（数值由下方单元格承担，避免重复）
  let dots = '';
  temps.forEach((v, i) => {
    if (i % 3 === 0) dots += `<circle class="h-dot" cx="${xOf(i)}" cy="${yOf(v)}" r="2.6"/>`;
  });

  chart.innerHTML = `
    <div class="h-inner" style="width:${W}px">
      <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="hArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="rgba(143,208,255,.42)"/>
            <stop offset="1" stop-color="rgba(143,208,255,0)"/>
          </linearGradient>
        </defs>
        <polygon class="h-area" points="${areaPts}"/>
        <polyline class="h-line" points="${pts}"/>
        ${popBars}
        ${dots}
      </svg>
    </div>`;
  chart.style.overflow = 'hidden';

  if (!hourlySyncBound) {
    hourlySyncBound = true;
    let lock = false;
    const sync = (src, dst) => () => {
      if (lock) return;
      lock = true;
      dst.scrollLeft = src.scrollLeft;
      requestAnimationFrame(() => { lock = false; });
    };
    cells.addEventListener('scroll', sync(cells, chart), { passive: true });
  }
  chart.scrollLeft = cells.scrollLeft;
  cells.scrollLeft = 0;
  chart.scrollLeft = 0;
}

/* --------------------------- 10 天 --------------------------- */

function renderDaily(days) {
  const box = $('dailyList');
  if (!days.length) {
    box.innerHTML = '<div class="m-empty">暂无预报数据</div>';
    return;
  }
  const list = days.slice(0, 10);
  const today = dateKey(list[0].forecastStartTime);

  box.innerHTML = list.map((d) => {
    const lo = num(d.temperatureMin?.value, 0);
    const hi = num(d.temperatureMax?.value, 0);
    const code = d.daytime?.condition?.code || '100';
    const pop = num(d.daytime?.precipitation?.probability, 0);
    const isToday = dateKey(d.forecastStartTime) === today;
    const dk = dateKey(d.forecastStartTime);
    return `<div class="day-row">
      <span class="day-name${isToday ? ' today' : ''}">${isToday ? '今天' : weekdayOf(d.forecastStartTime)}<br><span class="muted">${dk.slice(5).replace('-', '/')}</span></span>
      <span class="day-ico">${iconFor(code, { size: 28 })}</span>
      <span class="day-cond">${d.daytime?.condition?.text || ''}</span>
      <span class="day-temps">${pop > 0.05 ? `<span class="day-pop" title="降水概率">${chipIcon('rain', 10)}${Math.round(pop * 100)}%</span>` : ''}<span class="lo">${Math.round(lo)}°</span><span class="hi">${Math.round(hi)}°</span></span>
    </div>`;
  }).join('');
}

/* --------------------------- 空气质量 --------------------------- */

/** AQI 分级色带（中国 HJ 633-2012）；接口配色偏淡，这里统一用可视化友好的版本 */
const AQI_LEVELS = [
  { max: 50, label: '优', color: '#5ad78a', advice: '空气质量令人满意，各类人群可正常户外活动。' },
  { max: 100, label: '良', color: '#ffd84d', advice: '空气质量可接受，极少数敏感人群应减少户外活动。' },
  { max: 150, label: '轻度污染', color: '#ff9f43', advice: '敏感人群症状轻度加剧，建议减少长时间户外锻炼。' },
  { max: 200, label: '中度污染', color: '#ff5f57', advice: '敏感人群症状加剧，建议避免户外活动，外出佩戴口罩。' },
  { max: 300, label: '重度污染', color: '#b353d6', advice: '健康人群运动耐受力降低，建议留在室内并关闭门窗。' },
  { max: Infinity, label: '严重污染', color: '#8e2b4a', advice: '健康人群显著受影响，应留在室内，必要时使用净化设备。' },
];

function aqiLevel(aqi) {
  return AQI_LEVELS.find((l) => aqi <= l.max) || AQI_LEVELS[AQI_LEVELS.length - 1];
}

/** 优先采用接口配色；缺失或过淡时回落到本地分级色 */
function aqiColor(aqi, idx) {
  const local = aqiLevel(aqi).color;
  const c = idx?.color;
  if (c && Number.isFinite(c.red) && Number.isFinite(c.green) && Number.isFinite(c.blue)) {
    const lum = (0.299 * c.red + 0.587 * c.green + 0.114 * c.blue) / 255;
    // 太暗在深色玻璃上不可读，太亮（如纯黄 255,255,0）刺眼；统一用本地色保证观感
    if (lum > 0.45 && lum < 0.9) return `rgb(${c.red},${c.green},${c.blue})`;
  }
  return local;
}

function renderAir(air, partial) {
  const svg = $('aqiSvg');
  const idx = (air?.indexes || [])[0];
  if (!idx) {
    $('aqiCat').textContent = partial ? '空气质量数据不可用' : '--';
    $('aqiAdvice').textContent = partial?.message || '';
    svg.innerHTML = '';
    $('pollutants').innerHTML = '';
    $('airPrimary').textContent = '';
    return;
  }
  const aqi = num(idx.aqi, 0);
  const color = aqiColor(aqi, idx);
  const ratio = clamp(aqi / 300, 0, 1);

  // 270° 开口弧：用真实 A 命令路径，弧长可控，dasharray 才准
  const R = 46;
  const cx = 60;
  const cy = 60;
  const A0 = 135;                 // 起始角（SVG 坐标，0° 指向右，顺时针为正）
  const A1 = 135 + 270;           // 终止角
  const rad = (deg) => (deg * Math.PI) / 180;
  const px = (deg) => cx + R * Math.cos(rad(deg));
  const py = (deg) => cy + R * Math.sin(rad(deg));
  const arcLen = (R * Math.PI * 270) / 180;
  const arcPath = `M${round(px(A0), 2)} ${round(py(A0), 2)} A${R} ${R} 0 1 1 ${round(px(A1), 2)} ${round(py(A1), 2)}`;

  svg.setAttribute('viewBox', '0 0 120 120');
  svg.innerHTML = `
    <path class="aqi-arc-bg" d="${arcPath}"/>
    <path class="aqi-arc" d="${arcPath}" stroke="${color}"
      stroke-dasharray="${round(arcLen, 2)} ${round(arcLen, 2)}"
      stroke-dashoffset="${round(arcLen * (1 - ratio), 2)}"/>
    <text x="60" y="63" text-anchor="middle" class="aqi-num">${Math.round(aqi)}</text>
    <text x="60" y="79" text-anchor="middle" class="aqi-unit">AQI</text>`;

  const lvl = aqiLevel(aqi);
  $('aqiCat').textContent = `${lvl.label}`;
  $('aqiCat').style.color = color;
  const advice = idx.health?.advice?.generalPopulation || lvl.advice;
  $('aqiAdvice').textContent = advice;
  $('airPrimary').textContent = idx.primaryPollutant?.name ? `首要污染物 ${idx.primaryPollutant.name}` : '';

  const pols = (air.pollutants || []).slice(0, 6);
  $('pollutants').innerHTML = pols.map((p) => {
    const v = num(p.concentration?.value, NaN);
    const unit = p.concentration?.unit || '';
    return `<div class="pol">
      <div class="p-name">${escapeHtml((p.name || '').toUpperCase())}</div>
      <div class="p-val">${Number.isFinite(v) ? Math.round(v) : '--'}</div>
      <div class="p-unit">${escapeHtml(unit)}</div>
    </div>`;
  }).join('');
}

/* --------------------------- 生活指数 --------------------------- */

const INDEX_KEEP = ['运动', '洗车', '穿衣', '紫外线'];

function renderIndices(indices, partial) {
  const box = $('indices');
  const list = indices?.daily || [];
  if (!list.length) {
    box.innerHTML = `<div class="m-empty">${partial ? '生活指数不可用' : '暂无生活指数'}</div>`;
    return;
  }
  const first = list.filter((x) => x.date === list[0].date);
  // 只保留 运动 / 洗车 / 穿衣 / 紫外线
  const kept = first.filter((it) => INDEX_KEEP.some((k) => String(it.name || '').includes(k)));
  const show = kept.length ? kept : first.slice(0, 4);
  box.innerHTML = show.map((it) => `
    <button class="idx" data-text="${escapeHtml(it.text || '')}" data-name="${escapeHtml(it.name || '')}">
      <span class="i-name">${escapeHtml(it.name || '')}</span>
      <span class="i-cat">${escapeHtml(it.category || '--')}</span>
      <span class="i-desc">${escapeHtml(it.text || '')}</span>
    </button>`).join('');
  box.querySelectorAll('.idx').forEach((b) => {
    b.addEventListener('click', () => {
      toast(`${b.dataset.name}：${b.dataset.text}`.slice(0, 220), {});
    });
  });
}

function uvText(v) {
  if (v <= 2) return '低';
  if (v <= 5) return '中等';
  if (v <= 7) return '高';
  if (v <= 10) return '很高';
  return '极高';
}

/* --------------------------- 日出日落（顶部条） --------------------------- */

function renderSun(day) {
  const strip = $('sunCard');
  const astro = day?.astro;
  if (!astro?.sunrise || !astro?.sunset) {
    strip.hidden = true;
    return;
  }
  strip.hidden = false;
  $('sunRise').textContent = hhmm(astro.sunrise);
  $('sunSet').textContent = hhmm(astro.sunset);
}

/* --------------------------- 部分失败提示 --------------------------- */

let partialNoticed = '';
function reportPartial(partial) {
  if (!partial) return;
  const keys = Object.keys(partial).filter((k) => partial[k]);
  if (!keys.length) return;
  const sig = keys.join(',');
  if (sig === partialNoticed) return;
  partialNoticed = sig;
  const first = partial[keys[0]];
  toast(`${keys.length} 项数据未能获取（${first.message || '接口异常'}），已用演示数据补位`, { err: false });
}

/* ------------------------------------------------------------------ */
/* 天空背景（Canvas 粒子）                                             */
/* ------------------------------------------------------------------ */

const sky = (() => {
  const canvas = $('sky');
  const ctx = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let dpr = 1;
  let mode = 'clear';
  let raf = 0;
  let parts = [];
  let flash = 0;
  let t0 = 0;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
  }

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function seed() {
    parts = [];
    const area = (W * H) / 100000;
    if (mode === 'rain' || mode === 'heavy-rain' || mode === 'thunder') {
      const count = Math.round(area * (mode === 'heavy-rain' ? 90 : mode === 'thunder' ? 80 : 55));
      for (let i = 0; i < count; i += 1) {
        parts.push({ x: rnd(-40, W), y: rnd(-H, H), l: rnd(12, 26), v: rnd(620, 1150), a: rnd(0.12, 0.4), w: rnd(0.8, 1.6) });
      }
    } else if (mode === 'snow') {
      const count = Math.round(area * 34);
      for (let i = 0; i < count; i += 1) {
        parts.push({ x: rnd(0, W), y: rnd(-H, H), r: rnd(1.1, 3.2), v: rnd(24, 70), sw: rnd(0.4, 1.6), ph: rnd(0, 6.28), a: rnd(0.35, 0.9) });
      }
    } else if (mode === 'night-clear') {
      const count = Math.round(area * 22);
      for (let i = 0; i < count; i += 1) {
        parts.push({ x: rnd(0, W), y: rnd(0, H * 0.8), r: rnd(0.5, 1.5), ph: rnd(0, 6.28), sp: rnd(0.4, 1.6) });
      }
    } else if (mode === 'fog' || mode === 'overcast' || mode === 'cloudy' || mode === 'partly' || mode === 'clear') {
      const count = mode === 'fog' ? 9 : mode === 'clear' ? 12 : 7;
      for (let i = 0; i < count; i += 1) {
        parts.push({
          x: rnd(-W * 0.2, W * 1.1), y: rnd(0, H),
          r: rnd(90, 240), v: rnd(3, 12) * (Math.random() < 0.5 ? -1 : 1),
          a: rnd(0.05, 0.16),
        });
      }
    }
  }

  function frame(ts) {
    raf = requestAnimationFrame(frame);
    if (!t0) t0 = ts;
    const dt = Math.min(0.05, (ts - t0) / 1000);
    t0 = ts;

    ctx.clearRect(0, 0, W, H);
    const rainLike = mode === 'rain' || mode === 'heavy-rain' || mode === 'thunder';

    if (mode === 'clear' || mode === 'partly') {
      // 右上角光晕
      const g = ctx.createRadialGradient(W * 0.78, H * 0.12, 0, W * 0.78, H * 0.12, Math.max(W, H) * 0.55);
      g.addColorStop(0, 'rgba(255, 226, 160, .28)');
      g.addColorStop(0.45, 'rgba(255, 205, 130, .08)');
      g.addColorStop(1, 'rgba(255, 205, 130, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    for (const p of parts) {
      if (rainLike) {
        p.y += p.v * dt;
        p.x -= p.v * 0.12 * dt;
        if (p.y > H + 30) { p.y = rnd(-80, -10); p.x = rnd(-40, W); }
        if (p.x < -40) p.x = W + 20;
        ctx.strokeStyle = `rgba(170, 210, 245, ${p.a})`;
        ctx.lineWidth = p.w;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.l * 0.12, p.y + p.l);
        ctx.stroke();
      } else if (mode === 'snow') {
        p.ph += dt * 1.6;
        p.y += p.v * dt;
        p.x += Math.sin(p.ph) * p.sw * 12 * dt;
        if (p.y > H + 8) { p.y = -8; p.x = rnd(0, W); }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, 6.2832);
        ctx.fillStyle = `rgba(240, 249, 255, ${p.a})`;
        ctx.fill();
      } else if (mode === 'night-clear') {
        p.ph += dt * p.sp;
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(p.ph));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, 6.2832);
        ctx.fillStyle = `rgba(255, 255, 255, ${0.65 * tw})`;
        ctx.fill();
      } else {
        // 云、雾：缓慢横向漂移的柔光团
        p.x += p.v * dt;
        if (p.v > 0 && p.x - p.r > W) p.x = -p.r;
        if (p.v < 0 && p.x + p.r < 0) p.x = W + p.r;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, `rgba(255,255,255,${p.a})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, 6.2832);
        ctx.fill();
      }
    }

    if (mode === 'thunder') {
      if (flash > 0) {
        ctx.fillStyle = `rgba(200, 215, 255, ${flash * 0.42})`;
        ctx.fillRect(0, 0, W, H);
        flash = Math.max(0, flash - dt * 3.4);
      } else if (Math.random() < 0.0035) {
        flash = 1;
      }
    }
  }

  return {
    init() {
      resize();
      window.addEventListener('resize', () => {
        clearTimeout(resize._t);
        resize._t = setTimeout(resize, 180);
      });
      if (!reduce) raf = requestAnimationFrame(frame);
      else {
        // 降低动效：只画一层静态柔光
        ctx.clearRect(0, 0, W, H);
        const g = ctx.createRadialGradient(W * 0.5, 0, 0, W * 0.5, 0, Math.max(W, H));
        g.addColorStop(0, 'rgba(255,255,255,.09)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
    },
    setMode(m) {
      if (m === mode) return;
      mode = m;
      seed();
    },
    stop() { cancelAnimationFrame(raf); },
  };
})();

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

let toastTimer = 0;
function toast(msg, { err = false, ms = 3200 } = {}) {
  const box = $('toast');
  if (!msg) return;
  box.textContent = msg;
  box.hidden = false;
  box.classList.toggle('err', Boolean(err));
  requestAnimationFrame(() => box.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.classList.remove('show');
    setTimeout(() => { box.hidden = true; }, 260);
  }, ms);
}

/* ------------------------------------------------------------------ */
/* 面板（Sheet）                                                       */
/* ------------------------------------------------------------------ */

function openSheet(id) {
  const s = $(id);
  if (!s) return;
  s.hidden = false;
  document.body.style.overflow = 'hidden';
  const close = () => closeSheet(id);
  s.querySelectorAll('[data-close]').forEach((b) => { b.onclick = close; });
  const first = s.querySelector('input, button');
  if (first) setTimeout(() => first.focus({ preventScroll: true }), 120);
}
function closeSheet(id) {
  const s = $(id);
  if (!s) return;
  s.hidden = true;
  if (![...document.querySelectorAll('.sheet')].some((x) => !x.hidden)) {
    document.body.style.overflow = '';
  }
  if (id === 'citySheet') {
    $('searchInput').value = '';
    $('resultList').innerHTML = '';
    $('resultHead').hidden = true;
    $('searchClear').hidden = true;
    $('sheetNote').hidden = true;
  }
}

/* ------------------------------------------------------------------ */
/* 城市面板                                                            */
/* ------------------------------------------------------------------ */

let searchTimer = 0;
let searchSeq = 0;

function renderSaved() {
  const box = $('savedList');
  if (!state.saved.length) {
    box.innerHTML = '<div class="saved-empty">还没有收藏城市<br><span>搜索后点击结果即可添加</span></div>';
    return;
  }
  box.innerHTML = state.saved.map((c, i) => `
    <div class="city-item${state.place && String(state.place.id) === String(c.id) ? ' current' : ''}" data-i="${i}">
      <span class="city-main">
        <span class="city-name">${escapeHtml(c.name || '')}</span>
        <span class="city-sub">${escapeHtml([c.adm1, c.adm2].filter(Boolean).join(' · ') || c.id || '')}</span>
      </span>
      <button class="city-del" data-del="${i}" aria-label="移除">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
      </button>
    </div>`).join('');

  box.querySelectorAll('.city-item').forEach((n) => {
    n.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-del]')) return;
      const c = state.saved[Number(n.dataset.i)];
      if (!c) return;
      selectPlace({ ...c, lat: Number(c.lat), lon: Number(c.lon) }, 'saved');
      closeSheet('citySheet');
    });
  });
  box.querySelectorAll('[data-del]').forEach((n) => {
    n.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const i = Number(n.dataset.del);
      state.saved.splice(i, 1);
      persistSaved();
      renderSaved();
      toast('已从我的城市移除', {});
    });
  });
}

function isSaved(c) {
  return state.saved.some((x) => String(x.id) === String(c.id) || (Math.abs(Number(x.lat) - Number(c.lat)) < 0.001 && Math.abs(Number(x.lon) - Number(c.lon)) < 0.001));
}

function addSaved(c) {
  if (isSaved(c)) return false;
  state.saved.unshift({
    id: c.id, name: c.name, lat: Number(c.lat), lon: Number(c.lon), adm1: c.adm1 || '', adm2: c.adm2 || '',
  });
  state.saved = state.saved.slice(0, 24);
  persistSaved();
  return true;
}

function renderResults(list, note) {
  const box = $('resultList');
  const head = $('resultHead');
  const noteBox = $('sheetNote');
  if (note) {
    noteBox.hidden = false;
    noteBox.textContent = note;
  } else {
    noteBox.hidden = true;
  }
  if (!list.length) {
    head.hidden = true;
    box.innerHTML = '';
    return;
  }
  head.hidden = false;
  box.innerHTML = list.map((c, i) => `
    <div class="city-item" data-i="${i}">
      <span class="city-main">
        <span class="city-name">${escapeHtml(c.name || '')}${isSaved(c) ? ' <span class="muted">已收藏</span>' : ''}</span>
        <span class="city-sub">${escapeHtml([c.adm1, c.adm2, c.country].filter(Boolean).join(' · '))}</span>
      </span>
      <span class="city-temp">${c.id ? escapeHtml(String(c.id)) : ''}</span>
    </div>`).join('');
  box.querySelectorAll('.city-item').forEach((n) => {
    n.addEventListener('click', () => {
      const c = list[Number(n.dataset.i)];
      if (!c) return;
      const p = { id: c.id, name: c.name, lat: Number(c.lat), lon: Number(c.lon), adm1: c.adm1 || '', adm2: c.adm2 || '' };
      addSaved(p);
      renderSaved();
      selectPlace(p, 'manual');
      closeSheet('citySheet');
    });
  });
}

async function runSearch(q) {
  const seq = ++searchSeq;
  try {
    const res = await api(`/api/search?q=${encodeURIComponent(q)}&n=12`);
    if (seq !== searchSeq) return;
    renderResults(res.list || [], res.warning ? `联网搜索不可用（${res.warning}），已显示本地结果` : (res.note || ''));
  } catch (e) {
    if (seq !== searchSeq) return;
    renderResults([], `搜索失败：${e.message}`);
  }
}

/* ------------------------------------------------------------------ */
/* 设置面板                                                            */
/* ------------------------------------------------------------------ */

function renderSettingsStatus() {
  const cfg = state.cfg || {};
  const src = $('srcStatus');
  if (src) {
    if (cfg.enabled) {
      src.className = 'cfg-status ok';
      src.innerHTML = `已接入和风天气 · Host <span class="mono">${escapeHtml(cfg.host || '')}</span>`;
    } else {
      src.className = 'cfg-status bad';
      src.innerHTML = '当前为演示模式（内置模拟数据）。填入 API Host 与 Key 后即可显示真实天气。';
    }
  }
  const lan = $('lanStatus');
  if (lan) {
    lan.className = 'cfg-status';
    if (cfg.native) {
      lan.innerHTML = '安卓应用版 · 独立运行，不依赖电脑或局域网';
    } else {
      const list = cfg.lan || [];
      if (list.length) {
        lan.innerHTML = list
          .map((l) => `<span class="mono">http://${l.address}:${cfg.port || 8787}</span> <span class="muted">(${escapeHtml(l.iface)})</span>`)
          .join('<br>');
      } else {
        lan.innerHTML = '网页版 · 纯前端运行，Host 与 Key 直接由本机浏览器向和风天气请求，不经过任何中转服务器';
      }
    }
  }
  const hostInput = $('hostInput');
  if (hostInput && !hostInput.matches(':focus')) hostInput.value = cfg.host || '';
  const keyInput = $('keyInput');
  if (keyInput && !keyInput.matches(':focus')) {
    keyInput.value = '';
    keyInput.placeholder = cfg.hasKey ? `已保存 ${cfg.keyMasked || '****'}` : '粘贴你的 API KEY';
  }
  const tag = $('dataTag');
  if (tag) tag.textContent = cfg.enabled ? 'QWeather API' : 'DEMO';

  // 未配置时顶部给出可点引导
  const setup = $('setupBar');
  if (setup) setup.hidden = Boolean(cfg.enabled);

  const ts = $('transferStatus');
  if (ts && !ts.textContent) {
    ts.className = 'cfg-status';
    ts.textContent = cfg.mode === 'saved' ? '本机已保存配置' : (cfg.mode === 'bundled' ? '使用随包内置的配置' : '尚未保存任何配置');
  }
}

/* -------------------- 配置导出 / 导入 -------------------- */

/** 从本机存储里取出原始 Host / Key（bridge.js 与页面同源同上下文，可直接读） */
function localCfg() {
  try {
    const raw = localStorage.getItem('qw.cfg.v1');
    if (raw) {
      const o = JSON.parse(raw);
      const host = String(o.host || '').trim();
      const key = String(o.key || '').trim();
      if (host || key) return { host, key };
    }
  } catch { /* 忽略 */ }
  const bundled = window.__QW_CFG__;
  if (bundled && (bundled.host || bundled.key)) {
    return { host: String(bundled.host || '').trim(), key: String(bundled.key || '').trim() };
  }
  return { host: '', key: '' };
}

function exportCfg() {
  const cfg = state.cfg || {};
  const ts = $('transferStatus');
  if (!cfg.hasKey) {
    ts.className = 'cfg-status bad';
    ts.textContent = '还没有可导出的配置，请先填入 Host 与 Key 并保存';
    return;
  }
  const store = localCfg();
  const payload = JSON.stringify({ app: 'weather', v: 1, host: store.host, key: store.key });
  const done = () => {
    ts.className = 'cfg-status ok';
    ts.textContent = '配置已复制到剪贴板，粘贴到新设备的「导入配置」即可';
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(payload).then(done).catch(() => fallbackCopy(payload, done, ts));
  } else {
    fallbackCopy(payload, done, ts);
  }
}

function fallbackCopy(text, done, ts) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) { done(); return; }
  } catch { /* 落到 prompt */ }
  ts.className = 'cfg-status';
  ts.textContent = '无法自动复制，已弹出配置文本，请手动复制';
  window.prompt('复制下面的配置文本', text);
}

async function importCfg() {
  const ts = $('transferStatus');
  const raw = window.prompt('粘贴之前导出的配置文本');
  if (!raw) return;
  let obj = null;
  try { obj = JSON.parse(raw.trim()); } catch { obj = null; }
  if (!obj || (!obj.host && !obj.key)) {
    ts.className = 'cfg-status bad';
    ts.textContent = '配置文本格式不正确';
    return;
  }
  try {
    await api('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host: obj.host || '', key: obj.key || '' }),
    });
    await fetchConfig();
    ts.className = 'cfg-status ok';
    ts.textContent = '配置已导入，正在拉取真实数据…';
    if (state.place) await fetchWeather(state.place);
    ts.textContent = state.lastError ? `已导入，但接口报错：${state.lastError.message}` : '配置已导入并生效';
    ts.className = state.lastError ? 'cfg-status bad' : 'cfg-status ok';
  } catch (e) {
    ts.className = 'cfg-status bad';
    ts.textContent = `导入失败：${e.message}`;
  }
}

async function saveConfig() {
  const host = $('hostInput').value.trim();
  const key = $('keyInput').value.trim();
  if (!host && !key) {
    toast('请至少填写 API Host', { err: true });
    return;
  }
  $('saveCfg').disabled = true;
  try {
    const r = await api('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host, key }),
    });
    await fetchConfig();
    const st = $('cfgStatus');
    if (r.enabled) {
      st.className = 'cfg-status ok';
      st.textContent = '已保存，正在拉取真实数据…';
      await fetchWeather(state.place, { silent: false });
      st.textContent = state.lastError ? `凭据已保存，但接口报错：${state.lastError.message}` : '已保存并生效';
      st.className = state.lastError ? 'cfg-status bad' : 'cfg-status ok';
    } else {
      st.className = 'cfg-status bad';
      st.textContent = 'Host 与 Key 需要同时填写';
    }
  } catch (e) {
    const st = $('cfgStatus');
    st.className = 'cfg-status bad';
    st.textContent = `保存失败：${e.message}`;
  } finally {
    $('saveCfg').disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* 定位                                                                */
/* ------------------------------------------------------------------ */

function locate() {
  if (!navigator.geolocation) {
    toast('当前浏览器不支持定位，改用搜索城市', { err: true });
    openSheet('citySheet');
    return;
  }
  $('geoBtn').classList.add('spin');
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(2));
      const lon = Number(pos.coords.longitude.toFixed(2));
      // 标题固定「当前位置」；反查到的省市区放进副标题，用来确认定位精度
      let adm1 = '';
      let adm2 = '';
      let district = '';
      let id = '';
      try {
        const r = await api(`/api/here?lat=${lat}&lon=${lon}`);
        const c = (r.list || [])[0];
        if (c) {
          adm1 = c.adm1 || '';
          adm2 = c.adm2 || '';
          // 坐标反查通常落到区县一级，name 即区县名
          district = c.name && c.name !== adm2 ? c.name : '';
          id = c.id || '';
        }
      } catch { /* 反查失败就只显示「当前位置」 */ }
      selectPlace({ name: '当前位置', lat, lon, adm1, adm2, district, id }, 'geo');
      $('geoBtn').classList.remove('spin');
    },
    (err) => {
      $('geoBtn').classList.remove('spin');
      const msg = err.code === 1 ? '定位权限被拒绝' : err.code === 2 ? '定位暂时不可用' : '定位超时';
      toast(`${msg}，可在城市列表里手动选择`, { err: true });
      openSheet('citySheet');
    },
    { enableHighAccuracy: false, timeout: 9000, maximumAge: 5 * 60 * 1000 },
  );
}

/* ------------------------------------------------------------------ */
/* 选点                                                                */
/* ------------------------------------------------------------------ */

function selectPlace(place, mode) {
  if (!place) return;
  place.mode = mode;
  state.place = place;
  state.mode = mode;
  persistPlace(place);
  $('placeName').textContent = place.name || '当前位置';
  $('placeSub').textContent = placeSubtitle(place);
  $('placeBtn').setAttribute('aria-expanded', 'false');
  fetchWeather(place);
}

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

function bindUi() {
  $('placeBtn').addEventListener('click', () => {
    renderSaved();
    openSheet('citySheet');
    $('placeBtn').setAttribute('aria-expanded', 'true');
  });
  $('geoBtn').addEventListener('click', locate);
  $('refreshBtn').addEventListener('click', () => {
    if (state.place) fetchWeather(state.place);
    else locate();
  });
  $('menuBtn').addEventListener('click', () => {
    fetchConfig();
    openSheet('settingSheet');
  });
  $('attrBtn').addEventListener('click', () => openSheet('attrSheet'));

  const input = $('searchInput');
  input.addEventListener('input', () => {
    const q = input.value.trim();
    $('searchClear').hidden = !q;
    clearTimeout(searchTimer);
    if (!q) {
      $('resultList').innerHTML = '';
      $('resultHead').hidden = true;
      return;
    }
    searchTimer = setTimeout(() => runSearch(q), 220);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(searchTimer);
      runSearch(input.value.trim());
    }
  });
  $('searchClear').addEventListener('click', () => {
    input.value = '';
    $('searchClear').hidden = true;
    $('resultList').innerHTML = '';
    $('resultHead').hidden = true;
    input.focus();
  });

  $('saveCfg').addEventListener('click', saveConfig);
  $('exportCfg')?.addEventListener('click', exportCfg);
  $('importCfg')?.addEventListener('click', importCfg);
  $('setupBar')?.addEventListener('click', () => {
    fetchConfig();
    openSheet('settingSheet');
  });
  $('clearCfg').addEventListener('click', async () => {
    try {
      await api('/api/config/clear', { method: 'POST' });
      await fetchConfig();
      $('cfgStatus').className = 'cfg-status';
      $('cfgStatus').textContent = '已清除凭据，当前为演示模式';
      if (state.place) await fetchWeather(state.place);
    } catch (e) {
      $('cfgStatus').className = 'cfg-status bad';
      $('cfgStatus').textContent = `清除失败：${e.message}`;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.sheet').forEach((s) => { if (!s.hidden) closeSheet(s.id); });
    }
  });

  // 重新渲染依赖宽度的图表
  let rz = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (!state.data) return;
      renderMinutely(state.data.minutely, state.data.partial?.minutely);
      renderHourly(state.data.hourly?.hours || []);
      renderSun(state.data.daily?.days?.[0]);
    }, 220);
  });
}

async function boot() {
  sky.init();
  bindUi();
  loadSaved();

  // 未配置时先给出默认地点的演示内容
  const saved = loadPlace();
  const fallback = saved || { name: '杭州', lat: 30.27, lon: 120.16, adm1: '浙江省', adm2: '杭州市', id: '101210101' };
  state.place = fallback;
  $('placeName').textContent = fallback.name;

  await fetchConfig();
  await fetchWeather(fallback);

  // 首次访问且有定位权限时自动定位
  if (!saved && navigator.permissions) {
    try {
      const st = await navigator.permissions.query({ name: 'geolocation' });
      if (st.state === 'granted') locate();
    } catch { /* 忽略 */ }
  }

  // 每 10 分钟静默刷新
  setInterval(() => {
    if (document.visibilityState === 'visible' && state.place) fetchWeather(state.place, { silent: true });
  }, 10 * 60 * 1000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.data && state.place) {
      const t = Date.parse(state.data.generatedAt || '');
      if (Number.isFinite(t) && Date.now() - t > 15 * 60 * 1000) fetchWeather(state.place, { silent: true });
    }
  });

  if ('serviceWorker' in navigator) {
    // updateViaCache:'none' → 不再让浏览器用 HTTP 缓存里的旧 sw.js 做更新判断
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => { reg.update().catch(() => {}); })
      .catch(() => { /* 忽略：本地服务不支持时也不影响使用 */ });

    // 新版本接管后自动刷新一次，避免旧外壳缓存继续渲染
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      if (!navigator.serviceWorker.controller) return; // 首次安装不刷
      reloaded = true;
      location.reload();
    });
  }
}

boot();
