'use strict';
/**
 * 演示数据生成器
 * 输出结构与和风天气 v1 / v7 接口一致，便于前端在「无 Key」时也走同一条归一化管道。
 * 数值全部由 seed(经纬度+日期) 决定，同一城市同一天结果稳定，便于调试与截图。
 */

const CONDITIONS = {
  clear: { day: { code: '100', text: '晴' }, night: { code: '150', text: '晴' } },
  partly: { day: { code: '103', text: '晴间多云' }, night: { code: '153', text: '晴间多云' } },
  cloudy: { day: { code: '101', text: '多云' }, night: { code: '151', text: '多云' } },
  overcast: { day: { code: '104', text: '阴' }, night: { code: '104', text: '阴' } },
  shower: { day: { code: '300', text: '阵雨' }, night: { code: '300', text: '阵雨' } },
  rain: { day: { code: '305', text: '小雨' }, night: { code: '305', text: '小雨' } },
  heavyRain: { day: { code: '307', text: '大雨' }, night: { code: '307', text: '大雨' } },
  thunder: { day: { code: '302', text: '雷阵雨' }, night: { code: '302', text: '雷阵雨' } },
  snow: { day: { code: '400', text: '小雪' }, night: { code: '400', text: '小雪' } },
  fog: { day: { code: '501', text: '雾' }, night: { code: '501', text: '雾' } },
};

const COMPASS = ['n', 'nne', 'ne', 'ene', 'e', 'ese', 'se', 'sse', 's', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw'];

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, '0');
const TZ = 8;

/** 把 UTC 瞬间平移到「本地时间」，之后用 getUTC* 读取即为本地钟点 */
function shifted(date, tzOffsetHours = TZ) {
  return new Date(date.getTime() + tzOffsetHours * 3600 * 1000);
}

/** 本地钟点（0-23） */
function localHour(date) {
  return shifted(date).getUTCHours();
}

/** 本地时间 ISO 字符串（带 +08:00 偏移，模拟 localTime=true 的返回） */
function isoLocal(date, tzOffsetHours = TZ) {
  const d = shifted(date, tzOffsetHours);
  const sign = tzOffsetHours >= 0 ? '+' : '-';
  const abs = Math.abs(tzOffsetHours);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}` +
    `${sign}${pad(abs)}:00`;
}

function isoLocalMinute(date, tzOffsetHours = TZ) {
  const d = shifted(date, tzOffsetHours);
  const sign = tzOffsetHours >= 0 ? '+' : '-';
  const abs = Math.abs(tzOffsetHours);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` +
    `${sign}${pad(abs)}:00`;
}

/** 粗略日出日落（度） */
function sunTimes(lat, dayOfYear) {
  const decl = 23.44 * Math.sin((2 * Math.PI * (dayOfYear - 81)) / 365);
  const latR = (lat * Math.PI) / 180;
  const declR = (decl * Math.PI) / 180;
  let cosH = -Math.tan(latR) * Math.tan(declR);
  cosH = Math.max(-1, Math.min(1, cosH));
  const H = (Math.acos(cosH) * 180) / Math.PI; // 半小时角
  const noon = 12;
  const half = H / 15;
  return { sunrise: noon - half, sunset: noon + half, decl };
}

function dayOfYear(d) {
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  return Math.floor((d.getTime() - start) / 86400000);
}

/** 季节 + 纬度推导基准温度 */
function baseTemp(lat, date) {
  const doy = dayOfYear(date);
  const seasonal = -Math.cos((2 * Math.PI * (doy - 15)) / 365); // -1 冬 +1 夏
  const latFactor = Math.abs(lat) / 45;
  const amplitude = 9 + 10 * Math.min(latFactor, 1.4);
  return 16 + seasonal * amplitude * (lat >= 0 ? 1 : -1) - Math.max(0, Math.abs(lat) - 25) * 0.22;
}

/** 一天主天气类型 */
function pickFamily(rand, base, humid) {
  const r = rand();
  if (base < 1) return r < 0.45 ? 'snow' : r < 0.7 ? 'overcast' : r < 0.9 ? 'cloudy' : 'clear';
  if (humid > 0.78) {
    if (r < 0.18) return 'thunder';
    if (r < 0.45) return 'heavyRain';
    if (r < 0.7) return 'rain';
    if (r < 0.86) return 'shower';
    return 'overcast';
  }
  if (humid > 0.6) {
    if (r < 0.1) return 'shower';
    if (r < 0.3) return 'rain';
    if (r < 0.6) return 'overcast';
    return 'cloudy';
  }
  if (r < 0.5) return 'clear';
  if (r < 0.78) return 'partly';
  if (r < 0.92) return 'cloudy';
  return 'overcast';
}

const FAMILY_POP = {
  clear: 0, partly: 5, cloudy: 15, overcast: 30, shower: 62, rain: 80, heavyRain: 92, thunder: 88, snow: 70, fog: 10,
};

function famForHour(family, hour) {
  if (family === 'shower' || family === 'thunder') {
    // 午后对流
    if (hour >= 13 && hour <= 19) return family;
    return hour < 6 ? 'partly' : 'cloudy';
  }
  if (family === 'rain' || family === 'heavyRain') {
    if (hour >= 9 && hour <= 22) return family;
    return 'overcast';
  }
  return family;
}

function isNight(hour) {
  return hour < 6 || hour >= 19;
}

function buildCurrent({ lat, lon, now, family, base }) {
  const rand = rng(hash(`${lat},${lon},current,${now.toISOString().slice(0, 13)}`));
  const hour = localHour(now);
  const diurnal = Math.sin(((hour - 9) / 24) * 2 * Math.PI) * 4.2;
  const temp = base + diurnal + (rand() - 0.5) * 1.4;
  const night = isNight(hour);
  const cond = CONDITIONS[family][night ? 'night' : 'day'];
  const humidity = Math.min(0.97, Math.max(0.18, (FAMILY_POP[family] || 0) / 120 + 0.42 + (rand() - 0.5) * 0.18));
  const deg = Math.floor(rand() * 360);
  const speed = 1.2 + rand() * 4.8;
  const wet = ['rain', 'heavyRain', 'shower', 'thunder'].includes(family);
  return {
    metadata: { tag: `demo-${hash(`${lat}${lon}`)}`, attributions: ['https://developer.qweather.com/attribution.html'] },
    validTime: isoLocal(now),
    condition: { text: cond.text, code: cond.code },
    temperature: { value: round1(temp), unit: '°C' },
    feelsLike: { value: round1(temp + (humidity > 0.75 ? 1.6 : -0.6) + speed * 0.12), unit: '°C' },
    humidity: round2(humidity),
    wind: {
      direction: { degree: deg, compass: COMPASS[Math.round(deg / 22.5) % 16] },
      speed: { value: round1(speed), unit: 'm/s' },
      scale: Math.min(9, Math.max(1, Math.round(speed / 1.5))),
    },
    windGust: { value: round1(speed * 1.7), unit: 'm/s' },
    precipitation: {
      amount: { value: wet ? round1(rand() * 2.4) : 0, unit: 'mm' },
      intensity: { value: wet ? round1(rand() * 1.8) : 0, unit: 'mm/h' },
      type: wet ? 'rain' : family === 'snow' ? 'snow' : 'none',
    },
    pressure: { value: round1(1004 + rand() * 16), unit: 'hPa' },
    visibility: { value: Math.round((family === 'fog' ? 700 : 12000 + rand() * 18000)), unit: 'm' },
    dewPoint: { value: round1(temp - (1 - humidity) * 14), unit: '°C' },
    cloudCover: round2(Math.min(1, (FAMILY_POP[family] || 0) / 90 + rand() * 0.2)),
    uvIndex: night ? 0 : Math.max(0, Math.round((1 - (FAMILY_POP[family] || 0) / 100) * 9 + rand())),
  };
}

function buildHourly({ lat, lon, now, family, base }) {
  const hours = [];
  for (let i = 0; i < 24; i += 1) {
    const t = new Date(now.getTime() + i * 3600 * 1000);
    t.setUTCMinutes(0, 0, 0);
    const h = localHour(t);
    const rand = rng(hash(`${lat},${lon},h,${t.toISOString().slice(0, 13)}`));
    const fam = famForHour(family, h);
    const night = isNight(h);
    const cond = (CONDITIONS[fam] || CONDITIONS.clear)[night ? 'night' : 'day'];
    const diurnal = Math.sin(((h - 9) / 24) * 2 * Math.PI) * 4.6;
    const temp = base + diurnal + (rand() - 0.5) * 1.1;
    const wet = ['rain', 'heavyRain', 'shower', 'thunder'].includes(fam);
    const deg = Math.floor(rand() * 360);
    const speed = 1 + rand() * 5;
    hours.push({
      forecastTime: isoLocal(t),
      condition: { text: cond.text, code: cond.code },
      temperature: { value: round1(temp), unit: '°C' },
      feelsLike: { value: round1(temp + 0.8), unit: '°C' },
      humidity: round2(Math.min(0.96, 0.45 + (FAMILY_POP[fam] || 0) / 130 + rand() * 0.15)),
      wind: {
        direction: { degree: deg, compass: COMPASS[Math.round(deg / 22.5) % 16] },
        speed: { value: round1(speed), unit: 'm/s' },
        scale: Math.min(8, Math.max(1, Math.round(speed / 1.5))),
      },
      windGust: { value: round1(speed * 1.6), unit: 'm/s' },
      precipitation: {
        amount: { value: wet ? round1(rand() * 3) : 0, unit: 'mm' },
        intensity: { value: wet ? round1(rand() * 2) : 0, unit: 'mm/h' },
        probability: round2(Math.min(0.99, (FAMILY_POP[fam] || 0) / 100)),
        type: wet ? 'rain' : fam === 'snow' ? 'snow' : 'none',
      },
      pressure: { value: round1(1005 + rand() * 14), unit: 'hPa' },
      visibility: { value: Math.round(10000 + rand() * 20000), unit: 'm' },
      dewPoint: { value: round1(temp - 8), unit: '°C' },
      cloudCover: round2(Math.min(1, (FAMILY_POP[fam] || 0) / 85)),
      uvIndex: night ? 0 : Math.max(0, Math.round(rand() * 8)),
    });
  }
  return { metadata: { tag: `demo-hourly-${hash(`${lat}${lon}`)}`, attributions: [] }, hours };
}

function windBlock(rand) {
  const deg = Math.floor(rand() * 360);
  const speed = 1 + rand() * 4.5;
  return {
    direction: { degree: deg, compass: COMPASS[Math.round(deg / 22.5) % 16] },
    speed: { value: round1(speed), unit: 'm/s' },
    scale: Math.min(8, Math.max(1, Math.round(speed / 1.5))),
  };
}

const MOON = ['waxing-crescent', 'first-quarter', 'waxing-gibbous', 'full-moon', 'waning-gibbous', 'last-quarter', 'waning-crescent', 'new-moon'];

function buildDaily({ lat, lon, now, family, base }) {
  const days = [];
  const localNow = shifted(now);
  for (let i = 0; i < 10; i += 1) {
    const d = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() + i, 0, 0, 0));
    const dateStr = d.toISOString().slice(0, 10);
    const rand = rng(hash(`${lat},${lon},d,${d.toISOString().slice(0, 10)}`));
    const vary = rand();
    let fam = family;
    if (i > 2) {
      const alt = Object.keys(CONDITIONS);
      fam = vary < 0.45 ? family : alt[Math.floor(rand() * alt.length)];
    }
    const dayCond = (CONDITIONS[fam] || CONDITIONS.clear).day;
    const nightCond = (CONDITIONS[fam] || CONDITIONS.clear).night;
    const st = sunTimes(lat, dayOfYear(d));
    const tMax = base + 5.5 + (rand() - 0.5) * 3.5 - (i > 3 ? vary * 2 : 0);
    const tMin = base - 3.2 + (rand() - 0.5) * 3;
    const pop = round2(Math.min(0.99, (FAMILY_POP[fam] || 0) / 100 + rand() * 0.05));
    const hh = (v) => {
      const total = Math.round(v * 60);
      const h = Math.floor(total / 60);
      const m = total % 60;
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(h)}:${pad(m)}+08:00`;
    };
    days.push({
      forecastStartTime: `${d.toISOString().slice(0, 10)}T00:00+08:00`,
      forecastEndTime: `${d.toISOString().slice(0, 10)}T23:59+08:00`,
      astro: {
        sunrise: hh(st.sunrise),
        sunset: hh(st.sunset),
        moonPhase: MOON[Math.floor(rand() * MOON.length)],
        moonrise: hh((st.sunset + 2) % 24),
        moonset: hh((st.sunrise + 4) % 24),
      },
      temperatureMax: { value: round1(tMax), unit: '°C' },
      temperatureMin: { value: round1(tMin), unit: '°C' },
      temperatureAvg: { value: round1((tMax + tMin) / 2), unit: '°C' },
      uvIndexMax: Math.max(0, Math.round(rand() * 9)),
      daytime: {
        forecastStartTime: `${d.toISOString().slice(0, 10)}T07:00+08:00`,
        forecastEndTime: `${d.toISOString().slice(0, 10)}T19:00+08:00`,
        condition: { text: dayCond.text, code: dayCond.code },
        temperatureMax: { value: round1(tMax), unit: '°C' },
        temperatureMin: { value: round1(tMin + 1), unit: '°C' },
        wind: windBlock(rand),
        windGustMax: { value: round1(4 + rand() * 6), unit: 'm/s' },
        precipitation: { amount: { value: round1(rand() * 4), unit: 'mm' }, probability: pop, type: pop > 0.3 ? 'rain' : 'none' },
        cloudCover: round2(Math.min(1, (FAMILY_POP[fam] || 0) / 85)),
        humidity: round2(0.4 + (FAMILY_POP[fam] || 0) / 140),
      },
      nighttime: {
        forecastStartTime: `${d.toISOString().slice(0, 10)}T19:00+08:00`,
        forecastEndTime: `${d.toISOString().slice(0, 10)}T07:00+08:00`,
        condition: { text: nightCond.text, code: nightCond.code },
        temperatureMax: { value: round1(tMax - 3), unit: '°C' },
        temperatureMin: { value: round1(tMin), unit: '°C' },
        wind: windBlock(rand),
        windGustMax: { value: round1(3 + rand() * 5), unit: 'm/s' },
        precipitation: { amount: { value: round1(rand() * 2), unit: 'mm' }, probability: round2(pop * 0.8), type: pop > 0.3 ? 'rain' : 'none' },
        cloudCover: round2(Math.min(1, (FAMILY_POP[fam] || 0) / 90)),
        humidity: round2(0.55 + (FAMILY_POP[fam] || 0) / 150),
      },
    });
  }
  return { metadata: { tag: `demo-daily-${hash(`${lat}${lon}`)}`, attributions: [] }, days };
}

function buildMinutely({ lat, lon, now, family }) {
  const wet = ['rain', 'heavyRain', 'shower', 'thunder'].includes(family);
  const rand = rng(hash(`${lat},${lon},m,${now.toISOString().slice(0, 13)}`));
  const points = [];
  const start = new Date(now.getTime() - (now.getUTCMinutes() % 5) * 60000);
  const span = wet ? 6 + Math.floor(rand() * 8) : 0;
  for (let i = 0; i < 24; i += 1) {
    const t = new Date(start.getTime() + i * 5 * 60000);
    let precip = 0;
    if (wet && i <= span) {
      const phase = Math.sin((Math.PI * i) / Math.max(1, span));
      precip = Math.max(0, phase * (0.6 + rand() * 1.6));
    }
    points.push({ fxTime: isoLocalMinute(t), precip: precip.toFixed(2), type: family === 'snow' ? 'snow' : 'rain' });
  }
  const summary = !wet
    ? '未来两小时无降水'
    : span <= 1
      ? '降水即将结束'
      : `${span * 5}分钟后降水结束`;
  return {
    code: '200',
    updateTime: isoLocalMinute(now),
    summary,
    minutely: points,
    refer: { sources: ['https://developer.qweather.com/attribution.html'], license: ['QWeather Developers License'] },
  };
}

function aqiLevel(aqi, isCn) {
  if (isCn) {
    if (aqi <= 50) return { level: 1, category: '优', color: [0, 228, 0] };
    if (aqi <= 100) return { level: 2, category: '良', color: [255, 255, 0] };
    if (aqi <= 150) return { level: 3, category: '轻度污染', color: [255, 126, 0] };
    if (aqi <= 200) return { level: 4, category: '中度污染', color: [255, 0, 0] };
    if (aqi <= 300) return { level: 5, category: '重度污染', color: [153, 0, 76] };
    return { level: 6, category: '严重污染', color: [126, 0, 35] };
  }
  if (aqi <= 50) return { level: 1, category: 'Good', color: [0, 228, 0] };
  if (aqi <= 100) return { level: 2, category: 'Moderate', color: [255, 255, 0] };
  if (aqi <= 150) return { level: 3, category: 'Unhealthy for Sensitive', color: [255, 126, 0] };
  return { level: 4, category: 'Unhealthy', color: [255, 0, 0] };
}

function buildAir({ lat, lon, now, family }) {
  const rand = rng(hash(`${lat},${lon},air,${now.toISOString().slice(0, 10)}`));
  const dusty = Math.abs(lat) < 45 && Math.abs(lat) > 25;
  const aqi = Math.round((dusty ? 40 : 20) + rand() * (dusty ? 120 : 60));
  const info = aqiLevel(aqi, true);
  const pm25 = Math.round(aqi * 0.62);
  const mk = (code, name, fullName, value, unit) => ({
    code, name, fullName,
    concentration: { value: round1(value), unit },
    subIndexes: [{ code: 'cn-mee', aqi: Math.round(value), aqiDisplay: String(Math.round(value)) }],
  });
  return {
    metadata: { tag: `demo-air-${hash(`${lat}${lon}`)}`, attributions: ['https://developer.qweather.com/attribution.html'] },
    indexes: [
      {
        code: 'cn-mee',
        name: 'AQI (CN)',
        aqi,
        aqiDisplay: String(aqi),
        level: String(info.level),
        category: info.category,
        color: { red: info.color[0], green: info.color[1], blue: info.color[2], alpha: 1 },
        primaryPollutant: { code: 'pm2p5', name: 'PM 2.5', fullName: 'Fine particulate matter (<2.5µm)' },
        health: {
          effect: aqi > 100 ? '可能对敏感人群产生健康影响' : '空气质量可接受',
          advice: {
            generalPopulation: aqi > 100 ? '适度减少户外剧烈运动。' : '可正常进行户外活动。',
            sensitivePopulation: aqi > 100 ? '建议减少长时间户外活动，外出佩戴口罩。' : '可正常活动。',
          },
        },
      },
      {
        code: 'us-epa',
        name: 'AQI (US)',
        aqi: Math.round(aqi * 0.92),
        aqiDisplay: String(Math.round(aqi * 0.92)),
        level: '1',
        category: 'Good',
        color: { red: 0, green: 228, blue: 0, alpha: 1 },
        primaryPollutant: { code: 'pm2p5', name: 'PM 2.5', fullName: 'Fine particulate matter (<2.5µm)' },
        health: { effect: 'No health effects.', advice: { generalPopulation: 'OK', sensitivePopulation: 'OK' } },
      },
    ],
    pollutants: [
      mk('pm2p5', 'PM 2.5', 'Fine particulate matter (<2.5µm)', pm25, 'μg/m3'),
      mk('pm10', 'PM 10', 'Inhalable particulate matter (<10µm)', pm25 * 1.25, 'μg/m3'),
      mk('no2', 'NO2', 'Nitrogen dioxide', 8 + rand() * 20, 'μg/m3'),
      mk('o3', 'O3', 'Ozone', 40 + rand() * 60, 'μg/m3'),
      mk('co', 'CO', 'Carbon monoxide', 0.3 + rand() * 0.8, 'mg/m3'),
      mk('so2', 'SO2', 'Sulfur dioxide', 2 + rand() * 8, 'μg/m3'),
    ],
    stations: [{ id: 'DEMO1', name: '演示站点' }],
  };
}

const INDEX_META = [
  { type: '1', name: '运动指数' },
  { type: '2', name: '洗车指数' },
  { type: '3', name: '穿衣指数' },
  { type: '5', name: '紫外线指数' },
  { type: '6', name: '旅游指数' },
  { type: '8', name: '舒适度指数' },
  { type: '9', name: '感冒指数' },
  { type: '14', name: '晾晒指数' },
];

function buildIndices({ lat, lon, now, family, base }) {
  const rand = rng(hash(`${lat},${lon},idx,${now.toISOString().slice(0, 10)}`));
  const localDate = shifted(now).toISOString().slice(0, 10);
  const wet = ['rain', 'heavyRain', 'shower', 'thunder'].includes(family);
  const cold = base < 5;
  const daily = INDEX_META.map((m) => {
    let level = 2;
    let category = '较适宜';
    let text = '天气条件总体不错，适合安排日常活动。';
    switch (m.type) {
      case '1':
        level = wet ? 3 : 1; category = wet ? '较不宜' : '适宜';
        text = wet ? '有降水，建议改为室内运动。' : '天气不错，适合户外运动，注意补水。';
        break;
      case '2':
        level = wet ? 4 : 1; category = wet ? '不宜' : '适宜';
        text = wet ? '未来有降水，不建议洗车。' : '天气晴朗，适合洗车。';
        break;
      case '3':
        level = cold ? 2 : base > 24 ? 6 : 4; category = cold ? '冷' : base > 24 ? '热' : '较舒适';
        text = cold ? '天气寒冷，建议穿羽绒服、毛衣等保暖衣物。' : base > 24 ? '天气炎热，建议穿短袖、短裤等清凉衣物。' : '建议穿长袖衬衫、薄外套等。';
        break;
      case '5':
        level = wet ? 1 : 4; category = wet ? '最弱' : '强';
        text = wet ? '紫外线较弱，无需特别防护。' : '紫外线较强，外出请涂抹防晒霜、佩戴太阳镜。';
        break;
      case '6':
        level = wet ? 4 : 2; category = wet ? '较不宜' : '较适宜';
        text = wet ? '有降水，出行体验一般。' : '天气较好，适合外出游玩。';
        break;
      case '8':
        level = base > 26 ? 3 : 2; category = base > 26 ? '较不舒适' : '较舒适';
        text = base > 26 ? '体感偏热，注意通风。' : '体感较舒适。';
        break;
      case '9':
        level = cold || wet ? 3 : 1; category = cold || wet ? '易发' : '少发';
        text = cold || wet ? '气温变化或降水，注意保暖预防感冒。' : '感冒风险较低。';
        break;
      case '14':
        level = wet ? 5 : 1; category = wet ? '不宜' : '极适宜';
        text = wet ? '有降水，不适合晾晒。' : '阳光充足，非常适合晾晒衣物。';
        break;
      default: break;
    }
    return {
      date: localDate,
      type: m.type,
      name: m.name,
      level: String(level),
      category,
      text,
    };
  });
  return { code: '200', updateTime: isoLocalMinute(now), daily, refer: { sources: [], license: [] } };
}

function buildAlert({ lat, lon, now, family }) {
  const severe = family === 'heavyRain' || family === 'thunder';
  if (!severe) {
    return { metadata: { tag: 'demo-alert-none', zeroResult: true, attributions: [] }, alerts: [] };
  }
  const isThunder = family === 'thunder';
  const start = new Date(now.getTime() - 40 * 60000);
  const end = new Date(now.getTime() + 8 * 3600 * 1000);
  return {
    metadata: { tag: 'demo-alert', zeroResult: false, attributions: ['当前预警数据为演示数据，以官方发布为准。'] },
    alerts: [{
      id: 'DEMO-ALERT-0001',
      senderName: '演示气象台',
      issuedTime: isoLocalMinute(start),
      messageType: { code: 'alert', supersedes: [] },
      eventType: { name: isThunder ? '雷电' : '暴雨', code: isThunder ? '1005' : '1003' },
      urgency: 'expected',
      severity: isThunder ? 'moderate' : 'severe',
      certainty: 'likely',
      icon: '1005',
      color: { code: isThunder ? 'yellow' : 'blue', red: isThunder ? 255 : 30, green: isThunder ? 200 : 50, blue: isThunder ? 0 : 205, alpha: 1 },
      effectiveTime: isoLocalMinute(start),
      onsetTime: isoLocalMinute(start),
      expireTime: isoLocalMinute(end),
      headline: `演示气象台发布${isThunder ? '雷电' : '暴雨'}蓝色预警信号`,
      description: isThunder
        ? '预计未来 6 小时内本地将出现雷电活动，并伴有短时强降水和 7 级以上阵风。'
        : '预计未来 6 小时本地降雨量将达 50 毫米以上，请注意防范。',
      criteria: '演示数据，用于界面预览，不代表真实天气。',
      responseTypes: [],
      instruction: '1. 减少户外活动，远离高大树木与广告牌。\n2. 检查门窗与排水设施。\n3. 关注官方发布的最新预警信息。',
    }],
  };
}

function round1(v) { return Math.round(v * 10) / 10; }
function round2(v) { return Math.round(v * 100) / 100; }

function build({ lat, lon, now = new Date() }) {
  const seed = hash(`${lat},${lon},${now.toISOString().slice(0, 13)}`);
  const rand = rng(seed);
  const ln = shifted(now);
  const today = new Date(Date.UTC(ln.getUTCFullYear(), ln.getUTCMonth(), ln.getUTCDate()));
  const base = baseTemp(lat, today);
  const humidity = 0.4 + rand() * 0.55;
  const family = pickFamily(rand, base, humidity);
  return {
    current: buildCurrent({ lat, lon, now, family, base }),
    hourly: buildHourly({ lat, lon, now, family, base }),
    daily: buildDaily({ lat, lon, now, family, base }),
    minutely: buildMinutely({ lat, lon, now, family }),
    air: buildAir({ lat, lon, now, family }),
    indices: buildIndices({ lat, lon, now, family, base }),
    alerts: buildAlert({ lat, lon, now, family }),
  };
}

export { build, CONDITIONS };
