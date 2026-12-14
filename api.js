'use strict';
/**
 * 和风天气 API 客户端（WebView 版）
 * 与 Node 版 lib/api.js 行为一致：统一鉴权头、按端点 TTL 的内存缓存、
 * 指数退避 + 端点级熔断。区别只在于 HTTP 由原生桥发出（规避 CORS，也不让 Key 出现在网络面板里）。
 */

import { httpGet } from './net.js';

const DEFAULTS = { lang: 'zh', timeoutMs: 9000 };

const TTL = {
  current: 5 * 60 * 1000,
  hourly: 20 * 60 * 1000,
  daily: 40 * 60 * 1000,
  minutely: 3 * 60 * 1000,
  air: 20 * 60 * 1000,
  indices: 3 * 60 * 60 * 1000,
  alert: 5 * 60 * 1000,
  geo: 12 * 60 * 60 * 1000,
};

class QWeatherError extends Error {
  constructor(message, { status = 0, type = '', detail = '', endpoint = '' } = {}) {
    super(message);
    this.name = 'QWeatherError';
    this.status = status;
    this.type = type;
    this.detail = detail;
    this.endpoint = endpoint;
  }
}

class QWeatherClient {
  constructor({ host, key }) {
    this.setCredentials(host, key);
    this.cache = new Map();
    this.breaker = new Map();
    this.inflight = new Map();
    this.stats = { hits: 0, misses: 0, calls: 0 };
  }

  setCredentials(host, key) {
    this.host = String(host || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    this.key = String(key || '').trim();
  }

  get enabled() {
    return Boolean(this.host && this.key);
  }

  readCache(key, ttl) {
    const item = this.cache.get(key);
    if (!item) return null;
    if (Date.now() - item.at > ttl) return null;
    return item.value;
  }

  writeCache(key, value) {
    this.cache.set(key, { at: Date.now(), value });
    if (this.cache.size > 400) {
      const oldest = [...this.cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
      for (const [k] of oldest) this.cache.delete(k);
    }
  }

  breakerOpen(bucket) {
    const b = this.breaker.get(bucket);
    return Boolean(b && b.openUntil && b.openUntil > Date.now());
  }

  breakerFail(bucket) {
    const b = this.breaker.get(bucket) || { failures: 0, openUntil: 0 };
    b.failures += 1;
    if (b.failures >= 3) {
      const wait = Math.min(15 * 60 * 1000, 20 * 1000 * Math.pow(2, b.failures - 3));
      b.openUntil = Date.now() + wait;
      b.failures = 0;
    }
    this.breaker.set(bucket, b);
  }

  breakerOk(bucket) {
    this.breaker.delete(bucket);
  }

  async raw(endpoint, params = {}, bucket = endpoint, useCache = true) {
    const qs = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const fullPath = qs ? `${endpoint}?${qs}` : endpoint;

    if (!this.enabled) throw new QWeatherError('未配置 API Host 或 Key', { type: 'no-credentials' });

    const ttl = TTL[bucket] || 10 * 60 * 1000;
    const ck = fullPath;
    if (useCache) {
      const hit = this.readCache(ck, ttl);
      if (hit) {
        this.stats.hits += 1;
        return hit;
      }
    }
    this.stats.misses += 1;

    if (this.breakerOpen(bucket)) {
      throw new QWeatherError('该接口暂时熔断（近期错误过多），稍后自动恢复', {
        type: 'breaker-open',
        endpoint: fullPath,
      });
    }

    if (this.inflight.has(ck)) return this.inflight.get(ck);

    const task = (async () => {
      this.stats.calls += 1;
      const target = `https://${this.host}${fullPath}`;
      let res;
      try {
        res = await httpGet(target, { 'X-QW-Api-Key': this.key });
      } catch (err) {
        this.breakerFail(bucket);
        throw new QWeatherError(`网络不可达：${err.message || err}`, { type: 'network', endpoint: fullPath });
      }

      const text = res.body || '';
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }

      if (res.status < 200 || res.status >= 300) {
        const errObj = data && data.error ? data.error : {};
        const title = errObj.title || errObj.detail || text.slice(0, 200);
        let hint = '';
        if (res.status === 401) hint = 'Key 无效或与本 API Host 不匹配';
        else if (res.status === 403 && /host/i.test(String(errObj.type || ''))) hint = 'API Host 不正确（403 Invalid Host）';
        else if (res.status === 403) hint = '额度不足 / 请求限制 / 帐号状态异常';
        else if (res.status === 429) hint = '请求过多（QPM 超限），已退避';
        if (res.status === 429 || res.status >= 500) this.breakerFail(bucket);
        throw new QWeatherError(`HTTP ${res.status} ${title}${hint ? ' · ' + hint : ''}`, {
          status: res.status,
          type: errObj.type || '',
          detail: errObj.detail || '',
          endpoint: fullPath,
        });
      }

      this.breakerOk(bucket);
      if (useCache) this.writeCache(ck, data);
      return data;
    })().finally(() => this.inflight.delete(ck));

    this.inflight.set(ck, task);
    return task;
  }

  geoLookup(q, { number = 10, lang = 'zh' } = {}) {
    return this.raw('/geo/v2/city/lookup', { location: q, number, lang }, 'geo');
  }

  current(lat, lon) {
    return this.raw(`/weather/v1/current/${lat}/${lon}`, { localTime: true, lang: 'zh' }, 'current');
  }

  hourly(lat, lon, hours = 24) {
    return this.raw(`/weather/v1/hourly/${lat}/${lon}`, { hours, localTime: true, lang: 'zh' }, 'hourly');
  }

  daily(lat, lon, days = 10) {
    return this.raw(`/weather/v1/daily/${lat}/${lon}`, { days, localTime: true, lang: 'zh' }, 'daily');
  }

  minutely(lon, lat) {
    return this.raw('/v7/minutely/5m', { location: `${lon},${lat}`, lang: 'zh' }, 'minutely');
  }

  air(lat, lon) {
    return this.raw(`/airquality/v1/current/${lat}/${lon}`, { lang: 'zh' }, 'air');
  }

  indices(lon, lat, days = '3d', type = '0') {
    return this.raw(`/v7/indices/${days}`, { type, location: `${lon},${lat}`, lang: 'zh' }, 'indices');
  }

  alert(lat, lon) {
    return this.raw(`/weatheralert/v1/current/${lat}/${lon}`, { localTime: true, lang: 'zh' }, 'alert');
  }
}

export { QWeatherClient, QWeatherError, TTL, DEFAULTS };
