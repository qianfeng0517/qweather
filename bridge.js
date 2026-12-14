'use strict';
/**
 * 纯静态版的「本地服务」——把原来 Node server.js 的业务逻辑放进浏览器。
 *
 * 做法：接管 window.fetch，凡是 /api/* 的请求都由这里应答，
 * app.js 一行都不用改。真正的 HTTPS 请求由 api.js 直接 fetch 发出，
 * Host 与 Key 存在 localStorage，只在本机浏览器里使用。
 *
 * 对应关系：
 *   GET  /api/config        → 读本地配置
 *   POST /api/config        → 写本地配置 + 试着拉一次数据（失败也会保存）
 *   POST /api/config/clear  → 清凭据
 *   GET  /api/search        → 本地城市库优先，远程 geo 兜底
 *   GET  /api/cities/info   → 城市库元信息
 *   GET  /api/here          → 坐标反查城市名
 *   GET  /api/weather       → 7 端点并发聚合，逐项降级 + 演示数据补位
 *   GET  /api/raw           → 单端点透传（调试）
 *   GET  /api/health        → 健康检查
 */

import { QWeatherClient, QWeatherError } from './api.js';
import * as demo from './demo.js';
import * as citydb from './citydb.js';
import { isNative } from './net.js';

const REAL_FETCH = window.fetch.bind(window);
const OFFLINE_PREFIX = 'qwresp:';
const CFG_KEY = 'qw.cfg.v1';

const client = new QWeatherClient({ host: '', key: '' });
let cfg = { host: '', key: '', keyMasked: '' };
let booted = false;

/* --------------------------- 本地配置读写 --------------------------- */

function maskKey(k) {
  const s = String(k || '');
  if (s.length <= 8) return s ? '****' : '';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

function readLocalConfig() {
  let host = '';
  let key = '';
  let mode = 'local';
  try {
    // 1) 本机保存的（用户在设置面板里填过）
    const raw = localStorage.getItem(CFG_KEY);
    if (raw) {
      const o = JSON.parse(raw);
      host = String(o.host || '').trim();
      key = String(o.key || '').trim();
      mode = 'saved';
    }
    // 2) 没有就回落到 config.js（可选，随仓库一起发布）
    if ((!host || !key) && window.__QW_CFG__ && window.__QW_CFG__.host && window.__QW_CFG__.key) {
      host = String(window.__QW_CFG__.host).trim();
      key = String(window.__QW_CFG__.key).trim();
      mode = 'bundled';
    }
  } catch { /* 忽略 */ }
  return { host, key, mode, keyMasked: maskKey(key) };
}

function writeLocalConfig(host, key) {
  try {
    if (!host && !key) localStorage.removeItem(CFG_KEY);
    else localStorage.setItem(CFG_KEY, JSON.stringify({ host, key }));
  } catch { /* 忽略 */ }
}

function applyConfig(next) {
  cfg = { host: next.host, key: next.key, keyMasked: next.keyMasked || '', mode: next.mode || 'local' };
  client.setCredentials(next.host, next.key);
  client.cache.clear();
  client.breaker.clear();
}

function ensureBooted() {
  if (booted) return;
  booted = true;
  applyConfig(readLocalConfig());
}

/* --------------------------- 演示城市表 --------------------------- */

const DEMO_CITIES = [
  { name: '北京', id: '101010100', lat: '39.90', lon: '116.41', adm2: '北京', adm1: '北京市', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '上海', id: '101020100', lat: '31.23', lon: '121.47', adm2: '上海', adm1: '上海市', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '广州', id: '101280101', lat: '23.13', lon: '113.26', adm2: '广州', adm1: '广东省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '深圳', id: '101280601', lat: '22.55', lon: '114.06', adm2: '深圳', adm1: '广东省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '杭州', id: '101210101', lat: '30.27', lon: '120.16', adm2: '杭州', adm1: '浙江省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '成都', id: '101270101', lat: '30.66', lon: '104.07', adm2: '成都', adm1: '四川省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '西安', id: '101110101', lat: '34.26', lon: '108.94', adm2: '西安', adm1: '陕西省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '武汉', id: '101200101', lat: '30.59', lon: '114.30', adm2: '武汉', adm1: '湖北省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '南京', id: '101190101', lat: '32.06', lon: '118.80', adm2: '南京', adm1: '江苏省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '重庆', id: '101040100', lat: '29.56', lon: '106.55', adm2: '重庆', adm1: '重庆市', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '天津', id: '101030100', lat: '39.08', lon: '117.20', adm2: '天津', adm1: '天津市', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '苏州', id: '101190401', lat: '31.30', lon: '120.62', adm2: '苏州', adm1: '江苏省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '长沙', id: '101250101', lat: '28.23', lon: '112.94', adm2: '长沙', adm1: '湖南省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '青岛', id: '101120201', lat: '36.07', lon: '120.38', adm2: '青岛', adm1: '山东省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '郑州', id: '101180101', lat: '34.75', lon: '113.62', adm2: '郑州', adm1: '河南省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '沈阳', id: '101070101', lat: '41.80', lon: '123.43', adm2: '沈阳', adm1: '辽宁省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '哈尔滨', id: '101050101', lat: '45.80', lon: '126.53', adm2: '哈尔滨', adm1: '黑龙江省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '昆明', id: '101290101', lat: '25.04', lon: '102.71', adm2: '昆明', adm1: '云南省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '厦门', id: '101230201', lat: '24.48', lon: '118.09', adm2: '厦门', adm1: '福建省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '乌鲁木齐', id: '101130101', lat: '43.82', lon: '87.62', adm2: '乌鲁木齐', adm1: '新疆维吾尔自治区', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '拉萨', id: '101140101', lat: '29.65', lon: '91.14', adm2: '拉萨', adm1: '西藏自治区', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00' },
  { name: '香港', id: '101320101', lat: '22.32', lon: '114.17', adm2: '香港', adm1: '香港特别行政区', country: '中国', tz: 'Asia/Hong_Kong', utcOffset: '+08:00' },
  { name: '东京', id: 'JPN003', lat: '35.69', lon: '139.69', adm2: 'Tokyo', adm1: 'Tokyo', country: '日本', tz: 'Asia/Tokyo', utcOffset: '+09:00' },
  { name: '纽约', id: 'USA050', lat: '40.71', lon: '-74.01', adm2: 'New York', adm1: 'New York', country: '美国', tz: 'America/New_York', utcOffset: '-05:00' },
  { name: '伦敦', id: 'GBR001', lat: '51.51', lon: '-0.13', adm2: 'London', adm1: 'England', country: '英国', tz: 'Europe/London', utcOffset: '+00:00' },
];

function nearestDemoCity(lat, lon) {
  let best = DEMO_CITIES[0];
  let bestD = Infinity;
  for (const c of DEMO_CITIES) {
    const d = (Number(c.lat) - lat) ** 2 + (Number(c.lon) - lon) ** 2;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

function normGeo(payload) {
  const list = payload && Array.isArray(payload.location) ? payload.location : [];
  return list.map((it) => ({
    name: it.name || '',
    id: it.id || '',
    lat: Number(it.lat),
    lon: Number(it.lon),
    adm2: it.adm2 || '',
    adm1: it.adm1 || '',
    country: it.country || '',
    tz: it.tz || '',
    utcOffset: it.utcOffset || '',
  }));
}

/* --------------------------- 聚合 --------------------------- */

async function bundle({ lat, lon, name }) {
  const now = new Date();
  let cityName = name;
  if (!cityName) {
    const near = await citydb.nearest(lat, lon);
    cityName = (near && near.name) || nearestDemoCity(lat, lon).name;
  }

  if (!client.enabled) {
    const d = demo.build({ lat, lon, now });
    return {
      source: 'demo',
      city: { name: cityName, lat, lon },
      generatedAt: now.toISOString(),
      ...d,
      partial: {},
    };
  }

  const tasks = {
    current: () => client.current(lat, lon),
    hourly: () => client.hourly(lat, lon, 24),
    daily: () => client.daily(lat, lon, 10),
    minutely: () => client.minutely(lon, lat),
    air: () => client.air(lat, lon),
    indices: () => client.indices(lon, lat, '3d', '0'),
    alerts: () => client.alert(lat, lon),
  };

  const keys = Object.keys(tasks);
  const settled = await Promise.allSettled(keys.map((k) => tasks[k]()));
  const out = { source: 'api', city: { name: cityName, lat, lon }, generatedAt: now.toISOString(), partial: {} };

  keys.forEach((k, i) => {
    const r = settled[i];
    if (r.status === 'fulfilled' && r.value) {
      out[k] = r.value;
    } else {
      const err = r.reason || {};
      out.partial[k] = {
        message: err.message || String(err),
        status: err.status || 0,
        type: err.type || '',
        notConfigured: err.type === 'breaker-open',
      };
    }
  });

  const fallback = demo.build({ lat, lon, now });
  for (const k of ['current', 'hourly', 'daily', 'minutely', 'air', 'indices', 'alerts']) {
    if (!out[k]) out[k] = fallback[k];
  }
  return out;
}

/* --------------------------- 离线缓存 --------------------------- */

function cacheKey(u) {
  return OFFLINE_PREFIX + u.pathname + u.search;
}

function saveOffline(u, data) {
  try {
    localStorage.setItem(cacheKey(u), JSON.stringify({ at: Date.now(), data }));
  } catch { /* 配额满就放弃 */ }
}

function readOffline(u) {
  try {
    const raw = localStorage.getItem(cacheKey(u));
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || !o.data || !o.data.current) return null;
    return o.data;
  } catch { return null; }
}

/* --------------------------- 路由 --------------------------- */

function jsonResponse(obj, status = 200) {
  const text = JSON.stringify(obj);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

async function route(u, method, bodyText) {
  ensureBooted();
  const p = u.pathname;

  /* ---- 配置 ---- */
  if (p === '/api/config' && method === 'GET') {
    return jsonResponse({
      enabled: client.enabled,
      host: cfg.host,
      keyMasked: cfg.keyMasked,
      hasKey: Boolean(cfg.key),
      mode: cfg.mode,
      port: 0,
      lan: [],
      native: isNative(),
      version: '1.1.0',
      cacheStats: client.stats,
    });
  }

  if (p === '/api/config' && method === 'POST') {
    let body = {};
    try { body = JSON.parse(bodyText || '{}'); } catch { body = {}; }
    const nextHost = String(body.host || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const nextKey = String(body.key || '').trim();
    if (nextHost && !/^[a-z0-9.-]+$/i.test(nextHost)) {
      return jsonResponse({ error: 'API Host 格式不正确（应为类似 xxxx.qweatherapi.com 的域名，不要带 https://）' }, 400);
    }
    // 允许只改 host 或只改 key：没传的字段沿用已存值
    const merged = {
      host: nextHost || cfg.host,
      key: nextKey || cfg.key,
    };
    writeLocalConfig(merged.host, merged.key);
    applyConfig({ ...merged, mode: 'saved', keyMasked: maskKey(merged.key) });
    return jsonResponse({ ok: true, enabled: client.enabled, host: cfg.host, hasKey: Boolean(cfg.key) });
  }

  if (p === '/api/config/clear' && method === 'POST') {
    writeLocalConfig('', '');
    applyConfig({ host: '', key: '', keyMasked: '', mode: 'local' });
    return jsonResponse({ ok: true, enabled: false });
  }

  /* ---- 城市搜索 ---- */
  if (p === '/api/search') {
    const q = u.searchParams.get('q') || '';
    const number = Math.min(20, Math.max(1, Number(u.searchParams.get('n') || 8)));
    const local = await citydb.search(q, number);

    if (local.list.length && (local.exact || !client.enabled)) {
      return jsonResponse({ source: 'local', list: local.list, count: local.list.length });
    }
    if (!client.enabled) {
      return jsonResponse({ source: 'local', list: local.list, count: local.list.length });
    }
    try {
      const data = await client.geoLookup(q, { number });
      const list = normGeo(data);
      if (!list.length) {
        return jsonResponse({ source: 'api', list: local.list, note: '未找到匹配城市' });
      }
      return jsonResponse({ source: 'api', list });
    } catch (err) {
      return jsonResponse({ source: 'local', list: local.list, warning: err.message || String(err) });
    }
  }

  if (p === '/api/cities/info') {
    return jsonResponse(await citydb.info());
  }

  /* ---- 逆地理 ---- */
  if (p === '/api/here') {
    const rawLat = u.searchParams.get('lat');
    const rawLon = u.searchParams.get('lon');
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (rawLat === null || rawLon === null
        || rawLat.trim() === '' || rawLon.trim() === ''
        || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return jsonResponse({ error: '缺少合法的 lat / lon' }, 400);
    }
    if (!client.enabled) {
      const c = (await citydb.nearest(lat, lon)) || nearestDemoCity(lat, lon);
      return jsonResponse({ source: 'local', list: [c] });
    }
    try {
      const data = await client.geoLookup(`${lon.toFixed(2)},${lat.toFixed(2)}`, { number: 1 });
      const list = normGeo(data);
      return jsonResponse({ source: 'api', list: list.length ? list : [await citydb.nearest(lat, lon)] });
    } catch (err) {
      const c = (await citydb.nearest(lat, lon)) || nearestDemoCity(lat, lon);
      return jsonResponse({ source: 'local', list: [c], warning: err.message || String(err) });
    }
  }

  /* ---- 天气聚合 ---- */
  if (p === '/api/weather') {
    const rawLat = u.searchParams.get('lat');
    const rawLon = u.searchParams.get('lon');
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    const name = u.searchParams.get('name') || '';
    if (rawLat === null || rawLon === null
        || rawLat.trim() === '' || rawLon.trim() === ''
        || !Number.isFinite(lat) || !Number.isFinite(lon)
        || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return jsonResponse({ error: '缺少合法的 lat / lon' }, 400);
    }
    try {
      const data = await bundle({ lat: Number(lat.toFixed(2)), lon: Number(lon.toFixed(2)), name });
      if (data && data.current && data.source === 'api') saveOffline(u, data);
      return jsonResponse(data);
    } catch (err) {
      const cached = readOffline(u);
      if (cached) return jsonResponse(cached);
      throw err;
    }
  }

  /* ---- 单接口透传 ---- */
  if (p === '/api/raw') {
    const ep = u.searchParams.get('ep') || '';
    if (!/^\/[a-z0-9/._-]+$/i.test(ep)) {
      return jsonResponse({ error: '非法的 ep 参数' }, 400);
    }
    if (!client.enabled) {
      return jsonResponse({ demo: true, message: '当前为演示模式，未配置 API Host / Key' });
    }
    const params = {};
    for (const [k, v] of u.searchParams) if (k !== 'ep') params[k] = v;
    try {
      const data = await client.raw(ep, params, 'raw', false);
      return jsonResponse({ ok: true, endpoint: ep, data });
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message, type: err.type || '', endpoint: ep }, err.status || 502);
    }
  }

  if (p === '/api/health') {
    return jsonResponse({ ok: true, enabled: client.enabled, uptime: performance.now() / 1000, native: isNative() });
  }

  return jsonResponse({ error: '未知接口' }, 404);
}

/* --------------------------- 接管 fetch --------------------------- */

window.fetch = async function (input, init) {
  let url;
  try {
    url = typeof input === 'string' ? input : (input && input.url) || String(input);
  } catch {
    return REAL_FETCH(input, init);
  }

  const u = new URL(url, location.href);
  if (!u.pathname.startsWith('/api/')) return REAL_FETCH(input, init);

  const method = String((init && init.method) || 'GET').toUpperCase();
  const bodyText = (init && typeof init.body === 'string') ? init.body : '';

  try {
    return await route(u, method, bodyText);
  } catch (err) {
    if (err instanceof QWeatherError) {
      return jsonResponse({ error: err.message, type: err.type, endpoint: err.endpoint }, err.status || 502);
    }
    return jsonResponse({ error: (err && err.message) || '应用内部错误' }, 500);
  }
};

/* 安卓返回键：先关弹层（安卓壳复用同一份代码时仍可用） */
window.__androidBack = function () {
  const sheets = ['luckSheet', 'citySheet', 'settingSheet', 'attrSheet'];
  for (const id of sheets) {
    const n = document.getElementById(id);
    if (n && !n.hidden) {
      n.hidden = true;
      document.body.classList.remove('sheet-open');
      return true;
    }
  }
  return false;
};

window.__QWEATHER_NATIVE__ = isNative();
ensureBooted();
