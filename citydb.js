'use strict';
/**
 * 城市索引（WebView 版）
 * 启动时 fetch 打包在 assets 里的 data/cities.json（3214 城市），
 * 本地秒搜、零额度；远程 geo 接口只作兜底。
 */

const DB_FILE = './cities.json';

let cache = null;
let loading = null;

async function load() {
  if (cache) return cache;
  if (loading) return loading;
  loading = (async () => {
    try {
      const res = await fetch(DB_FILE, { cache: 'force-cache' });
      const raw = await res.json();
      const list = raw.list.map((r) => ({
        id: r[0], name: r[1], nameEn: r[2], adm1: r[3], adm2: r[4],
        country: r[5], tz: r[6], lat: r[7], lon: r[8],
      }));
      cache = { version: raw.version || '', count: list.length, list };
    } catch (e) {
      cache = { version: 'none', count: 0, list: [] };
    }
    loading = null;
    return cache;
  })();
  return loading;
}

function initials(s) {
  return String(s || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 24);
}

async function search(q, number = 10) {
  const db = await load();
  const list = db.list;
  const raw = String(q || '').trim();
  if (!raw) {
    const hot = ['101010100', '101020100', '101280101', '101280601', '101210101'];
    return { list: list.filter((c) => hot.includes(c.id)).slice(0, number), exact: false };
  }

  const coords = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (coords) {
    const lon = Number(coords[1]);
    const lat = Number(coords[2]);
    return { list: [nearest(list, lat, lon)].filter(Boolean), exact: true };
  }

  const kw = raw.toLowerCase();
  const isCjk = /[\u4e00-\u9fa5]/.test(raw);
  const scored = [];

  for (const c of list) {
    let score = 0;
    const name = c.name || '';
    const en = (c.nameEn || '').toLowerCase();

    if (c.id === raw) score = 1000;
    else if (name === raw) score = 900;
    else if (isCjk) {
      if (name.startsWith(raw)) score = 700 + Math.min(90, 100 - name.length);
      else if (name.includes(raw)) score = 500;
      else if ((c.adm2 || '') === raw) score = 480;
      else if ((c.adm1 || '').startsWith(raw)) score = 300;
      else if ((c.adm2 || '').includes(raw)) score = 260;
      else if ((c.adm1 || '').includes(raw)) score = 200;
    } else {
      const ini = initials(en);
      if (en === kw) score = 760;
      else if (ini === kw) score = 720;
      else if (en.startsWith(kw)) score = 680;
      else if (ini.startsWith(kw)) score = 640;
      else if (en.includes(kw)) score = 420;
      else if (c.id.toLowerCase().includes(kw)) score = 300;
    }

    if (score > 0) {
      const typeRank = /市$/.test(c.adm2 || '') && c.name === c.adm2 ? 8 : 0;
      scored.push({ c, score: score + typeRank });
    }
  }

  scored.sort((a, b) => b.score - a.score || String(a.c.name).localeCompare(String(b.c.name), 'zh'));
  const seen = new Set();
  const out = [];
  for (const s of scored) {
    if (out.length >= number) break;
    if (seen.has(s.c.id)) continue;
    seen.add(s.c.id);
    out.push(s.c);
  }
  const exact = scored.length > 0 && scored[0].score >= 640;
  return { list: out, exact };
}

function nearest(list, lat, lon) {
  let best = null;
  let bestD = Infinity;
  for (const c of list) {
    const dLat = (Number(c.lat) - lat) * 0.9;
    const dLon = (Number(c.lon) - lon) * Math.cos((lat * Math.PI) / 180);
    const d = dLat * dLat + dLon * dLon;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

async function nearestAsync(lat, lon) {
  const db = await load();
  return nearest(db.list, lat, lon);
}

async function info() {
  const db = await load();
  return { version: db.version, count: db.count };
}

export { load, search, nearestAsync as nearest, info };
