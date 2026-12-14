'use strict';
/**
 * 浏览器网络层（纯静态部署版）
 *
 * 与安卓版 net.js 的差异：
 *  - 安卓：走原生桥（NativeBridge.request），Key 在 Java 侧注入请求头
 *  - 这里：直接 fetch，Key 在 JS 里拼 X-QW-Api-Key 请求头
 *
 * 和风天气的 API Host 已开放 CORS（Access-Control-Allow-Origin: * /
 * Allow-Headers: *），OPTIONS 预检返回 2xx，所以浏览器可直接带自定义头调用，
 * 不需要任何后端代理。代价是 Key 存在本机 localStorage，属于「自用工具」级安全。
 */

const TIMEOUT = 12000;

/**
 * @returns {Promise<{status:number, body:string}>}
 */
export async function httpGet(url, headers = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: ctrl.signal,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    const body = await res.text();
    return { status: res.status, body };
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('请求超时');
    throw new Error(err && err.message ? err.message : String(err));
  } finally {
    clearTimeout(timer);
  }
}

export function isNative() {
  return false;
}
