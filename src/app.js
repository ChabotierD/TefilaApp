import { HDate, Location, Zmanim, HebrewCalendar, flags, gematriya } from '@hebcal/core';
/* ---------- small helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage may be unavailable */ } }
};
const fmt = (d) => (d && !isNaN(d) ? d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : '--:--');
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const TEMPLE = { lat: 31.778, lon: 35.2354 };
const DEFAULT_LOC = { lat: 32.3215, lon: 34.8532, name: 'נתניה', isDefault: true };

/* ---------- tiny key-value store on IndexedDB (falls back to memory) ---------- */
const kv = (() => {
  const mem = new Map();
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res) => {
      try {
        const rq = indexedDB.open('siddur', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  return {
    async get(k) {
      if (mem.has(k)) return mem.get(k);
      const d = await db();
      if (!d) return undefined;
      return new Promise((res) => {
        try {
          const rq = d.transaction('kv').objectStore('kv').get(k);
          rq.onsuccess = () => { if (rq.result !== undefined) mem.set(k, rq.result); res(rq.result); };
          rq.onerror = () => res(undefined);
        } catch (e) { res(undefined); }
      });
    },
    async set(k, v) {
      mem.set(k, v);
      const d = await db();
      if (!d) return;
      try { d.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (e) { /* ignore */ }
    }
  };
})();

/* ---------- settings ---------- */
const S = {
  get nusach() { return ls.get('nusach', 'edot'); },
  set nusach(v) { ls.set('nusach', v); },
  get scale() { return ls.get('scale', 1); },
  set scale(v) { ls.set('scale', Math.min(1.8, Math.max(0.8, v))); },
  get candle() { return ls.get('candle', 20); },
  set candle(v) { ls.set('candle', v); },
  get loc() { return ls.get('loc', DEFAULT_LOC); },
  set loc(v) { ls.set('loc', v); }
};

/* ---------- Sefaria text source ---------- */
const BOOK = { edot: 'Siddur Edot HaMizrach', ashkenaz: 'Siddur Ashkenaz' };
const NUSACH_HE = { edot: 'עדות המזרח', ashkenaz: 'אשכנז' };
const PATHS = {
  edot: {
    shacharit: ['Weekday Shacharit'], mincha: ['Weekday Mincha'], arvit: ['Weekday Arvit'],
    modeh: ['Preparatory Prayers', 'Modeh Ani'], asher: ['Preparatory Prayers', 'Morning Blessings'],
    hamazon: ['Post Meal Blessing'], meein: ['Al Hamihya'], nehenin: ['Blessings on Enjoyments'],
    bedtime: ['Bedtime Shema'], havdalah: ['Havdalah'], candles: ['Shabbat Candle Lighting'],
    kabbalat: ['Kabbalat Shabbat'], shalom: ['Shabbat Evening', 'Shalom Alekhem'], eshet: ['Shabbat Evening', 'Eshet Hayil'],
    kiddush: ['Shabbat Evening', 'Kiddush'], kiddushDay: ['Daytime Meal', 'Kiddush'],
    kaddish: ['@seg'], hashkava: ['@seg']
  },
  ashkenaz: {
    shacharit: ['Weekday', 'Shacharit'], mincha: ['Weekday', 'Minchah'], arvit: ['Weekday', 'Maariv'],
    modeh: ['Weekday', 'Shacharit', 'Preparatory Prayers', 'Modeh Ani'],
    asher: ['Weekday', 'Shacharit', 'Preparatory Prayers', 'Asher Yatzar'],
    hamazon: ['Berachot', 'Birkat HaMazon'], meein: ['Berachot', 'Birkat Hanehenin', 'Eating'],
    nehenin: ['Berachot', 'Birkat Hanehenin', 'Eating'],
    bedtime: ['Weekday', 'Maariv', "Keri'at Shema al Hamita"], havdalah: ['Shabbat', 'Havdalah'], candles: ['@edot'],
    kabbalat: ['Shabbat', 'Kabbalat Shabbat'], shalom: ['Shabbat', 'Shabbat Evening', 'Shalom Aleichem'], eshet: ['Shabbat', 'Shabbat Evening', 'Eshet Chayil'],
    kiddush: ['Shabbat', 'Shabbat Evening', 'Kiddush'], kiddushDay: ['Shabbat', 'Daytime Meal', 'Kiddusha Rabba'],
    kaddish: ['Kaddish'], hashkava: null
  }
};
const LABELS = {
  shacharit: 'שחרית', mincha: 'מנחה', arvit: 'ערבית', modeh: 'מודה אני', asher: 'אשר יצר',
  hamazon: 'ברכת המזון', meein: 'מעין שלוש', nehenin: 'ברכות הנהנין', bedtime: 'קריאת שמע שעל המיטה',
  havdalah: 'הבדלה', candles: 'הדלקת נרות שבת',
  kabbalat: 'קבלת שבת', shalom: 'שלום עליכם', eshet: 'אשת חיל', kiddush: 'קידוש ליל שבת', kiddushDay: 'קידוש היום', kaddish: 'קדיש', hashkava: 'השכבה'
};

// parts of longer Edot HaMizrach sections that people look for on their own
const SEGS = {
  kaddish: [
    { title: 'קדיש על ישראל', ref: "Weekday Shacharit, Kaveh", start: /קדיש.{0,10}על ישראל/, end: /^עושה שלום/ },
    { title: 'קדיש תתקבל', ref: 'Weekday Shacharit, Uva LeSion', start: /קדיש תתקבל/, end: /^עושה שלום/ }
  ],
  hashkava: [{ title: 'השכבה', ref: 'Fast Days and Mourning, Mourning', start: /^השכבה לאיש/, end: null }]
};
const plain = (h) => h.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/[\u0591-\u05C7]/g, '').trim();

async function api(path) {
  const r = await fetch('https://www.sefaria.org' + path);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
function slim(n) {
  const t = (lang) => ((n.titles || []).find((x) => x.lang === lang && x.primary) || {}).text;
  return { en: n.default ? '' : (t('en') || n.key || ''), he: n.default ? '' : (t('he') || t('en') || ''), kids: n.nodes ? n.nodes.map(slim) : null };
}
async function getIndex(nusach) {
  const key = 'ix:' + nusach;
  let ix = await kv.get(key);
  if (!ix) {
    const raw = await api('/api/v2/raw/index/' + BOOK[nusach].replace(/ /g, '_'));
    ix = { en: '', he: 'סידור', kids: raw.schema.nodes.map(slim) };
    await kv.set(key, ix);
  }
  return ix;
}
function findNode(ix, path) {
  let n = ix;
  for (const p of path) {
    n = (n.kids || []).find((k) => k.en === p);
    if (!n) return null;
  }
  return n;
}
function leaves(node, path, out = []) {
  if (!node.kids) { out.push({ he: node.he, ref: path.join(', ') }); return out; }
  for (const k of node.kids) leaves(k, k.en ? path.concat(k.en) : path, out);
  return out;
}
const flat = (t) => (Array.isArray(t) ? t.flatMap(flat) : (t == null || t === '' ? [] : [String(t)]));
function clean(s) {
  return s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&thinsp;/g, ' ').replace(/\s+/g, ' ').trim();
}
// keep only the source's own emphasis and instruction tags; everything else becomes plain text
function safeHtml(s) {
  const t = String(s).replace(/<(?!\/?(?:b|big|small|br)\s*\/?>)[^>]*>/gi, ' ').replace(/&nbsp;|&thinsp;/g, ' ');
  return esc(t).replace(/&lt;(\/?)(b|big|small)&gt;/gi, '<$1$2>').replace(/&lt;br\s*\/?&gt;/gi, '<br>').replace(/&amp;(quot|amp|lt|gt);/g, '&$1;').replace(/\s+/g, ' ').trim();
}
function lineClass(html) {
  if (/^\s*<big>/.test(html)) return 'hd';
  let out = html, prev;
  do { prev = out; out = out.replace(/<small>(?:(?!<small>|<\/small>)[\s\S])*<\/small>/g, ''); } while (out !== prev);
  if (hasNikud(out)) return 'txt';
  return hasNikud(html) ? 'soft' : 'inst';
}
async function getText(nusach, ref) {
  const full = BOOK[nusach] + ', ' + ref;
  const key = 'h:' + full;
  let t = await kv.get(key);
  if (!t) {
    const j = await api('/api/v3/texts/' + encodeURIComponent(full) + '?version=hebrew');
    if (j.error || !j.versions || !j.versions[0]) throw new Error('missing');
    t = flat(j.versions[0].text).map(safeHtml).filter((x) => x.replace(/<[^>]+>/g, '').trim());
    await kv.set(key, t);
  }
  return t;
}
const hasNikud = (s) => /[ְ-ׇּׁׂ]/.test(s);

/* ---------- zmanim ---------- */
function tzid() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem'; } catch (e) { return 'Asia/Jerusalem'; } }
function hloc() {
  const l = S.loc, tz = tzid();
  return new Location(l.lat, l.lon, tz === 'Asia/Jerusalem', tz, l.name || 'here', 'IL');
}
function zmanim(date) {
  const z = new Zmanim(hloc(), date, false);
  return {
    alot: z.alotHaShachar(), sunrise: z.sunrise(), shma: z.sofZmanShma(), tfilla: z.sofZmanTfilla(),
    chatzot: z.chatzot(), minchaG: z.minchaGedola(), minchaK: z.minchaKetana(), plag: z.plagHaMincha(),
    sunset: z.sunset(), tzeit: z.tzeit()
  };
}
function currentPrayer(now) {
  const z = zmanim(now);
  if (now < z.alot) return { key: 'arvit', line: 'זמנה עד עלות השחר, ' + fmt(z.alot), next: 'שחרית', nextLine: 'מהנץ החמה, ' + fmt(z.sunrise) };
  if (now < z.tfilla) return { key: 'shacharit', line: 'זמנה עד ' + fmt(z.tfilla), next: 'מנחה', nextLine: 'מ־' + fmt(z.minchaG) };
  if (now < z.chatzot) return { key: 'shacharit', line: 'בדיעבד עד חצות, ' + fmt(z.chatzot), next: 'מנחה', nextLine: 'מ־' + fmt(z.minchaG) };
  if (now < z.minchaG) return { key: 'mincha', soon: true, line: 'זמנה מתחיל ב־' + fmt(z.minchaG), next: 'ערבית', nextLine: 'מצאת הכוכבים, ' + fmt(z.tzeit) };
  if (now < z.sunset) return { key: 'mincha', line: 'זמנה עד השקיעה, ' + fmt(z.sunset), next: 'ערבית', nextLine: 'מצאת הכוכבים, ' + fmt(z.tzeit) };
  const tomorrow = zmanim(new Date(now.getTime() + 864e5));
  if (now < z.tzeit) return { key: 'arvit', soon: true, line: 'זמנה מצאת הכוכבים, ' + fmt(z.tzeit), next: 'שחרית', nextLine: 'מחר מהנץ החמה, ' + fmt(tomorrow.sunrise) };
  return { key: 'arvit', line: 'זמנה עד עלות השחר, ' + fmt(tomorrow.alot), next: 'שחרית', nextLine: 'מחר מהנץ החמה, ' + fmt(tomorrow.sunrise) };
}
function hebDate(now) {
  // after sunset the Hebrew date is already tomorrow's
  const z = zmanim(now);
  const hd = new HDate(now);
  return (now > z.sunset ? hd.next() : hd).renderGematriya(true);
}
function shabbatInfo(now) {
  const end = new Date(now.getTime() + 8 * 864e5);
  const ev = HebrewCalendar.calendar({ start: now, end, location: hloc(), candlelighting: true, sedrot: true, il: tzid() === 'Asia/Jerusalem', candleLightingMins: S.candle });
  const out = { candle: null, havdalah: null, parsha: '', extra: [] };
  for (const e of ev) {
    const d = e.getDesc();
    if (d === 'Candle lighting' && !out.candle && e.eventTime > new Date(now.getTime() - 26 * 36e5)) out.candle = e.eventTime;
    else if (d === 'Havdalah' && out.candle && !out.havdalah) out.havdalah = e.eventTime;
    else if ((e.getFlags() & flags.PARSHA_HASHAVUA) && !out.parsha) out.parsha = e.render('he-x-NoNikud');
  }
  return out;
}

/* ---------- daily tehillim: 5 consecutive verses every day ---------- */
async function psalmShape() {
  let sh = await kv.get('psShape');
  if (!sh) { const j = await api('/api/shape/Psalms'); sh = j[0].chapters; await kv.set('psShape', sh); }
  return sh;
}
async function psalm(ch) {
  const key = 'ps:' + ch;
  let t = await kv.get(key);
  if (!t) {
    const j = await api('/api/v3/texts/' + encodeURIComponent('Psalms ' + ch) + '?version=hebrew&return_format=text_only');
    t = flat(j.versions[0].text).map((s) => clean(s.replace(/[֑-ֽ֯׀]/g, '').replace(/\{[פס]\}/g, '')));
    await kv.set(key, t);
  }
  return t;
}
async function dailyVerses(now) {
  const sh = await psalmShape();
  const total = sh.reduce((a, b) => a + b, 0);
  const day = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(2026, 0, 1)) / 864e5);
  let pos = (((day * 5) % total) + total) % total;
  const out = [];
  for (let i = 0; i < 5; i++) {
    let p = (pos + i) % total, ch = 0;
    while (p >= sh[ch]) { p -= sh[ch]; ch++; }
    const t = await psalm(ch + 1);
    out.push({ ch: ch + 1, v: p + 1, text: t[p] || '' });
  }
  return out;
}

/* ---------- compass ---------- */
function bearingTo(l) {
  const R = Math.PI / 180, a1 = l.lat * R, a2 = TEMPLE.lat * R, dl = (TEMPLE.lon - l.lon) * R;
  const y = Math.sin(dl) * Math.cos(a2), x = Math.cos(a1) * Math.sin(a2) - Math.sin(a1) * Math.cos(a2) * Math.cos(dl);
  const d = 6371 * Math.acos(Math.min(1, Math.sin(a1) * Math.sin(a2) + Math.cos(a1) * Math.cos(a2) * Math.cos(dl)));
  return { deg: (Math.atan2(y, x) / R + 360) % 360, km: d };
}
const WIND = ['צפון', 'צפון־מזרח', 'מזרח', 'דרום־מזרח', 'דרום', 'דרום־מערב', 'מערב', 'צפון־מערב'];
const compass = { heading: null, shown: 0, on: false, raf: 0, aligned: false, handler: null };
function onOrient(ev) {
  let hd = null;
  if (typeof ev.webkitCompassHeading === 'number') hd = ev.webkitCompassHeading;
  else if (ev.absolute && typeof ev.alpha === 'number') hd = 360 - ev.alpha;
  if (hd != null && !isNaN(hd)) compass.heading = (hd + 360) % 360;
}
function startCompass() {
  if (compass.on) return;
  compass.on = true;
  window.addEventListener('deviceorientationabsolute', onOrient, true);
  window.addEventListener('deviceorientation', onOrient, true);
}
function stopCompass() {
  compass.on = false;
  window.removeEventListener('deviceorientationabsolute', onOrient, true);
  window.removeEventListener('deviceorientation', onOrient, true);
  cancelAnimationFrame(compass.raf);
}
function compassLoop() {
  const box = $('#dial');
  if (!box) return;
  const B = bearingTo(S.loc).deg;
  if (compass.heading != null) {
    const diff = ((compass.heading - compass.shown + 540) % 360) - 180;
    compass.shown = (compass.shown + diff * 0.18 + 360) % 360;
    const h = compass.shown;
    $('#rot').style.transform = 'rotate(' + (-h) + 'deg)';
    $('#templeImg').style.transform = 'rotate(' + (h - B) + 'deg)';
    $('#needle').style.transform = 'rotate(' + (B - h) + 'deg)';
    const off = ((B - h + 540) % 360) - 180, on = Math.abs(off) <= 4;
    $('#disc').classList.toggle('on', on);
    const st = $('#cstatus');
    st.textContent = on ? 'מכוון לירושלים' : (off > 0 ? 'סובב את הטלפון ימינה' : 'סובב את הטלפון שמאלה');
    st.classList.toggle('on', on);
    if (on && !compass.aligned && navigator.vibrate) navigator.vibrate(30);
    compass.aligned = on;
  }
  compass.raf = requestAnimationFrame(compassLoop);
}

/* ---------- views ---------- */
const view = () => $('#view');
function header(title, sub) {
  return `<header class="top"><div><span class="sub">${esc(sub || '')}</span><h1>${esc(title)}</h1></div><img class="logo" src="temple.png" alt="לוגו סידור: בית המקדש"></header>`;
}
function setTab(name) {
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('cur', a.dataset.tab === name));
}

async function vToday() {
  setTab('today');
  const now = new Date(), z = zmanim(now), p = currentPrayer(now), l = S.loc;
  const rows = [['עלות השחר', z.alot], ['הנץ החמה', z.sunrise], ['סוף זמן ק״ש', z.shma], ['סוף זמן תפילה', z.tfilla], ['חצות', z.chatzot], ['מנחה גדולה', z.minchaG], ['פלג המנחה', z.plag], ['שקיעה', z.sunset], ['צאת הכוכבים', z.tzeit]];
  view().innerHTML = `
  <div class="motto"><i></i><span>שויתי ה׳ לנגדי תמיד</span><i></i></div>
  ${header(hebDate(now), 'יום ' + DAYS[now.getDay()] + ' · ' + (l.name || 'המיקום שלך') + ' · ' + NUSACH_HE[S.nusach])}
  <section class="hero">
    <span class="k">${p.soon ? 'התפילה הבאה' : 'התפילה של עכשיו'} · ${fmt(now)}</span>
    <h2>${LABELS[p.key]}</h2>
    <span class="l">${esc(p.line)}</span>
    <a class="btn" href="#read/${p.key}">פתח את התפילה</a>
  </section>
  <div class="nextline"><span>אחריה: ${esc(p.next)}</span><span>${esc(p.nextLine)}</span></div>
  <section class="card"><h3>זמני היום</h3><div class="zgrid">${rows.map((r) => `<div><span>${r[0]}</span><span>${fmt(r[1])}</span></div>`).join('')}</div>
  ${l.isDefault ? '<p class="note">הזמנים לפי נתניה. <a href="#settings">לעדכון לפי המיקום שלך</a></p>' : ''}</section>
  <section class="card" id="teh"><div class="row"><h3>תהילים היומי</h3><a href="#tehillim5">לחמשת הפסוקים</a></div><p class="verse muted">טוען…</p></section>
  <div class="foot"><a class="settings" href="#settings">הגדרות</a><a class="settings" href="#terms">תנאי שימוש ופרטיות</a></div>`;
  try {
    const v = await dailyVerses(now);
    const el = $('#teh .verse');
    if (el) { el.classList.remove('muted'); el.innerHTML = `<span class="ref">${gematriya(v[0].ch)}, ${gematriya(v[0].v)}</span> ${esc(v[0].text)}`; }
  } catch (e) { const el = $('#teh .verse'); if (el) el.textContent = 'אין חיבור לרשת כרגע.'; }
}

async function vTehillim5() {
  setTab('tehillim');
  view().innerHTML = header('תהילים היומי', 'חמישה פסוקים בכל יום, לפי הסדר') + '<a class="back" href="#tehillim">חזרה לתהילים</a><section class="card reader" id="tv"><p class="muted">טוען…</p></section><p class="note">מחר ממשיכים מהפסוק הבא.</p>';
  try {
    const v = await dailyVerses(new Date());
    $('#tv').innerHTML = v.map((x) => `<p class="txt"><span class="ref">${gematriya(x.ch)}, ${gematriya(x.v)}</span> ${esc(x.text)}</p>`).join('');
  } catch (e) { $('#tv').innerHTML = '<p class="muted">לא הצלחתי לטעון את הפסוקים. צריך חיבור לרשת בפעם הראשונה.</p>'; }
}

/* ---------- the book of Tehillim ---------- */
const BY_MONTH = [[1, 9], [10, 17], [18, 22], [23, 28], [29, 34], [35, 38], [39, 43], [44, 48], [49, 54], [55, 59], [60, 65], [66, 68], [69, 71], [72, 76], [77, 78], [79, 82], [83, 87], [88, 89], [90, 96], [97, 103], [104, 105], [106, 107], [108, 112], [113, 118], '119:1-96', '119:97-176', [120, 134], [135, 139], [140, 144], [145, 150]];
const BY_WEEK = [[1, 29], [30, 50], [51, 72], [73, 89], [90, 106], [107, 119], [120, 150]];
const KNOWN = [[23, 'מזמור לדוד, ה׳ רעי'], [20, 'יענך ה׳ ביום צרה'], [27, 'אחת שאלתי מאת ה׳'], [91, 'יושב בסתר עליון'], [100, 'מזמור לתודה'], [121, 'אשא עיני אל ההרים'], [130, 'ממעמקים קראתיך ה׳'], [142, 'בהיותו במערה תפילה'], [150, 'הללו אל בקדשו']];
const TIKKUN = [16, 32, 41, 42, 59, 77, 90, 105, 137, 150];
const rangeArg = (r) => (typeof r === 'string' ? r : r[0] + '-' + r[1]);
function rangeLabel(r) {
  if (typeof r === 'string') { const m = r.match(/^(\d+):(\d+)-(\d+)$/); return 'פרק ' + gematriya(Number(m[1])) + ', פסוקים ' + gematriya(Number(m[2])) + '–' + gematriya(Number(m[3])); }
  return r[0] === r[1] ? 'פרק ' + gematriya(r[0]) : 'פרקים ' + gematriya(r[0]) + '–' + gematriya(r[1]);
}
function vTehillim() {
  setTab('tehillim');
  const now = new Date(), z = zmanim(now);
  let hd = new HDate(now);
  if (now > z.sunset) hd = hd.next();
  const dom = hd.getDate(), short = hd.daysInMonth() === 29 && dom === 29;
  const month = short ? [140, 150] : BY_MONTH[dom - 1];
  // the weekly portion follows the Hebrew day, which starts at sunset
  const wd = (now.getDay() + (now > z.sunset ? 1 : 0)) % 7, week = BY_WEEK[wd];
  const cells = [];
  for (let i = 1; i <= 150; i++) cells.push(`<a href="#ps/${i}">${gematriya(i)}</a>`);
  view().innerHTML = header('תהילים', 'ספר תהילים, מאה וחמישים פרקים') + `
  <section><h3>תהילים להיום</h3><div class="card list">
    <a href="#ps/${rangeArg(month)}"><span>ליום ${gematriya(dom)} בחודש</span><small>${rangeLabel(month)}${short ? ' (חודש חסר)' : ''}</small></a>
    <a href="#ps/${rangeArg(week)}"><span>ליום ${wd === 6 ? 'שבת' : DAYS[wd]}</span><small>${rangeLabel(week)}</small></a>
    <a href="#tehillim5"><span>חמישה פסוקים ביום</span><small>לפי הסדר</small></a>
  </div></section>
  <section><h3>מזמורים</h3><div class="card list">
    ${KNOWN.map((k) => `<a href="#ps/${k[0]}"><span>${k[1]}</span><small>פרק ${gematriya(k[0])}</small></a>`).join('')}
    <a href="#ps/${TIKKUN.join(',')}"><span>תיקון הכללי</span><small>עשרה מזמורים</small></a>
  </div></section>
  <section><h3>כל הפרקים</h3><div class="pgrid">${cells.join('')}</div></section>
  <section><div class="card pad"><p>כל פרק נשמר בטלפון אחרי הפתיחה הראשונה. אפשר להוריד את כל הספר מראש לשימוש בלי רשת.</p><button class="btn dark" id="dlps">הורד את כל ספר תהילים</button><p class="note" id="dlpsmsg"></p></div></section>`;
}
async function vPsalms(arg) {
  setTab('tehillim');
  let from, to, v1 = 1, v2 = Infinity, label, listed = null;
  const m = arg.match(/^(\d+):(\d+)-(\d+)$/), r = arg.match(/^(\d+)-(\d+)$/);
  if (/^\d+(,\d+)+$/.test(arg)) {
    listed = arg.split(',').map(Number).filter((c) => c >= 1 && c <= 150);
    from = listed[0]; to = listed[listed.length - 1];
    label = arg === TIKKUN.join(',') ? 'תיקון הכללי' : 'מזמורים';
  } else if (m) { from = to = Number(m[1]); v1 = Number(m[2]); v2 = Number(m[3]); label = rangeLabel(arg); }
  else if (r) { from = Number(r[1]); to = Number(r[2]); label = rangeLabel([from, to]); }
  else { from = to = Number(arg); label = 'פרק ' + gematriya(from || 1); }
  if (!listed && !(from >= 1 && to <= 150 && from <= to)) { from = to = 1; label = 'פרק ' + gematriya(1); }
  const single = from === to && !m && !listed;
  view().innerHTML = `<header class="top"><div><span class="sub">תהילים</span><h1>${esc(label)}</h1></div>
    <div class="sizes"><button data-size="-1" aria-label="הקטן אותיות">א</button><button data-size="1" class="big" aria-label="הגדל אותיות">א</button></div></header>
    <a class="back" href="#tehillim">חזרה לתהילים</a>
    <section class="card reader" id="rd" style="--fs:${S.scale}"></section>
    ${single ? `<div class="pnav">${from > 1 ? `<a href="#ps/${from - 1}">הפרק הקודם</a>` : '<span></span>'}${from < 150 ? `<a href="#ps/${from + 1}">הפרק הבא</a>` : '<span></span>'}</div>` : ''}`;
  try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }
  const chs = listed ? listed.slice() : [];
  if (!listed) for (let c = from; c <= to; c++) chs.push(c);
  const multi = chs.length > 1;
  $('#rd').innerHTML = chs.map((c) => `<div id="c${c}" class="sec">${multi ? `<h4>פרק ${gematriya(c)}</h4>` : ''}<p class="muted">טוען…</p></div>`).join('');
  let next = 0;
  const worker = async () => {
    while (next < chs.length) {
      const c = chs[next++], box = $('#c' + c);
      try {
        const t = await psalm(c);
        const lines = t.map((x, i) => [i + 1, x]).filter((x) => x[0] >= v1 && x[0] <= v2);
        if (box) box.innerHTML = (multi ? `<h4>פרק ${gematriya(c)}</h4>` : '') + lines.map((x) => `<p class="txt"><span class="ref">${gematriya(x[0])}</span> ${esc(x[1])}</p>`).join('');
      } catch (e) { if (box) box.querySelector('.muted').textContent = 'הפרק לא נטען. בדוק את החיבור לרשת.'; }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}
async function downloadPsalms() {
  const msg = $('#dlpsmsg');
  let i = 1, done = 0, failed = 0;
  const worker = async () => { while (i <= 150) { const c = i++; try { await psalm(c); } catch (e) { failed++; } done++; if (msg) msg.textContent = 'מוריד… ' + done + ' מתוך 150'; } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (msg) msg.textContent = failed ? ('ירדו ' + (150 - failed) + ' מתוך 150 פרקים. ' + failed + ' נכשלו, אפשר לנסות שוב.') : 'כל 150 הפרקים שמורים בטלפון.';
}

/* ---------- weekly Torah portion ---------- */
const TORAH = { Genesis: 'בראשית', Exodus: 'שמות', Leviticus: 'ויקרא', Numbers: 'במדבר', Deuteronomy: 'דברים' };
const ALIYOT = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'מפטיר'];
function heRange(ref) {
  const m = ref.match(/^([A-Za-z ]+) (\d+):(\d+)-(\d+):(\d+)$/);
  if (!m || !TORAH[m[1]]) return ref;
  return TORAH[m[1]] + ' ' + gematriya(Number(m[2])) + ', ' + gematriya(Number(m[3])) + ' – ' + gematriya(Number(m[4])) + ', ' + gematriya(Number(m[5]));
}
async function getParasha() {
  const d = new Date(), key = 'par:' + d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  let p = await kv.get(key);
  if (!p) {
    const il = tzid() === 'Asia/Jerusalem';
    const j = await api('/api/calendars?timezone=' + encodeURIComponent(tzid()) + '&diaspora=' + (il ? 0 : 1));
    const items = j.calendar_items || [];
    const par = items.find((x) => x.title && x.title.en === 'Parashat Hashavua');
    const haf = items.find((x) => x.title && x.title.en === 'Haftarah');
    if (!par) throw new Error('missing');
    p = { name: par.displayValue.he, ref: par.ref, heRef: par.heRef, aliyot: (par.extraDetails && par.extraDetails.aliyot) || [], haf: haf ? { ref: haf.ref, he: haf.displayValue.he } : null };
    await kv.set(key, p);
  }
  return p;
}
async function torahText(ref) {
  const key = 'tn:' + ref;
  let t = await kv.get(key);
  if (!t) {
    const j = await api('/api/v3/texts/' + encodeURIComponent(ref) + '?version=hebrew&return_format=text_only');
    if (j.error || !j.versions || !j.versions[0]) throw new Error('missing');
    t = flat(j.versions[0].text).map((x) => clean(x.replace(/[\u0591-\u05AF\u05BD\u05C0]/g, '').replace(/\{[פס]\}/g, ''))).filter(Boolean);
    await kv.set(key, t);
  }
  return t;
}
async function vParasha() {
  setTab('shabbat');
  view().innerHTML = header('פרשת השבוע', 'קריאת התורה לשבת הקרובה') + '<a class="back" href="#shabbat">חזרה לשבת</a><div class="card list" id="par"><p class="muted">טוען…</p></div>';
  try {
    const p = await getParasha();
    $('.top h1').textContent = 'פרשת ' + p.name;
    $('.top .sub').textContent = p.heRef || '';
    const link = (ref, label, small) => `<a href="#torah/${encodeURIComponent(ref)}|${encodeURIComponent(label)}"><span>${esc(label)}</span><small>${esc(small)}</small></a>`;
    $('#par').innerHTML = link(p.ref, 'כל הפרשה', '') + p.aliyot.map((r, i) => link(r, ALIYOT[i] || ('עלייה ' + (i + 1)), heRange(r))).join('') + (p.haf ? link(p.haf.ref, 'הפטרה', p.haf.he || '') : '');
  } catch (e) { $('#par').innerHTML = '<p class="muted">לא הצלחתי לטעון את פרשת השבוע. צריך חיבור לרשת.</p>'; }
}
async function vTorah(arg) {
  setTab('shabbat');
  const parts = arg.split('|'), ref = decodeURIComponent(parts[0] || ''), label = decodeURIComponent(parts[1] || 'קריאה');
  view().innerHTML = `<header class="top"><div><span class="sub">${esc(heRange(ref))}</span><h1>${esc(label)}</h1></div>
    <div class="sizes"><button data-size="-1" aria-label="הקטן אותיות">א</button><button data-size="1" class="big" aria-label="הגדל אותיות">א</button></div></header>
    <a class="back" href="#parasha">חזרה לפרשה</a>
    <section class="card reader" id="rd" style="--fs:${S.scale}"><p class="muted">טוען…</p></section>`;
  try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }
  try {
    const t = await torahText(ref);
    $('#rd').innerHTML = t.map((x) => `<p class="txt">${esc(x)}</p>`).join('');
  } catch (e) { $('#rd').innerHTML = '<p class="muted">הקריאה לא נטענה. בדוק את החיבור לרשת.</p>'; }
}

async function vSiddur(pathStr) {
  setTab('siddur');
  const n = S.nusach;
  const quick = ['modeh', 'asher', 'hamazon', 'meein', 'bedtime', 'havdalah', 'candles', 'kaddish', 'hashkava'].filter((k) => PATHS[n][k]);
  const nus = `<div class="seg">${Object.keys(BOOK).map((k) => `<button data-nusach="${k}" aria-pressed="${k === n}">${NUSACH_HE[k]}</button>`).join('')}</div>`;
  if (!pathStr) {
    view().innerHTML = header('סידור', 'תפילות וברכות') + nus + `
    <section><h3>תפילות</h3><div class="three">${['shacharit', 'mincha', 'arvit'].map((k) => `<a href="#read/${k}">${LABELS[k]}</a>`).join('')}</div></section>
    <section><h3>ברכות</h3><div class="card list">${quick.map((k) => `<a href="#read/${k}"><span>${k === 'asher' && n === 'edot' ? 'ברכות השחר ואשר יצר' : LABELS[k]}</span></a>`).join('')}<a href="#brachot"><span>על מה מברכים</span><small>מדריך הברכות</small></a></div></section>
    <section><h3>כל הסידור</h3><div class="card list" id="toc"><p class="muted">טוען…</p></div></section>`;
  } else {
    view().innerHTML = header('סידור', 'כל הסידור') + `<a class="back" href="#siddur">חזרה</a><div class="card list" id="toc"><p class="muted">טוען…</p></div>`;
  }
  try {
    const ix = await getIndex(n);
    const path = pathStr ? pathStr.split('|') : [];
    const node = path.length ? findNode(ix, path) : ix;
    const items = (node && node.kids) || [];
    $('#toc').innerHTML = items.filter((k) => k.en).map((k) => {
      const p = path.concat(k.en).map(encodeURIComponent).join('|');
      return `<a href="#${k.kids ? 'siddur' : 'read'}/${k.kids ? p : 'p:' + p}"><span>${esc(k.he)}</span>${k.kids ? '<small>' + k.kids.length + ' חלקים</small>' : ''}</a>`;
    }).join('') || '<p class="muted">אין כאן פריטים.</p>';
    if (pathStr && node) $('.top h1').textContent = node.he;
  } catch (e) { $('#toc').innerHTML = '<p class="muted">לא הצלחתי לטעון את תוכן הסידור. צריך חיבור לרשת בפעם הראשונה.</p>'; }
}

let wake = null;
async function vRead(arg) {
  setTab('siddur');
  const n = S.nusach;
  let path, title;
  if (arg.startsWith('p:')) path = arg.slice(2).split('|').map(decodeURIComponent);
  else { path = PATHS[n][arg]; title = arg === 'asher' && n === 'edot' ? 'ברכות השחר' : LABELS[arg]; }
  view().innerHTML = `<header class="top"><div><span class="sub">נוסח ${NUSACH_HE[n]}</span><h1 id="rt">${esc(title || 'תפילה')}</h1></div>
    <div class="sizes"><button data-size="-1" aria-label="הקטן אותיות">א</button><button data-size="1" class="big" aria-label="הגדל אותיות">א</button></div></header>
    <div class="chips" id="chips"></div><section class="card reader" id="rd" style="--fs:${S.scale}"><p class="muted">טוען…</p></section>`;
  try { if (navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }
  if (!path) { $('#rd').innerHTML = '<p class="muted">התפילה הזאת לא קיימת בנוסח שנבחר.</p>'; return; }
  if (path[0] === '@seg') {
    const segs = SEGS[arg] || [];
    $('#rd').innerHTML = segs.map((g, i) => `<div id="s${i}" class="sec">${segs.length > 1 ? `<h4>${g.title}</h4>` : ''}<p class="muted">טוען…</p></div>`).join('');
    for (let i = 0; i < segs.length; i++) {
      const g = segs[i], box = $('#s' + i);
      try {
        const t = await getText('edot', g.ref);
        const a = t.findIndex((x) => g.start.test(plain(x)));
        if (a < 0) throw new Error('missing');
        let b = t.length - 1;
        if (g.end) { b = Math.min(t.length - 1, a + 8); for (let k = a + 1; k <= Math.min(t.length - 1, a + 8); k++) if (g.end.test(plain(t[k]))) { b = k; break; } }
        if (box) box.innerHTML = (segs.length > 1 ? `<h4>${g.title}</h4>` : '') + t.slice(a, b + 1).map((x) => `<p class="${lineClass(x)}">${x}</p>`).join('');
      } catch (e) { if (box) box.querySelector('.muted').textContent = 'החלק הזה לא נטען. בדוק את החיבור לרשת.'; }
    }
    return;
  }
  if (path[0] === '@edot') {
    // the open Ashkenaz source has no candle-lighting order; the blessing itself is the same, so it is taken from the Edot HaMizrach source
    try {
      const t = await getText('edot', 'Shabbat Candle Lighting');
      const line = t.find((x) => x.replace(/[\u0591-\u05C7]/g, '').includes('להדליק נר של שבת')) || '';
      const seg = line.split(/<br>\s*<br>/)[0];
      if (!seg) throw new Error('missing');
      $('#rd').innerHTML = `<p class="${lineClass(seg)}">${seg}</p><p class="inst">הברכה זהה בכל הנוסחים. היא מובאת כאן מתוך סידור עדות המזרח, כי במקור הפתוח של נוסח אשכנז סדר הדלקת הנרות חסר.</p>`;
    } catch (e) { $('#rd').innerHTML = '<p class="muted">לא הצלחתי לטעון את הברכה. צריך חיבור לרשת בפעם הראשונה.</p>'; }
    return;
  }
  try {
    const ix = await getIndex(n), node = findNode(ix, path);
    if (!node) throw new Error('missing');
    if (!title) $('#rt').textContent = node.he;
    const ls2 = leaves(node, path);
    const multi = ls2.length > 1;
    $('#chips').innerHTML = multi ? ls2.map((l, i) => `<a href="#" data-jump="s${i}">${esc(l.he)}</a>`).join('') : '';
    $('#rd').innerHTML = ls2.map((l, i) => `<div id="s${i}" class="sec">${multi ? `<h4>${esc(l.he)}</h4>` : ''}<p class="muted">טוען…</p></div>`).join('');
    let next = 0;
    const worker = async () => {
      while (next < ls2.length) {
        const i = next++, box = $('#s' + i);
        try {
          const t = await getText(n, ls2[i].ref);
          if (box) box.innerHTML = (multi ? `<h4>${esc(ls2[i].he)}</h4>` : '') + t.map((s) => `<p class="${lineClass(s)}">${s}</p>`).join('');
        } catch (e) { if (box) box.querySelector('.muted').textContent = 'החלק הזה לא נטען. בדוק את החיבור לרשת.'; }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  } catch (e) { $('#rd').innerHTML = '<p class="muted">לא הצלחתי לטעון את התפילה. צריך חיבור לרשת בפעם הראשונה.</p>'; }
}

const BEFORE = [
  ['המוציא לחם מן הארץ', 'לחם, פיתה, חלה', 'אחריו: ברכת המזון'],
  ['בורא מיני מזונות', 'עוגה, עוגיות, פסטה, קרקרים', 'אחריו: על המחיה'],
  ['בורא פרי הגפן', 'יין, מיץ ענבים', 'אחריו: על הגפן'],
  ['בורא פרי העץ', 'תפוח, תפוז, שקדים, תמרים', 'אחריו: בורא נפשות. בשבעת המינים: על העץ'],
  ['בורא פרי האדמה', 'ירקות, בננה, אבטיח, תפוח אדמה', 'אחריו: בורא נפשות'],
  ['שהכל נהיה בדברו', 'מים, בשר, דגים, ביצים, חלב, שוקולד', 'אחריו: בורא נפשות']
];
const AFTER = [
  ['ברכת המזון', 'אחרי סעודה עם לחם', 'hamazon'],
  ['מעין שלוש: על המחיה', 'אחרי מיני מזונות', 'meein'],
  ['מעין שלוש: על הגפן', 'אחרי יין ומיץ ענבים', 'meein'],
  ['מעין שלוש: על העץ', 'אחרי ענבים, תאנים, רימונים, זיתים ותמרים', 'meein'],
  ['בורא נפשות', 'אחרי שאר המאכלים והמשקאות', 'nehenin']
];
function vBrachot(tab) {
  setTab('brachot');
  const b = tab !== 'after';
  view().innerHTML = header('ברכות', 'על מה מברכים, ומה מברכים אחר כך') + `
  <div class="seg"><button data-btab="before" aria-pressed="${b}">לפני האכילה</button><button data-btab="after" aria-pressed="${!b}">אחרי האכילה</button></div>
  ${b ? `<section class="card rows">${BEFORE.map((r) => `<div><div><b>${r[0]}</b><small>${r[1]}</small></div><em>${r[2]}</em></div>`).join('')}</section>
  <p class="note">לפני כל ברכה: ברוך אתה ה׳ אלהינו מלך העולם. שבעת המינים שבפרי העץ: ענבים, תאנים, רימונים, זיתים ותמרים.</p>`
    : `<section class="card rows">${AFTER.map((r) => `<a href="#read/${r[2]}"><div><b>${r[0]}</b><small>${r[1]}</small></div><em>לנוסח המלא</em></a>`).join('')}</section>
  <p class="note">ברכה אחרונה מברכים אחרי כזית של מאכל או רביעית של משקה.</p>`}`;
}

function vCompass() {
  setTab('compass');
  const B = bearingTo(S.loc), l = S.loc;
  const ticks = [];
  for (let a = 0; a < 360; a += 5) ticks.push(`<i class="tick ${a % 30 === 0 ? 'maj' : ''}" style="transform:rotate(${a}deg)"></i>`);
  const marks = [[0, 'צ', 'n'], [90, 'מז', ''], [180, 'ד', ''], [270, 'מע', '']].map((m) => `<b class="mark ${m[2]}" style="transform:rotate(${m[0]}deg)">${m[1]}</b>`).join('');
  const needIOS = typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
  view().innerHTML = header('מצפן לירושלים', 'כיוון התפילה מ' + (l.name || 'המיקום שלך')) + `
  <div class="dialwrap"><div id="dial" dir="ltr">
    <div id="disc"></div><i class="ptr"></i>
    <div id="rot">${ticks.join('')}${marks}<div class="temple" style="transform:rotate(${B.deg}deg)"><img id="templeImg" src="temple.png" alt="בית המקדש, כיוון ירושלים" style="transform:rotate(${-B.deg}deg)"></div></div>
    <div id="needle" style="transform:rotate(${B.deg}deg)"><i></i><i></i></div><i class="cap"></i>
  </div></div>
  <div class="creadout"><span class="deg">${Math.round(B.deg)}°</span><span class="sub">${WIND[Math.round(B.deg / 45) % 8]} · כ־${Math.round(B.km)} ק״מ להר הבית</span>
  <p id="cstatus">${needIOS ? '' : 'מחזיקים את הטלפון שטוח ומסובבים לאט'}</p>
  ${needIOS ? '<button class="btn dark" id="cgo">הפעל את המצפן</button>' : ''}</div>
  <p class="note" id="cnote">${l.isDefault ? 'הכיוון מחושב מנתניה. <a href="#settings">לעדכון לפי המיקום שלך</a>' : ''}</p>`;
  fitDial();
  compass.heading = null; compass.shown = 0; compass.aligned = false;
  if (!needIOS) startCompass();
  compass.raf = requestAnimationFrame(compassLoop);
  setTimeout(() => {
    if (compass.heading == null && $('#cstatus') && !needIOS) $('#cstatus').textContent = 'לא התקבל אות מחיישן המצפן במכשיר הזה. הכיוון במעלות מופיע למעלה.';
  }, 3500);
}

function vShabbat() {
  setTab('shabbat');
  const now = new Date(), s = shabbatInfo(now);
  const day = (d) => (d ? 'יום ' + DAYS[d.getDay()] : '');
  view().innerHTML = header('שבת ' + (s.parsha || ''), (S.loc.name || 'המיקום שלך')) + `
  <div class="two"><section class="hero small"><span class="k">כניסת שבת</span><h2>${fmt(s.candle)}</h2><span class="l">${day(s.candle)}, הדלקת נרות</span></section>
  <section class="card small"><span class="k gold">צאת שבת</span><h2>${fmt(s.havdalah)}</h2><span class="l">${s.havdalah && s.havdalah.getDay() === 6 ? 'מוצאי שבת' : day(s.havdalah)}, הבדלה</span></section></div>
  <p class="note">הדלקת נרות ${S.candle} דקות לפני השקיעה. <a href="#settings">לשינוי לפי מנהג המקום</a></p>
  <div class="card list"><a href="#parasha"><span>פרשת השבוע</span><small>${esc(s.parsha || '')}</small></a>${['candles', 'kabbalat', 'shalom', 'eshet', 'kiddush', 'kiddushDay', 'hamazon', 'havdalah'].filter((k) => PATHS[S.nusach][k]).map((k) => `<a href="#read/${k}"><span>${k === 'candles' ? 'סדר הדלקת נרות שבת' : LABELS[k]}</span></a>`).join('')}</div>`;
}

function vSettings() {
  setTab('');
  const l = S.loc;
  view().innerHTML = header('הגדרות', 'נוסח, מיקום ושימוש בלי רשת') + `
  <section><h3>נוסח</h3><div class="seg">${Object.keys(BOOK).map((k) => `<button data-nusach="${k}" aria-pressed="${k === S.nusach}">${NUSACH_HE[k]}</button>`).join('')}</div></section>
  <section><h3>מיקום</h3><div class="card pad"><p id="locline">${l.isDefault ? 'נתניה (ברירת מחדל)' : esc(l.name) + ' · ' + l.lat.toFixed(3) + ', ' + l.lon.toFixed(3)}</p><button class="btn dark" id="locbtn">עדכן לפי המיקום שלי</button><p class="note" id="locmsg">המיקום נשמר רק בטלפון שלך, ומשמש לחישוב הזמנים והמצפן.</p></div></section>
  <section><h3>הדלקת נרות לפני השקיעה</h3><div class="seg four">${[18, 20, 30, 40].map((m) => `<button data-candle="${m}" aria-pressed="${m === S.candle}">${m} דק׳</button>`).join('')}</div></section>
  <section><h3>שימוש בלי רשת</h3><div class="card pad"><p>שחרית, מנחה, ערבית והברכות נשמרים בטלפון אחרי הפתיחה הראשונה. אפשר להוריד הכול מראש.</p><button class="btn dark" id="dl">הורד את התפילות עכשיו</button><p class="note" id="dlmsg"></p></div></section>
  <section><h3>מקורות</h3><div class="card pad credits"><p>נוסח עדות המזרח: ספריא, רישיון CC0.</p><p>נוסח אשכנז: The Metsudah Siddur, 1981, דרך ספריא, רישיון CC-BY.</p><p>תהילים, פרשת השבוע והפטרה: מקרא על פי המסורה, דרך ספריא, רישיון CC-BY-SA.</p><p>חישוב הזמנים והלוח העברי: ספריית Hebcal.</p><p>הזמנים מחושבים ועשויים לסטות בדקה או שתיים. במקרה של ספק, להחמיר.</p></div></section>
  <a class="settings" href="#terms">תנאי שימוש ופרטיות</a>`;
}

// the terms are the owner's own document, kept as a plain text file beside the app and laid out here
function termsHtml(lines) {
  return lines.map((l, i) => {
    const e = esc(l);
    if (i === 0) return `<h2>${e}</h2>`;
    if (/^\d+\.\d+\s/.test(l)) return `<h4>${e}</h4>`;
    if (/^\d+\.\s/.test(l)) return `<h3>${e}</h3>`;
    if (l.startsWith('⚬')) return `<p class="li">${esc(l.slice(1).trim())}</p>`;
    return `<p>${e}</p>`;
  }).join('');
}
async function vTerms() {
  setTab('');
  view().innerHTML = '<a class="back" href="#settings">חזרה להגדרות</a><p class="muted">טוען…</p>';
  let TERMS_HE = '<p>לא הצלחתי לטעון את מסמך התנאים. בדוק את החיבור לרשת.</p>', TERMS_EN = '';
  try {
    const raw = await fetch('terms.txt').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
    const lines = raw.split('\n').map((x) => x.trim()).filter(Boolean);
    const cut = lines.findIndex((x) => x.startsWith('Terms of Use & Privacy Policy'));
    TERMS_HE = termsHtml(cut < 0 ? lines : lines.slice(0, cut));
    TERMS_EN = cut < 0 ? '' : termsHtml(lines.slice(cut));
  } catch (e) { /* message above is shown */ }
  view().innerHTML = `<a class="back" href="#settings">חזרה להגדרות</a>
  <section class="card pad terms">${TERMS_HE}</section>
  <section class="card pad terms"><h3>מקורות הטקסט ושירותים חיצוניים</h3>
  <p class="li">נוסח עדות המזרח: ספריא, רישיון CC0.</p>
  <p class="li">נוסח אשכנז: The Metsudah Siddur, 1981, דרך ספריא, רישיון CC-BY.</p>
  <p class="li">תהילים, פרשת השבוע והפטרה: מקרא על פי המסורה, דרך ספריא, רישיון CC-BY-SA.</p>
  <p class="li">חישוב הזמנים והלוח העברי: ספריית Hebcal.</p>
  <p class="li">טקסט התפילות נטען מאתר ספריא, הגופנים משירות הגופנים של גוגל, והאפליקציה מתארחת ב-Netlify. כמו בכל גלישה, שירותים אלה רואים את כתובת ה-IP של המכשיר בזמן הטעינה.</p></section>
  <section class="card pad terms" dir="ltr" lang="en">${TERMS_EN}</section>`;
}

async function downloadAll() {
  const msg = $('#dlmsg'), n = S.nusach;
  try {
    const ix = await getIndex(n);
    const keys = Object.keys(PATHS[n]).filter((k) => PATHS[n][k] && PATHS[n][k][0][0] !== '@');
    if (n === 'edot') { try { await getText('edot', 'Fast Days and Mourning, Mourning'); } catch (e) { /* fetched again on demand */ } }
    if (n === 'ashkenaz') { try { await getText('edot', 'Shabbat Candle Lighting'); } catch (e) { /* fetched again on demand */ } }
    let all = [];
    for (const k of keys) { const node = findNode(ix, PATHS[n][k]); if (node) all = all.concat(leaves(node, PATHS[n][k])); }
    const refs = [...new Set(all.map((x) => x.ref))];
    let done = 0, failed = 0, i = 0;
    const worker = async () => { while (i < refs.length) { const r = refs[i++]; try { await getText(n, r); } catch (e) { failed++; } done++; if (msg) msg.textContent = 'מוריד… ' + done + ' מתוך ' + refs.length; } };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (msg) msg.textContent = failed ? ('ירדו ' + (refs.length - failed) + ' מתוך ' + refs.length + ' חלקים. ' + failed + ' נכשלו, אפשר לנסות שוב.') : ('כל ' + refs.length + ' החלקים בנוסח ' + NUSACH_HE[n] + ' שמורים בטלפון.');
  } catch (e) { if (msg) msg.textContent = 'ההורדה נכשלה. בדוק את החיבור לרשת.'; }
}

/* ---------- router and events ---------- */
function route() {
  stopCompass();
  if (wake) { try { wake.release(); } catch (e) { /* ignore */ } wake = null; }
  const hash = (location.hash || '#today').slice(1);
  const i = hash.indexOf('/');
  const name = i < 0 ? hash : hash.slice(0, i), arg = i < 0 ? '' : hash.slice(i + 1);
  window.scrollTo(0, 0);
  if (name === 'siddur') vSiddur(arg);
  else if (name === 'read') vRead(arg);
  else if (name === 'brachot') vBrachot(arg);
  else if (name === 'compass') vCompass();
  else if (name === 'shabbat') vShabbat();
  else if (name === 'tehillim') vTehillim();
  else if (name === 'tehillim5') vTehillim5();
  else if (name === 'ps') vPsalms(arg);
  else if (name === 'parasha') vParasha();
  else if (name === 'torah') vTorah(arg);
  else if (name === 'settings') vSettings();
  else if (name === 'terms') vTerms();
  else vToday();
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-nusach],[data-btab],[data-size],[data-candle],[data-jump],#locbtn,#dl,#dlps,#cgo');
  if (!t) return;
  if (t.dataset.nusach) { S.nusach = t.dataset.nusach; route(); }
  else if (t.dataset.btab) vBrachot(t.dataset.btab);
  else if (t.dataset.size) { S.scale = S.scale + 0.1 * Number(t.dataset.size); const r = $('#rd'); if (r) r.style.setProperty('--fs', S.scale); }
  else if (t.dataset.candle) { S.candle = Number(t.dataset.candle); route(); }
  else if (t.dataset.jump) { e.preventDefault(); const el = document.getElementById(t.dataset.jump); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  else if (t.id === 'locbtn') {
    const m = $('#locmsg');
    if (!navigator.geolocation) { m.textContent = 'הדפדפן הזה לא תומך באיתור מיקום.'; return; }
    m.textContent = 'מאתר…';
    navigator.geolocation.getCurrentPosition((p) => { S.loc = { lat: p.coords.latitude, lon: p.coords.longitude, name: 'המיקום שלך' }; route(); },
      () => { m.textContent = 'לא התקבל אישור למיקום. הזמנים נשארים לפי נתניה.'; }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 6e5 });
  } else if (t.id === 'dl') downloadAll();
  else if (t.id === 'dlps') downloadPsalms();
  else if (t.id === 'cgo') {
    DeviceOrientationEvent.requestPermission().then((r) => {
      if (r === 'granted') { startCompass(); t.remove(); $('#cstatus').textContent = 'מחזיקים את הטלפון שטוח ומסובבים לאט'; }
      else $('#cstatus').textContent = 'לא התקבל אישור לחיישן התנועה.';
    }).catch(() => { $('#cstatus').textContent = 'לא התקבל אישור לחיישן התנועה.'; });
  }
});
window.addEventListener('hashchange', route);
function fitDial() {
  const d = $('#dial');
  if (!d) return;
  const k = Math.min(1, (Math.min(window.innerWidth, 520) - 24) / 360);
  d.style.transform = 'scale(' + k + ')';
  d.parentNode.style.height = Math.round(360 * k) + 'px';
}
window.addEventListener('resize', fitDial);

/* ---------- splash: plays once, then gets out of the way ---------- */
function splash() {
  const s = $('#splash');
  if (!s) return;
  let started = false;
  const go = () => { if (started) return; started = true; setTimeout(() => s.classList.add('out'), 420); setTimeout(() => s.remove(), 780); };
  const img = s.querySelector('img');
  if (img && img.complete) go(); else if (img) img.addEventListener('load', go);
  setTimeout(go, 1500);
}

route();
splash();
setInterval(() => { if ((location.hash || '#today') === '#today') vToday(); }, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
