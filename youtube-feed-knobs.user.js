// ==UserScript==
// @name         YouTube feed knobs
// @namespace    learning-feed
// @version      0.33
// @description  Sliders that re-rank and filter the videos on your YouTube home page
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_cookie
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      api.anthropic.com
// @connect      www.googleapis.com
// @connect      en.wikipedia.org
// ==/UserScript==
(() => {
  'use strict';
  if (window.self !== window.top) {                 // inside the player frame: only handle speed above 2x
    if (!location.pathname.startsWith('/embed/')) return;
    let rate = 0;
    const set = () => { const v = document.querySelector('video'); if (v && rate && v.playbackRate !== rate) v.playbackRate = rate; return v; };
    addEventListener('message', e => {
      if (!/^https:\/\/(www|m)\.youtube\.com$/.test(e.origin) || !e.data?.fkRate) return;
      rate = e.data.fkRate;
      if (set()) e.source.postMessage({ fkRateOk: rate }, e.origin);
    });
    addEventListener('playing', set, true);
    return;
  }
  const rxCache = new Map();
  const rx = (src, flags) => { const k = src + '/' + flags; let r = rxCache.get(k); if (!r) rxCache.set(k, r = new RegExp(src, flags)); return r; };
  const KEY = 'feedKnobs1';
  const gm = typeof GM_getValue === 'function';     // extension storage survives clearing YouTube site data
  const disk = {
    set: (k, v) => gm ? GM_setValue(k, String(v)) : localStorage.setItem(k, v),
    get: k => {
      if (!gm) return localStorage.getItem(k);
      const x = GM_getValue(k);
      if (x !== undefined) return x;
      const old = localStorage.getItem(k);          // one-time move of existing data
      if (old !== null) { GM_setValue(k, old); localStorage.removeItem(k); }
      return old;
    } };
  const DEF = { learn: 3, distract: 3, secs: true, theme: '', css: '', order: [], fresh: 0, popular: 0, length: 0, surprise: 0,
    min: 0, max: 0, mins: {}, minTotal: '', regions: [], langs: {}, ints: {}, share: 0, boost: {}, vibe: [], piece: 45, sideways: false, pie: {}, off: {}, saveSeen: true, dial: {}, readTags: false, rescue: false, limit: true, view: 'grid', cols: 0, gap: 12, lines: 2, thumbs: true, count: 48, hideDistract: true, badges: true, q: '', mix: {}, apiKey: '', goal: 30, scrolls: 15, recipes: {},
    learnWords: 'how, explained, tutorial, lecture, course, guide, why, math, science, learn, problem solving',
    badWords: 'gameplay, gaming, minecraft, fortnite, prank, reaction, drama, meme, vlog' };
  let S = { ...DEF };
  try { S = { ...DEF, ...JSON.parse(disk.get(KEY) || '{}') }; } catch {}
  const save = () => { try { disk.set(KEY, JSON.stringify(S)); } catch {} };

  const CARD = 'ytd-video-renderer, ytm-compact-video-renderer, ytd-rich-item-renderer, ytm-rich-item-renderer, ytm-video-with-context-renderer';
  const SHELF = 'ytd-rich-section-renderer, ytm-rich-section-renderer, ytm-reel-shelf-renderer';
  const lvl = k => S.mix[k] ?? (k === 'type:short' ? 'hide' : '0');
  const noShorts = () => lvl('type:short') === 'hide';
  const SCRIPTS = { Japanese: /[\p{Script=Hiragana}\p{Script=Katakana}]/u, Korean: /\p{Script=Hangul}/u, Chinese: /\p{Script=Han}/u, Arabic: /\p{Script=Arabic}/u, Russian: /\p{Script=Cyrillic}/u, Hindi: /\p{Script=Devanagari}/u, Hebrew: /\p{Script=Hebrew}/u, Greek: /\p{Script=Greek}/u, Thai: /\p{Script=Thai}/u, Bangla: /\p{Script=Bengali}/u, Tamil: /\p{Script=Tamil}/u };
  const WORDS = { Turkish: /(^| )(ve|bir|için|nasıl|neden)( |$)/i, Portuguese: /(^| )(não|uma|você|como fazer|porque)( |$)/i, Italian: /(^| )(il|gli|che|perché|della|sono)( |$)/i, Indonesian: /(^| )(yang|dan|cara|untuk|dengan)( |$)/i, French: /(^| )(le|les|des|une|est|pour|avec|comment|pourquoi)( |$)/i, Spanish: /(^| )(el|los|las|una|para|cómo|qué|por|con)( |$)/i, German: /(^| )(der|die|das|und|ist|nicht|wie|mit|ein)( |$)/i };
  const language = t => [SCRIPTS, WORDS].flatMap(Object.entries).find(([, re]) => re.test(t))?.[0] || 'English';
  let passing = 0, next = 0;
  const place = new Map(), decided = new Map();
  let shelf = [];                                   // library videos already placed in the home feed
  const refresh = () => { place.clear(); decided.clear(); shelf = []; };
  const getJSON = k => { try { return JSON.parse(disk.get(k)) || {}; } catch { return {}; } };
  const stats = getJSON('fkStats2');               // only what YouTube offers on the home page
  const counted = new Set(), met = getJSON('fkMet');
  function offered(id, x) {                         // once per video per page load
    if (location.pathname !== '/' || counted.has(id)) return;
    counted.add(id);
    (x.topics || []).forEach(t => met[t] = (met[t] || 0) + 1); storeLater('fkMet', met);
    const old = stats[id];
    stats[id] = { date: new Date().toISOString().slice(0, 10), t: Date.now(), times: 0, ...old, ...x };
    stats[id].times++; stats[id].last = Date.now();
  }
  const seen = new Map(), dice = new Map(), allowed = new Set(), held = new Map();

  function el(tag, props = {}, ...kids) {           // YouTube blocks innerHTML
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  }
  function textOf(card) {
    const out = [], w = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode;
      if (!t.parentElement.closest('.fk-badge, .fk-chips, .fk-add, .fk-ch, style, script') && t.data.trim()) out.push(t.data.trim());
    }
    return out.join('\n');
  }
  const load = (k, d) => { try { return JSON.parse(disk.get(k)) ?? d; } catch { return d; } };
  const store = (k, x) => { try { disk.set(k, JSON.stringify(x)); } catch {} };
  const lib = load('fkLib', {}), api = load('fkApi', {}), want = new Set(), saved = load('fkSaved', {});
  const helped = load('fkHelped', {}), quiz = load('fkQuiz', {}), watched = load('fkWatched', {});
  const queued = load('fkQueue', {}), gone = load('fkGone', {});
  const everything = () => Object.entries({ ...queued, ...lib, ...pool, ...saved }).map(([id, v]) => ({ ...v, id })).filter(x => !gone[x.id]);
  const waitLabel = id => queued[id] ? '✓ In lib feed' : '+ To lib feed';
  function toggleQueue(x) {                         // like ReadEra's "to read": these play first
    if (queued[x.id]) delete queued[x.id]; else { queued[x.id] = { title: x.title, sub: x.sub || '' }; delete gone[x.id]; }
    store('fkQueue', queued); store('fkGone', gone);
  }
  const seenIt = id => { if (id && !watched[id]) { watched[id] = 1; store('fkWatched', watched); } };
  const CATS = { music: /official (music )?video|lyrics|\bsong\b|album|\bmix\b|lofi|official artist/i,
    education: /explained|lecture|course|tutorial|lesson|how (to|does)|math|physics|history of/i,
    gaming: /gameplay|gaming|minecraft|fortnite|walkthrough|speedrun/i,
    tech: /programming|coding|software|linux|python|\bAI\b|tech/i,
    news: /\bnews\b|breaking|election/i, other: /(?!)/ };
  const API_CATS = { 10: 'music', 27: 'education', 28: 'tech', 20: 'gaming', 25: 'news' };
  const TYPES = ['video', 'short', 'post', 'playlist', 'live', 'games', 'movie', 'survey'];
  const vid = href => href.match(/(?:v=|shorts\/)([\w-]{11})/)?.[1];
  function enrich(v, card) {
    const id = vid(v.href), hint = card?.querySelector('[aria-label*="Artist"]') ? ' official artist' : '';
    v.id = id;
    v.type = v.short ? 'short' : /[?&]list=/.test(v.href) ? 'playlist' : /\bwatching\b|^LIVE$/m.test(v.text) ? 'live' : /full movie|film complet|ganzer film|فيلم كامل/i.test(v.text) ? 'movie' : 'video';
    const note = card && [...card.querySelectorAll('badge-shape, ytm-thumbnail-overlay-time-status-renderer')].some(b => /\d:\d\d/.test(b.textContent) && b.querySelector('svg, c3-icon'));
    v.cat = api[id]?.cat || (note || /♪|deep house|\bremix\b|chill ?out|relaxing music|\bfeat\.|\bplaylist\b/i.test(v.text) ? 'music' : '') || Object.keys(CATS).find(k => CATS[k].test(v.text + hint)) || 'other';
    v.tags = api[id]?.tags || '';
    if (S.apiKey && id && !api[id]) want.add(id);
    return v;
  }
  let asking = false;
  function askApi() {                               // optional: exact categories and tags
    if (asking || !S.apiKey || !want.size || typeof GM_xmlhttpRequest !== 'function') return;
    const ids = [...want].slice(0, 50); asking = true;
    GM_xmlhttpRequest({ url: 'https://www.googleapis.com/youtube/v3/videos?part=snippet&id=' + ids.join() + '&key=' + encodeURIComponent(S.apiKey),
      onload: r => {
        asking = false;
        if (r.status !== 200) return say('API key problem (' + r.status + '). Using guesses.');
        ids.forEach(i => { want.delete(i); api[i] = { cat: 'other' }; });
        JSON.parse(r.responseText).items.forEach(x => api[x.id] = { cat: API_CATS[x.snippet.categoryId] || 'other', tags: (x.snippet.tags || []).join(' '), lang: x.snippet.defaultAudioLanguage ? new Intl.DisplayNames(['en'], { type: 'language' }).of(x.snippet.defaultAudioLanguage.split('-')[0]) : '' });
        store('fkApi', api); later();
      }, onerror: () => { asking = false; } });
  }
  // search syntax: word "a phrase" -not a OR b t*e title:x cat:music type:post tag:x len:8-20 age:<30 views:>1000
  function matchQuery(v, q) {
    const test = tok => {
      const [, neg, field, raw] = tok.match(/^(-?)(?:(\w+):)?(.*)$/);
      const val = raw.replace(/"/g, '').toLowerCase();
      let hit;
      if (['len', 'age', 'views'].includes(field)) {
        const n = field === 'len' ? (v.secs == null ? null : v.secs / 60) : v[field];
        const r = val.match(/^([<>]?)([\d.]+)(?:-([\d.]+))?$/);
        hit = !!r && n != null && (r[3] ? n >= r[2] && n <= r[3] : r[1] === '<' ? n < r[2] : r[1] === '>' ? n > r[2] : Math.round(n) == r[2]);
      } else if (field === 'cat' || field === 'type') hit = v[field === 'cat' ? 'cat' : 'type'] === val;
      else {
        const hay = String(field === 'title' ? v.title : field === 'tag' ? v.tags : v.text + ' ' + v.tags).toLowerCase();
        if (!val.includes('*')) hit = hay.includes(val);
        else hit = rx('(^|[^\\p{L}\\p{N}])' + val.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[\\p{L}\\p{N}]*') + '($|[^\\p{L}\\p{N}])', 'u').test(hay);
      }
      return neg ? !hit : hit;
    };
    const toks = q.match(/-?(?:\w+:)?(?:"[^"]*"|\S+)/g) || [];
    const groups = [];
    toks.forEach((t, i) => { if (t === 'OR') return; if (toks[i - 1] === 'OR' && groups.length) groups.at(-1).push(t); else groups.push([t]); });
    return groups.every(g => g.some(test));
  }

  const POST = 'ytd-post-renderer, ytd-backstage-post-renderer, ytd-backstage-post-thread-renderer, ytm-backstage-post-renderer, ytm-backstage-post-thread-renderer, a[href*="/post/"]';
  function read(card) {
    const a = card.querySelector('a[href*="/watch?"], a[href*="/shorts/"]');
    if (card.matches('[is-post]') || card.querySelector(POST)) {
      const t = textOf(card), href = card.querySelector('a[href*="/post/"]')?.getAttribute('href') || t.slice(0, 80);
      return { href, title: t.split('\n')[0], text: t, type: 'post', cat: 'other', tags: '', secs: null, views: null, age: null, short: false };
    }
    if (!a) return null;
    const href = a.getAttribute('href');
    const text = textOf(card);
    const title = (card.querySelector('h3, #video-title, .media-item-headline')?.textContent || text.split('\n')[0] || '').trim();
    const d = text.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/m);
    const v = text.match(/([\d.,]+)\s*([KMB])?\s*views/i);
    const g = text.match(/(\d+)\s*(second|minute|month|mo|hour|day|week|year|s|m|h|d|w|y)s?\s+ago/i);
    const days = { second: 0, s: 0, minute: 0, m: 0, hour: .04, h: .04, day: 1, d: 1, week: 7, w: 7, month: 30, mo: 30, year: 365, y: 365 };
    return enrich({ href, title, text,
      short: href.includes('/shorts/'),
      secs: d ? (+d[1] || 0) * 3600 + +d[2] * 60 + +d[3] : null,
      views: v ? parseFloat(v[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[(v[2] || '').toUpperCase()] || 1) : null,
      age: g ? +g[1] * days[g[2].toLowerCase()] : null }, card);
  }
  const matches = (text, list) => list.split(',').map(w => w.trim()).filter(Boolean).filter(w =>
    rx('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu').test(text));
  const clamp = x => Math.max(-1, Math.min(1, x));

  function judge(v) {
    const good = matches(v.text, S.learnWords), bad = matches(v.text, S.badWords);
    let why = null;
    const levels = [lvl('type:' + v.type), lvl('cat:' + v.cat), (p => p === undefined ? '0' : p ? String(p / 25) : 'hide')(S.langs[api[v.id]?.lang || language(v.title)])];
    if (S.q && !matchQuery(v, S.q)) why = 'search';
    else if (levels.includes('hide')) why = 'type, category or language set to hide';
    else if (S.hideDistract && bad.length && !(S.rescue && good.length)) why = 'matched "' + bad[0] + '"';
    else if (S.min && v.secs !== null && v.secs < S.min * 60) why = 'under ' + S.min + ' min';
    else if (S.max && v.secs !== null && v.secs > S.max * 60) why = 'over ' + S.max + ' min';
    else if (S.show === 'new' && watched[v.id]) why = 'already watched';
    else if (S.show === 'watched' && !watched[v.id]) why = 'not watched yet';
    if (!dice.has(v.href)) dice.set(v.href, Math.random() * 2 - 1);
    const parts = {
      preference: levels.reduce((a, l) => a + (+l || 0), 0),
      learning: S.learn * Math.min(good.length, 2) / 2,
      distraction: -S.distract * Math.min(bad.length, 2) / 2,
      age: v.age === null ? 0 : S.fresh * clamp(1 - 2 * Math.log10(v.age + 1) / Math.log10(3650)),
      views: v.views === null ? 0 : S.popular * clamp((Math.log10(v.views + 1) - 5) / 2),
      length: v.secs === null ? 0 : S.length * clamp(Math.log((v.secs + 1) / 600) / Math.log(6)),
      wanted: 3 * Object.keys(S.boost).filter(w => has(v.text, w)).length,
      goals: 2 * (S.goals || '').split('\n').filter(g => g.split(/\s+/).some(w => w.length > 3 && has(v.text, w))).length,
      helped: helped[v.id] ? 3 : 0,
      surprise: S.surprise * dice.get(v.href) };
    const score = Object.values(parts).reduce((a, b) => a + b, 0);
    const note = Object.entries(parts).filter(([, n]) => Math.abs(n) >= .05)
      .map(([k, n]) => k + ' ' + (n > 0 ? '+' : '') + n.toFixed(1)).join(', ');
    const low = Object.entries(parts).find(([k, n]) => (S.mins[k] ?? '') !== '' && n < +S.mins[k]);
    if (!why && low) why = low[0] + ' below minimum';
    if (!why && S.minTotal !== '' && score < +S.minTotal) why = 'total score below ' + S.minTotal;
    return { why, score, label: 'Score ' + score.toFixed(1) + (note ? ' (' + note + ')' : '') };
  }

  const touched = new Set();
  function style(node, prop, val) {
    if (node.style.getPropertyValue(prop) !== val) node.style.setProperty(prop, val, prop === 'display' && val === 'none' ? 'important' : '');
    touched.add(node);
  }
  function reset() {
    touched.forEach(n => { n.style.removeProperty('order'); n.style.removeProperty('display'); n.style.removeProperty('flex-direction'); n.style.removeProperty('grid-template-columns'); n.style.removeProperty('grid-column'); });
    touched.clear(); mine.forEach(c => c.remove()); mine = []; homeSig = ''; home.remove();
    document.querySelectorAll('.fk-gridded').forEach(n => n.classList.remove('fk-gridded'));
    document.querySelectorAll('.fk-badge, .fk-chips').forEach(b => b.remove());
  }

  const ANY = CARD + ', yt-lockup-view-model';
  function keep(id, title, secs) {                  // toggle a video in the saved library
    if (saved[id]) delete saved[id];
    else saved[id] = { id, href: '/watch?v=' + id, title, secs, sub: secs ? clock(secs) : '', source: 'Saved' };
    store('fkSaved', saved); homeSig = ''; later();
  }
  const linkOf = c => c.querySelector('a[href*="/watch?"], a[href*="/shorts/"]');
  const label = id => queued[id] ? '✓ In lib feed' : saved[id] ? '✓ In library' : '+ Add to lib';
  function addButtons() {
    for (const card of document.querySelectorAll(ANY)) {
      if (card.parentElement.closest(ANY)) continue;
      const a = linkOf(card), id = a && vid(a.getAttribute('href'));
      let box = card.querySelector('.fk-add');
      if (!id) { box?.remove(); continue; }
      if (!box) {
        const tap = (text, run) => el('button', { textContent: text, onclick: e => { e.preventDefault(); e.stopPropagation(); run(); } });
        const pick = how => {                       // YouTube reuses cards, so read the link now
          const now = vid(linkOf(card).getAttribute('href')), v = read(card), x = { id: now, title: v?.title || now };
          if (how === 'remove') { if (saved[now]) keep(now); if (queued[now]) toggleQueue(x); }
          else {
            if (!saved[now]) keep(now, x.title, v?.secs ?? null);
            if (how === 'feed' ? !queued[now] : queued[now]) toggleQueue(x);
          }
          menu.hidden = true; main.textContent = label(now);
        };
        const main = tap('', () => pick(queued[vid(linkOf(card).getAttribute('href'))] ? 'lib' : 'feed'));
        const menu = el('span', { hidden: true }, tap('Lib feed + library', () => pick('feed')), tap('Library only', () => pick('lib')), tap('Remove', () => pick('remove')));
        card.append(box = el('div', { className: 'fk-add' }, main, tap('▾', () => menu.hidden = !menu.hidden), menu));
      }
      if (box.firstChild.textContent !== label(id)) box.firstChild.textContent = label(id);
    }
  }
  const CH = 'a[href^="/@"], a[href^="/channel/UC"]';
  const ROW = 'ytd-channel-renderer, ytm-channel-list-item-renderer, ytm-compact-channel-renderer';
  function chanButton(box, path) {
    let b = box.querySelector(':scope > .fk-ch');
    if (b && b.dataset.path !== path()) { b.remove(); b = null; }
    if (b || !path()) return;
    box.append(b = el('button', { className: 'fk-ch', textContent: '+ Channel to lib', onclick: async e => {
      e.preventDefault(); e.stopPropagation(); b.textContent = 'Adding…';
      await plug(path()); b.textContent = status.textContent;
    } }));
    b.dataset.path = path();
  }
  function addChannelButtons() {
    if (/^\/feed\/(subscriptions|channels)/.test(location.pathname))
      for (const c of document.querySelectorAll(ANY + ', ' + ROW))
        if (!c.parentElement.closest(ANY + ', ' + ROW)) chanButton(c, () => c.querySelector(CH)?.getAttribute('href'));
    const own = /^\/(@|channel\/)/.test(location.pathname);
    let float = document.querySelector('#fk-chan');
    if (!own) return float?.remove();
    if (!float) document.body.append(float = el('div', { id: 'fk-chan' }));
    chanButton(float, () => location.pathname);
  }
  function addCurrent() {
    const id = vid(location.href);
    if (!id) return say('Open a video first.');
    keep(id, document.title.replace(/^\(\d+\) | - YouTube$/g, ''), Math.round(document.querySelector('video')?.duration) || null);
    say(saved[id] ? 'Added to library.' : 'Removed from library.');
  }

  const parsed = new WeakMap(), pending = new Map();
  let writing = null;
  const flush = () => { writing = null; pending.forEach((x, k) => store(k, x)); pending.clear(); };
  const storeLater = (k, x) => { pending.set(k, x); writing ||= setTimeout(flush, 4000); };
  addEventListener('pagehide', flush);
  function apply() {
    addButtons(); addChannelButtons();
    if (noShorts() && location.pathname.startsWith('/shorts/')) return location.replace('/');
    const home = ['/', '/results'].includes(location.pathname);
    document.documentElement.classList.toggle('fk-on', home);
    document.documentElement.classList.toggle('fk-noshorts', home && noShorts());
    document.documentElement.classList.toggle('fk-noposts', home && lvl('type:post') === 'hide');
    if (!home && location.pathname !== '/watch') {
      drawHome();
      return reset();
    }
    const watching = location.pathname === '/watch';
    const root = watching ? document.querySelector('ytd-watch-next-secondary-results-renderer, ytm-single-column-watch-next-results-renderer, ytd-watch-flexy #related') : document;
    const unit = watching ? ANY : CARD;
    held.clear(); passing = 0;
    const groups = new Map(), shown = [], ids = new Set();
    for (const card of root?.querySelectorAll(unit) || []) {
      if (card.parentElement.closest(unit + ',' + SHELF)) { card.dataset.fk = 1; continue; }
      const sig = (card.querySelector('a[href]')?.getAttribute('href') || '') + card.textContent;
      let hit = parsed.get(card);
      if (hit?.sig !== sig || (S.apiKey && hit.v?.id && !api[hit.v.id])) parsed.set(card, hit = { sig, v: read(card) });
      const v = hit.v;
      if (!groups.has(card.parentElement)) groups.set(card.parentElement, []);
      const j = v ? judge(v) : null;
      if (v && !seen.has(v.href)) seen.set(v.href, seen.size);
      const dup = !watching && v?.id && ids.has(v.id);
      if (v?.id) ids.add(v.id);
      const hide = dup || (j?.why && !allowed.has(v.href));
      if (S.saveSeen && v?.id && !v.short) lib[v.id] ||= { href: '/watch?v=' + v.id, title: v.title, text: v.text, secs: v.secs, views: v.views, age: v.age, type: v.type, cat: v.cat, tags: v.tags };
      if (hide && !dup && j.why !== 'search') held.set(v.href, { title: v.title, why: j.why });
      style(card, 'display', hide ? 'none' : '');
      if (v && !hide && v.type !== 'post') passing++;
      const interest = v ? interestOf(v) : 'none';
      if (v) offered(v.id || v.href, { hidden: !!hide, kind: intent(v), topics: (hit.topics ||= topicsOf(v)).slice(0, 8), interest, title: v.title, type: v.type, category: v.cat, language: api[v.id]?.lang || language(v.title), seconds: v.secs ?? '' });
      card.dataset.fk = 1;
      let badge = card.querySelector('.fk-badge');
      if (j && S.badges && !watching) {
        if (!badge) card.append(badge = el('div', { className: 'fk-badge' }));
        if (badge.textContent !== j.label) badge.textContent = j.label;
      } else badge?.remove();
      // sort inside batches of 24 so videos don't jump around as you scroll
      const topics = v ? hit.topics ||= topicsOf(v) : [];
      if (!watching) chips(card, topics, v);
      const item = { card, dup, topics, kind: v ? intent(v) : '', text: v ? v.text + ' ' + (tagCache[v.id] || []).join(' ') : '', href: v?.href, title: v?.title, interest, score: j ? j.score : -999 };
      groups.get(card.parentElement).push(item);
      if (v && !hide && v.type !== 'post' && (watching || location.pathname === '/')) shown.push(item);
    }
    limitInterests(shown);
    dialTopics(shown); readTags();
    if (S.pieOn) {
      const total = Object.keys(INTENTS).reduce((a, k) => a + (S.pie[k] ?? 25), 0) || 1;
      for (const k of Object.keys(INTENTS)) {
        const mineOf = shown.filter(x => x.card.style.display !== 'none' && x.kind === k).sort((a, b) => b.score - a.score);
        mineOf.slice(Math.round((S.pie[k] ?? 25) / total * shown.length)).forEach(x => {
          if (allowed.has(x.href)) return;
          style(x.card, 'display', 'none'); passing--;
          held.set(x.href, { title: x.title, why: 'over the pie share for ' + k });
        });
      }
    }
    for (const list of groups.values()) for (const x of list) {   // what was shown stays shown
      if (!x.href || x.dup || allowed.has(x.href)) continue;
      const now = x.card.style.display === 'none' ? held.get(x.href)?.why || 'filtered' : '';
      if (!decided.has(x.href)) { decided.set(x.href, now); continue; }
      const was = decided.get(x.href);
      if (!was === !now) continue;
      style(x.card, 'display', was ? 'none' : ''); passing += was ? -1 : 1;
      if (was) held.set(x.href, { title: x.title, why: was }); else held.delete(x.href);
    }
    if (location.pathname === '/' && !found && groups.size) footer([...groups.keys()][0]); else tail.remove();
    for (const [parent, list] of groups) {
      if (location.pathname === '/') parent.classList.toggle('fk-gridded', S.view === 'grid');
      if (!parent.classList.contains('fk-gridded') && !/flex|grid/.test(getComputedStyle(parent).display)) { style(parent, 'display', 'flex'); style(parent, 'flex-direction', 'column'); }
      // placed videos stay put; only new arrivals are ranked, after them
      list.filter(x => x.href && !place.has(x.href)).sort((a, b) => b.score - a.score).forEach(x => place.set(x.href, next++));
      list.forEach(x => style(x.card, 'order', String(x.href ? place.get(x.href) * 1000 : 1e8)));
      const cards = new Set(list.map(x => x.card));
      for (const child of parent.children) if (!cards.has(child) && child !== tail && !child.matches('.fk-card')) style(child, 'order', '1000000000');  // keep the loader last
    }
    document.querySelectorAll(SHELF).forEach(s =>
      style(s, 'display', (noShorts() && s.querySelector('a[href*="/shorts/"]')) ||
        (lvl('type:post') === 'hide' && s.querySelector('[is-post], ' + POST)) ||
        (S.mix['type:survey'] === 'hide' && s.querySelector('ytd-inline-survey-renderer, ytm-inline-survey-renderer')) ||
        (S.mix['type:games'] === 'hide' && s.querySelector('ytd-mini-game-card-view-model, a[href*="/playables"]')) ? 'none' : ''));
    document.querySelectorAll(SHELF).forEach(shelf => shelf.querySelectorAll('a[href*="/shorts/"]').forEach(a => {
      const id = vid(a.getAttribute('href')), title = a.title || a.textContent.trim();
      if (id) offered(id, { title, type: 'short', category: 'other', language: title ? language(title) : 'unknown', seconds: '' });
    }));
    Object.keys(lib).slice(0, -500).forEach(k => delete lib[k]);
    storeLater('fkLib', lib); Object.keys(stats).slice(0, -3000).forEach(k => delete stats[k]); storeLater('fkStats2', stats); askApi();
    drawHeld();
    drawHome();
    panel.firstChild.dataset.state = passing + ' shown, ' + held.size + ' hidden';
    settled();
  }

  const words = getJSON('fkWords'), asked = new Set();
  function keywords(t) {                            // the topic's name, plus what Wikipedia files under it
    if (!words[t] && !asked.has(t)) {
      asked.add(t);
      wiki('list=categorymembers&cmlimit=300&cmtype=subcat|page&cmtitle=' + encodeURIComponent('Category:' + t)).then(q => {
        words[t] = q.categorymembers.map(x => x.title.replace(/^Category:| \(.*\)$/g, '')); store('fkWords', words); later();
      }).catch(() => {});
    }
    return [t, ...(words[t] || [])].filter(w => w.length > 3);
  }
  const interestCache = new Map();
  function interestOf(v) {
    const key = v.href + '|' + Object.keys(S.ints).map(t => t + (words[t]?.length || 0)).join();
    if (!interestCache.has(key)) interestCache.set(key, findInterest(v));
    return interestCache.get(key);
  }
  function findInterest(v) {
    if (S.ints[pool[v.id]?.topic] !== undefined) return pool[v.id].topic;
    const text = v.title + ' ' + v.tags;
    return Object.keys(S.ints).find(t => matches(text, keywords(t).map(w => w.replace(/,/g, ' ')).join(','))) || 'none';
  }
  function limitInterests(items) {                  // keep the best-scoring ones up to each share
    if (!S.limit) return;
    const total = items.length;
    for (const [t, share] of Object.entries(S.ints))
      items.filter(x => x.interest === t).sort((a, b) => b.score - a.score).slice(Math.round(share / 100 * total)).forEach(x => {
        if (allowed.has(x.href)) return;
        style(x.card, 'display', 'none'); passing--;
        held.set(x.href, { title: x.title, why: 'over the ' + share + '% share for ' + t });
      });
  }

  // topics actually present in the feed: words from titles and channel names, plus tags if you allow it
  const STOP = new Set('the and for with this that you your how what why when who from are was were not new all one can will have has had just like more most than into about over after before video videos official full part ever best worst top views view ago day days week weeks month months year years hour hours minute minutes subscribers verified watching live here there need know good real look watch find show every always never where which some many much other first last next new possible very makes making thing things actually really only been its his her they them our out get got make made does did score'.split(' '));
  const tagCache = getJSON('fkTags'), queue = new Set(), dialBox = el('div');
  let reading = false;
  function topicsOf(v) {
    const lines = v.text.split('\n').filter(l => !/\bviews\b|\bago$|^[\d:. •|]+$/i.test(l));
    const words = [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(lines.join(' '))].filter(w => w.isWordLike).map(w => w.segment)
      .filter(w => !/^\d/.test(w) && (w.length >= 4 || /^\p{Lu}{2,3}$/u.test(w) || (w.length >= 2 && !/\p{Script=Latin}/u.test(w)))).map(w => w.toLowerCase()).filter(w => !STOP.has(w));
    if (S.readTags && v.id && !tagCache[v.id]) queue.add(v.id);
    return [...new Set([...(tagCache[v.id] || []), ...words])];
  }
  async function readTags() {                       // one page at a time, to stay gentle
    if (reading || !S.readTags) return;
    reading = true;
    for (const id of queue) {
      try {
        const html = (await (await fetch('/watch?v=' + id)).text()).replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
        tagCache[id] = JSON.parse(html.match(/"keywords":(\[.*?\])/)?.[1] || '[]').slice(0, 10).map(t => t.toLowerCase());
      } catch { tagCache[id] = []; }
      queue.delete(id); store('fkTags', tagCache); later();
      await new Promise(r => setTimeout(r, 1200));
    }
    reading = false;
  }
  const alias = getJSON('fkAlias');
  const whole = (text, w) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(w) ? text.toLowerCase().includes(w)
    : rx('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}\\p{N}])', 'iu').test(text);
  const has = (text, t) => [t, ...(alias[t] || [])].some(w => whole(text, w));
  const tried = new Set();
  function translate(t) {                           // so "chess" also blocks the word in other languages
    if (tried.has(t)) return;
    tried.add(t);
    const keep = ['ar', 'fr', 'es', 'de', 'ru', 'tr', 'hi', 'ja', 'zh', 'pt', 'it', ...Object.keys(S.langs).map(l => LANG[l])];
    wiki('prop=langlinks&lllimit=500&redirects=1&titles=' + encodeURIComponent(t[0].toUpperCase() + t.slice(1))).then(q => {
      alias[t] = [...(alias[t] || []), ...(Object.values(q.pages)[0].langlinks || []).filter(x => keep.includes(x.lang)).map(x => x['*'].toLowerCase()).filter(w => w.length > 1)];
      store('fkAlias', alias); later();
    }).catch(() => {});
  }
  function turnDown(t, value) { veil(); if (value >= 100) delete S.dial[t]; else { S.dial[t] = value; translate(t); } save(); homeSig = ''; refresh(); later(); }
  function rate(t, how) {                           // more, normal, less or block
    delete S.boost[t];
    if (how === 'more') { S.boost[t] = 1; delete S.dial[t]; translate(t); save(); homeSig = ''; dialSig = ''; refresh(); later(); }
    else { dialSig = ''; turnDown(t, how === 'less' ? 50 : how === 'block' ? 0 : 100); }
  }
  const vibeBox = el('div');
  function mixWord(t) {
    S.vibe = S.vibe.includes(t) ? S.vibe.filter(x => x !== t) : [...S.vibe, t];
    save(); drawVibe();
  }
  function drawVibe() {
    vibeBox.replaceChildren(el('b', { textContent: S.vibe.length ? 'Your word mix: ' : 'Tap + under videos to build a word mix.' }),
      ...S.vibe.map(t => el('button', { textContent: t + ' ×', onclick: () => mixWord(t) })),
      ...(S.vibe.length ? [el('button', { textContent: 'Search this vibe', onclick: vibeSearch })] : []));
  }
  const vibeSearch = (...a) => busy('Searching YouTube…', () => vibeSearch_(...a));
  async function vibeSearch_() {                     // all the words together, then in pairs
    const w = S.vibe, queries = [w.join(' '), ...w.flatMap((a, i) => w.slice(i + 1).map(b => a + ' ' + b))].slice(0, 6);
    if (w.length === 1) queries.push(w[0] + ' explained');
    const got = new Map();
    for (const q of queries) {
      say('Searching: ' + q);
      try {
        (await search(q, '')).map(rank).forEach((x, pos) => {
          if (x.why || (S.hideDistract && matches(x.title, S.badWords).length)) return;
          got.set(x.id, { ...x, score: 3 * w.filter(t => has(x.title, t)).length + Math.max(0, 10 - pos) / 5 });
        });
      } catch (e) { say('Problem: ' + e.message); }
      await sleep(800);
    }
    if (got.size) { say(got.size + ' videos for your mix'); show('Word mix', [...got.values()].sort((a, b) => b.score - a.score)); }
  }
  function chips(card, topics, v) {                    // tap a word under a video to switch that topic off
    let box = card.querySelector('.fk-chips');
    const long = v?.id && v.secs > 90, sig = S.badges ? topics.slice(0, 3).join('|') + long + (v?.id || '') : '';
    if (box?.dataset.sig === sig) return;
    box?.remove();
    if (!sig) return;
    const tap = (textContent, run) => el('button', { textContent, onclick: e => { e.preventDefault(); e.stopPropagation(); run(); } });
    box = el('div', { className: 'fk-chips' }, ...topics.slice(0, 3).map(t => el('span', {},
      tap('+ ' + t, () => { rate(t, 'more'); if (!S.vibe.includes(t)) mixWord(t); }), tap('⊘', () => rate(t, 'block')))),
      ...(v?.id ? [tap('Channel', () => goChannel({ id: v.id }))] : []), ...(long ? [tap('▶ Chapters', () => reel(v.id))] : []));
    box.dataset.sig = sig;
    card.append(box);
  }
  let dialSig = '';
  function dialTopics(items) {
    const count = {};
    items.forEach(x => x.topics.forEach(t => count[t] = (count[t] || 0) + 1));
    for (const w of Object.keys(count)) {
      const one = [w.slice(0, -1), w.slice(0, -2)].find((b, i) => w.endsWith(i ? 'es' : 's') && b.length > 3 && count[b]);
      if (one) { count[one] += count[w]; delete count[w]; alias[one] = [...new Set([...(alias[one] || []), w])]; }
    }
    for (const g of Object.values(alias)) g.forEach(w => delete count[w]);
    for (const [t, keep] of Object.entries(S.dial)) {
      const hits = items.filter(x => has(x.text, t)).sort((a, b) => b.score - a.score);
      count[t] = hits.length;
      hits.slice(Math.round(keep / 100 * hits.length)).forEach(x => {
        if (allowed.has(x.href) || x.card.style.display === 'none') return;
        style(x.card, 'display', 'none'); passing--;
        held.set(x.href, { title: x.title, why: 'topic "' + t + '" set to ' + keep + '%' });
      });
    }
    const list = [...new Set([...Object.keys(S.dial), ...Object.keys(count).sort((a, b) => count[b] - count[a])])].slice(0, 250);
    const sig = JSON.stringify([list.map(t => [t, count[t]]), S.dial, S.boost]);
    if (sig === dialSig || dialBox.contains(document.activeElement)) return;
    dialSig = sig;
    dialBox.replaceChildren(...list.map(t => {
      const sel = el('select', { onchange: () => { sel.blur(); rate(t, sel.value); } }, ...['more', 'normal', 'less', 'block'].map(value => el('option', { value, textContent: value })));
      sel.value = S.boost[t] ? 'more' : S.dial[t] === 0 ? 'block' : S.dial[t] < 100 ? 'less' : 'normal';
      return el('div', { className: 'fk-word' }, el('span', { textContent: t + (alias[t]?.length ? ' +' + alias[t].length : '') + ' (' + (count[t] || 0) + ')' }), el('button', { textContent: '+ mix', onclick: () => mixWord(t) }), sel);
    }));
  }

  const veilBox = el('div', { id: 'fk-load', hidden: true }, el('i'), el('span', { textContent: 'Arranging your feed…' }));
  let veilCap = null, veilQuiet = null, veiled = false;
  const unveil = () => { clearTimeout(veilCap); veilCap = null; veilBox.hidden = true; };
  function veil() {
    if (veiled || location.pathname !== '/') return;
    veiled = true;
    veilBox.hidden = false;
    veilCap ||= setTimeout(unveil, 8000);
  }
  function settled() { if (!working && !veilBox.hidden && (passing >= 4 || starved)) { clearTimeout(veilQuiet); veilQuiet = setTimeout(unveil, 800); } }
  const tail = el('div', { id: 'fk-tail' });
  let starved = false, mark0 = { shown: 0, held: 0 }, tailSig = '';
  function footer(parent) {                         // end of the feed: spinner, or why nothing is coming
    if (passing > mark0.shown || held.size < mark0.held) { mark0 = { shown: passing, held: held.size }; starved = false; }
    else if (held.size - mark0.held >= 30) starved = true;
    parent.classList.toggle('fk-stop', starved);    // stop YouTube loading endlessly
    if (tail.parentElement !== parent) parent.append(tail);
    const why = {};
    held.forEach(h => why[h.why] = (why[h.why] || 0) + 1);
    const top = Object.entries(why).sort((a, b) => b[1] - a[1])[0];
    const sig = starved ? held.size + top?.[0] : 'busy';
    if (sig === tailSig) return;
    tailSig = sig;
    tail.replaceChildren(...(starved ? [
      el('p', { textContent: 'Your settings are hiding almost everything. Most common reason: ' + (top ? top[0] + ' (' + top[1] + ' videos)' : 'unknown') + '.' }),
      btn('Show the hidden videos', () => { held.forEach((h, k) => allowed.add(k)); decided.clear(); starved = false; mark0 = { shown: 0, held: 0 }; apply(); }),
      btn('Keep looking', () => { starved = false; mark0 = { shown: passing, held: held.size }; apply(); })
    ] : [el('i'), el('span', { textContent: 'Finding more videos…' })]));
  }

  let timer = null;
  const later = () => { if (timer) return; panel.firstChild.dataset.state = 'sorting…'; timer = setTimeout(() => { timer = null; apply(); }, 250); };

  let heldSig = '';
  const heldTitle = el('summary'), heldList = el('ul');
  function drawHeld() {
    { const t = 'Held back (' + held.size + ')'; if (heldTitle.textContent !== t) heldTitle.textContent = t; }
    const sig = JSON.stringify([...held]);
    if (sig === heldSig) return;
    heldSig = sig;
    heldList.replaceChildren(...[...held].map(([href, h]) => el('li', {},
      el('a', { href, target: '_blank', textContent: h.title }), ' ' + h.why + ' ',
      el('button', { textContent: 'Show in feed', onclick: () => { allowed.add(href); apply(); } }))));
  }

  const body = el('div', { className: 'fk-body' });
  const set = () => { save(); refresh(); starved = false; mark0 = { shown: 0, held: 0 }; later(); };
  function slider(key, label, min, max, part) {
    const out = el('output', { textContent: S[key] });
    const input = el('input', { type: 'range', min, max, value: S[key], oninput: () => { S[key] = +input.value; out.textContent = input.value; set(); } });
    const floor = el('input', { type: 'number', step: 0.5, placeholder: 'min', title: 'Lowest score allowed from this knob', value: S.mins[part] ?? '',
      onchange: () => { S.mins = { ...S.mins, [part]: floor.value }; set(); } });
    return el('div', { className: 'fk-knob' }, el('label', {}, label + ' ', out, input), floor);
  }
  function field(key, label, tag = 'input', type) {
    const input = el(tag, { onchange: () => { S[key] = type === 'checkbox' ? input.checked : type === 'number' && input.value !== '' ? +input.value : input.value; set(); } });
    if (type) input.type = type;
    if (type === 'checkbox') input.checked = S[key]; else input.value = S[key];
    return el('label', {}, label + ' ', input);
  }
  const status = el('p'), say = t => { status.textContent = t; if (working) veilBox.lastChild.textContent = t; };
  let working = false;
  const busy = async (msg, run) => {
    if (working) return;
    working = true; clearTimeout(veilCap); veilCap = null; view.hidden = true; veilBox.hidden = false; say(msg);
    try { await run(); } finally { working = false; unveil(); }
  };
  const view = el('div', { id: 'fk-view', hidden: true });
  let found = JSON.parse(sessionStorage.getItem('fkFound') || 'null');
  function show(title, list) {
    found = list ? { title, list } : null; shelf = [];
    sessionStorage.setItem('fkFound', JSON.stringify(found));
    view.hidden = true; homeSig = '';
    if (location.pathname !== '/') location.href = '/'; else apply();
  }
  const clock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  async function chapters(id) {                     // from the description's time stamps
    const html = (await (await fetch('/watch?v=' + id)).text()).replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    const str = re => { const m = html.match(re); try { return m ? JSON.parse('"' + m[1] + '"') : ''; } catch { return ''; } };
    const list = [...str(/"shortDescription":"((?:\\.|[^"\\])*)"/).matchAll(/^[\s\-–•*▶(\[]*((?:\d+:)?\d{1,2}:\d{2})[\s\-–—:|.)\]]+(.+)$/gm)]
      .map(m => ({ at: m[1].split(':').reduce((a, n) => a * 60 + +n, 0), title: m[2] }));
    return { name: str(/"videoDetails":\{.*?"title":"((?:\\.|[^"\\])*)"/), list: list.length > 1 ? list : [] };
  }
  const stage = el('div', { id: 'fk-reel', hidden: true });
  let move = null, hear = null;
  function close() {
    stage.hidden = true; stage.replaceChildren(); move = hear = null;
    if (!view.hidden && view.querySelector('.fk-lib')) openLibrary();
  }
  function play(list, showToc = false) {            // swipeable player: each video runs until you swipe or it ends
    let i = 0, from = null, state = -1, ready = false, turn = 0, now = 0, acked = false, ch = [];
    const frame = el('iframe', { allow: 'autoplay; fullscreen; encrypted-media' });
    const post = m => frame.contentWindow?.postMessage(m, '*');
    const send = (func, ...args) => post(JSON.stringify({ event: 'command', func, args, id: 'fk' }));
    const speed = () => { const r = S.rate || 1; post({ fkRate: r }); if (!acked || r <= 2) send('setPlaybackRate', Math.min(2, r)); };
    const title = el('b'), sub = el('small'), count = el('span'), note = el('small'), tick = el('b');
    const sec = () => tick.textContent = S.secs ? Math.floor(now) + ' s' : '';
    const pad = el('div', { className: 'fk-pad' }), toc = el('div', { className: 'fk-toc', hidden: !showToc });
    const add = btn('', () => { const x = list[i]; keep(x.id, x.title, x.full ?? null); add.textContent = saved[x.id] ? '✓ Saved' : 'Save permanently'; });
    const wait = btn('', () => { toggleQueue(list[i]); wait.textContent = waitLabel(list[i].id); });
    const open = el('a', { textContent: 'Full video', onclick: () => close() });
    const drawToc = () => toc.replaceChildren(btn('× Close list', () => toc.hidden = true), ...(ch.length ? ch.map((c, n) => {
      const row = el('button', { className: 'fk-chapter', textContent: (n + 1) + '. ' + c.title + '  ' + clock(c.at), onclick: () => { send('seekTo', c.at, true); send('playVideo'); toc.hidden = true; } });
      row.setAttribute('aria-current', now >= c.at && !(now >= ch[n + 1]?.at));
      return row;
    }) : [el('p', { textContent: 'This video has no chapters.' })]));
    const show = async () => {
      const x = list[i], mine = ++turn;
      send('pauseVideo'); ch = []; state = -1;
      title.textContent = x.title || 'Loading…'; sub.textContent = x.sub || ''; count.textContent = (i + 1) + ' / ' + list.length;
      add.textContent = saved[x.id] ? '✓ Saved' : 'Save permanently'; wait.textContent = waitLabel(x.id);
      let info = { list: [] };
      try { info = await chapters(x.id); } catch {}
      if (mine !== turn || !frame.isConnected) return;
      ch = info.list; x.title ||= info.name; title.textContent = x.title; seenIt(x.id);
      const pick = x.random && ch.length ? ch[Math.floor(Math.random() * ch.length)] : null, at = now = pick?.at || 0;
      sub.textContent = [pick?.title, x.sub].filter(Boolean).join(' · ');
      open.href = '/watch?v=' + x.id + '&t=' + at + 's'; drawToc();
      if (ready) send('loadVideoById', { videoId: x.id, startSeconds: at });
      else frame.src = 'https://www.youtube.com/embed/' + x.id + '?autoplay=1&playsinline=1&controls=0&enablejsapi=1&origin=' + location.origin + '&start=' + at;
    };
    move = d => { i = (i + d + list.length) % list.length; toc.hidden = true; show(); };
    hear = e => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.fkRateOk) { acked = true; note.textContent = ''; return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!ready) { ready = true; send('addEventListener', 'onError'); }
      if (m.event === 'onError') return list.length > 1 && move(1);
      if (m.info?.currentTime !== undefined) { now = m.info.currentTime; sec(); }
      const st = m.info?.playerState;
      if (st === undefined) return;
      const ended = st === 0 && state > 0;
      state = st;
      if (st === 1 && (S.rate || 1) !== 1) speed();
      if (ended) { delete queued[list[i].id]; store('fkQueue', queued); if (list.length > 1) move(1); }
    };
    frame.onload = () => post(JSON.stringify({ event: 'listening', id: 'fk' }));
    pad.onpointerdown = e => { from = e; pad.setPointerCapture(e.pointerId); };
    pad.onpointerup = e => {
      if (!from) return;
      const d = S.sideways ? from.clientX - e.clientX : from.clientY - e.clientY; from = null;
      if (Math.abs(d) > 40) move(Math.sign(d));
      else send(state === 1 ? 'pauseVideo' : 'playVideo');
    };
    let last = 0;
    pad.onwheel = e => { e.preventDefault(); if (Date.now() - last > 500 && Math.abs(e.deltaY) > 20) { last = Date.now(); move(Math.sign(e.deltaY)); } };
    const rates = el('select', { onchange: () => {
      S.rate = +rates.value; save(); speed(); note.textContent = '';
      setTimeout(() => { if (S.rate > 2 && !acked) note.textContent = 'max 2x here'; }, 1500);
    } }, ...[0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4].map(r => el('option', { value: r, textContent: r + '×' })));
    rates.value = S.rate || 1;
    const seek = d => send('seekTo', Math.max(0, now + d), true);
    stage.replaceChildren(el('div', { className: 'fk-screen' }, frame, pad),
      el('div', { className: 'fk-top' }, btn('×', close), count, btn('Library', () => { close(); openLibrary(); }),
        tick, btn('⏱ on/off', () => { S.secs = !S.secs; save(); sec(); }), btn('↕ / ↔', () => { S.sideways = !S.sideways; save(); })),
      el('div', { className: 'fk-info' }, title, sub, el('small', { textContent: 'Smart slicing points: coming soon' }),
        el('div', {}, btn('☰ Chapters', () => { drawToc(); toc.hidden = !toc.hidden; }), btn('« 10s', () => seek(-10)), rates, btn('10s »', () => seek(10)), note),
        el('div', {}, wait, add, btn('It helped me', () => mark(helped, 'fkHelped', list[i])), btn('Quiz me later', () => mark(quiz, 'fkQuiz', list[i])), open)), toc);
    stage.hidden = false; show();
  }
  const reel = id => play([{ id }], true);          // one video with its chapter list
  function libraryFeed(start) {                     // the queue first, then random videos at random chapters
    const all = everything().filter(x => !S.off[x.source]), by = Object.fromEntries(all.map(x => [x.id, x]));
    const item = (x, random) => ({ id: x.id, title: x.title, full: x.secs ?? null, random });
    const ok = x => saved[x.id] || (!(S.hideDistract && matches(x.title, S.badWords).length) && !Object.keys(S.dial).some(t => S.dial[t] === 0 && has(x.title, t)));
    let list = [...shuffle(all.filter(x => saved[x.id])), ...shuffle(all.filter(x => !saved[x.id] && ok(x)))].map(x => item(x, true));
    if (by[start]) list = [item(by[start], true), ...list.filter(x => x.id !== start)];
    if (!list.length) return say('Your library is empty. Tap "+ Add to lib" on a video.');
    play(list);
  }
  addEventListener('message', e => hear?.(e));
  addEventListener('keydown', e => {
    if (stage.hidden) return;
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!d && e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (d) move?.(d); else close();
  }, true);
  function showParts() {
    const here = location.pathname === '/watch' && vid(location.href);
    if (here) reel(here); else say('Tap ▶ Chapters under a long video.');
  }
  addEventListener('timeupdate', e => {             // stop when the chosen part ends
    const [id, end] = JSON.parse(sessionStorage.getItem('fkEnd') || '[]');
    if (location.pathname === '/watch' && e.target.currentTime > 30) seenIt(vid(location.href));
    if (id && vid(location.href) === id && e.target.currentTime >= end) { sessionStorage.removeItem('fkEnd'); e.target.pause(); }
  }, true);
  let scroller = null;
  function autoScroll() {
    if (scroller) { clearInterval(scroller); scroller = null; return say('Stopped.'); }
    let n = 0;
    scroller = setInterval(() => {
      const got = passing;
      if (got >= S.goal || n >= S.scrolls) { clearInterval(scroller); scroller = null; scrollTo(0, 0); return say('Done: ' + got + ' matching videos.'); }
      scrollTo(0, document.documentElement.scrollHeight);
      say('Scroll ' + ++n + ' of ' + S.scrolls + ': ' + got + ' of ' + S.goal);
    }, 2500);
  }
  const btn = (textContent, onclick) => el('button', { textContent, onclick });
  function mark(map, key, x) {
    if (!x?.id) return say('Open a video first.');
    map[x.id] = { title: x.title }; store(key, map); say('Saved: ' + x.title);
  }
  const current = () => ({ id: location.pathname === '/watch' && vid(location.href), title: document.title.replace(/^\(\d+\) | - YouTube$/g, '') });
  const link = id => 'https://www.youtube.com/watch?v=' + id;
  function exportQuiz() {                           // Anki: File > Import, tab separated
    const rows = Object.entries(quiz).map(([id, x]) => 'What is the main idea of: ' + x.title.replace(/\s+/g, ' ') + '?\t' + link(id));
    if (!rows.length) return say('Nothing queued yet.');
    download('youtube-quiz.txt', rows.join('\n'));
  }
  async function copyResults() {
    const rows = (found?.list || libraryList()).map(x => x.title + ' | ' + link(x.id));
    try { await navigator.clipboard.writeText('Which of these videos should I watch first, and why?\n' + rows.join('\n')); say(rows.length + ' results copied. Paste them into any AI.'); }
    catch { download('youtube-results.txt', rows.join('\n')); }
  }
  const askAI = prompt => new Promise((ok, fail) => GM_xmlhttpRequest({ method: 'POST', url: 'https://api.anthropic.com/v1/messages',
    headers: { 'content-type': 'application/json', 'x-api-key': S.aiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    data: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 1000, messages: [{ role: 'user', content: prompt }] }),
    onload: r => { try { if (r.status !== 200) throw new Error('AI answered ' + r.status); ok(JSON.parse(r.responseText).content.find(c => c.type === 'text').text); } catch (e) { fail(e); } },
    onerror: () => fail(new Error('No connection to the AI')) }));
  async function vagueSearch(problem) {
    if (!S.aiKey) return say('Add an AI key in Settings first.');
    if (!problem.trim()) return say('Describe the problem first.');
    say('Asking the AI…');
    try {
      const queries = (await askAI('Write 4 short YouTube search queries, one per line, no numbering, that would help with this problem: ' + problem)).split('\n').map(q => q.trim()).filter(Boolean).slice(0, 4);
      const got = new Map();
      for (const q of queries) { say('Searching: ' + q); (await search(q, '')).map(rank).filter(x => !x.why).forEach(x => got.set(x.id, x)); await sleep(800); }
      if (!got.size) return say('No videos matched.');
      say(got.size + ' videos found'); show(problem, [...got.values()].sort((a, b) => b.score - a.score));
    } catch (e) { say('Problem: ' + e.message); }
  }
  // NOT BUILT, on purpose (kept here so the ideas are not lost)
  // - Parts from transcripts: would cut videos that have no chapters at real topic changes.
  //   Needs each video's transcript (no official API for other people's videos) plus an AI to find the breaks.
  //   Today reel() relies on the chapters written in the description.
  // - "It helped me" ranking by real learning (quiz results feeding back into the score): needs quiz answers
  //   recorded over time. Today helped[] adds a flat +3 and Quiz exports to Anki.
  // Dropped: "Android app / NewPipe version" (the Firefox extension covers Android) and
  // "Custom screens and UI" (the Layout section covers it).

  // Imitate a target feed: paste titles from the feed you want; its most repeated words get boosted.
  const target = el('textarea', { placeholder: 'Paste video titles from the feed you want, one per line' });
  function imitate() {
    const lines = target.value.split('\n').filter(l => l.trim()), count = {};
    lines.forEach(l => topicsOf({ text: l }).forEach(w => count[w] = (count[w] || 0) + 1));
    const top = Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 8);
    if (!top.length) return say('Paste a few titles first.');
    top.forEach(w => S.boost[w] = 1);
    S.vibe = top.slice(0, 4); save(); drawVibe(); dialSig = ''; homeSig = ''; set();
    say('Boosting: ' + top.join(', ') + '. Use "Search this vibe" to fetch more.');
  }

  // Test scorecard: tick what you actually want among the first 30 videos; results are kept over time.
  const scores = load('fkScores', []);
  function scorecard() {
    const list = [...document.querySelectorAll(CARD + ', .fk-card')]
      .filter(c => c.style.display !== 'none' && !c.parentElement.closest(CARD + ',' + SHELF))
      .sort((a, b) => a.style.order - b.style.order)
      .map(c => c.matches('.fk-card') ? c.querySelector('b')?.textContent : read(c)?.title).filter(Boolean).slice(0, 30);
    const ticks = list.map(() => el('input', { type: 'checkbox' }));
    const past = () => scores.slice(-10).reverse().map(x => el('div', { textContent: x.date + ': ' + x.wanted + ' of ' + x.total + ' wanted (' + Math.round(100 * x.wanted / x.total) + '%)' }));
    const history = el('div', {}, ...past());
    const done = btn('Save score', () => {
      if (!list.length) return;
      scores.push({ date: new Date().toLocaleString(), wanted: ticks.filter(t => t.checked).length, total: list.length });
      store('fkScores', scores); history.replaceChildren(...past()); done.disabled = true;
    });
    view.hidden = false;
    view.replaceChildren(btn('Close', () => view.hidden = true), el('h2', { textContent: 'Test scorecard' }),
      el('p', { textContent: list.length ? 'Tick the videos you would choose to watch.' : 'Open your home page first.' }),
      ...list.map((t, i) => el('label', {}, ticks[i], ' ' + (i + 1) + '. ' + t)), done, history);
  }
  const section = (name, ...kids) => el('details', {}, el('summary', { textContent: name }), ...kids);
  const picks = keys => keys.map(key => {
    const sel = el('select', { onchange: () => { S.mix[key] = sel.value; set(); } },
      ...[['0', 'normal'], ['4', 'more'], ['-4', 'less'], ['hide', 'hide']].map(([value, textContent]) => el('option', { value, textContent })));
    sel.value = lvl(key);
    return el('label', { className: 'fk-pick' }, key.split(':')[1], sel);
  });
  const region = el('select', { onchange: () => { S.region = region.value; save(); if (region.value) location.href = '/?gl=' + region.value + '&persist_gl=1'; } },
    ...['', 'US', 'GB', 'DE', 'FR', 'ES', 'EG', 'SA', 'MA', 'DZ', 'IN', 'JP', 'KR', 'BR'].map(x => el('option', { value: x, textContent: x || 'unchanged' })));
  region.value = S.region;
  const names = type => { const dn = new Intl.DisplayNames(['en'], { type, fallback: 'none' }), az = [...'abcdefghijklmnopqrstuvwxyz'], out = {};
    for (const a of az) for (const b of az) { const code = type === 'region' ? (a + b).toUpperCase() : a + b; try { const n = dn.of(code); if (n) out[n] ??= code; } catch {} }
    return out; };
  const LANG = names('language'), REG = names('region');
  function adder(label, options, add) {             // a searchable list, like a translator's
    const list = el('div', { className: 'fk-list' });
    const draw = q => list.replaceChildren(...Object.keys(options).sort().filter(n => n.toLowerCase().includes(q)).map(n => btn(n, () => { add(n); box.open = false; })));
    const box = section('+ ' + label, el('input', { placeholder: 'Search', oninput: e => draw(e.target.value.toLowerCase()) }), list);
    draw('');
    return box;
  }
  const langBox = el('div'), intBox = el('div'), regBox = el('div');
  function shares(box, key) {
    const total = Object.values(S[key]).reduce((a, b) => a + b, 0) || 1;
    box.replaceChildren(...Object.entries(S[key]).map(([name, value]) => {
      const input = el('input', { type: 'range', min: 0, max: 100, value, onchange: () => { S[key][name] = +input.value; set(); shares(box, key); } });
      return el('div', {}, name + ': ' + (key === 'ints' ? 'up to ' + value + '% of YouTube feed, ' + Math.round(100 * value / total) + '% of library' : value + '%'), btn('×', () => { delete S[key][name]; set(); shares(box, key); }), input);
    }));
  }
  function drawPickers() {
    shares(langBox, 'langs'); shares(intBox, 'ints');
    regBox.replaceChildren(...S.regions.map(n => el('div', { className: 'fk-pick' }, n,
      btn('Use for home', () => { location.href = '/?gl=' + REG[n] + '&persist_gl=1'; }),
      btn('×', () => { S.regions = S.regions.filter(x => x !== n); save(); drawPickers(); }))));
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function search(q, gl, end = 'search', body) {
    const res = await fetch(location.origin + '/youtubei/v1/' + end + '?prettyPrint=false', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...(body || { query: q }), context: { client: { clientName: 'WEB', clientVersion: '2.20261201.00.00', hl: 'en', ...(gl && { gl }) } } }) });
    if (!res.ok) throw new Error('YouTube search answered ' + res.status);
    const out = [];
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      const r = o.videoRenderer || o.compactVideoRenderer || o.videoWithContextRenderer, l = o.lockupViewModel;
      if (r?.videoId) out.push({ id: r.videoId, title: (r.title || r.headline)?.runs?.[0]?.text || r.title?.simpleText || '', by: r.ownerText?.runs?.[0]?.text || '', len: r.lengthText?.simpleText || '', views: r.viewCountText?.simpleText || '', when: r.publishedTimeText?.simpleText || '' });
      else if (l?.contentId?.length === 11) {
        const t = JSON.stringify(l);
        out.push({ id: l.contentId, title: l.metadata?.lockupMetadataViewModel?.title?.content || '', by: '', len: t.match(/"text":"((?:\d+:)?\d+:\d\d)"/)?.[1] || '', views: t.match(/[\d.,]+[KMB]? views/)?.[0] || '' });
      } else Object.values(o).forEach(walk);
    })(await res.json());
    return out;
  }
  function rank(r) {                                // your knobs, but the topic you picked is never hidden
    const keep = S, len = r.len;
    S = { ...S, q: '', mins: {}, minTotal: '', hideDistract: false, mix: Object.fromEntries(Object.entries(S.mix).filter(([k]) => k.startsWith('lang:'))) };
    const views = parseFloat(r.views.replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[r.views.match(/[KMB]/)?.[0]] || 1) || null;
    const v = enrich({ href: '/watch?v=' + r.id, title: r.title, text: [r.title, r.by, len].join('\n'), views, age: (m => m ? +m[1] * { second: 0, minute: 0, hour: .04, day: 1, week: 7, month: 30, year: 365 }[m[2]] : null)((r.when || '').match(/(\d+) (\w+?)s? ago/)), short: false,
      secs: len ? len.split(':').reduce((a, n) => a * 60 + +n, 0) : null });
    const j = judge(v);
    S = keep;
    return { id: r.id, secs: v.secs, views, age: v.age, href: v.href, title: r.title, sub: [r.by, len, r.views].filter(Boolean).join(', '), why: j.why || (v.secs !== null && v.secs <= 60 ? 'short' : null), score: j.score + Math.log10((views || 0) + 1) / 2 };
  }
  const wiki = params => new Promise((ok, fail) => GM_xmlhttpRequest({ url: 'https://en.wikipedia.org/w/api.php?format=json&action=query&' + params,
    onload: r => { try { ok(JSON.parse(r.responseText).query); } catch (e) { fail(e); } }, onerror: fail }));
  const pool = getJSON('fkPool');                   // the private library, filled by searching
  let building = false;
  async function build() {
    if (building) { building = false; return; }
    const topics = Object.keys(S.ints).filter(t => S.ints[t]);
    if (!topics.length) return say('Add interests from the map first.');
    const langs = Object.keys(S.langs).filter(l => S.langs[l]); if (!langs.length) langs.push('English');
    building = true; let n = 0, missed = [];
    for (const topic of topics) for (const lang of langs) {
      if (!building || n >= 30) break;
      try {
        let words = [topic, topic + ' explained', topic + ' lecture'];
        if (lang !== 'English') {                   // Wikipedia supplies the topic's name in that language
          const pages = (await wiki('prop=langlinks&lllang=' + LANG[lang] + '&titles=' + encodeURIComponent(topic) + '|' + encodeURIComponent('Category:' + topic))).pages;
          const name = Object.values(pages).map(x => x.langlinks?.[0]['*']).find(Boolean);
          if (!name) { missed.push(topic + ' in ' + lang); continue; }
          words = [name.replace(/^[^:]+:/, '')];
        }
        for (const q of words) {
          if (!building || n >= 30) break;
          const gl = S.regions.length ? REG[S.regions[n % S.regions.length]] : '';
          (await search(q, gl)).forEach(r => {
            const x = rank(r);
            const known = lang === 'English' || lang in SCRIPTS || lang in WORDS;
            if (!x.why) pool[x.id] = { ...x, topic, lang: known ? language(x.title) : lang };
          });
          say('Search ' + ++n + ': ' + Object.keys(pool).length + ' videos in library');
          await sleep(1000);
        }
      } catch (e) { say('Problem: ' + e.message); building = false; }
    }
    Object.keys(pool).slice(0, -1500).forEach(k => delete pool[k]);
    store('fkPool', pool); later();
    if (building) say('Library ready: ' + Object.keys(pool).length + ' videos.' + (missed.length ? ' No translation for ' + missed.join(', ') : ''));
    building = false;
  }
  function mixList() {
    const langs = Object.keys(S.langs).length ? S.langs : { English: 100 };
    const sum = o => Object.values(o).reduce((a, b) => a + b, 0) || 1, picked = new Map();
    for (const [t, tp] of Object.entries(S.ints)) for (const [l, lp] of Object.entries(langs))
      Object.values(pool).filter(x => x.topic === t && x.lang === l).sort((a, b) => b.score - a.score)
        .slice(0, Math.round(S.count * tp / sum(S.ints) * lp / 100)).forEach((x, i) => picked.set(x.id, { ...x, turn: i }));
    return [...picked.values()].sort((a, b) => a.turn - b.turn);
  }
  // libaugfeed: library videos mixed into the normal home feed. Language sliders apply here:
  // 0% removes a language, and the others take turns in proportion to their sliders.
  function byLanguage(list) {
    if (!Object.keys(S.langs).length) return list;
    const n = {};
    return list.map(x => {
      const l = x.lang || language(x.title), w = S.langs[l] ?? 10;
      return { x, w, at: (n[l] = (n[l] || 0) + 1) / (w || 1) };
    }).filter(e => e.w > 0).sort((a, b) => a.at - b.at).map(e => e.x);
  }
  function libraryList() {                          // interest mix first; otherwise everything saved
    let list = [...mixList(), ...Object.values(pool).filter(x => x.source && !S.off[x.source])];
    if (!list.length) list = Object.values(pool).sort((a, b) => b.score - a.score);
    if (!list.length) list = Object.entries(lib).map(([id, v]) => ({ id, ...v, j: judge(v) })).filter(x => !x.j.why)
      .sort((a, b) => b.j.score - a.j.score).map(x => ({ ...x, sub: x.secs ? clock(x.secs) : '' }));
    if (S.q) list = list.filter(x => matchQuery({ title: x.title, text: x.title + ' ' + (x.sub || ''), tags: '', cat: x.cat || '', type: 'video', secs: x.secs ?? null, views: x.views ?? null, age: null }, S.q));
    if (S.hideDistract) list = list.filter(x => !matches(x.title + ' ' + (x.sub || ''), S.badWords).length || (S.rescue && matches(x.title, S.learnWords).length));
    list = list.filter(x => !S.off[x.source]);
    if (S.pieOn) list.sort((a, b) => (S.pie[intent(b)] ?? 25) - (S.pie[intent(a)] ?? 25));
    list = list.filter(x => !Object.keys(S.dial).some(t => S.dial[t] === 0 && has(x.title + ' ' + (x.sub || ''), t)));
    return byLanguage([...new Map([...Object.values(saved).reverse(), ...list].map(x => [x.id, x])).values()]).slice(0, S.count);
  }
  const INTENTS = { 'Directed learning': '#3b6fe0', 'Curiosity (اطلاع)': '#2fa36b', 'Entertainment': '#e0873b' };
  function intent(v) {
    const t = v.title || '';
    if (v.cat === 'music') return 'Entertainment';
    if (v.cat === 'education' || /tutorial|lecture|course|lesson|how to|explained|شرح|درس|cours\b|ders/i.test(t)) return 'Directed learning';
    if (/documentary|history|science|why |facts|news|وثائقي|تاريخ|علم/i.test(t) || v.cat === 'tech' || v.cat === 'news') return 'Curiosity (اطلاع)';
    return 'Entertainment';
  }
  const addToPool = (rows, source) => {
    rows.forEach(r => { pool[r.id] = { ...r, topic: source, source, lang: language(r.title) }; });
    store('fkPool', pool); homeSig = ''; later();
  };
  async function plug(link) {                       // a channel, a playlist, or a video's "up next"
    try {
      const list = link.match(/[?&]list=([\w-]+)/)?.[1], video = !list && vid(link);
      if (video) {
        const rows = (await search('', '', 'next', { videoId: video })).map(rank);
        addToPool(rows, 'Up next of ' + video); return say(rows.length + ' up-next videos added.');
      }
      let id = list ? 'VL' + list : link.match(/UC[\w-]{22}/)?.[0];
      if (!id) {
        const res = await fetch(location.origin + '/youtubei/v1/navigation/resolve_url?prettyPrint=false', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url: 'https://www.youtube.com/' + link.match(/@[^/?\s]+/)[0], context: { client: { clientName: 'WEB', clientVersion: '2.20261201.00.00' } } }) });
        id = (await res.json()).endpoint.browseEndpoint.browseId;
      }
      const name = list ? 'Playlist ' + list.slice(0, 8) : link.match(/@[^/?\s]+/)?.[0] || 'Channel ' + id.slice(0, 8);
      const rows = (await search('', '', 'browse', { browseId: id, ...(!list && { params: 'EgZ2aWRlb3PyBgQKAjoA' }) })).map((r, i) => ({ ...rank(r), sub: name, score: 2 - i / 30 }));
      if (!rows.length) return say('No videos found at ' + name);
      addToPool(rows, name); say(rows.length + ' videos from ' + name);
    } catch { say('Could not read that link.'); }
  }
  let libTab = 'Library', intPage, topicPage;
  const tree = load('fkTree', { folders: [], at: {} }), opened = new Set(['queue', 'input']);
  const saveTree = () => { const y = view.scrollTop; store('fkTree', tree); openLibrary(); view.scrollTop = y; };
  const pathOf = f => { const p = tree.folders.find(x => x.id === f.parent); return (p ? pathOf(p) + ' / ' : '') + f.name; };
  const drop = (key, to) => {
    const id = key.slice(2);
    if (key[0] === 'f') {                            // a folder: never into itself
      const f = tree.folders.find(x => x.id === id), dest = to === '-' ? '' : to;
      for (let p = dest; p; p = tree.folders.find(x => x.id === p)?.parent) if (p === id) return;
      if (!f || to === 'feed' || to === 'saved') return;
      f.parent = dest;
    } else if (to === 'feed' || to === 'saved') {
      const x = key[0] === 'v' && everything().find(v => v.id === id);
      if (!x) return;
      if (to === 'saved' && !saved[id]) keep(id, x.title, x.secs ?? null);
      if ((to === 'feed') !== !!queued[id]) toggleQueue(x);
      delete tree.at[key];
    } else if (to === '-') delete tree.at[key]; else tree.at[key] = to;
    saveTree();
  };
  const handle = key => {
    const h = el('span', { className: 'fk-grip', textContent: '⠿', onclick: e => { e.preventDefault(); e.stopPropagation(); } });
    let ghost = null, over = null;
    const target = e => document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop]');
    const end = () => { ghost?.remove(); over?.classList.remove('fk-over'); ghost = over = null; };
    h.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    h.addEventListener('touchmove', e => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    h.onpointerdown = e => {
      e.preventDefault(); h.setPointerCapture(e.pointerId);
      ghost = el('div', { className: 'fk-ghost', textContent: h.parentElement.textContent.replace('Use in feed', '') });
      ghost.style.cssText = 'left:' + (e.clientX + 12) + 'px;top:' + (e.clientY - 36) + 'px';
      view.append(ghost);
    };
    h.onpointermove = e => {
      if (!ghost) return;
      ghost.style.left = e.clientX + 12 + 'px'; ghost.style.top = e.clientY - 36 + 'px';
      over?.classList.remove('fk-over'); over = target(e); over?.classList.add('fk-over');
      view.scrollBy(0, e.clientY < 80 ? -12 : e.clientY > innerHeight - 110 ? 12 : 0);
    };
    h.onpointercancel = end;
    h.onpointerup = e => { if (!ghost) return; const to = target(e)?.dataset.drop; end(); if (to) drop(key, to); };
    return h;
  };
  const newFolder = parent => {
    const name = prompt('Folder name')?.trim();
    if (!name) return;
    tree.folders.push({ id: 'f' + Date.now(), name, parent });
    opened.add(parent || 'root'); saveTree();
  };
  const editFolder = f => {                          // long press on a folder name
    const name = prompt('Rename folder. Leave empty to delete it (files are kept).', f.name);
    if (name === null) return;
    if (name.trim()) f.name = name.trim(); else {
      tree.folders.forEach(x => { if (x.parent === f.id) x.parent = f.parent; });
      for (const k in tree.at) if (tree.at[k] === f.id) { if (f.parent) tree.at[k] = f.parent; else delete tree.at[k]; }
      tree.folders = tree.folders.filter(x => x !== f);
    }
    saveTree();
  };
  const remember = (d, id) => { d.open = opened.has(id); d.addEventListener('toggle', () => d.open ? opened.add(id) : opened.delete(id)); return d; };
  function openLibrary(tab) {
    libTab = typeof tab === 'string' ? tab : libTab;
    const all = everything(), note = el('p', { className: 'fk-lib', textContent: all.length + ' videos' });
    const sources = [...new Set(Object.values(pool).map(x => x.source).filter(Boolean))];
    const tick = (name, on, change) => { const c = el('input', { type: 'checkbox', checked: on, onchange: () => { change(c.checked); save(); homeSig = ''; shelf = []; later(); } }); return el('label', {}, c, ' ' + name); };
    const drop_ = (x, line) => {
      gone[x.id] = 1; [lib, pool, saved, queued].forEach(m => delete m[x.id]); line.remove();
      store('fkGone', gone); store('fkLib', lib); store('fkPool', pool); store('fkSaved', saved); store('fkQueue', queued);
    };
    const row = x => {
      const wait = btn(waitLabel(x.id), () => { toggleQueue(x); wait.textContent = waitLabel(x.id); });
      const line = el('div', { className: 'fk-row' }, el('img', { src: 'https://i.ytimg.com/vi/' + x.id + '/default.jpg', alt: '', loading: 'lazy' }),
        el('a', { textContent: x.title, onclick: () => libraryFeed(x.id) }), wait, btn('×', () => drop_(x, line)));
      return line;
    };
    const fileRow = x => {
      const line = el('div', { className: 'fk-file' }, handle('v:' + x.id),
        el('a', { textContent: x.title, onclick: () => libraryFeed(x.id), oncontextmenu: e => {
          e.preventDefault();
          if (confirm('Remove from library?\n' + x.title)) drop_(x, line);
        } }));
      return line;
    };
    const branch = (name, items, ...extra) => branchOf(row, name, items, ...extra);
    const branchOf = (make, name, items, ...extra) => {     // rows are built only when a branch is opened
      const d = el('details', {}, el('summary', { textContent: name + ' (' + items.length + ')' }), ...extra);
      let done = false, n = 0;
      const more = btn('Show more', () => fill());
      const fill = () => { more.before(...items.slice(n, n += 50).map(make)); more.hidden = n >= items.length; };
      d.append(more); more.hidden = true;
      d.addEventListener('toggle', () => { if (d.open && !done) { done = true; fill(); } });
      return d;
    };
    const node = (name, ...kids) => el('details', {}, el('summary', { textContent: name }), ...kids);
    const link = el('input', { placeholder: 'Paste a channel, playlist or video link', onchange: async () => { await plug(link.value.trim()); openLibrary(); } });
    const file = el('input', { type: 'file', accept: '.csv', onchange: async () => {
      const ids = (await file.files[0].text()).match(/UC[\w-]{22}/g) || [];
      for (const id of [...new Set(ids)].slice(0, 30)) { await plug(id); await sleep(800); }
      openLibrary();
    } });
    const pie = el('div', { className: 'fk-pie' });
    const paint = () => {
      const total = Object.keys(INTENTS).reduce((a, k) => a + (S.pie[k] ?? 25), 0) || 1;
      let at = 0;
      pie.style.background = 'conic-gradient(' + Object.entries(INTENTS).map(([k, c]) => c + ' ' + at + '% ' + (at += 100 * (S.pie[k] ?? 25) / total) + '%').join() + ')';
    };
    const sliders = Object.entries(INTENTS).map(([k, color]) => {
      const r = el('input', { type: 'range', min: 0, max: 100, value: S.pie[k] ?? 25, oninput: () => { S.pie[k] = +r.value; paint(); }, onchange: () => { S.pieOn = true; save(); homeSig = ''; refresh(); later(); } });
      const name = el('b', { textContent: k }); name.style.borderLeft = '12px solid ' + color; name.style.paddingLeft = '6px';
      return el('label', {}, name, r);
    });
    paint();
    const queue = branch('Added to lib feed', Object.keys(queued).map(id => all.find(x => x.id === id)).filter(Boolean));
    const interests = Object.keys(S.ints), placed = x => saved[x.id] || x.source || interests.includes(x.topic);
    const sourceNode = n => {
      const d = branchOf(fileRow, n, all.filter(x => x.source === n && !tree.at['v:' + x.id]), tick('Use in feed', !S.off[n], on => { S.off[n] = !on; }));
      d.firstChild.prepend(handle('s:' + n));
      return remember(d, 's:' + n);
    };
    const inside = id => [
      ...tree.folders.filter(f => (f.parent || '') === id).map(f => {
        const head = el('summary', { oncontextmenu: e => { e.preventDefault(); editFolder(f); } }, handle('f:' + f.id), f.name);
        const d = remember(el('details', {}, head, ...inside(f.id)), f.id);
        d.dataset.drop = f.id;
        return d;
      }),
      ...sources.filter(n => tree.at['s:' + n] === id).map(sourceNode),
      ...all.filter(x => tree.at['v:' + x.id] === id).map(fileRow)];
    const loose = all.filter(x => !placed(x) && !queued[x.id] && !tree.at['v:' + x.id]);
    const unsorted = remember(node('Unsorted', ...sources.filter(n => !tree.at['s:' + n]).map(sourceNode)), 'unsorted');
    const chans = remember(node('Sources', ...inside(''), unsorted, btn('+ New folder', () => newFolder(''))), 'root');
    chans.dataset.drop = unsorted.dataset.drop = '-'; chans.classList.add('fk-fm');
    const tabs = el('nav', { className: 'fk-nav' }, ...['Library', 'Interests', 'Topics'].map(t => {
      const b = btn(t, () => openLibrary(t)); b.setAttribute('aria-pressed', t === libTab); return b;
    }));
    const addSrc = node('Add a source', link, el('label', {}, 'Or your Takeout subscriptions.csv ', file)),
      purpose = node('What the feed is for', pie, ...sliders, tick('Apply this pie to my feed', !!S.pieOn, on => { S.pieOn = on; refresh(); }));
    const kept = branch('Saved (not in feed)', all.filter(x => saved[x.id] && !queued[x.id]));
    queue.dataset.drop = 'feed'; kept.dataset.drop = 'saved';
    const seen_ = remember(branch('Seen and searched', loose), 'seen');
    const input = node('Input', queue, kept, chans, seen_);
    remember(queue, 'queue'); remember(kept, 'saved'); remember(input, 'input');
    const pages = {
      Library: () => [btn('▶ Play library feed', () => libraryFeed()), note, input, addSrc, purpose],
      Interests: () => [intPage, ...interests.map(t => branch(t, all.filter(x => x.topic === t && !x.source), tick('Use in feed', S.ints[t] > 0, on => { S.ints[t] = on ? 50 : 0; })))],
      Topics: () => [el('p', { textContent: 'Experimental until grouping by meaning is done.' }), topicPage,
        ...Object.keys(met).sort((a, b) => met[b] - met[a]).slice(0, 40).map(t => btn(t, () => { view.hidden = true; smartSearch(t); }))] };
    view.hidden = false;
    view.replaceChildren(el('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, el('h2', { textContent: libTab }), btn('← Back', () => libTab === 'Library' ? view.hidden = true : openLibrary('Library'))), ...pages[libTab](), tabs);
  }
  const DIALS = {                                   // each video's coordinate, 0 to 1
    'Length': v => v.secs == null ? null : Math.min(1, v.secs / 3600),
    'Age': v => v.age == null ? null : Math.min(1, v.age / 1825),
    'Views': v => v.views == null ? null : Math.min(1, Math.log10(v.views + 1) / 7),
    'Calm to clickbait': v => Math.min(1, ((v.title.match(/[!?]|\b\p{Lu}{4,}\b/gu) || []).length) / 4),
    'Fun to study': v => ({ 'Directed learning': 1, 'Curiosity (اطلاع)': .66, 'Music': .33, 'Entertainment': 0 })[intent(v)] };
  function openDials() {
    const all = Object.entries({ ...lib, ...pool }).map(([id, v]) => ({ ...v, id }));
    const aim = {}, slot = el('div', { className: 'fk-grid fk-one' });
    let ranked = [], at = 0;
    const draw = () => slot.replaceChildren(ranked.length ? card({ ...ranked[at % ranked.length], score: null }) : el('p', { textContent: 'Your library is empty.' }));
    const find = () => {
      const far = v => Object.entries(aim).reduce((a, [k, t]) => { const x = DIALS[k](v); return a + (x == null ? .5 : Math.abs(x - t)); }, 0) - .6 * S.vibe.filter(w => has(v.title, w)).length;
      ranked = all.sort((a, b) => far(a) - far(b)); at = 0; draw();
    };
    view.hidden = false;
    view.replaceChildren(btn('Close', () => view.hidden = true), el('h2', { textContent: 'One video (' + all.length + ' to choose from)' }),
      ...Object.keys(DIALS).map(k => { const r = el('input', { type: 'range', min: 0, max: 100, value: 50, oninput: () => { aim[k] = r.value / 100; find(); } }); return el('label', {}, k, r); }),
      el('p', { textContent: S.vibe.length ? 'Word mix:' : '' }),
      ...S.vibe.map(t => btn(t + ' ×', () => { mixWord(t); openDials(); })),
      btn('Next closest', () => { at++; draw(); }), slot);
    find();
  }

  async function inLanguage(topic, lang) {          // Wikipedia's title in that language, else topic + language name
    const code = LANG[lang];
    try {
      const title = (await wiki('list=search&srlimit=1&srsearch=' + encodeURIComponent(topic))).search[0].title;
      const t = Object.values((await wiki('redirects=1&prop=langlinks&lllang=' + code + '&titles=' + encodeURIComponent(title))).pages)[0].langlinks?.[0]['*'];
      if (t) return t;
    } catch {}
    return topic + ' ' + new Intl.DisplayNames([code], { type: 'language' }).of(code);
  }
  async function fetchLanguages() {                 // all languages at once, so it is quick
    const langs = Object.keys(S.langs).filter(l => S.langs[l]);
    const topics = (Object.keys(S.ints).filter(t => S.ints[t]).concat(Object.keys(met).sort((a, b) => met[b] - met[a]))).slice(0, 3);
    if (!langs.length || !topics.length) return say('Add a language, then scroll or add an interest.');
    say('Fetching ' + langs.join(', ') + '…');
    let n = 0;
    await Promise.all(langs.map(async l => { for (const t of topics) {
      const q = l === 'English' ? t : await inLanguage(t, l);
      if (!q) continue;
      try { const rows = (await search(q, '')).slice(0, 8).map(rank).filter(x => !x.why); addToPool(rows, 'Language: ' + l); n += rows.length; } catch {}
    } }));
    say(n + ' videos added to your library. ' + (S.share ? 'They mix into your feed at ' + S.share + '%.' : 'Your library share is 0%, so you will not see them in the feed. Raise it under Library, or use Force fetch.')); homeSig = ''; later();
  }

  const forceFetch = (...a) => busy('Searching YouTube…', () => forceFetch_(...a));
  async function forceFetch_() {                     // every interest in every chosen language, shown now
    const langs = Object.keys(S.langs).filter(l => S.langs[l]);
    const topics = Object.keys(S.ints).filter(t => S.ints[t]);
    if (!topics.length) topics.push(...Object.keys(met).sort((a, b) => met[b] - met[a]).slice(0, 3));
    if (!langs.length || !topics.length) return say('Add a language and an interest first.');
    const got = new Map();
    let n = 0;
    for (const t of topics) for (const l of langs) {
      if (n >= 30) break;
      const q = l === 'English' ? t : await inLanguage(t, l);
      if (!q) continue;
      say('Search ' + ++n + ': ' + q);
      try {
        (await search(q, '')).map(rank).forEach((x, i) => {
          if (x.why || (S.hideDistract && matches(x.title, S.badWords).length)) return;
          got.set(x.id, { ...x, turn: i });
          pool[x.id] = { ...x, topic: t, lang: l };
        });
      } catch (e) { say('Problem: ' + e.message); }
      await sleep(800);
    }
    store('fkPool', pool);
    if (!got.size) return say('No videos found.');
    say(got.size + ' videos in ' + langs.join(', '));
    show('Force fetch', [...got.values()].sort((a, b) => a.turn - b.turn));
  }

  // plurals are merged for free; meaning groups are optional and need a model download
  let model = null;
  async function embed(texts) {
    if (!model) {
      const t = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2');
      model = await t.pipeline('feature-extraction', 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', { dtype: 'q8' });
    }
    return (await model(texts, { pooling: 'mean', normalize: true })).tolist();
  }
  const near = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0);
  async function groupByMeaning() {
    if (typeof FK_EXT !== 'undefined') return say('Group by meaning works only in the userscript: add-ons may not download code.');
    const words = Object.keys(met).sort((a, b) => met[b] - met[a]).slice(0, 80);
    if (words.length < 2) return say('Scroll a little first.');
    say('Loading the model (large download the first time)…');
    try {
      const v = await embed(words), used = new Set();
      let n = 0;
      words.forEach((w, i) => words.slice(i + 1).forEach((o, j) => {
        if (!used.has(w) && !used.has(o) && near(v[i], v[i + j + 1]) > .72) { alias[w] = [...new Set([...(alias[w] || []), o])]; used.add(o); n++; }
      }));
      store('fkAlias', alias); dialSig = ''; later(); say(n + ' words grouped.');
    } catch (e) { say('The model could not load here: ' + e.message); }
  }

  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let rolling = false;
  const randomFeed = (...a) => busy('Searching YouTube…', () => randomFeed_(...a));
  async function randomFeed_() {                     // several unrelated searches, blended together
    if (rolling) return;
    rolling = true;
    const subsOf = async c => (await wiki('list=categorymembers&cmlimit=200&cmtype=subcat&cmtitle=' + encodeURIComponent('Category:' + c))).categorymembers.map(x => x.title.replace('Category:', '')).filter(x => !junk.test(x));
    const langs = Object.keys(S.langs).filter(l => S.langs[l]), got = new Map(), used = [];
    say('Rolling the dice…');
    try {
      for (const area of shuffle(await subsOf('Main topic classifications')).slice(0, 8)) {
        try {
          let topic = shuffle(await subsOf(area))[0] || area;
          const lang = langs[used.length % (langs.length || 1)];
          if (lang && lang !== 'English') {
            const pages = (await wiki('prop=langlinks&lllang=' + LANG[lang] + '&titles=' + encodeURIComponent('Category:' + topic))).pages;
            topic = Object.values(pages)[0].langlinks?.[0]['*'].replace(/^[^:]+:/, '') || topic;
          }
          used.push(topic);
          say('Random search ' + used.length + ' of 8: ' + topic);
          const hits = (await search(topic, S.regions.length ? REG[shuffle([...S.regions])[0]] : '')).map(rank)
            .filter(x => !x.why && !(S.hideDistract && matches(x.title, S.badWords).length));
          shuffle(hits.slice(0, 15)).slice(0, 6).forEach(x => got.set(x.id, x));
          await sleep(800);
        } catch {}
      }
      if (got.size) { say('Random mix: ' + used.join(', ')); show('Random mix', shuffle([...got.values()])); }
      else say('No random videos came back. Try again.');
    } catch { say('Could not reach Wikipedia.'); }
    rolling = false;
  }

  const home = el('div', { id: 'fk-home', className: 'fk-gridded' });
  let homeSig = '', mine = [];
  const drawn = new Map();
  async function goChannel(x) {
    let p = x.ch;
    if (!p) try {
      const html = (await (await fetch('/watch?v=' + x.id)).text()).replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      p = html.match(/"canonicalBaseUrl":"(\/(?:@|channel\/)[^"]+)"/)?.[1];
    } catch {}
    if (p) location.href = p; else say('Could not find the channel.');
  }
  function extras(x) {
    const tap = (text, run) => el('button', { textContent: text, onclick: e => { e.preventDefault(); e.stopPropagation(); run(e.target); } });
    return el('div', { className: 'fk-chips' },
      tap(saved[x.id] ? '✓ In library' : '+ Add to lib', b => { keep(x.id, x.title, x.secs ?? null); b.textContent = saved[x.id] ? '✓ In library' : '+ Add to lib'; }),
      tap(waitLabel(x.id), b => { toggleQueue(x); b.textContent = waitLabel(x.id); }),
      tap('Channel', () => goChannel(x)), tap('▶ Chapters', () => reel(x.id)),
      ...topicsOf({ id: x.id, text: x.title || '' }).slice(0, 3).flatMap(t => [tap('+ ' + t, () => { rate(t, 'more'); if (!S.vibe.includes(t)) mixWord(t); }), tap('⊘ ' + t, () => rate(t, 'block'))]));
  }
  function card(x) {
    const c = el('a', { className: 'fk-card', href: x.href, onclick: () => x.end && sessionStorage.setItem('fkEnd', JSON.stringify([x.id, x.end])) },
      el('img', { src: 'https://i.ytimg.com/vi/' + x.id + '/mqdefault.jpg', alt: '', loading: 'lazy' }), el('b', { textContent: x.title }),
      el('small', { textContent: x.sub || '' }), ...(S.badges && x.score != null ? [el('span', { className: 'fk-badge', textContent: 'Score ' + x.score.toFixed(1) })] : []));
    c.append(extras(x));
    return c;
  }
  function drawHome() {
    const root = document.documentElement, onHome = location.pathname === '/';
    root.style.setProperty('--fk-cols', S.view === 'normal' ? 'minmax(0,1fr)' : S.cols ? 'repeat(' + S.cols + ',minmax(0,1fr))' : 'repeat(auto-fill,minmax(min(240px,30%),1fr))');
    root.style.setProperty('--fk-gap', S.gap + 'px'); root.style.setProperty('--fk-lines', S.lines);
    root.classList.toggle('fk-nothumbs', !S.thumbs);
    const share = found ? 100 : S.share;
    const yt = [...document.querySelectorAll(CARD)].filter(c => !c.parentElement.closest(CARD + ',' + SHELF));
    const host = yt[0]?.parentElement || home;
    if (onHome && !yt.length && share && !home.isConnected) (document.querySelector('ytd-page-manager, ytm-browse') || document.body).prepend(home);
    if (yt.length || !share) home.remove();
    const n = yt.filter(c => c.style.display !== 'none').length;
    const want = !onHome || !share ? 0 : share >= 100 || !n ? S.count : Math.min(S.count, Math.round(n * share / (100 - share)));
    if (want > shelf.length) {
      const have = new Set(shelf.map(x => x.id + x.href));
      shelf.push(...(found ? found.list : libraryList()).filter(x => !have.has(x.id + x.href)).slice(0, want - shelf.length));
    }
    const inFeed = new Set(yt.map(c => vid(c.querySelector('a[href*="/watch?"]')?.getAttribute('href') || '')));
    const list = shelf.filter(x => x.end || !inFeed.has(x.id)).slice(0, want);
    const sig = list.map(x => x.id + x.href).join() + S.badges;
    if (sig !== homeSig || mine.some(c => c.parentElement !== host)) {
      const next = list.map(x => {
        const key = x.id + x.href + S.badges + (x.score ?? '');
        if (!drawn.has(key)) drawn.set(key, card(x));
        return drawn.get(key);
      });
      mine.filter(c => !next.includes(c)).forEach(c => c.remove());
      next.filter(c => c.parentElement !== host).forEach(c => host.append(c));
      mine = next; homeSig = sig;
    }
    const seq = yt.filter(c => c.style.display !== 'none').sort((a, b) => a.style.order - b.style.order);
    if (onHome && share && share < 100) seq.forEach((c, i) => style(c, 'order', String((i + 1) * 1000)));
    const gap = (100 - share) / (share || 1);       // YouTube videos per library video
    mine.forEach((c, k) => style(c, 'order', String(share >= 100 ? k : Math.floor((k + 1) * gap) * 1000 + 500)));
    if (yt[0]) host.classList.toggle('fk-only', onHome && share >= 100 && mine.length > 0);
  }
  const PLAIN = /^(?!-|\w+:|OR$)[^*]+$/;
  const smartSearch = (...a) => busy('Searching YouTube…', () => smartSearch_(...a));
  async function smartSearch_(text) {                // map terms, parents and children, many searches, then your commands
    const toks = text.match(/-?(?:\w+:)?(?:"[^"]*"|\S+)/g) || [];
    const topic = toks.filter(t => PLAIN.test(t)).join(' ').replace(/"/g, '');
    S.q = toks.filter(t => !PLAIN.test(t) || (t === 'OR' && !topic)).join(' '); save(); homeSig = '';
    if (!topic) return show();
    say('Looking up the map…');
    let name = topic, kids = [], parents = [];
    try {
      name = (await wiki('list=search&srlimit=1&srsearch=' + encodeURIComponent(topic))).search[0]?.title || topic;
      kids = (await wiki('list=categorymembers&cmlimit=40&cmtype=subcat|page&cmtitle=' + encodeURIComponent('Category:' + name))).categorymembers.map(x => x.title.replace('Category:', '')).filter(x => x !== name && !junk.test(x));
      parents = Object.values((await wiki('prop=categories&clshow=!hidden&cllimit=20&titles=' + encodeURIComponent(name))).pages)[0].categories?.map(x => x.title.replace('Category:', '')).filter(x => x !== name && !junk.test(x)) || [];
    } catch { say('Map unavailable, searching your words only.'); }
    const queries = [...new Set([topic, name, topic + ' explained', topic + ' tutorial', ...kids.slice(0, 4), ...parents.slice(0, 2).map(x => x + ' ' + topic)])];
    for (const l of Object.keys(S.langs).filter(l => S.langs[l] && l !== 'English')) { const n = await inLanguage(name, l); if (n) queries.push(n); }
    const got = new Map(), raw = new Map();
    for (const [i, q] of queries.entries()) {
      say('Search ' + (i + 1) + ' of ' + queries.length + ': ' + q);
      try {
        (await search(q, S.regions.length ? REG[S.regions[i % S.regions.length]] : '')).forEach((r, pos) => {
          const x = rank(r);
          raw.set(x.id, x);
          if (x.why) return;
          x.score += Math.max(0, 10 - pos) / 5 + (i < 3 ? 1 : 0);
          if (!got.has(x.id) || got.get(x.id).score < x.score) got.set(x.id, x);
          pool[x.id] = { ...x, topic: name, lang: language(x.title) };
        });
      } catch (e) { say('Problem: ' + e.message); }
      await sleep(800);
    }
    Object.keys(pool).slice(0, -1500).forEach(k => delete pool[k]); store('fkPool', pool);
    let list = [...got.values()].filter(x => !S.q || matchQuery({ ...x, text: x.title + ' ' + x.sub, tags: '', cat: '', type: 'video' }, S.q)).sort((a, b) => b.score - a.score);
    if (!list.length) list = [...raw.values()];          // filters hid everything: show it anyway
    const word = topic.toLowerCase(), own = everything().filter(x => x.title?.toLowerCase().includes(word)).map(x => ({ ...x, href: '/watch?v=' + x.id, sub: 'From your library' }));
    list = [...new Map([...list, ...own.slice(0, 12)].map(x => [x.id, x])).values()];
    if (!list.length) return say('YouTube returned nothing for this.');
    say(list.length + ' videos for ' + name);
    show(name, list);
  }

  const trail = ['Main topic classifications'];
  const junk = /wikipedia|articles|stubs|templates|\bby\b|lists? of|categor|portals|^outline/i;
  const add = t => { S.ints[t] ??= 50; save(); drawPickers(); };
  async function drawMap(page = 0) {
    const here = trail.at(-1);
    view.hidden = false; view.replaceChildren('Loading map…');
    const close = btn('Close map', () => view.hidden = true);
    try {
      const m = (await wiki('list=categorymembers&cmlimit=500&cmtype=subcat|page&cmtitle=' + encodeURIComponent('Category:' + here))).categorymembers;
      const all = m.map(x => ({ name: x.title.replace('Category:', ''), sub: x.ns === 14, ns: x.ns }))
        .filter(x => (x.ns === 0 || x.ns === 14) && !junk.test(x.name) && x.name !== here).sort((a, b) => b.sub - a.sub);
      const some = all.slice(page * 12, page * 12 + 12);
      const spot = i => { const a = 2 * Math.PI * i / some.length - Math.PI / 2; return [50 + 39 * Math.cos(a), 50 + 42 * Math.sin(a)]; };
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none');
      const nodes = some.map((x, i) => {
        const [left, top] = spot(i), line = document.createElementNS(ns, 'line');
        Object.entries({ x1: 50, y1: 50, x2: left, y2: top }).forEach(([k, val]) => line.setAttribute(k, val));
        svg.append(line);
        const plus = btn(S.ints[x.name] !== undefined ? '✓' : '+', () => { add(x.name); plus.textContent = '✓'; });
        return el('div', { className: 'fk-node', style: 'left:' + left + '%;top:' + top + '%' },
          btn(x.name, () => { if (x.sub) { trail.push(x.name); drawMap(); } else { add(x.name); plus.textContent = '✓'; } }), plus);
      });
      view.replaceChildren(close, btn('List all ' + all.length, () => view.querySelector('.fk-map').replaceWith(el('div', {}, ...all.map(x => el('div', {},
          btn(x.name + (x.sub ? ' ›' : ''), () => { if (x.sub) { trail.push(x.name); drawMap(); } else add(x.name); }), btn('+', () => add(x.name))))))), ...trail.map((t, i) => btn((i ? t : 'All topics') + ' ›', () => { trail.length = i + 1; drawMap(); })),
        ...(all.length > 12 ? [btn('More topics (' + all.length + ')', () => drawMap((page + 1) * 12 < all.length ? page + 1 : 0))] : []),
        el('div', { className: 'fk-map' }, svg, ...nodes, el('div', { className: 'fk-node fk-center', style: 'left:50%;top:50%' },
          btn(trail.length > 1 ? here + ' +' : 'All topics', () => trail.length > 1 && add(here)))));
    } catch { view.replaceChildren(close, ' Could not reach Wikipedia.'); }
  }

  function download(name, text) {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const statBox = el('div');
  function drawStats() {
    const all = Object.values(stats), mark = +disk.get('fkMark') || 0;
    const now = mark ? all.filter(x => x.last >= mark) : all, before = mark ? all.filter(x => x.t < mark || !x.t) : [];
    const share = (set, get) => {
      const n = {};
      set.forEach(x => [].concat(get(x) ?? []).forEach(k => n[k || 'none'] = (n[k || 'none'] || 0) + 1));
      return Object.fromEntries(Object.entries(n).map(([k, c]) => [k, 100 * c / set.length]));
    };
    const bars = (title, get, max = 8) => {
      const a = share(now, get), b = share(before, get);
      return el('div', {}, el('h4', { textContent: title }), ...Object.entries(a).sort((x, y) => y[1] - x[1]).slice(0, max).map(([k, v]) => {
        const d = Math.round(v - (b[k] || 0)), fill = el('i'), bar = el('div', { className: 'fk-bar' }, fill);
        fill.style.width = v + '%';
        return el('div', {}, el('span', { textContent: k + '  ' + Math.round(v) + '%' + (before.length && d ? (d > 0 ? '  ▲' : '  ▼') + Math.abs(d) : '') }), bar);
      }));
    };
    const donut = (title, get) => {
      const colors = ['#3b6fe0', '#2fa36b', '#e0873b', '#a45bd6', '#d9534f', '#888'];
      const rows = Object.entries(share(now, get)).sort((x, y) => y[1] - x[1]).slice(0, 6);
      let at = 0;
      const ring = el('div', { className: 'fk-donut' });
      ring.style.background = 'conic-gradient(' + rows.map(([, v], i) => colors[i] + ' ' + at + '% ' + (at += v) + '%').join() + ', #555 0)';
      return el('div', {}, el('h4', { textContent: title }), el('div', { className: 'fk-chart' }, ring, el('div', {}, ...rows.map(([k, v], i) => {
        const row = el('div', { textContent: '● ' + k + ' ' + Math.round(v) + '%' }); row.style.color = colors[i]; return row;
      }))));
    };
    const tile = (n, label) => el('div', {}, el('b', { textContent: n }), el('small', { textContent: label }));
    statBox.replaceChildren(
      el('div', { className: 'fk-tiles' }, tile(now.length, 'items offered'), tile(now.filter(x => x.hidden).length, 'you blocked'), tile(Object.keys(share(now, x => x.topics)).length, 'topic words')),
      btn(mark ? 'Remove comparison' : 'Mark now, compare later', () => { if (mark) disk.set('fkMark', ''); else disk.set('fkMark', Date.now()); drawStats(); }),
      el('p', { textContent: !all.length ? 'No data yet. Scroll your home page.' : mark && !now.length ? 'Marked. Reload the page and scroll to see the comparison.' : mark ? 'Showing offers since your mark. ▲▼ = change in percentage points.' : '' }),
      ...(!now.length ? [] : [donut('What the feed is for', x => x.kind), bars('Top topics', x => x.topics, 12), donut('Types', x => x.type), bars('Languages', x => x.language), bars('Your interests', x => x.interest)]));
  }
  const csv = () => ['id,first_offered,topics,interest,title,type,category,language,seconds,times_offered', ...Object.entries(stats).map(([id, x]) =>
    [id, x.date, (x.topics || []).join(' '), x.interest || 'none', x.title, x.type, x.category, x.language, x.seconds, x.times].map(c => '"' + String(c).replace(/^[=+@-]/, "'$&").replace(/"/g, '""') + '"').join(','))].join('\n');

  const recipe = el('select', { onchange: () => { if (recipe.value) { S = { ...S, ...S.recipes[recipe.value] }; save(); location.reload(); } } },
    el('option', { value: '', textContent: 'Load a saved feed' }), ...Object.keys(S.recipes).map(n => el('option', { textContent: n })));
  const rname = el('input', { placeholder: 'Feed name' });
  const saveFeed = () => {
    if (!rname.value) return say('Type a feed name first.');
    const { recipes, apiKey, aiKey, ...knobs } = S;
    S.recipes[rname.value] = structuredClone(knobs); save(); recipe.append(el('option', { textContent: rname.value })); say('Saved.');
  };
  const vague = el('input', { type: 'text', placeholder: 'Describe a problem in your own words' });
  const shown = el('select', { onchange: () => { S.show = shown.value; homeSig = ''; set(); } },
    ...[['all', 'Watched and new'], ['new', 'New to you only'], ['watched', 'Watched only']].map(([value, textContent]) => el('option', { value, textContent })));
  shown.value = S.show || 'all';
  body.append(status,
    section('Search', field('q', 'Filter (e.g. t*e len:8-20 -news)'),
      vague, btn('Search with AI', () => vagueSearch(vague.value)), shown, btn('Copy results for AI', copyResults)),
    section('Ranking knobs',
      slider('learn', 'Learning words', 0, 10, 'learning'), 
      slider('fresh', 'Older / newer', -5, 5, 'age'), slider('popular', 'Niche / popular', -5, 5, 'views'),
      slider('length', 'Shorter / longer', -5, 5, 'length'), slider('surprise', 'Surprise me', 0, 10, 'surprise'),
      btn('Reshuffle surprise', () => { dice.clear(); refresh(); apply(); }),
      field('minTotal', 'Lowest total score (empty = off)', 'input', 'number')),
    section('Content types', ...picks(TYPES.map(t => 'type:' + t))),
    section('Interests', btn('Open topic map', () => drawMap()), intBox,
      btn('Build library / stop', build)),
    section('Language (of the videos)', langBox, adder('Add language', LANG, n => { S.langs[n] ??= 50; set(); drawPickers(); fetchLanguages(); })),
    section('Region (country YouTube ranks for)', regBox,
      adder('Add region', REG, n => { if (!S.regions.includes(n)) S.regions.push(n); save(); drawPickers(); })),
    section('Stats', btn('Refresh', drawStats), btn('Export CSV', () => download('feed-stats.csv', csv())),
      btn('Export JSON', () => download('feed-stats.json', JSON.stringify(stats, null, 2))),
      btn('Clear stats', () => { Object.keys(stats).forEach(k => delete stats[k]); store('fkStats2', stats); disk.set('fkMark', ''); drawStats(); }), statBox),
    section('Filters', field('min', 'Minimum minutes', 'input', 'number'), field('max', 'Maximum minutes', 'input', 'number'),
      field('hideDistract', 'Block distraction words', 'input', 'checkbox'), field('rescue', 'Except when a learning word also matches', 'input', 'checkbox'), field('learnWords', 'Learning words', 'textarea'),
      field('badWords', 'Distraction words', 'textarea'), el('details', {}, heldTitle, heldList)),
    section('Feed actions', field('goal', 'Videos wanted', 'input', 'number'), field('scrolls', 'Most scrolls', 'input', 'number'),
      btn('Auto-scroll / stop', autoScroll), btn('Show parts', showParts),
      el('label', {}, recipe), rname, btn('Save this feed', saveFeed)),
    section('Settings', field('badges', 'Show why each video ranks', 'input', 'checkbox'), field('apiKey', 'YouTube API key (optional)', 'input', 'password'),
      btn('Reset knobs', () => { S = { ...structuredClone(DEF), mix: {}, mins: {}, recipes: S.recipes, apiKey: S.apiKey, aiKey: S.aiKey }; save(); location.reload(); }),
      field('aiKey', 'AI model key (optional, Anthropic)', 'input', 'password')));
  const panel = el('details', { id: 'fk' }, el('summary', { textContent: 'Feed knobs' }), body);
  // Forget what this browser has told YouTube. Knobs, library and stats are kept.
  async function freshStart() {
    if (document.querySelector('#avatar-btn, ytm-topbar-menu-button-renderer img'))
      return say('You are signed in. Use this only in your signed-out test browser.');
    const names = new Set(document.cookie.split('; ').map(c => c.split('=')[0]).filter(Boolean));
    if (typeof GM_cookie !== 'undefined') {
      const list = await new Promise(ok => { GM_cookie.list({ url: location.origin }, c => ok(c || [])); setTimeout(() => ok([]), 3000); });
      for (const c of list) await new Promise(ok => { GM_cookie.delete({ url: location.origin, name: c.name }, ok); setTimeout(ok, 1000); });
    }
    const host = location.hostname;
    for (const name of names) for (const domain of ['', '; domain=' + host, '; domain=.youtube.com'])
      document.cookie = name + '=; max-age=0; path=/' + domain;
    Object.keys(localStorage).filter(k => !/^(fk|feedKnobs)/.test(k)).forEach(k => localStorage.removeItem(k));
    sessionStorage.clear();
    (await indexedDB.databases?.() || []).forEach(d => indexedDB.deleteDatabase(d.name));
    location.href = '/';
  }
  let armed = false;
  const fresh = btn('Start YouTube feed fresh', () => {
    if (armed) return freshStart();
    armed = true; fresh.textContent = 'Click again to clear YouTube data';
    setTimeout(() => { armed = false; fresh.textContent = 'Start YouTube feed fresh'; }, 5000);
  });

  const choice = (key, label, options) => {
    const sel = el('select', { onchange: () => { S[key] = +sel.value; homeSig = ''; set(); } }, ...options.map(([value, textContent]) => el('option', { value, textContent })));
    sel.value = S[key];
    return el('label', { className: 'fk-pick' }, label, sel);
  };
  const thumbs = field('thumbs', 'Show thumbnails', 'input', 'checkbox');
  const look = section('Layout', choice('cols', 'Columns', [[0, 'Auto'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']]),
    choice('gap', 'Spacing', [[4, 'Compact'], [12, 'Comfortable'], [24, 'Roomy']]), choice('lines', 'Title lines', [[1, '1'], [2, '2'], [4, '4']]),
    choice('count', 'Library videos shown', [[24, '24'], [48, '48'], [96, '96']]), thumbs);
  const source = el('div', { className: 'fk-seg' }), views = el('div', { className: 'fk-seg' });
  const seg = (box, key, options) => box.replaceChildren(...options.map(([value, text]) => {
    const b = btn(text, () => { S[key] = value; homeSig = ''; save(); drawSource(); apply(); });
    b.setAttribute('aria-pressed', S[key] === value);
    return b;
  }));
  const drawSource = () => { seg(views, 'view', [['normal', 'Normal view'], ['grid', 'Grid view']]); seg(source, 'source', [['yt', 'YouTube'], ['both', 'Both'], ['lib', 'My library']]); };
  drawSource();
  const byName = Object.fromEntries([...body.querySelectorAll(':scope > details')].map(d => [d.querySelector('summary').textContent, d]));
  byName.Layout = look;
  byName.Categories = section('Categories', ...picks(Object.keys(CATS).map(c => 'cat:' + c)));
  byName.Settings.append(fresh);
  const part = n => byName[n];
  const item = text => [...body.querySelectorAll('button, label')].find(x => x.textContent.trim().startsWith(text));
  const box = el('input', { type: 'text', placeholder: 'e.g. black holes len:8-30 -news', onchange: () => smartSearch(box.value) });
  item('Filter (e.g.')?.replaceWith(box);
  box.after(btn('Search', () => smartSearch(box.value)), btn('Clear search', () => { box.value = ''; S.q = ''; save(); show(); }), btn('Random feed', randomFeed));
  ['My library', 'Show my mix'].forEach(t => [...body.querySelectorAll('button')].filter(b => b.textContent === t).forEach(b => b.remove()));
  part('Search').open = true;
  const share = el('input', { type: 'range', min: 0, max: 100, value: S.share, oninput: () => { shelf = []; S.share = +share.value; out.textContent = share.value + '%'; homeSig = ''; set(); } });
  const out = el('output', { textContent: S.share + '%' });
  const group = (name, ...kids) => el('details', { className: 'fk-group' }, el('summary', { textContent: name }), ...kids.filter(Boolean));
  const learn = [btn('It helped me (this video)', () => mark(helped, 'fkHelped', current())), btn('Quiz me later (this video)', () => mark(quiz, 'fkQuiz', current())),
    btn('Export quiz for Anki', exportQuiz), field('goals', 'My goals (one per line)', 'textarea'), btn('Test scorecard', scorecard)], partsBtn = item('Show parts');
  const limit = field('limit', 'Apply interest shares to the YouTube feed', 'input', 'checkbox');
  part('Interests').append(limit);
  body.replaceChildren(status,
    group('1. Alter the feed', part('Search'), el('label', {}, 'My library videos in the feed ', out, share), part('Ranking knobs'), part('Interests'), part('Language (of the videos)'), part('Region (country YouTube ranks for)'), part('Feed actions'),
      section('Imitate a target feed', target, btn('Imitate', imitate))),
    group('2. Filters (show and block)', part('Content types'), part('Categories'), part('Filters')),
    group('3. Preview', views, part('Layout'), partsBtn,
      group('Measure and learn', part('Stats'), ...learn)),
    group('Settings', part('Settings')));
  let sure = false;
  const wipe = btn('Clear my library', () => {
    const n = new Set([...Object.keys(lib), ...Object.keys(pool), ...Object.keys(saved)]).size;
    if (!sure) { sure = true; wipe.textContent = 'Click again to delete ' + n + ' videos'; return setTimeout(() => { sure = false; wipe.textContent = 'Clear my library'; }, 5000); }
    sure = false; wipe.textContent = 'Clear my library';
    Object.keys(lib).forEach(k => delete lib[k]); Object.keys(pool).forEach(k => delete pool[k]);
    Object.keys(saved).forEach(k => delete saved[k]); store('fkSaved', saved);
    store('fkLib', lib); store('fkPool', pool);
    S.saveSeen = false; keepBox.querySelector('input').checked = false; save();   // so it stays empty
    show(); say('Library cleared. Saving of seen videos is now off.');
  });
  const keepBox = field('saveSeen', 'Save videos I see into my library', 'input', 'checkbox');
  share.parentElement.after(keepBox, wipe);
  const topicsSec = section('Topics in your feed', field('readTags', 'Also read video tags (uses more data)', 'input', 'checkbox'), dialBox);
  topicsSec.open = true;
  drawVibe();
  byName.Stats.ontoggle = () => byName.Stats.open && drawStats();
  const metBox = el('div');
  const drawMet = () => metBox.replaceChildren(el('small', { textContent: 'Topics you have met:' }), ...Object.keys(met).sort((a, b) => met[b] - met[a]).slice(0, 20).map(t => btn(t, () => smartSearch(t))));
  byName.Search.append(metBox); byName.Search.addEventListener('toggle', drawMet); drawMet();
  byName['Language (of the videos)'].append(el('p', { textContent: 'Add to library: fetches videos quietly. You see them in the feed only if the library share is above 0%.' }),
    btn('Add these languages to library', fetchLanguages),
    el('p', { textContent: 'Force fetch: searches all your interests in these languages and shows the results now. Watching some teaches YouTube. "Clear search" goes back.' }),
    btn('Force fetch and show', forceFetch));
  topicsSec.append(btn('Group by meaning (downloads a model)', groupByMeaning));
  body.prepend(btn('▶ Library feed', libraryFeed), btn('+ Add this video', addCurrent), btn('Library', openLibrary), btn('One-video dials', openDials), vibeBox, topicsSec);
  const [g1, g2, g3] = body.querySelectorAll(':scope > .fk-group');
  const quick = [...body.children].filter(n => n.tagName === 'BUTTON');
  g1.querySelector('summary').after(section('Library', ...quick, share.parentElement, keepBox, wipe));
  topicsSec.append(vibeBox); topicsSec.open = false;
  part('Interests').after(topicsSec);
  part('Search').open = false;
  g1.open = g2.open = g3.open = true;              // the whole tree is visible at a glance
  const shell = (name, ...kids) => el('div', { className: 'fk-box' }, el('b', { textContent: name }), ...kids);
  const named = t => [...body.querySelectorAll('button')].find(b => b.textContent === t);
  const sp = part('Search'), go = [box, box.nextSibling, box.nextSibling.nextSibling, box.nextSibling.nextSibling.nextSibling];
  const wordList = el('div', { className: 'fk-words' });
  const drawWords = () => {
    const list = Object.keys(met).sort((a, b) => met[b] - met[a]).slice(0, 80);
    wordList.replaceChildren(...(list.length ? list.map(t => {
      const b = btn(t, () => { mixWord(t); drawWords(); }); b.setAttribute('aria-pressed', S.vibe.includes(t)); return b;
    }) : [el('small', { textContent: 'No topics gathered yet. Scroll your home feed.' })]));
  };
  sp.addEventListener('toggle', drawWords); drawWords();
  sp.append(shell('Search', ...go, shown), shell('AI search', vague, named('Search with AI'), named('Copy results for AI')), shell('Topics you met', metBox), shell('Topic mixer', wordList, vibeBox));
  const [feedBtn, dialBtn] = [named('▶ Library feed'), named('One-video dials')];
  g3.querySelector('summary').after(feedBtn, dialBtn);
  const libSec = named('Library').parentElement;
  libSec.append(shell('Your library', ...[...libSec.children].slice(1)));
  named('+ Add this video')?.remove();
  intPage = part('Interests'); topicPage = topicsSec;
  for (const p of [intPage, topicPage]) { p.remove(); p.open = true; p.className = 'fk-page'; }
  const code = el('input', { type: 'text', placeholder: "Paste a friend's feed code", onchange: () => {
    try {
      const got = JSON.parse(decodeURIComponent(atob(code.value.trim())));
      for (const k in DEF) if (k in got && k !== 'apiKey' && k !== 'css' && typeof got[k] === typeof DEF[k]) S[k] = got[k];
      save(); location.reload();
    } catch { say('That is not a feed code.'); }
  } });
  const copyCode = btn('Copy my feed code', () => {
    const { apiKey, aiKey, recipes, goals, ...knobs } = S;
    navigator.clipboard.writeText(btoa(encodeURIComponent(JSON.stringify(knobs)))).then(() => say('Copied. Send it to a friend.'));
  });
  const sets = [...body.querySelectorAll('.fk-group')].find(d => d.querySelector('summary').textContent === 'Settings');
  sets.append(group('Sharing', target.closest('details'), part('Feed actions'), copyCode, code), group('Language and region', part('Language (of the videos)'), part('Region (country YouTube ranks for)')));
  g1.append(sets); sets.open = false;
  setInterval(() => {                               // add button in the Subscribe / like row
    const id = location.pathname === '/watch' && vid(location.href);
    let b = document.querySelector('.fk-like');
    if (!id) return b?.remove();
    const like = [...document.querySelectorAll('#top-level-buttons-computed, segmented-like-dislike-button-view-model, like-button-view-model, ytm-like-button-renderer, button[aria-label^="like this" i]')].find(e => e.offsetHeight);
    if (!b) b = el('button', { onclick: () => { const now = vid(location.href); keep(now, current().title, null); b.textContent = saved[now] ? '✓ Lib' : '+ Lib'; } });
    if (like && !(b.isConnected && !b.classList.contains('fk-float'))) {
      let row = like, child = like;
      while (row.parentElement && row.parentElement.offsetHeight < 90) row = row.parentElement;
      while (child !== row && child.parentElement !== row) child = child.parentElement;
      b.className = 'fk-add fk-like'; child.before(b);
    } else if (!like && !b.isConnected) { b.className = 'fk-add fk-like fk-float'; document.body.append(b); }
    const text = saved[id] ? '✓ Lib' : '+ Lib';
    if (b.textContent !== text) b.textContent = text;
  }, 1000);
  const THEMES = { '': '',
    black: 'html{--yt-spec-base-background:#000!important}html,body,ytd-app,ytm-app,ytd-masthead,.mobile-topbar-header,ytm-watch{background:#000!important}',
    round: 'ytd-thumbnail,yt-thumbnail-view-model,ytm-thumbnail-cover,.video-thumbnail-container-large{border-radius:20px!important;overflow:hidden!important}',
    trainer: 'button[class*="ytSpecButtonShapeNextHost"],button[class*="yt-spec-button-shape-next"]{background:#58cc02!important;color:#fff!important;border-radius:14px!important;box-shadow:0 4px 0 #46a302!important}' };
  const custom = el('style');
  const paintYt = () => custom.textContent = (THEMES[S.theme] || '') + '\n' + S.css;
  const pickTheme = el('select', { onchange: () => { S.theme = pickTheme.value; save(); paintYt(); } },
    ...[['', 'YouTube default'], ['black', 'Pure black'], ['round', 'Round thumbnails'], ['trainer', 'Arabic trainer buttons']].map(([value, textContent]) => el('option', { value, textContent })));
  pickTheme.value = S.theme;
  const cssBox = el('textarea', { value: S.css, placeholder: 'Your own CSS for YouTube', onchange: () => { S.css = cssBox.value; save(); paintYt(); } });
  sets.append(group('YouTube appearance', pickTheme, cssBox));
  paintYt(); document.head.append(custom);
  document.head.append(el('style', { textContent: `
    .fk-nav{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:space-around;padding:6px 6px calc(6px + env(safe-area-inset-bottom,0px));background:#181818;border-top:1px solid #555}
    #fk-view{padding-bottom:90px} #fk-view button[aria-pressed=true],.fk-words button[aria-pressed=true]{background:#3b6fe0!important}
    .fk-page>summary{display:none} #fk-view .fk-word{display:flex;gap:6px;align-items:center} #fk-view .fk-word span{flex:1}
    .fk-words{max-height:180px;overflow:auto} .fk-grip{touch-action:none;cursor:grab;padding:4px 12px;font-size:20px}
    .fk-like{flex:none;align-self:center;white-space:nowrap} .fk-float{position:fixed;left:10px;bottom:120px;z-index:99999;background:#333!important;color:#fff!important}
    .fk-box{border:2px solid #8887;border-radius:14px;box-shadow:inset 0 2px 6px #0004;padding:10px;margin:10px 0}
    .fk-tabs{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}` }));
  document.head.append(el('style', { textContent: `
    #fk-view{position:fixed;inset:0;z-index:100000;overflow:auto;padding:16px;background:#fff;color:#111;font:14px Roboto,Arial,sans-serif}
    #fk-view[hidden]{display:none} .fk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
    .fk-grid a{display:flex;flex-direction:column;color:inherit;text-decoration:none;gap:4px} .fk-grid img{width:100%;border-radius:8px}
    html.fk-on :is(${CARD}){transition:opacity .35s} html.fk-on :is(${CARD}):not([data-fk]){order:999999999;visibility:hidden;height:0!important;min-height:0!important;overflow:hidden}
    html.fk-on :is(${CARD}):not([data-fk])>*{visibility:hidden}
    html.fk-noshorts :is(ytm-reel-shelf-renderer,ytd-reel-shelf-renderer,ytm-rich-section-renderer:has(a[href^="/shorts/"]),ytd-rich-section-renderer:has(a[href^="/shorts/"])){display:none!important}
    html.fk-noposts :is(ytm-backstage-post-thread-renderer,ytm-post-renderer,ytd-post-renderer,ytm-rich-item-renderer:has(a[href^="/post/"]),ytm-rich-section-renderer:has(a[href^="/post/"]),ytd-rich-item-renderer[is-post]){display:none!important}
    .fk-stop>:is(ytm-continuation-item-renderer,ytd-continuation-item-renderer){display:none!important}
    #fk-tail{order:999999998;grid-column:1/-1;display:flex;flex-direction:column;align-items:center;gap:10px;padding:24px 16px;width:100%;box-sizing:border-box;text-align:center;font:14px Roboto,Arial,sans-serif}
    #fk-tail i{width:28px;height:28px;border:3px solid #8884;border-top-color:#3b6fe0;border-radius:50%;animation:fk-spin .8s linear infinite}
    #fk-tail button{font:600 13px Roboto,Arial,sans-serif;color:#fff;background:#3b6fe0;border:0;border-radius:18px;padding:9px 14px}
    @keyframes fk-pulse{from{opacity:.35}to{opacity:.8}}
    #fk-load{position:fixed;inset:48px 0 0;z-index:99998;background:#0f0f0f;color:#eee;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font:15px Roboto,Arial,sans-serif}
    #fk-load[hidden]{display:none} #fk-load i{width:38px;height:38px;border:4px solid #444;border-top-color:#3b6fe0;border-radius:50%;animation:fk-spin .8s linear infinite}
    @keyframes fk-spin{to{transform:rotate(360deg)}}
    #fk-view .fk-grid,#fk-home .fk-grid,.fk-gridded{display:grid!important;grid-template-columns:var(--fk-cols)!important;gap:var(--fk-gap)!important;align-items:start}
    #fk-view .fk-grid>a{min-width:0;overflow-wrap:anywhere}
    .fk-gridded>*{width:auto!important;max-width:none!important;min-width:0!important;margin:0!important}
    .fk-gridded>:not(${CARD},.fk-card){grid-column:1/-1}
    .fk-map{position:relative;height:80vh;min-height:520px} .fk-map svg{position:absolute;width:100%;height:100%} .fk-map line{stroke:#2457d6;stroke-width:.2}
    .fk-node{position:absolute;transform:translate(-50%,-50%);display:flex;max-width:30%} .fk-node button{border:2px solid #2457d6;background:#fff;color:#111;border-radius:20px;padding:8px 12px;cursor:pointer}
    .fk-center button{background:#2457d6;color:#fff;font-size:18px;padding:18px}
    #fk,#fk-view,#fk-home{--bg:#212121;--fg:#eee;--soft:#333;--line:#555;--acc:#3b6fe0;background:var(--bg);color:var(--fg)!important;font:14px/1.4 Roboto,Arial,sans-serif;text-align:left}
    #fk{position:fixed;right:10px;bottom:64px;z-index:99999;max-width:min(300px,88vw);border:2px solid var(--acc);border-radius:12px}
    #fk>summary{padding:10px 14px;font-weight:700;cursor:pointer} #fk>summary::after{content:attr(data-state);font-weight:400;opacity:.7;margin-left:8px;font-size:12px}
    #fk .fk-body{max-height:62vh;overflow:auto;padding:0 12px 12px}
    #fk :is(label,summary,div,b,p,li,output,details),#fk-view :is(h2,b,small,p),#fk-home :is(h2,b,small,p){color:var(--fg)!important}
    #fk button,#fk-view button{font:600 13px Roboto,Arial,sans-serif;color:#fff!important;background:var(--soft);border:1px solid var(--line);border-radius:18px;padding:8px 12px;margin:3px;cursor:pointer;box-shadow:0 1px 2px #0006}
    #fk button:active,#fk-view button:active{transform:translateY(1px)} #fk .fk-seg{display:flex} #fk .fk-seg button{flex:1;padding:7px 4px} #fk .fk-seg button[aria-pressed=true]{background:var(--acc);border-color:var(--acc)}
    #fk :is(input,select,textarea){font:inherit;color:#111;background:#eee;border:1px solid var(--line);border-radius:6px;padding:4px;accent-color:var(--acc)}
    #fk .fk-body>details{border-top:1px solid var(--line);padding:6px 0} #fk summary{cursor:pointer;font-weight:700} #fk label{display:block;margin:8px 0} #fk meter{display:block;width:100%}
    #fk input[type=range],#fk textarea,#fk input[type=text]{display:block;width:100%;box-sizing:border-box} #fk input[type=number]{width:60px} #fk textarea{height:56px} #fk a{color:#8ab4ff}
    #fk-home{padding:16px 24px} html.fk-onlylib :is(ytd-rich-grid-renderer,ytm-rich-grid-renderer,ytd-background-promo-renderer){display:none!important}
    #fk-home .fk-grid a{display:flex;flex-direction:column;gap:6px;color:inherit;text-decoration:none;min-width:0;overflow-wrap:anywhere} #fk-home img{width:100%;border-radius:12px} #fk-home small{opacity:.7}
    :is(#fk-home,#fk-view) b,.fk-gridded :is(#video-title,h3){display:-webkit-box!important;-webkit-box-orient:vertical;-webkit-line-clamp:var(--fk-lines,2)!important;overflow:hidden}
    html.fk-nothumbs :is(#fk-home img,#fk-view img,.fk-gridded ytd-thumbnail,.fk-gridded yt-thumbnail-view-model){display:none!important}
    #fk-view{background:var(--bg);color:var(--fg)}
    :is(#fk-home,#fk-view) img{aspect-ratio:16/9;object-fit:cover;background:var(--soft)} #fk .fk-pick{align-items:center}
    #fk .fk-group{border-top:1px solid var(--line);padding:8px 0} #fk .fk-group>summary{font-size:15px} #fk .fk-group>details{margin-left:10px;padding:4px 0}
    .fk-only>:not(.fk-card){display:none!important}
    .fk-card{display:flex;flex-direction:column;gap:4px;box-sizing:border-box;min-width:0;width:calc(100% / var(--ytd-rich-grid-items-per-row,1) - 16px);margin:8px;color:inherit;text-decoration:none;overflow-wrap:anywhere;font:14px/1.4 Roboto,Arial,sans-serif}
    .fk-card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:10px} .fk-card small{opacity:.7} .fk-nothumbs .fk-card img{display:none}
    .fk-card b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--fk-lines,2);overflow:hidden}
    .fk-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 8px 10px} .fk-chips button{font:12px Roboto,Arial,sans-serif;color:inherit;background:#8883;border:1px solid #8886;border-radius:14px;padding:5px 10px;cursor:pointer}
    .fk-pie{width:180px;height:180px;border-radius:50%;margin:12px auto} #fk-view label{display:block;margin:10px 0} #fk-view input:not([type=checkbox]){width:100%;box-sizing:border-box}
    #fk-view .fk-one{grid-template-columns:minmax(0,420px)!important}
    #fk-reel{position:fixed;inset:0;z-index:100001;background:#000;color:#fff;font:15px Roboto,Arial,sans-serif;text-align:center}
    #fk-reel[hidden]{display:none} #fk-reel .fk-screen{position:absolute;inset:0;margin:auto;width:min(100%,56.25vh)}
    #fk-reel iframe{width:100%;height:100%;border:0} #fk-reel .fk-pad{position:absolute;inset:0;touch-action:none;cursor:pointer}
    #fk-reel .fk-top{position:absolute;top:env(safe-area-inset-top,0px);left:0;right:0;display:flex;justify-content:center;align-items:center;gap:10px;padding:8px}
    #fk-reel .fk-info{position:absolute;bottom:env(safe-area-inset-bottom,0px);left:0;right:0;display:flex;flex-direction:column;gap:6px;padding:12px;background:linear-gradient(#0000,#000c)}
    #fk-reel button,#fk-reel select{font:600 14px Roboto,Arial,sans-serif;color:#fff;background:#333c;border:1px solid #666;border-radius:18px;padding:8px 14px;margin:3px} #fk-reel a{color:#8ab4ff;margin-left:8px}
    #fk .fk-group details{margin-left:4px;padding:5px 0 5px 12px;border-left:2px solid var(--line)}
    #fk .fk-group>details>summary{font-weight:500}
    #fk-chan{position:fixed;left:10px;bottom:64px;z-index:99999}
    div.fk-add{display:flex;flex-wrap:wrap;gap:4px;width:auto;padding:0;background:none;border:0;cursor:auto}
    .fk-add button{font:600 12px Roboto,Arial,sans-serif;color:inherit;background:#8883;border:1px solid #8886;border-radius:14px;padding:5px 10px;cursor:pointer} .fk-add span[hidden]{display:none}
    .fk-ch{align-self:flex-start;width:max-content;margin:4px 8px;padding:5px 10px;font:600 12px Roboto,Arial,sans-serif;color:#fff;background:#333;border:1px solid #666;border-radius:14px;cursor:pointer}
    .fk-add{align-self:flex-start;width:max-content;margin:4px 8px;padding:5px 10px;font:600 12px Roboto,Arial,sans-serif;color:inherit;background:#8883;border:1px solid #8886;border-radius:14px;cursor:pointer}
    #fk-view details{margin:6px 0 6px 4px;padding-left:12px;border-left:2px solid #8886} #fk-view summary{cursor:pointer;font-weight:700;padding:6px 0}
    .fk-row{display:flex;align-items:center;gap:8px;margin:6px 0} .fk-row img{width:64px;flex:none;border-radius:6px} .fk-row a{flex:1;min-width:0;cursor:pointer;overflow-wrap:anywhere}
    #fk-reel .fk-toc{position:absolute;inset:auto 0 0;max-height:70%;overflow:auto;background:#181818;padding:10px;text-align:left} #fk-reel .fk-toc[hidden]{display:none}
    #fk-reel .fk-chapter{display:block;width:100%;text-align:left;border-radius:8px} #fk-reel .fk-chapter[aria-current=true]{background:#3b6fe0}
    #fk .fk-word{display:flex;gap:6px;align-items:center;margin:4px 0} #fk .fk-word span{flex:1}
    #fk .fk-tiles{display:flex;gap:6px} #fk .fk-tiles>div{flex:1;background:var(--soft);border-radius:10px;padding:8px;text-align:center} #fk .fk-tiles b{display:block;font-size:20px} #fk h4{margin:14px 0 6px}
    .fk-bar{height:8px;background:#8884;border-radius:4px;overflow:hidden;margin:2px 0 8px} .fk-bar i{display:block;height:100%;background:#3b6fe0}
    .fk-chart{display:flex;gap:12px;align-items:center} .fk-donut{width:96px;height:96px;flex:none;border-radius:50%;mask:radial-gradient(circle,#0000 45%,#000 46%)}
    .fk-badge{font:12px Roboto,Arial,sans-serif;color:#3b82f6;padding:4px 0}
    ytd-rich-grid-row,ytd-rich-grid-row>#contents{display:contents!important}
    @media (prefers-color-scheme:dark){#fk{background:#212121;color:#eee}#fk a{color:#8ab4ff}}` }));
  document.head.append(el('style', { textContent: `
    #fk-view .fk-fm details{margin:0 0 0 2px;padding-left:10px;border:0} #fk-view .fk-fm summary{padding:3px 0;font-weight:400}
    #fk-view .fk-file{padding:3px 0 3px 14px} #fk-view .fk-fm .fk-grip{display:inline-block;touch-action:none;cursor:grab;padding:0 8px 0 2px;font-size:inherit;user-select:none;-webkit-user-select:none}
    #fk-view .fk-fm :is(summary,a){user-select:none;-webkit-user-select:none}
    #fk-view .fk-fm button{background:none;border:0;box-shadow:none;padding:3px 0 3px 14px;margin:0;font-weight:400;color:inherit!important}
    #fk-view .fk-fm label{margin:0;padding-left:14px}
    #fk-view .fk-over{outline:2px solid #3b6fe0}
    .fk-ghost{position:fixed;z-index:100002;pointer-events:none;max-width:70vw;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;background:#3b6fe0;color:#fff;padding:2px 8px}` }));
  document.body.append(panel, view, stage, veilBox);
  veil();
  drawPickers(); drawStats();
  const fresh2 = n => n.nodeType === 1 && !n.closest('#fk, #fk-view, #fk-reel, .fk-card, .fk-add, .fk-badge, .fk-chips') && (n.matches(ANY + ',' + SHELF + ',' + ROW) || !!n.querySelector(ANY + ',' + ROW));
  new MutationObserver(list => { if (list.some(m => [...m.addedNodes].some(fresh2))) later(); }).observe(document.body, { childList: true, subtree: true });
  addEventListener('yt-navigate-finish', later);
  apply();
})();
