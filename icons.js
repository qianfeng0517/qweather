/**
 * 天气图标：手绘 SVG，按和风天气 condition.code 映射
 * 代码规范见 https://dev.qweather.com/docs/resource/icons/
 * 100 晴 / 101-103 多云 / 104 阴 / 150-153 夜间晴多云 / 300+ 雨 / 400+ 雪 / 500+ 雾霾 / 900+ 特殊
 */

const G = {
  sun: `<circle cx="17" cy="17" r="6.4" fill="url(#sunG)"/><g stroke="url(#sunG)" stroke-width="2.2" stroke-linecap="round">
    <path d="M17 4.2v2.6M17 27.2v2.6M4.2 17h2.6M27.2 17h2.6M8 8l1.9 1.9M25.1 25.1 27 27M27 8l-1.9 1.9M8.9 25.1 7 27"/></g>`,
  moon: `<path d="M23.5 8.6a10.4 10.4 0 1 0 5.4 14.9 8.6 8.6 0 0 1-9.6-13.3 8.5 8.5 0 0 1 4.2-1.6Z" fill="url(#moonG)"/>`,
  cloud: (x = 0, y = 0, o = 1) => `<g opacity="${o}" transform="translate(${x} ${y})">
    <path d="M9.6 24.5h13.2a4.3 4.3 0 0 0 .5-8.6 6.6 6.6 0 0 0-12.5-1.3A4.9 4.9 0 0 0 9.6 24.5Z" fill="url(#cloudG)"/></g>`,
  darkCloud: (x = 0, y = 0) => `<g transform="translate(${x} ${y})">
    <path d="M9.6 24.5h13.2a4.3 4.3 0 0 0 .5-8.6 6.6 6.6 0 0 0-12.5-1.3A4.9 4.9 0 0 0 9.6 24.5Z" fill="url(#darkG)"/></g>`,
  rain: (n = 3) => {
    const drops = [];
    for (let i = 0; i < n; i += 1) {
      const x = 10 + i * 5.4;
      drops.push(`<path d="M${x} 26.4 ${x - 1.4} 31" stroke="url(#rainG2)" stroke-width="2.3" stroke-linecap="round"/>`);
    }
    return drops.join('');
  },
  snow: (n = 3) => {
    const flakes = [];
    for (let i = 0; i < n; i += 1) {
      const x = 10.5 + i * 5.4;
      const y = 28 + (i % 2) * 2.2;
      flakes.push(`<g stroke="#dff2ff" stroke-width="1.5" stroke-linecap="round" opacity=".95">
        <path d="M${x - 2} ${y}h4M${x} ${y - 2}v4M${x - 1.5} ${y - 1.5}l3 3M${x + 1.5} ${y - 1.5}l-3 3"/></g>`);
    }
    return flakes.join('');
  },
  bolt: `<path d="M18.6 25.2 12.4 33h4.1l-1.6 6.4 7-9.1h-4.3l1-5.1Z" fill="url(#boltG)"/>`,
  fog: `<g stroke="url(#cloudG)" stroke-width="2.3" stroke-linecap="round" opacity=".9">
    <path d="M8 23h18M10.5 27.4h13M8 31.4h16"/></g>`,
  haze: `<g stroke="url(#hazeG)" stroke-width="2.3" stroke-linecap="round" opacity=".85">
    <path d="M8 21h18M10 25h14M8.5 29h16M11 33h12"/></g>`,
  wind: `<g stroke="url(#cloudG)" stroke-width="2.2" stroke-linecap="round" fill="none">
    <path d="M6 20h13.5a3.2 3.2 0 1 0-3.1-3.9"/><path d="M6 26h9.5a3.2 3.2 0 1 1-3.1 3.9"/><path d="M6 32h11"/></g>`,
  dust: `<g fill="url(#hazeG)" opacity=".9">
    <circle cx="11" cy="20" r="1.7"/><circle cx="18" cy="24" r="2.2"/><circle cx="24" cy="19" r="1.5"/>
    <circle cx="14" cy="29" r="1.9"/><circle cx="21" cy="31" r="1.4"/></g>`,
  star: (x, y, r = 1.2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" opacity=".9"/>`,
};

function defs(id) {
  return `<defs>
    <linearGradient id="sunG${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff3b0"/><stop offset="1" stop-color="#ffb020"/>
    </linearGradient>
    <linearGradient id="moonG${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f4f8ff"/><stop offset="1" stop-color="#c3d4ee"/>
    </linearGradient>
    <linearGradient id="cloudG${id}" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cddcee"/>
    </linearGradient>
    <linearGradient id="darkG${id}" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="#b9c6d6"/><stop offset="1" stop-color="#7c8ea3"/>
    </linearGradient>
    <linearGradient id="rainG2${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9fd8ff"/><stop offset="1" stop-color="#4aa3e8"/>
    </linearGradient>
    <linearGradient id="boltG${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe066"/><stop offset="1" stop-color="#ffa419"/>
    </linearGradient>
    <linearGradient id="hazeG${id}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#d8dde3" stop-opacity=".4"/><stop offset=".5" stop-color="#eef2f6"/><stop offset="1" stop-color="#d8dde3" stop-opacity=".4"/>
    </linearGradient>
  </defs>`;
}

/** 把模板里的 url(#xxx) 替换为带唯一后缀的 id，避免同页多图标冲突 */
function bindIds(svgBody, id) {
  return svgBody.replace(/url\(#([a-zA-Z0-9_-]+)\)/g, `url(#$1${id})`);
}

/**
 * 依据和风天气 condition.code 生成图标
 * @param {string} code
 * @param {{size?:number, night?:boolean}} opts
 */
export function iconFor(code, opts = {}) {
  const c = String(code || '100');
  const n = Number(c);
  const isNightCode = n >= 150 && n <= 154;
  const night = opts.night ?? isNightCode;
  const uid = Math.random().toString(36).slice(2, 7);

  let body = '';

  if (n === 100 || n === 150) {
    body = night ? G.moon + G.star(8, 9) + G.star(13, 6, 0.8) + G.star(27, 10, 0.9) : G.sun;
  } else if (n === 101 || n === 151 || n === 102 || n === 152) {
    body = (night ? G.moon : G.sun) + G.cloud(3.5, 7, 0.96);
  } else if (n === 103 || n === 153 || n === 104) {
    body = n === 104 ? G.darkCloud(0, 1) : (night ? G.moon : G.sun) + G.cloud(5, 8, 0.98);
  } else if (n >= 300 && n <= 399) {
    const heavy = n === 302 || n === 304 || n === 307 || n === 308 || n === 310 || n === 313 || n === 315;
    const thunder = n === 302 || n === 303 || n === 304 || n === 313;
    body = G.darkCloud(0, -2) + G.rain(heavy ? 4 : 3) + (thunder ? G.bolt : '');
  } else if (n >= 400 && n <= 499) {
    body = G.darkCloud(0, -2) + G.snow(3);
  } else if (n === 500 || n === 501 || n === 509 || n === 510 || n === 514 || n === 515) {
    body = G.darkCloud(0, -1) + G.fog;
  } else if (n >= 502 && n <= 508) {
    body = G.haze;
  } else if (n >= 511 && n <= 513) {
    body = G.dust;
  } else if (n >= 900 && n <= 999) {
    if (n === 900) body = G.sun;
    else if (n === 901) body = G.moon;
    else if (n === 902) body = G.bolt;
    else body = G.wind;
  } else {
    body = G.cloud(0, 1);
  }

  const size = opts.size || 64;
  return `<svg viewBox="0 0 34 40" width="${size}" height="${size}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${defs(uid)}${bindIds(body, uid)}</svg>`;
}

/** 图标主色（用于指标小图标） */
export function chipIcon(name, size = 12) {
  const s = size;
  const wrap = (inner) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const map = {
    feels: wrap('<path d="M14 14.8V4.5a2 2 0 1 0-4 0v10.3a4 4 0 1 0 4 0Z"/>'),
    humidity: wrap('<path d="M12 3.5c3.2 3.6 5.4 6.6 5.4 9.4A5.4 5.4 0 0 1 12 18.3a5.4 5.4 0 0 1-5.4-5.4c0-2.8 2.2-5.8 5.4-9.4Z"/>'),
    wind: wrap('<path d="M3.5 8.5h9.2a2.6 2.6 0 1 0-2.5-3.2"/><path d="M3.5 13h7a2.6 2.6 0 1 1-2.5 3.2"/><path d="M3.5 17.5h8.2"/>'),
    pressure: wrap('<circle cx="12" cy="12" r="8"/><path d="M12 12l3.2-3.2"/>'),
    visibility: wrap('<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12S18 17.5 12 17.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.6"/>'),
    uv: wrap('<circle cx="12" cy="12" r="3.6"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>'),
    cloud: wrap('<path d="M7 18h10a3.4 3.4 0 0 0 .4-6.8 5.2 5.2 0 0 0-9.9-1A3.9 3.9 0 0 0 7 18Z"/>'),
    dew: wrap('<path d="M12 4v10"/><path d="M8.5 11 12 14.5 15.5 11"/><path d="M5 19.5h14"/>'),
    gust: wrap('<path d="M3.5 9h11a2.5 2.5 0 1 0-2.4-3"/><path d="M3.5 15h8"/><path d="M14 15h3.5a2.5 2.5 0 1 1-2.4 3"/>'),
    sunrise: wrap('<path d="M12 4v4"/><path d="M5 19h14"/><path d="M8 19a4 4 0 0 1 8 0"/><path d="M6 13l1.5 1.5M18 13l-1.5 1.5M3 16h2M19 16h2"/>'),
    sunset: wrap('<path d="M12 12V8"/><path d="M5 19h14"/><path d="M8 19a4 4 0 0 1 8 0"/><path d="M6 13l1.5 1.5M18 13l-1.5 1.5M3 16h2M19 16h2"/>'),
    rain: wrap('<path d="M7 14.5h9.5a3.2 3.2 0 0 0 .3-6.4 5 5 0 0 0-9.4-1A3.7 3.7 0 0 0 7 14.5Z"/><path d="M8.5 17.5 7.8 20M12.2 17.5l-.7 2.5M16 17.5l-.7 2.5"/>'),
    pop: wrap('<path d="M12 3.8c3.1 3.5 5.2 6.3 5.2 9a5.2 5.2 0 0 1-10.4 0c0-2.7 2.1-5.5 5.2-9Z"/>'),
  };
  return map[name] || map.cloud;
}

export const WIND_COMPASS = {
  n: '北', nne: '北东北', ne: '东北', ene: '东东北',
  e: '东', ese: '东东南', se: '东南', sse: '南东南',
  s: '南', ssw: '南西南', sw: '西南', wsw: '西西南',
  w: '西', wnw: '西西北', nw: '西北', nnw: '北西北',
};
