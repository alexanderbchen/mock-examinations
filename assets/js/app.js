/* SSA Mock Exams: timed mock competitions that run on GitHub Pages. Plain JavaScript, no build step. */
(() => {
  'use strict';

  // ------------------------------------------------------------------ settings
  const CONFIG = {
    autoSubmitAfterViolations: 3,  // recorded exits before the test submits itself; 0 = never
    leaderboardEndpoint: 'https://script.google.com/macros/s/AKfycbw7GnrDiRptnqhy5Aqe-w-rK9YBRYWs4Zrr5OvJNuTGQLN875pLcgaE8v1ou6scBL6p_A/exec',       // Google Apps Script web app URL (see tools/leaderboard.gs); empty = scores stay on each device
    googleClientId: '69247996361-blp0mjms0rac72p206fdg8rikbk699fm.apps.googleusercontent.com',   // Google sign-in client ID (ends in .apps.googleusercontent.com); empty = leaderboard passwords instead
    olympiadEndpoint: '',          // optional URL that accepts multipart POSTs of uploaded solutions
    maxUploadMB: 20,
    authorUrl: 'https://alexanderbchen.github.io',
    teamUrl: 'https://sites.google.com/view/ssamo-ssa-mathematics-olympiad/home',
    store: 'ssa-mocks/v1/'
  };

  const CAT = window.SSA_CATALOG || { competitions: [] };
  const $ = (id) => document.getElementById(id);
  const app = $('app'), lockEl = $('lock'), modalEl = $('modal'), toastEl = $('toast'), shieldEl = $('shield'), remindEl = $('remind');
  const setPage = (...nodes) => app.replaceChildren(...nodes.flat(Infinity).filter((x) => x != null && x !== false));

  // ------------------------------------------------------------------ helpers
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'html') n.innerHTML = v;
        else if (k === 'dataset') Object.assign(n.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return n;
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d = null) { try { const v = localStorage.getItem(CONFIG.store + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(CONFIG.store + k, JSON.stringify(v)); } catch (e) { toast('Browser storage is full, so progress may not survive a refresh.'); } },
    del(k) { try { localStorage.removeItem(CONFIG.store + k); } catch (e) { /* ignore */ } }
  };
  const pad3 = (v) => (v == null || v === '' ? '' : String(v).padStart(3, '0'));
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function clock(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    if (h >= 48) return `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
  }
  const durationText = (min) => (min >= 2880 && min % 1440 === 0 ? `${min / 1440} days` : min > 90 ? `${min / 60} hours` : `${min} minutes`);
  const dateText = (t) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const fmtScore = (x) => (Number.isInteger(x) ? String(x) : Number(x).toFixed(1));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const randToken = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  function setTitle(t) { document.title = t ? `${t} | SSA Mock Exams` : 'SSA Mock Exams'; }
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3400);
  }
  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function alexify(text) {
    const parts = String(text).split('Alex Chen');
    const out = [];
    parts.forEach((p, i) => {
      if (i) out.push(el('a', { href: CONFIG.authorUrl, target: '_blank', rel: 'noopener' }, 'Alex Chen'));
      if (p) out.push(p);
    });
    return out;
  }
  function unscramble(s) {
    const salt = 'SSA-mocks-2027';
    const raw = atob(s || '');
    let out = '';
    for (let i = 0; i < raw.length; i++) out += String.fromCharCode(raw.charCodeAt(i) ^ salt.charCodeAt(i % salt.length));
    return out;
  }
  const isTyped = (fmt) => fmt === 'short' || fmt === 'guts';
  function keyOf(t) { const s = unscramble(t.key); return isTyped(t.format) ? JSON.parse(s) : s.split(','); }
  function findTest(id) {
    for (const c of CAT.competitions) {
      for (const tr of c.tracks) {
        for (const t of tr.tests) if (t.id === id) return { comp: c, track: tr, test: t };
        if (tr.preview && tr.preview.id === id) return { comp: c, track: tr, test: tr.preview };
      }
      if (c.preview && c.preview.id === id) return { comp: c, track: null, test: c.preview };
    }
    return null;
  }
  function typeset(node) {
    const run = () => window.MathJax.typesetPromise([node]).catch((e) => console.warn('MathJax', e));
    if (window.MathJax && window.MathJax.typesetPromise) return run();
    return new Promise((resolve) => {
      const started = Date.now();
      const t = setInterval(() => {
        if (window.MathJax && window.MathJax.typesetPromise) { clearInterval(t); run().then(resolve); }
        else if (Date.now() - started > 20000) { clearInterval(t); resolve(); }
      }, 100);
    });
  }

  // ------------------------------------------------------------------ short answers: read what a student types
  const MathIn = (() => {
    function tokenize(src) {
      const s = String(src).replace(/[−–—]/g, '-').replace(/[×·⋅∗]/g, '*').replace(/÷/g, '/')
        .replace(/π/g, 'pi').replace(/√/g, 'sqrt').toLowerCase();
      const toks = [];
      let i = 0;
      while (i < s.length) {
        const c = s[i];
        if (/\s/.test(c)) { i++; continue; }
        const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
        if (m) { toks.push({ t: 'num', v: parseFloat(m[0]), s: m[0] }); i += m[0].length; continue; }
        if (s.startsWith('sqrt', i)) { toks.push({ t: 'sqrt' }); i += 4; continue; }
        if (s.startsWith('pi', i)) { toks.push({ t: 'pi' }); i += 2; continue; }
        if ('+-*/^()'.includes(c)) { toks.push({ t: c }); i++; continue; }
        if (c === '[' || c === '{') { toks.push({ t: '(' }); i++; continue; }
        if (c === ']' || c === '}') { toks.push({ t: ')' }); i++; continue; }
        throw new Error('unreadable');
      }
      return toks;
    }
    function parse(src) {
      const toks = tokenize(src);
      let p = 0;
      const peek = () => toks[p];
      const take = (t) => { if (!toks[p] || toks[p].t !== t) throw new Error('expected ' + t); p++; };
      const opens = (k) => k && (k.t === 'pi' || k.t === 'sqrt' || k.t === '(');
      function expr() {
        let a = term();
        while (peek() && (peek().t === '+' || peek().t === '-')) { const op = toks[p++].t; a = { op, a, b: term() }; }
        return a;
      }
      function term() {
        let a = signed();
        for (;;) {
          const k = peek();
          if (k && (k.t === '*' || k.t === '/')) { p++; a = { op: k.t, a, b: signed() }; }
          else if (opens(k)) a = { op: '*', a, b: power(), implicit: true };
          else return a;
        }
      }
      function signed() {
        const k = peek();
        if (k && (k.t === '-' || k.t === '+')) { p++; const a = signed(); return k.t === '-' ? { op: 'neg', a } : a; }
        return power();
      }
      function power() {
        const base = primary();
        if (peek() && peek().t === '^') { p++; return { op: '^', a: base, b: signed() }; }
        return base;
      }
      function primary() {
        const k = toks[p++];
        if (!k) throw new Error('incomplete');
        if (k.t === 'num') return { op: 'num', v: k.v, s: k.s };
        if (k.t === 'pi') return { op: 'pi' };
        if (k.t === 'sqrt') {
          if (peek() && peek().t === '(') { p++; const a = expr(); take(')'); return { op: 'sqrt', a }; }
          return { op: 'sqrt', a: power() };
        }
        if (k.t === '(') { const a = expr(); take(')'); return { op: 'par', a }; }
        throw new Error('unexpected');
      }
      const tree = expr();
      if (p !== toks.length) throw new Error('unreadable');
      return tree;
    }
    function value(n) {
      switch (n.op) {
        case 'num': return n.v;
        case 'pi': return Math.PI;
        case 'par': return value(n.a);
        case 'neg': return -value(n.a);
        case 'sqrt': return Math.sqrt(value(n.a));
        case '+': return value(n.a) + value(n.b);
        case '-': return value(n.a) - value(n.b);
        case '*': return value(n.a) * value(n.b);
        case '/': return value(n.a) / value(n.b);
        case '^': return Math.pow(value(n.a), value(n.b));
        default: return NaN;
      }
    }
    const bare = (n) => (n.op === 'par' ? n.a : n);
    function tex(n) {
      switch (n.op) {
        case 'num': return n.s;
        case 'pi': return '\\pi';
        case 'par': return '\\left(' + tex(n.a) + '\\right)';
        case 'neg': return '-' + tex(n.a);
        case 'sqrt': return '\\sqrt{' + tex(bare(n.a)) + '}';
        case '+': return tex(n.a) + '+' + tex(n.b);
        case '-': return tex(n.a) + '-' + tex(n.b);
        case '*': return tex(n.a) + (n.implicit ? '\\,' : '\\cdot ') + tex(n.b);
        case '/': return '\\frac{' + tex(bare(n.a)) + '}{' + tex(bare(n.b)) + '}';
        case '^': return '{' + tex(n.a) + '}^{' + tex(bare(n.b)) + '}';
        default: return '';
      }
    }
    function read(src) {
      const parts = String(src).split(/,|;|\band\b/i).map((x) => x.trim()).filter(Boolean);
      if (!parts.length) throw new Error('empty');
      const values = [], texs = [];
      for (const part of parts) {
        if (part.includes(':')) {
          const [l, r] = part.split(':');
          const a = parse(l), b = parse(r);
          values.push(value(a) / value(b));
          texs.push(tex(a) + ':' + tex(b));
        } else {
          const t = parse(part);
          values.push(value(t));
          texs.push(tex(t));
        }
      }
      if (values.some((v) => !Number.isFinite(v))) throw new Error('not a number');
      return { values, tex: texs.join(',\\ ') };
    }
    return { read };
  })();

  // Binomial coefficients: C(2027, 1013), binom(2027, 1013), 2027 choose 1013, \binom{2027}{1013}, 2027!/(1013!1014!).
  // Big ones like C(2027, 1013) (about 10^608) can't be compared as decimals, so they are read as the pair n, k.
  function readBinom(src) {
    const s = String(src || '').toLowerCase().replace(/\\/g, '').replace(/\s+/g, '').replace(/[{[]/g, '(').replace(/[}\]]/g, ')');
    let m = /^[dt]?binom\((\d+)\)\((\d+)\)$/.exec(s) || /^(?:[dt]?binom|choose|c|ncr)\((\d+),(\d+)\)$/.exec(s)
      || /^\(?(\d+)(?:choose|c|ncr)(\d+)\)?$/.exec(s);
    if (m) return { n: +m[1], k: +m[2] };
    m = /^(\d+)!\/\(?(\d+)!\*?(\d+)!\)?$/.exec(s) || /^(\d+)!\/(\d+)!\/(\d+)!$/.exec(s);
    return m && +m[2] + +m[3] === +m[1] ? { n: +m[1], k: +m[2] } : null;
  }
  function binomValue(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let v = 1;
    for (let i = 1; i <= k; i++) v = (v * (n - k + i)) / i;
    return v;
  }
  const THOUSANDS = /^[-+]?\d{1,3}(,\d{3})+$/;  // 20,000,000 is one number, not three
  const noDegrees = (s) => String(s).replace(/°|\^\s*\{?\s*\\?circ\s*\}?|\bdegrees?\b|\bdeg\b/gi, '').trim();  // 9° or 9 degrees reads as 9

  function checkShort(input, key) {
    const raw = String(input ?? '').trim();
    if (!raw) return 'blank';
    if (key.kind === 'letter') {
      const m = /^\(?\s*([a-e])\s*\)?$/i.exec(raw);
      return m && m[1].toUpperCase() === key.letter ? 'correct' : 'wrong';
    }
    const b = readBinom(raw);
    if (key.kind === 'binom') return b && b.n === key.n && (b.k === key.k || b.k === key.n - key.k) ? 'correct' : 'wrong';
    const near = (x, y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y));
    const judge = (got) => {
      if (key.kind === 'all') {
        if (got.length !== key.vals.length) return false;
        const used = new Set();
        for (const v of got) {
          const j = key.vals.findIndex((k, i) => !used.has(i) && near(v, k));
          if (j < 0) return false;
          used.add(j);
        }
        return true;
      }
      return got.length === 1 && key.vals.some((k) => near(got[0], k));
    };
    const tries = [];
    try { tries.push(MathIn.read(raw).values); } catch (e) { /* not a plain expression */ }
    if (noDegrees(raw) !== raw && noDegrees(raw)) try { tries.push(MathIn.read(noDegrees(raw)).values); } catch (e) { /* still unreadable */ }
    if (THOUSANDS.test(raw)) tries.push([Number(raw.replace(/,/g, ''))]);
    if (b && Number.isFinite(binomValue(b.n, b.k))) tries.push([binomValue(b.n, b.k)]);
    return tries.some(judge) ? 'correct' : 'wrong';
  }

  // ------------------------------------------------------------------ leaderboard
  const byRank = (a, b) => (b.score - a.score) || (a.at - b.at);
  const rankAt = (rows, i) => { let k = i; while (k > 0 && Number(rows[k - 1].score) === Number(rows[i].score)) k--; return k + 1; };
  const LB = {
    shared() { return !!CONFIG.leaderboardEndpoint; },
    jsonp(params, ms) {
      return new Promise((resolve, reject) => {
        const name = 'ssaLb_' + Math.random().toString(36).slice(2);
        const s = document.createElement('script');
        let timer = null;
        const done = () => { clearTimeout(timer); window[name] = () => {}; s.remove(); };
        timer = setTimeout(() => { done(); reject(new Error('timeout')); }, ms || 12000);
        window[name] = (data) => { done(); resolve(data); };
        s.onerror = () => { done(); reject(new Error('network')); };
        const q = new URLSearchParams(Object.assign({}, params, { callback: name }));
        // Score submissions carry the device's time zone; the sheet keeps only the country it points to.
        if (/^(submit|olysubmit|relaysubmit)$/.test(params.action)) q.set('tz', Intl.DateTimeFormat().resolvedOptions().timeZone || '');
        s.src = CONFIG.leaderboardEndpoint + (CONFIG.leaderboardEndpoint.includes('?') ? '&' : '?') + q.toString();
        document.head.append(s);
      });
    },
    local(test) { return store.get('board/' + test, []); },
    best(rows) {
      const m = new Map();
      for (const r of rows) {
        const k = String(r.name).trim().toLowerCase();
        const c = m.get(k);
        if (!c || (r.at || 0) < (c.at || 0)) m.set(k, r);
      }
      return [...m.values()].sort(byRank);
    },
    async submit(entry) {
      const rows = this.local(entry.test);
      rows.push(entry);
      store.set('board/' + entry.test, rows.slice(-300));
      if (!this.shared()) return null;
      try { const r = await this.jsonp(Object.assign({ action: 'submit' }, entry)); return !!(r && r.ok); } catch (e) { return false; }
    },
    async auth(test, attempt, credential) {
      try { const r = await this.jsonp({ action: 'auth', test, attempt, credential }); return r || { ok: false }; } catch (e) { return { ok: false, error: 'network' }; }
    },
    async removeGoogle(test, credential) {
      try { const r = await this.jsonp({ action: 'remove', test, credential }); return r && r.ok ? r : { ok: false, removed: 0, error: r && r.error }; } catch (e) { return { ok: false, error: 'network' }; }
    },
    forgetLocal(test, name) {
      const who = String(name).trim().toLowerCase();
      store.set('board/' + test, this.local(test).filter((x) => String(x.name).trim().toLowerCase() !== who));
    },
    async remove(test, name, key) {
      const local = this.local(test), who = name.trim().toLowerCase();
      const keep = local.filter((x) => !(String(x.name).trim().toLowerCase() === who && x.key && x.key === key));
      store.set('board/' + test, keep);
      if (!this.shared()) return { ok: true, removed: local.length - keep.length };
      try { const r = await this.jsonp({ action: 'remove', test, name, key }); return r && r.ok ? r : { ok: false, removed: 0 }; } catch (e) { return { ok: false, error: 'network' }; }
    },
    async board(test) {
      if (this.shared()) {
        try {
          const r = await this.jsonp({ action: 'board', test });
          if (r && r.ok && Array.isArray(r.rows)) return { shared: true, rows: r.rows.slice().sort(byRank), pending: Number(r.pending) || 0, stats: r.stats || null, review: Array.isArray(r.review) ? r.review : [] };
        } catch (e) { /* fall back to this device */ }
      }
      return { shared: false, failed: this.shared(), rows: this.best(this.local(test)) };
    }
  };
  let pendingSubmit = null;

  // ------------------------------------------------------------------ test data (loaded only on Start)
  const TESTS = {};
  window.SSA = { register(t) { TESTS[t.id] = t; } };
  function loadTest(id) {
    if (TESTS[id]) return Promise.resolve(TESTS[id]);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `data/tests/${encodeURIComponent(id)}.js`;
      s.onload = () => (TESTS[id] ? resolve(TESTS[id]) : reject(new Error('The test file loaded but is empty.')));
      s.onerror = () => reject(new Error('The test didn\u2019t load. Check your connection and try again.'));
      document.head.append(s);
    });
  }

  // ------------------------------------------------------------------ uploaded files (IndexedDB)
  const idb = {
    db: null,
    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((resolve, reject) => {
        const r = indexedDB.open('ssa-mocks', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('files');
        r.onsuccess = () => resolve((this.db = r.result));
        r.onerror = () => reject(r.error);
      });
    },
    async put(key, value) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    },
    async get(key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const q = db.transaction('files').objectStore('files').get(key);
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
    }
  };

  // ------------------------------------------------------------------ fullscreen
  const fs = {
    supported() { const d = document.documentElement; return !!(d.requestFullscreen || d.webkitRequestFullscreen); },
    active() { return !!(document.fullscreenElement || document.webkitFullscreenElement); },
    enter() {
      const d = document.documentElement;
      try {
        const p = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen && d.webkitRequestFullscreen();
        return Promise.resolve(p).catch(() => {});
      } catch (e) { return Promise.resolve(); }
    },
    exit() {
      if (!this.active()) return;
      try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* ignore */ }
    }
  };

  // ------------------------------------------------------------------ router
  let ctx = null;          // current exam: { attempt, test, files, ticker, finishing, ui }
  let bootResume = true;   // the first route after a page load

  function route() {
    closeModal();
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    if (parts[0] === 'u') return renderPhone(parts[1], parts[2], parts[3]);
    const active = store.get('active');
    if (active && store.get('attempt/' + active.attemptId)) {
      if (parts[0] !== 'exam' || parts[1] !== active.testId) { location.replace('#/exam/' + encodeURIComponent(active.testId)); return; }
      openExam(active);
      return;
    }
    if (active) store.del('active');
    bootResume = false;
    leaveExamMode();
    window.scrollTo(0, 0);
    markNav(parts);
    if (!parts.length) return renderHome();
    if (parts[0] === 'c') {
      const c = CAT.competitions.find((x) => x.id === parts[1]);
      if (!c) return renderMissing();
      if (parts[2]) {
        const tr = c.tracks.find((x) => x.id === parts[2]);
        return tr ? renderTrack(c, tr) : renderMissing();
      }
      return renderCompetition(c);
    }
    if (parts[0] === 't') return renderBriefing(parts[1]);
    if (parts[0] === 'r') return renderResults(parts[1]);
    if (parts[0] === 'errata') return renderErrata();
    if (parts[0] === 'relay') return window.SSARelay.render({ el, setPage, setTitle, typeset, toast, jwtClaims, googleButton, confirmModal, jsonp: (params, ms) => LB.jsonp(params, ms) });
    if (parts[0] === 'l') return parts[1] ? renderBoard(parts[1]) : renderBoards();
    if (parts[0] === 'exam') return renderMissing('That test isn\u2019t running right now. Pick a test and press Start.');
    return renderMissing();
  }
  function markNav(parts) {
    let key = parts.length ? '' : 'home';
    if (parts[0] === 'c') key = parts[1];
    else if (parts[0] === 'l') key = 'l';
    else if (parts[0] === 'relay') key = 'relay';
    else if (parts[0] === 't' || parts[0] === 'r') {
      const id = parts[0] === 't' ? parts[1] : (store.get('result/' + parts[1]) || {}).testId;
      const f = id && findTest(id);
      if (f) key = f.comp.id;
    }
    document.querySelectorAll('.nav-links a[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === key));
    document.querySelectorAll('.nav-group').forEach((g) => g.classList.toggle('active', !!g.querySelector('a.active')));
  }
  function closeMenus() { document.querySelectorAll('.nav-group.open').forEach((g) => { g.classList.remove('open'); g.querySelector('.nav-group-btn').setAttribute('aria-expanded', 'false'); }); }
  document.querySelectorAll('.nav-group-btn').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation(); const g = b.parentElement, open = !g.classList.contains('open'); closeMenus();
    if (open) { g.classList.add('open'); b.setAttribute('aria-expanded', 'true'); }
  }));
  document.addEventListener('click', closeMenus);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

  // ------------------------------------------------------------------ page building blocks
  function crumbs(items) {
    const out = [];
    items.forEach((it, i) => {
      if (i) out.push(el('span', { 'aria-hidden': 'true' }, '/'));
      out.push(it.href ? el('a', { href: it.href }, it.label) : el('span', {}, it.label));
    });
    return el('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, out);
  }
  function pageHead({ trail, eyebrow, title, subtitle, meta }) {
    return el('header', { class: 'band hero' }, el('div', { class: 'wrap' }, el('div', { class: 'hero-inner hero-inner--page' },
      trail ? crumbs(trail) : null,
      eyebrow ? el('p', { class: 'eyebrow' }, eyebrow) : null,
      el('h1', { class: 'title title--page' }, title),
      subtitle ? el('p', { class: 'subtitle' }, subtitle) : null,
      meta ? el('p', { class: 'meta' }, meta) : null)));
  }
  function band(title, content, tint) {
    return el('section', { class: 'band' + (tint ? ' band--tint' : '') }, el('div', { class: 'wrap' }, el('div', { class: 'band-inner' },
      el('div', { class: 'sec-grid' },
        el('div', { class: 'sec-aside' }, el('h2', { class: 'sec-h' }, title), el('span', { class: 'sec-mark-rule', 'aria-hidden': 'true' })),
        el('div', { class: 'sec-content' }, content)))));
  }
  function countTests(c) {
    let real = 0, previews = c.preview ? 1 : 0;
    for (const tr of c.tracks) { if (tr.preview) previews++; for (const t of tr.tests) { if (t.preview) previews++; else real++; } }
    return { real, previews };
  }
  const FORMAT_WORD = { mc: 'multiple choice', aime: 'integer answers', short: 'short answer', guts: 'short answer, five rounds', olympiad: 'proofs, uploaded' };
  function testMeta(t) {
    const time = t.sections.length > 1 ? t.sections.map((s) => durationText(s.minutes)).join(' + ') : durationText(t.sections[0].minutes);
    const count = t.preview && t.real ? `${plural(t.questions, 'sample problem')} (the real round has ${t.real})` : plural(t.questions, 'problem');
    return `${count}, ${time}, ${FORMAT_WORD[t.format]}`;
  }

  // ------------------------------------------------------------------ pages
  const ORDER = ['ssamc', 'ssaimme', 'ssajmmo', 'ssamts', 'ssamo', 'ssarml'];
  const orderedComps = () => CAT.competitions.slice().sort((x, y) => (ORDER.indexOf(x.id) + 99 * (ORDER.indexOf(x.id) < 0)) - (ORDER.indexOf(y.id) + 99 * (ORDER.indexOf(y.id) < 0)));
  function renderHome() {
    setTitle('');
    const recent = store.get('history', []).slice(0, 6);
    const comps = el('ul', { class: 'entries' }, orderedComps().map((c) => {
      const n = countTests(c);
      const tag = n.real ? plural(n.real, 'test') : 'preview';
      return el('li', {}, el('a', { class: 'entry', href: `#/c/${c.id}` },
        el('span', { class: 'entry-head' }, el('span', { class: 'entry-title' }, c.short), el('span', { class: 'tag' }, tag)),
        el('span', { class: 'entry-desc' }, c.about)));
    }));
    setPage(
      el('header', { class: 'band hero' }, el('div', { class: 'wrap' }, el('div', { class: 'hero-inner' }, el('div', { class: 'hero-grid' },
        el('div', { class: 'hero-main' },
          el('p', { class: 'eyebrow' }, el('a', { href: CONFIG.teamUrl, target: '_blank', rel: 'noopener' }, 'Shady Side Academy Math Team')),
          el('h1', { class: 'title' }, 'SSA Mock Exams'),
          el('p', { class: 'subtitle' }, 'Timed practice tests in the style of the AMC, AIME, USA(J)MO, USAMTS, and ARML, plus past rounds of our very own SSAMO.'),
          el('p', { class: 'meta' }, alexify('Written by Alex Chen, Ryan Gong, and the 2026–27 math team')),
          el('p', { class: 'abstract' }, el('span', { class: 'abs-label' }, 'How it works.'),
            'Pick a test and press Start. The problems open in full screen with a timer running. When you submit, everything is graded right away, and you can put your score on the leaderboard or keep it anonymous.'),
          el('p', { class: 'meta' }, "Hihi! :] Welcome to SSA Mock Exams! A collection of timed practice tests inspired by the AMC, AIME, USA(J)MO, USAMTS, ARML, and our very own SSAMO. Whether you're warming up, challenging yourself, or preparing for competition season, there's something here for every math enthusiast. Happy problem-solving!"),
          el('p', { class: 'meta' }, "We hope these mocks help you discover a few new favorite problems, sharpen your problem-solving, and have fun along the way. Good luck, and thanks for stopping by!")),
        el('aside', { class: 'toc', 'aria-label': 'Contents' }, el('h3', {}, 'Contents'),
          el('ol', {}, orderedComps().map((c) => el('li', {}, el('div', {}, el('a', { href: `#/c/${c.id}` }, c.short), el('span', { class: 'toc-desc' }, c.about)))),
            el('li', {}, el('div', {}, el('a', { href: '#/relay' }, 'SSA Super Relay'), el('span', { class: 'toc-desc' }, 'One problem a day, all year'))),
            el('li', {}, el('div', {}, el('a', { href: '#/l' }, 'Leaderboards'))))))))),
      band('Daily', el('ul', { class: 'entries' }, el('li', {}, el('a', { class: 'entry', href: '#/relay' },
        el('span', { class: 'entry-head' }, el('span', { class: 'entry-title' }, 'SSA Super Relay'), el('span', { class: 'tag' }, 'new every day')),
        el('span', { class: 'entry-desc' }, 'A 365-problem relay through 2027. Each day\u2019s problem uses your answer from the day before.')))), true),
      band('Competitions', comps),
      recent.length ? band('Your recent results', [el('ul', { class: 'entries' }, recent.map((h) => el('li', { class: 'entry-row' }, el('a', { class: 'entry', href: `#/r/${h.id}` },
        el('span', { class: 'entry-head' }, el('span', { class: 'entry-title' }, h.label), el('span', { class: 'tag' }, dateText(h.when))),
        el('span', { class: 'entry-desc' }, h.scoreText || '')),
        el('span', { class: 'linkrow' }, el('button', { class: 'chip', type: 'button', 'aria-label': `Remove ${h.label} from your recent results`, onclick: () => forgetResult(h.id) }, 'Remove'))))),
        el('p', { class: 'fine' }, el('button', { class: 'chip', type: 'button', onclick: () => forgetResult(null) }, 'Clear all recent results'))], true) : null);
    app.focus({ preventScroll: true });
  }

  const EYE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a10.4 10.4 0 0 0 5.4-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  function passwordInput(attrs) {
    const input = el('input', Object.assign({ type: 'password', autocomplete: 'off', maxlength: '40', style: 'padding-right:2.7rem' }, attrs));
    const eye = el('button', { type: 'button', 'aria-label': 'Show password', title: 'Show password', html: EYE,
      style: 'position:absolute;right:.45rem;top:50%;transform:translateY(-50%);display:grid;place-items:center;padding:.2rem;border:0;background:none;color:var(--muted);cursor:pointer' });
    eye.addEventListener('click', (e) => {
      e.preventDefault();
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.innerHTML = show ? EYE_OFF : EYE;
      eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      eye.title = eye.getAttribute('aria-label');
      input.focus();
    });
    const wrap = el('span', { style: 'position:relative;display:block;margin:0;font:inherit;letter-spacing:normal;color:inherit' }, input, eye);
    return { input, wrap };
  }
  async function passHash(pw) {
    const text = 'ssa-mocks:' + String(pw);
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0; }
    return 'f' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }
  function forgetResult(id) {
    const hist = store.get('history', []);
    (id ? hist.filter((h) => h.id === id) : hist).forEach((h) => store.del('result/' + h.id));
    store.set('history', id ? hist.filter((h) => h.id !== id) : []);
    renderHome();
  }
  // ------------------------------------------------------------------ Google sign-in
  const GOOGLE = () => !!CONFIG.googleClientId && LB.shared();
  let gisReady = null;
  function loadGIS() {
    if (!gisReady) gisReady = new Promise((resolve, reject) => {
      if (window.google && window.google.accounts && window.google.accounts.id) { resolve(); return; }
      const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
      sc.onload = () => resolve(); sc.onerror = () => { gisReady = null; reject(new Error('gis')); };
      document.head.append(sc);
    });
    return gisReady;
  }
  function jwtClaims(t) {
    try {
      const p = String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p + '='.repeat((4 - p.length % 4) % 4)), (ch) => ch.charCodeAt(0))));
    } catch (e) { return {}; }
  }
  async function googleButton(box, onCredential) {
    box.replaceChildren(el('p', { class: 'fine' }, 'Loading Google sign-in…'));
    try { await loadGIS(); } catch (e) { box.replaceChildren(el('p', { class: 'fine' }, 'Google sign-in didn\u2019t load. Check your connection and refresh, or take the test anonymously.')); return; }
    box.replaceChildren();
    window.google.accounts.id.initialize({ client_id: CONFIG.googleClientId, callback: (r) => onCredential(r.credential), auto_select: false, cancel_on_tap_outside: true });
    window.google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular' });
  }

  function removeForm(t, refresh) {
    if (GOOGLE()) {
      const gBox = el('div', { class: 'gsi' });
      const msg = el('p', { class: 'fine' }, 'Sign in with the Google account you took the test with, and your score comes off the leaderboard.');
      googleButton(gBox, async (cred) => {
        const sure = await confirmModal({ title: 'Remove your score?',
          body: 'Your name and score will come off this test\u2019s leaderboard. This still counts as your first attempt, so if you take the test again, it\u2019ll be practice and won\u2019t go on the leaderboard.',
          confirm: 'Remove my score', cancel: 'Keep it' });
        if (!sure) { msg.textContent = 'Nothing was removed.'; return; }
        msg.textContent = 'Removing…';
        const res = await LB.removeGoogle(t.id, cred);
        if (res.ok && res.removed) { msg.textContent = 'Your name and score are off the leaderboard. Later attempts on this test will still be practice.'; setTimeout(refresh, 1200); }
        else msg.textContent = res.error === 'network' ? 'Couldn\u2019t reach the leaderboard. Try again in a moment.' : 'That Google account doesn\u2019t have a score on this test.';
      });
      return el('div', { class: 'remove-form' }, gBox, msg);
    }
    const nm = el('input', { type: 'text', maxlength: '40', placeholder: 'The name you used', autocomplete: 'name' });
    const pwBox = passwordInput({ placeholder: 'Your leaderboard password' });
    const pw = pwBox.input;
    const msg = el('p', { class: 'fine' }, 'Enter the name and password you used on the test. The password is printed on your score report.');
    const go = el('button', { class: 'btn ghost', type: 'button' }, 'Remove my score');
    go.addEventListener('click', async () => {
      const name = nm.value.trim().replace(/\s+/g, ' '), pass = pw.value.trim();
      if (!name || pass.length < 4) { msg.textContent = 'Enter your name and your password (at least 4 characters).'; return; }
      go.disabled = true;
      const res = await LB.remove(t.id, name, await passHash(pass));
      go.disabled = false;
      if (res.ok && res.removed) { msg.textContent = res.removed === 1 ? 'Your score was removed from the leaderboard.' : `${res.removed} scores were removed from the leaderboard.`; pw.value = ''; setTimeout(refresh, 1200); }
      else msg.textContent = res.error === 'network' ? 'Couldn\u2019t reach the leaderboard. Try again in a moment.' : 'No score matched that name and password.';
    });
    return el('div', { class: 'remove-form' }, el('label', { class: 'field' }, el('span', {}, 'Name'), nm), el('label', { class: 'field' }, el('span', {}, 'Password'), pwBox.wrap), go, msg);
  }

  function trackEntry(c, tr) {
    const real = tr.tests.filter((t) => !t.preview).length;
    const tag = real ? plural(real, 'test') : (tr.tests.length || tr.preview || c.preview ? 'preview' : 'no tests yet');
    return el('li', {}, el('a', { class: 'entry', href: `#/c/${c.id}/${tr.id}` },
      el('span', { class: 'entry-head' }, el('span', { class: 'entry-title' }, tr.name), el('span', { class: 'tag' }, tag)),
      el('span', { class: 'entry-desc' }, tr.about)));
  }

  function renderCompetition(c) {
    if (c.tracks.length === 1 && !c.preview) return renderTrack(c, c.tracks[0], true);
    setTitle(c.short);
    const content = [];
    let list = null, group;
    if (c.preview) content.push(previewBlock(c.preview));
    for (const tr of c.tracks) {
      if (!list || (tr.group || '') !== group) {
        group = tr.group || '';
        if (group) content.push(el('h3', { class: 'sub-h' }, group));
        list = el('ul', { class: 'entries' });
        content.push(list);
      }
      list.append(trackEntry(c, tr));
    }
    setPage(
      pageHead({ trail: [{ label: 'Home', href: '#/' }, { label: c.short }], eyebrow: c.short, title: c.name, subtitle: c.about,
        meta: c.link ? el('a', { href: c.link.href, target: '_blank', rel: 'noopener' }, c.link.label) : null }),
      band(c.tracks.some((t) => t.group) ? 'Rounds' : 'Levels', content));
    app.focus({ preventScroll: true });
  }

  function previewBlock(pv) {
    return [el('h3', { class: 'sub-h' }, 'Format preview'),
      el('ul', { class: 'entries' }, el('li', { class: 'entry-row' },
        el('a', { class: 'entry', href: `#/t/${pv.id}` },
          el('span', { class: 'entry-head' }, el('span', { class: 'entry-title' }, pv.label), el('span', { class: 'tag' }, 'preview')),
          el('span', { class: 'entry-desc' }, testMeta(pv) + (pv.note ? '. ' + pv.note : ''))),
        el('span', { class: 'linkrow' }, el('a', { class: 'chip', href: `#/t/${pv.id}` }, 'Try it'))))];
  }

  function aimeText(r) {
    if (r.format !== 'mc' || r.comp !== 'SSAMC') return '';
    const f = findTest(r.testId), lvl = f && f.track ? String(f.track.id) : '';
    if (lvl === '8') return '';
    if (lvl !== '10' && lvl !== '12') return 'On the real AMC, 100 points on the AMC 10 or 85 on the AMC 12 qualifies for the AIME.';
    const cut = lvl === '10' ? 100 : 85;
    return `On the real AMC ${lvl}, ${cut} points qualifies for the AIME. ` + (r.score >= cut ? 'Your score would qualify.' : `You were ${fmtScore(cut - r.score)} points short.`);
  }

  function statsBlock(st) {
    if (!st || !st.count) return null;
    const max = Number(st.max) || 0, scores = (st.scores || []).map(Number);
    // One bar per possible score. SSAMC 10/12 (out of 150) scores move in steps of 1.5, everything else in steps of 1.
    const step = max === 150 ? 1.5 : 1;
    const nb = Math.max(1, Math.round(max / step) + 1);
    const bins = Array.from({ length: nb }, () => 0);
    scores.forEach((x) => { const i = Math.round(x / step); if (i >= 0 && i < nb) bins[i]++; });
    const top = Math.max(1, ...bins);
    const desc = scores.slice().sort((x, y) => y - x), n = desc.length;
    const mean = desc.reduce((t, x) => t + x, 0) / n;
    const sd = Math.sqrt(desc.reduce((t, x) => t + (x - mean) ** 2, 0) / n);
    const atTop = (pct) => fmtScore(desc[Math.max(0, Math.ceil(n * pct / 100) - 1)]);
    const summary = [1, 5, 10, 25, 50, 75].map((pct) => [`Top ${pct}%`, atTop(pct)])
      .concat([['High', fmtScore(desc[0])], ['Average', mean.toFixed(2)], ['Std. dev.', sd.toFixed(2)], ['Attempts', String(st.count)]]);
    const table = el('div', { class: 'tablewrap' }, el('table', { class: 'booktabs' },
      el('thead', {}, el('tr', {}, summary.map(([h]) => el('th', {}, h)))),
      el('tbody', {}, el('tr', {}, summary.map(([, v]) => el('td', { class: 'mono' }, v))))));
    // y-axis: whole-number gridlines at a round spacing
    const pow = 10 ** Math.floor(Math.log10(Math.max(1, top / 4)));
    const gap = pow * [1, 2, 5, 10].find((m) => m * pow >= top / 4);
    const yMax = Math.ceil(top / gap) * gap;
    const yTicks = Array.from({ length: Math.round(yMax / gap) + 1 }, (_, i) => i * gap);
    // x-axis: `fine` labels on wide screens, only the `major` ones on narrow screens
    const [major, fine] = step === 1.5 ? [30, 6] : max > 45 ? [15, 5] : [6, 1];
    const readout = el('p', { class: 'fine hist-read', 'aria-live': 'polite' }, 'Hover or tap a bar to see its count.');
    const show = (i) => () => { readout.textContent = `Score ${fmtScore(i * step)}: ${plural(bins[i], 'attempt')}`; };
    const hist = el('div', { class: 'hist', role: 'img', 'aria-label': 'Score distribution' },
      el('div', { class: 'hist-y' }, yTicks.map((v) => el('span', { style: `bottom:${(v / yMax) * 100}%` }, String(v)))),
      el('div', { class: 'hist-plot' },
        yTicks.slice(1).map((v) => el('i', { class: 'hist-grid', style: `bottom:${(v / yMax) * 100}%` })),
        bins.map((c, i) => el('div', { class: 'hist-col', title: `${fmtScore(i * step)}: ${c}`, onpointerenter: show(i), onclick: show(i) },
          c ? el('span', { class: 'hist-bar', style: `height:${(c / yMax) * 100}%` }) : null))),
      el('div', { class: 'hist-x' }, bins.map((c, i) => ((i * step) % fine ? null
        : el('span', { class: (i * step) % major ? 'minor' : null, style: `left:${((i + 0.5) / nb) * 100}%` }, fmtScore(i * step))))));
    const probs = (st.problems || []).filter((p) => p.total);
    const graded = probs.length && probs[0].avg != null;
    const per = graded && max && (st.problems || []).length ? Math.round(max / st.problems.length) : 7;
    const solve = probs.length ? el('div', { class: 'solve' }, probs.map((p) => {
      const frac = graded ? p.avg / per : p.correct / p.total;
      return el('div', { class: 'solve-row' }, el('span', { class: 'mono' }, `P${p.n}`),
        el('span', { class: 'solve-bar' }, el('i', { style: `width:${Math.round(frac * 100)}%` })),
        el('span', { class: 'mono' }, graded ? `${p.avg} / ${per}` : `${Math.round(frac * 100)}%`));
    })) : null;
    return el('div', { class: 'stats' },
      el('h3', { class: 'sub-h' }, 'Score distribution'),
      table,
      hist,
      readout,
      solve ? [el('h3', { class: 'sub-h' }, graded ? 'Average score per problem' : 'Solve rate per problem'), solve] : null);
  }

  function openReport(testId, count) {
    if (!LB.shared()) { toast('Reports need the shared leaderboard, which is not connected.'); return; }
    const pick = el('select', { class: 'input' }, el('option', { value: '' }, 'The whole test'),
      Array.from({ length: count }, (_, i) => el('option', { value: String(i + 1) }, `Problem ${i + 1}`)));
    const msg = el('textarea', { class: 'input', rows: 5, maxlength: 1500, placeholder: 'What looks wrong, and what did you expect?' });
    const who = el('input', { class: 'input', type: 'text', maxlength: 120, placeholder: 'Optional: your name or email, if you want a reply' });
    const send = el('button', { class: 'btn', type: 'button' }, 'Send report');
    send.addEventListener('click', async () => {
      if (!msg.value.trim()) { toast('Please describe the problem first.'); return; }
      send.disabled = true;
      try {
        const r = await LB.jsonp({ action: 'report', test: testId, problem: pick.value, message: msg.value.trim(), contact: who.value.trim() });
        if (r && r.ok) { closeModal(false); toast('Thank you. Your report was sent to the organizers.'); return; }
        toast(r && /unknown action/i.test(String(r.error)) ? 'Reports need the newest leaderboard script.' : 'The report could not be sent. Please try again.');
      } catch (e) { toast('The report could not be sent. Please try again.'); }
      send.disabled = false;
    });
    modalEl.replaceChildren(el('div', { class: 'modal-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title' },
      el('h2', { id: 'modal-title' }, 'Report a problem'),
      el('p', { class: 'fine' }, 'Found a typo, a wrong answer, or a bug? Let us know! Fixes are listed on the ', el('a', { href: '#/errata', onclick: () => closeModal(false) }, 'errata page'), '.'),
      el('label', { class: 'field' }, el('span', {}, 'Which problem'), pick),
      el('label', { class: 'field' }, el('span', {}, 'What is wrong'), msg),
      el('label', { class: 'field' }, el('span', {}, 'Contact (optional)'), who),
      el('div', { class: 'modal-actions' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => closeModal(false) }, 'Cancel'), send)));
    modalEl.hidden = false;
  }

  function renderErrata() {
    setTitle('Errata');
    const list = (Array.isArray(window.SSA_ERRATA) ? window.SSA_ERRATA : (CAT.errata || [])).slice().sort((x, y) => String(y.date).localeCompare(String(x.date)));
    const body = list.length
      ? el('ul', { class: 'entries errata' }, list.map((e) => {
        const f = findTest(e.test);
        return el('li', { class: 'card' }, el('p', { class: 'eyebrow' }, `${f ? f.test.label : e.test}${e.problem ? `, Problem ${e.problem}` : ''} \u00b7 ${e.date}`), el('p', {}, e.text),
          e.figure ? el('img', { class: 'fig', src: e.figure, alt: 'Figure for this correction', loading: 'lazy', style: `width:${Math.min(680, Number(e.width) || 420)}px` }) : null);
      }))
      : el('p', { class: 'note' }, 'No corrections so far.');
    setPage(pageHead({ trail: [{ label: 'Home', href: '#/' }, { label: 'Errata' }], eyebrow: 'Corrections', title: 'Errata',
      subtitle: 'Mistakes people found in our tests after release, and how we fixed them.' }),
    band('Corrections', [body, el('p', { class: 'fine' }, 'Found a mistake? Use Report a problem on your results page, or email ',
      el('a', { href: 'mailto:ssamoteam@gmail.com' }, 'ssamoteam@gmail.com'), '.')]));
    typeset(document.getElementById('app'));
  }

  function testRow(t) {
    return el('li', { class: 'entry-row' },
      el('a', { class: 'entry', href: `#/t/${t.id}` },
        el('span', { class: 'entry-head' }, el('span', { class: 'entry-title' }, t.label), t.preview ? el('span', { class: 'tag' }, 'preview') : null),
        el('span', { class: 'entry-desc' }, testMeta(t) + (t.note ? '. ' + t.note : ''))),
      el('span', { class: 'linkrow' },
        el('a', { class: 'chip', href: `#/t/${t.id}` }, t.preview ? 'Try it' : 'Start'),
        t.leaderboard ? el('a', { class: 'chip', href: `#/l/${t.id}` }, 'Leaderboard') : null));
  }

  function renderTrack(c, tr, single) {
    setTitle(tr.name);
    const byYear = {};
    tr.tests.forEach((t) => (byYear[t.year] = byYear[t.year] || []).push(t));
    const years = Object.keys(byYear).sort((a, b) => b - a);
    const trail = [{ label: 'Home', href: '#/' }, single ? { label: c.short } : { label: c.short, href: `#/c/${c.id}` }];
    if (!single) trail.push({ label: tr.name });
    const pv = tr.preview || c.preview;
    const tests = years.length
      ? years.map((y) => [el('h3', { class: 'year-h' }, y), el('ul', { class: 'entries' }, byYear[y].map(testRow))])
      : el('p', { class: 'note' }, `No ${tr.name} has been released yet.`);
    const content = pv ? [previewBlock(pv), tests] : tests;
    setPage(
      pageHead({ trail, eyebrow: c.short, title: tr.name, subtitle: single ? c.name : tr.about, meta: single ? tr.about : null }),
      band('Tests', content));
    app.focus({ preventScroll: true });
  }

  function renderMissing(msg) {
    setTitle('Not found');
    setPage(pageHead({ trail: [{ label: 'Home', href: '#/' }], title: 'Nothing here',
      subtitle: msg || 'That page does not exist.', meta: el('a', { href: '#/' }, 'Back to the competitions') }));
  }

  function factRows(c, t) {
    const time = t.sections.length > 1 ? t.sections.map((s) => `${s.title}: ${durationText(s.minutes)}`).join('; ') : durationText(t.sections[0].minutes);
    const rows = [['Problems', t.preview && t.real ? `${t.questions} sample (the real round has ${t.real})` : String(t.questions)], ['Time', time]];
    if (t.format === 'mc') rows.push(['Answers', 'Multiple choice, A to E'], ['Scoring', t.scoring && t.scoring.blank === 0 ? `${t.scoring.correct} point per correct answer, no penalty for wrong answers` : '6 per correct answer, 1.5 per blank, 0 per wrong answer']);
    if (t.format === 'aime') rows.push(['Answers', 'Integers from 000 to 999'], ['Scoring', '1 point per correct answer']);
    if (t.format === 'short') rows.push(['Answers', 'Short answer: numbers, fractions, radicals, and π'], ['Scoring', t.relay ? 'Only the last answer of each relay counts: 5 points if you hand the relay in within 3 minutes, 3 points after that' : '1 point per correct answer']);
    if (t.relay) rows.push(['Relays', `${t.sections.length} relays of 3 problems, ${durationText(t.sections[0].minutes)} each, with a stop in between. Your answer to each problem is the T in the next one.`]);
    if (t.format === 'guts') rows.push(['Rounds', `${t.rounds.length} rounds, worth ${t.rounds.map((r) => r.points).join(', ')} points per problem`], ['Answers', 'Short answer: numbers, fractions, radicals, and π']);
    if (t.format === 'olympiad') rows.push(['Answers', 'Written proofs, uploaded as photos or a PDF'], ['Scoring', `0 to ${c.id === 'ssamts' ? 5 : 7} points per problem, graded by the organizers`]);
    return rows;
  }
  function ruleList(t) {
    const r = [];
    if (t.format === 'mc') r.push('Choose one answer per question or leave it blank. A blank earns 1.5 points and a wrong answer earns 0, so guess only when you can rule out choices.');
    if (t.format === 'aime') r.push('Section I is problems 1–8 and Section II is problems 9–15. When Section I ends, its answers lock.');
    if (isTyped(t.format)) r.push('Type each answer in simplest form. Use / for fractions, sqrt( ) for square roots, pi for π, and ^ for powers, for example 3sqrt(2)/4. A preview under the box shows how your answer reads.');
    if (t.format === 'guts') r.push('Rounds open one at a time. When you submit a round, its answers lock and the next round appears. One timer covers every round.');
    if (t.format === 'olympiad') r.push(t.sections.length > 1
      ? 'Write your solutions on paper. Each day, photograph or scan every solution and upload it under its problem before that day ends.'
      : 'Write your solutions on paper, then photograph or scan each one and upload it under its problem before time runs out.');
    r.push('The test opens in full screen. Leaving full screen, switching tabs, or clicking outside the window hides the problems and is recorded in your score report.');
    if (CONFIG.autoSubmitAfterViolations) r.push(`After ${CONFIG.autoSubmitAfterViolations} recorded exits, the test submits itself.`);
    r.push('Copying is turned off, and the problems hide while screenshot keys are held.');
    r.push('The timer keeps running if you refresh or close the tab. Reopen this site in the same browser to continue.');
    r.push('No calculators, notes, other people, or AI tools.');
    return r;
  }

  function renderBriefing(id) {
    const found = findTest(id);
    if (!found) return renderMissing('That test does not exist.');
    const { comp: c, track: tr, test: t } = found;
    setTitle(t.label);
    const boardable = !!t.leaderboard;
    const name = el('input', { id: 'cand', type: 'text', autocomplete: 'name', maxlength: '40', placeholder: 'First and last name', value: store.get('name', '') });
    const named = el('input', { type: 'radio', name: 'who', value: 'named', checked: true });
    const anon = el('input', { type: 'radio', name: 'who', value: 'anon' });
    const nameField = el('label', { class: 'field', for: 'cand' }, el('span', {}, 'Your name'), name);
    const passBox = passwordInput({ id: 'cand-pass', placeholder: 'At least 4 characters' });
    const pass = passBox.input;
    const passField = el('label', { class: 'field', for: 'cand-pass' }, el('span', {}, 'Leaderboard password'), passBox.wrap,
      el('small', { class: 'field-note' }, 'You need it to remove your score from the leaderboard later. It is printed on your score report.'));
    let signed = null, gStarted = false;
    const gBox = el('div', { class: 'gsi' });
    const gField = el('div', { class: 'field' }, el('span', {}, 'Sign in'), gBox,
      el('small', { class: 'field-note' }, 'Only the first attempt from each Google account counts on the leaderboard. Your email isn\u2019t saved or shown publicly.'));
    const onCred = async (cred) => {
      const att = uid();
      gBox.replaceChildren(el('p', { class: 'fine' }, 'Checking your sign-in…'));
      const r = await LB.auth(id, att, cred);
      if (!r || !r.ok) { toast(r && r.error === 'network' ? 'Couldn\u2019t reach the leaderboard. Try again in a moment.' : `That sign-in didn\u2019t work${r && r.error ? ` (${r.error})` : ''}. Try again.`); gStarted = false; signed = null; googleButton(gBox, onCred); return; }
      signed = { attempt: att, practice: !!r.practice };
      const who = jwtClaims(cred);
      const again = el('div', { class: 'gsi' });
      gBox.replaceChildren(...[el('p', { class: 'signed-in' }, `Signed in as ${who.email || 'your Google account'}`),
        r.practice ? el('p', { class: 'fine' }, 'This Google account already has a score on this test, so this attempt will be practice and won\u2019t change the leaderboard.') : null,
        el('p', { class: 'fine' }, 'Wrong account? Pick a different one here:'), again].filter(Boolean));
      googleButton(again, onCred);
    };
    const sync = () => {
      nameField.hidden = anon.checked;
      passField.hidden = anon.checked || !boardable || GOOGLE();
      gField.hidden = anon.checked || !boardable || !GOOGLE();
      if (!gField.hidden && !gStarted) { gStarted = true; googleButton(gBox, onCred); }
    };
    named.addEventListener('change', sync);
    anon.addEventListener('change', sync);
    sync();
    const start = el('button', { class: 'btn', type: 'button' }, t.preview ? 'Start the preview' : 'Start the test');
    start.addEventListener('click', () => {
      const isAnon = anon.checked;
      const nm = name.value.trim().replace(/\s+/g, ' ');
      const pw = pass.value.trim();
      if (!isAnon && !nm) { toast('Enter your name, or choose to take the test anonymously.'); name.focus(); return; }
      if (!isAnon && boardable && GOOGLE()) {
        if (!signed) { toast('Sign in with Google first, or choose to take the test anonymously.'); return; }
        honorModal(() => beginAttempt(id, nm, false, start, '', signed.attempt), () => beginAttempt(id, '', true, start, ''));
        return;
      }
      if (!isAnon && boardable && pw.length < 4) { toast('Choose a leaderboard password of at least 4 characters.'); pass.focus(); return; }
      if (!isAnon && boardable) { honorModal(() => beginAttempt(id, nm, false, start, pw), () => beginAttempt(id, '', true, start, '')); return; }
      beginAttempt(id, isAnon ? '' : nm, isAnon, start, isAnon || !boardable ? '' : pw);
    });
    const trail = [{ label: 'Home', href: '#/' }, { label: c.short, href: `#/c/${c.id}` }];
    if (tr && c.tracks.length > 1) trail.push({ label: tr.name, href: `#/c/${c.id}/${tr.id}` });
    trail.push({ label: t.label });
    const credit = ['ssamc', 'ssaimme'].includes(c.id) ? alexify('Written by Alex Chen and Ryan Gong') : c.name;
    const card = el('div', { class: 'card start-card' },
      el('h3', {}, 'Start'),
      el('fieldset', { class: 'who' }, el('legend', {}, 'How do you want to take it?'),
        el('label', { class: 'opt' }, named, el('span', {}, el('b', {}, 'With my name'),
          el('small', {}, boardable ? 'Shown publicly on the leaderboard. A first name and last initial, or a nickname, is fine.' : 'Your name appears on your score report.'))),
        el('label', { class: 'opt' }, anon, el('span', {}, el('b', {}, 'Anonymously'),
          el('small', {}, boardable ? 'Your score stays private and does not go on the leaderboard.' : 'Your score report says Anonymous.')))),
      nameField, passField, gField, start,
      el('p', { class: 'fine' }, 'The problems appear only after you press Start.'));
    setPage(
      pageHead({ trail, eyebrow: c.short, title: t.label, subtitle: t.note || (tr ? tr.about : c.about), meta: credit }),
      band('Before you start', [
        el('ul', { class: 'facts' }, factRows(c, t).map(([k, v]) => el('li', {}, el('span', { class: 'k' }, k), el('span', {}, v)))),
        el('ol', { class: 'rules' }, ruleList(t).map((x) => el('li', {}, x))),
        card,
        boardable ? el('p', { class: 'fine' }, el('a', { href: `#/l/${t.id}` }, 'See the leaderboard for this test')) : null]));
    app.focus({ preventScroll: true });
  }

  function renderBoards() {
    setTitle('Leaderboards');
    const content = [];
    for (const c of CAT.competitions) {
      const items = [];
      for (const tr of c.tracks) for (const t of tr.tests) if (t.leaderboard) {
        items.push(el('li', {}, el('a', { class: 'entry', href: `#/l/${t.id}` },
          el('span', { class: 'entry-head' }, el('span', { class: 'entry-title' }, t.label), el('span', { class: 'tag' }, tr.name)))));
      }
      if (items.length) content.push(el('h3', { class: 'sub-h cat' }, c.short), el('ul', { class: 'entries' }, items));
    }
    setPage(
      pageHead({ trail: [{ label: 'Home', href: '#/' }, { label: 'Leaderboards' }], eyebrow: 'Leaderboards', title: 'Leaderboards',
        subtitle: 'The top 25 first attempts on each test. Ties go to the faster time, and anonymous attempts aren\u2019t listed.' }),
      band('Tests', content));
    app.focus({ preventScroll: true });
  }

  function boardTable(res, t, me, onChange) {
    const free = !res.shared && !!onChange;
    const graded = t.format === 'olympiad';
    const nRev = (res.review || []).length;
    const held = nRev ? ` ${plural(nRev, 'score')} ${nRev === 1 ? 'is' : 'are'} under review for being really fast, and will show up once an organizer checks.` : '';
    const wait = graded && res.pending ? ` ${plural(res.pending, 'submission')} ${res.pending === 1 ? 'is' : 'are'} waiting to be graded.` : '';
    if (!res.rows.length) return el('p', { class: 'note' }, graded
      ? (res.shared ? 'No graded submissions yet.' + wait : 'Olympiad scores appear here once the shared leaderboard is connected and the organizers grade the submissions.')
      : res.shared ? (nRev ? 'No scores on the board yet.' + held : 'No scores yet. Take the test with your name and be the first!') : 'No scores saved on this device yet.');
    const rows = res.rows.slice(0, 25).map((r, i) => el('tr', { class: me && r.attempt === me ? 'me' : null },
      el('td', { class: 'mono' }, String(rankAt(res.rows, i))),
      el('td', {}, alexify(r.name)),
      el('td', { class: 'mono' }, `${t.format === 'mc' ? fmtScore(Number(r.score)) : r.score} / ${r.max}`),
      el('td', { class: 'mono' }, clock(Number(r.seconds) * 1000)),
      el('td', { class: 'mono' }, r.at ? new Date(Number(r.at)).toLocaleDateString() : ''),
      free ? el('td', {}, el('button', { class: 'chip', type: 'button', 'aria-label': 'Remove ' + r.name, onclick: () => { LB.forgetLocal(t.id, r.name); onChange(); } }, 'remove')) : null));
    return [
      el('div', { class: 'tablewrap' }, el('table', { class: 'booktabs' },
        el('thead', {}, el('tr', {}, ['Rank', 'Name', 'Score', 'Time', 'Date'].concat(free ? [''] : []).map((h) => el('th', {}, h)))),
        el('tbody', {}, rows))),
      el('p', { class: 'fine' }, res.shared ? (graded ? `Graded by the organizers, 0 to ${String(t.comp || t.id || '').startsWith('ssamts') ? 5 : 7} points per problem. Only your first submission counts, and equal scores share a rank.` + wait : 'Only the first attempt per person counts. Equal scores share a rank.')
        : res.failed ? 'The shared leaderboard could not be reached, so this shows scores saved on this device.'
          : free ? 'The leaderboard isn\u2019t connected, so this shows scores saved in this browser, and any of them can be removed.' : 'This shows scores saved in this browser.'),
      held ? el('p', { class: 'fine' }, held.trim()) : null].filter(Boolean);
  }

  async function renderBoard(id) {
    const f = findTest(id);
    if (!f || !f.test.leaderboard) return renderMissing('That test has no leaderboard.');
    const t = f.test;
    setTitle(`${t.label} leaderboard`);
    const holder = el('div', {}, el('p', { class: 'note' }, 'Loading the leaderboard…'));
    setPage(
      pageHead({ trail: [{ label: 'Home', href: '#/' }, { label: 'Leaderboards', href: '#/l' }, { label: t.label }], eyebrow: f.comp.short, title: t.label, subtitle: 'Leaderboard',
        meta: el('a', { href: `#/t/${t.id}` }, 'Take this test') }),
      band('Rankings', holder),
      LB.shared() ? band('Remove your score', removeForm(t, () => renderBoard(id)), true) : null);
    const res = await LB.board(id);
    if (location.hash !== '#/l/' + id) return;
    holder.replaceChildren(...[].concat(boardTable(res, t, null, () => renderBoard(id)), statsBlock(res.stats) || []).filter(Boolean));
  }

  // ------------------------------------------------------------------ attempt lifecycle
  async function beginAttempt(id, name, anonymous, button, pass, preId) {
    fs.enter(); // must run inside the click
    button.disabled = true;
    button.textContent = 'Loading the test…';
    try {
      const t = await loadTest(id);
      if (!anonymous) store.set('name', name);
      const now = Date.now();
      const a = {
        id: preId || uid(), testId: id, name, anonymous, pass: pass || '', startedAt: now, section: 0, round: 0, status: 'active',
        endsAt: now + t.sections[0].minutes * 60000, sectionStarts: [now], answers: {}, flags: {}, violations: [],
        upToken: t.format === 'olympiad' ? randToken() : ''
      };
      store.set('attempt/' + a.id, a);
      store.set('active', { testId: id, attemptId: a.id });
      bootResume = false;
      location.hash = '#/exam/' + encodeURIComponent(id);
    } catch (e) {
      fs.exit();
      button.disabled = false;
      button.textContent = 'Start the test';
      toast(e.message);
    }
  }

  let opening = false;
  async function openExam(active) {
    if (opening || (ctx && ctx.attempt.id === active.attemptId)) return;
    opening = true;
    try { await openExamNow(active); } finally { opening = false; }
  }
  async function openExamNow(active) {
    const a = store.get('attempt/' + active.attemptId);
    let t;
    try { t = await loadTest(active.testId); } catch (e) {
      setPage(pageHead({ title: 'The test could not load', subtitle: e.message + ' Your answers and timer are saved.',
        meta: el('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Try again') }));
      return;
    }
    ctx = { attempt: a, test: t, files: {}, ticker: null, finishing: false };
    if (a.round == null) a.round = 0;
    if (t.format === 'olympiad') {
      try { ctx.files = (await idb.get('files:' + a.id)) || {}; } catch (e) { ctx.files = {}; }
      ctx.remote = {};
      if (!a.upToken) { a.upToken = randToken(); store.set('attempt/' + a.id, a); }
    }
    lockOn();
    const resumed = bootResume;
    bootResume = false;
    if (a.status === 'between') renderBetween(false);
    else renderExam();
    if (resumed) violation('Reloaded or reopened the test page', true);
    else setTimeout(() => {
      if (ctx && ctx.test.format !== 'olympiad' && ctx.attempt.status === 'active' && lockEl.hidden && fs.supported() && !fs.active()) showLock('Full screen is off.', false);
    }, 1500);
  }

  function saveAttempt() { if (ctx) store.set('attempt/' + ctx.attempt.id, ctx.attempt); }
  function leaveExamMode() {
    stopTicker();
    stopRemotePoll();
    lockOff();
    shield(false);
    remindEl.classList.remove('show');
    document.body.classList.remove('in-exam', 'is-paused');
    lockEl.hidden = true;
  }

  // ------------------------------------------------------------------ exam view
  function sectionProblems() {
    const s = ctx.test.sections[ctx.attempt.section];
    return ctx.test.problems.filter((p) => p.n >= s.from && p.n <= s.to);
  }
  function roundOf(n) {
    const rs = ctx.test.rounds || [];
    for (let i = 0; i < rs.length; i++) if (n >= rs[i].from && n <= rs[i].to) return Object.assign({ i }, rs[i]);
    return null;
  }
  function visibleProblems() {
    const probs = sectionProblems();
    if (ctx.test.format !== 'guts') return probs;
    const r = ctx.test.rounds[ctx.attempt.round || 0];
    return probs.filter((p) => p.n <= r.to);
  }
  function isLocked(n) {
    if (ctx.test.format !== 'guts') return false;
    return n < ctx.test.rounds[ctx.attempt.round || 0].from;
  }
  function isAnswered(n) {
    if (ctx.test.format === 'olympiad') return !!((ctx.files[n] && ctx.files[n].length) || (ctx.remote && ctx.remote[n] && ctx.remote[n].length));
    const v = ctx.attempt.answers[n];
    return v != null && v !== '';
  }
  function cellLabel(n) { const r = roundOf(n); return r ? `${r.i + 1}.${n - r.from + 1}` : String(n); }
  function finishLabel() {
    const t = ctx.test, a = ctx.attempt;
    if (t.format === 'guts' && (a.round || 0) < t.rounds.length - 1) return t.relay ? 'Pass your answer on' : `Submit Round ${(a.round || 0) + 1}`;
    if (t.relay) return `Hand in ${t.sections[a.section].title}`;
    if (a.section < t.sections.length - 1) return `Finish ${t.sections[a.section].title}`;
    return t.preview ? 'Submit the preview' : 'Submit the test';
  }

  function renderExam(focusRound) {
    const { attempt: a, test: t } = ctx;
    const sec = t.sections[a.section];
    const probs = visibleProblems();
    setTitle(`${t.title}, ${sec.title}`);
    document.body.classList.add('in-exam');
    const timer = el('div', { class: 'timer', role: 'timer' }, '--:--');
    const progress = el('span', { class: 'progress' });
    const label = finishLabel();
    const sub = t.format === 'guts' ? `Round ${(a.round || 0) + 1} of ${t.rounds.length}`
      : t.sections.length > 1 ? `${sec.title}: problems ${sec.from}–${sec.to}` : plural(probs.length, 'problem');
    const bar = el('header', { class: 'exam-bar' },
      el('div', {}, el('span', { class: 'exam-title' }, t.title), el('span', { class: 'exam-section' }, sub)),
      timer,
      el('div', { class: 'exam-actions' }, progress, el('button', { class: 'btn', type: 'button', onclick: () => askFinish() }, label)));
    const fuse = el('div', { class: 'fuse', 'aria-hidden': 'true' }, el('span'));
    const list = el('ol', { class: 'problems' }, probs.map(problemCard));
    const grid = el('div', { class: 'sheet-grid' }, probs.map((p) => el('button', {
      class: 'cell' + (isLocked(p.n) ? ' is-locked' : ''), type: 'button', id: `cell-${p.n}`, 'aria-label': `Go to problem ${cellLabel(p.n)}`,
      onclick: () => document.getElementById(`p-${p.n}`).scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, cellLabel(p.n))));
    const sheet = el('aside', { class: 'card sheet', 'aria-label': 'Answer sheet' },
      el('h3', {}, 'Answer sheet'), grid,
      el('div', { class: 'sheet-legend' }, el('span', {}, el('i', { class: 'a' }), 'answered'), el('span', {}, el('i', { class: 'f' }), 'flagged')),
      t.format === 'olympiad' && LB.shared() ? phonePanel() : null,
      el('button', { class: 'btn', type: 'button', onclick: () => askFinish() }, label));
    setPage(el('div', { class: 'exam' }, bar, fuse, el('div', { class: 'exam-body' }, list, sheet)));
    ctx.ui = { timer, bar, fuse: fuse.firstChild, progress };
    requestAnimationFrame(() => document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px'));
    probs.forEach((p) => refreshProblem(p.n));
    updateProgress();
    typeset(list).then(() => {
      if (focusRound != null) {
        const first = document.getElementById(`p-${t.rounds[focusRound].from}`);
        if (first) first.scrollIntoView({ block: 'start' });
      }
    });
    startTicker();
    if (t.format === 'olympiad' && LB.shared()) startRemotePoll();
    if (focusRound == null) window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ phone uploads (olympiad tests)
  const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
  function serverProblem(r, err) {
    const e = String((r && r.error) || (err && err.message) || '');
    if (/unknown action/i.test(e)) return 'The web address in app.js is still running the old Apps Script. Saving the code is not enough: in Apps Script, open Deploy > Manage deployments, edit the existing deployment, choose Version: New version, and click Deploy.';
    if (/permission|authori[sz]|DriveApp/i.test(e)) return 'The Apps Script is not allowed to use Google Drive yet. In the Apps Script editor, choose doGet, click Run, and allow access. Then deploy a new version.';
    if (/bad token/i.test(e)) return 'This upload link does not match the test. Scan the code on the test computer again.';
    if (/closed/i.test(e)) return 'This test has been submitted, so uploads are closed.';
    if (/network|timeout/i.test(e)) return 'The upload server did not answer. Usually the Apps Script needs permission (choose doGet, click Run, allow access) or a new deployment version.';
    return e ? `The upload server reported: ${e}` : 'The upload server did not answer.';
  }
  let uploadCheck = null;
  function checkUploads() {
    if (!uploadCheck) {
      uploadCheck = LB.jsonp({ action: 'version' }).then(
        (r) => {
          const ok = !!(r && r.ok && /^(olympiad|google)/.test(String(r.version || '')));
          if (!ok) uploadCheck = null; // ask again next time, so a fixed deployment is noticed without reloading
          return ok ? { ok: true } : { ok: false, msg: serverProblem(r && r.ok ? { error: 'unknown action' } : r) };
        },
        (e) => { uploadCheck = null; return { ok: false, msg: serverProblem(null, e) }; });
    }
    return uploadCheck;
  }
  const sheetTime = (ms) => {
    const d = new Date(ms), p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  function phoneLink() {
    const a = ctx.attempt;
    return `${location.origin}${location.pathname}#/u/${encodeURIComponent(ctx.test.id)}/${encodeURIComponent(a.id)}/${a.upToken}`;
  }
  function phonePanel() {
    const url = phoneLink();
    const code = el('div', { class: 'phone-qr' });
    try { const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make(); code.innerHTML = qr.createSvgTag(4, 2); } catch (e) { code.remove(); }
    return el('div', { class: 'phone' },
      el('h3', {}, 'Upload from your phone'),
      el('p', { class: 'fine' }, 'Scan this code with your phone camera, then photograph each solution. The photos are sent straight to this test and show up here within about 20 seconds, so you never have to leave this page.'),
      code,
      ctx.phoneStatus = el('p', { class: 'fine phone-status' }, 'Connecting to the upload server…'),
      el('button', { class: 'chip', type: 'button', onclick: () => { try { navigator.clipboard.writeText(url); toast('Link copied.'); } catch (e) { toast(url); } } }, 'Copy the phone link'));
  }
  async function pollRemote() {
    if (!ctx || ctx.test.format !== 'olympiad' || !LB.shared()) return;
    const a = ctx.attempt, t = ctx.test;
    const say = (msg) => { if (ctx && ctx.phoneStatus) ctx.phoneStatus.textContent = msg; };
    let r = null;
    try { r = await LB.jsonp({ action: 'files', test: t.id, attempt: a.id, token: a.upToken }); } catch (e) {
      const c = await checkUploads(); say(c.ok ? serverProblem(null, e) : c.msg); return;
    }
    if (!ctx || ctx.attempt.id !== a.id) return;
    if (!r || !r.ok) { const c = await checkUploads(); say(c.ok ? serverProblem(r) : c.msg); return; }
    const m = {};
    (r.files || []).forEach((f) => { (m[f.problem] = m[f.problem] || []).push(f); });
    ctx.remote = m;
    const count = (r.files || []).length;
    say(count ? `Connected. ${plural(count, 'file')} received from your phone so far.` : 'Connected. Photos you send from your phone will appear under each problem.');
    if (ctx.ui) { visibleProblems().forEach((p) => refreshProblem(p.n)); updateProgress(); }
  }
  function startRemotePoll() { stopRemotePoll(); pollRemote(); ctx.remoteTimer = setInterval(pollRemote, 15000); }
  function stopRemotePoll() { if (ctx && ctx.remoteTimer) { clearInterval(ctx.remoteTimer); ctx.remoteTimer = null; } }
  function shrinkImage(blob, name) {
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(blob.type || '')) return Promise.resolve({ blob, name });
    return new Promise((resolve) => {
      const img = new Image(), src = URL.createObjectURL(blob);
      img.onload = () => {
        const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(src);
        c.toBlob((out) => resolve(out ? { blob: out, name: name.replace(/\.[^.]+$/, '') + '.jpg' } : { blob, name }), 'image/jpeg', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(src); resolve({ blob, name }); };
      img.src = src;
    });
  }
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
      fr.onerror = () => reject(new Error('read failed'));
      fr.readAsDataURL(blob);
    });
  }
  async function postUpload(test, attempt, token, problem, blob, name) {
    const prepared = await shrinkImage(blob, name);
    const data = await blobToBase64(prepared.blob);
    const body = JSON.stringify({ action: 'upload', test, attempt, token, problem, name: prepared.name, mime: prepared.blob.type || 'application/pdf', data });
    await fetch(CONFIG.leaderboardEndpoint, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body });
  }
  async function removePhoneFile(test, attempt, token, f) {
    if (!window.confirm(`Remove ${f.name}? The organizers will not receive it.`)) return false;
    try {
      const r = await LB.jsonp({ action: 'delete', test, attempt, token, id: f.id });
      if (r && r.ok) { toast(`Removed ${f.name}.`); return true; }
      toast(r && r.error === 'closed' ? 'This test has been submitted, so its files can no longer change.' : serverProblem(r));
    } catch (e) { toast(serverProblem(null, e)); }
    return false;
  }
  async function sendOlympiad(files) {
    const a = ctx.attempt, t = ctx.test;
    try {
      for (const [n, arr] of Object.entries(files || {})) for (const f of arr) await postUpload(t.id, a.id, a.upToken, Number(n), f.blob, f.name);
      const key = a.pass ? await passHash(a.pass) : '';
      const res = await LB.jsonp({ action: 'olysubmit', test: t.id, name: a.name, attempt: a.id, token: a.upToken, key,
        seconds: Math.round((a.submittedAt - a.startedAt) / 1000), problems: t.problems.length });
      return !!(res && res.ok);
    } catch (e) { return false; }
  }
  async function renderPhone(testId, attemptId, token) {
    setTitle('Upload your solutions');
    if (!LB.shared() || !testId || !attemptId || !token) return renderMissing('This upload link is not valid.');
    let t;
    try { t = await loadTest(testId); } catch (e) { return renderMissing(e.message); }
    const status = el('p', { class: 'note' }, 'Checking what has been uploaded…');
    const lists = {}, inputs = [];
    async function refresh() {
      try {
        const r = await LB.jsonp({ action: 'files', test: testId, attempt: attemptId, token });
        if (!r || !r.ok) { const c = await checkUploads(); status.textContent = c.ok ? serverProblem(r) : c.msg; return; }
        const m = {};
        (r.files || []).forEach((f) => { (m[f.problem] = m[f.problem] || []).push(f); });
        t.problems.forEach((p) => lists[p.n].replaceChildren(...(m[p.n] || []).map((f) => el('li', {}, el('span', {}, `\u2713 ${f.name}`),
          !r.closed && f.id ? el('button', { type: 'button', onclick: async () => { if (await removePhoneFile(testId, attemptId, token, f)) refresh(); } }, 'remove') : null))));
        inputs.forEach((i) => { i.disabled = !!r.closed; });
        status.textContent = r.closed ? 'This test has been submitted, so uploads are closed.' : 'Each photo shows up on your computer within about 20 seconds. Keep the test open there.';
      } catch (e) { const c = await checkUploads(); status.textContent = c.ok ? serverProblem(null, e) : c.msg; }
    }
    const rows = t.problems.map((p) => {
      const input = el('input', { id: `ph-${p.n}`, class: 'file-input', type: 'file', multiple: true, accept: 'image/*,application/pdf' });
      inputs.push(input);
      const msg = el('p', { class: 'fine' });
      lists[p.n] = el('ul', { class: 'file-list' });
      input.addEventListener('change', async () => {
        const chosen = Array.from(input.files || []);
        input.value = '';
        for (const f of chosen) {
          if (f.size > CONFIG.maxUploadMB * 1048576) { msg.textContent = `${f.name} is larger than ${CONFIG.maxUploadMB} MB.`; continue; }
          msg.textContent = `Sending ${f.name}…`;
          try { await postUpload(testId, attemptId, token, p.n, f, f.name || 'photo.jpg'); msg.textContent = 'Sent. Checking…'; }
          catch (e) { msg.textContent = `${f.name} could not be sent. Check your connection and try again.`; }
        }
        setTimeout(refresh, 1500);
      });
      return el('li', { class: 'card phone-row' }, el('h3', {}, `Problem ${p.n}`), input,
        el('label', { class: 'btn', for: `ph-${p.n}` }, 'Take or choose photos'), msg, lists[p.n]);
    });
    setPage(
      pageHead({ eyebrow: t.comp, title: `Upload solutions: ${t.title}`, subtitle: 'Photograph each solution and send it under its problem. Your computer shows each upload under the matching problem.' }),
      band('Problems', [status, el('ul', { class: 'entries phone-list' }, rows), el('button', { class: 'btn ghost', type: 'button', onclick: refresh }, 'Refresh')]));
    refresh();
    const here = location.hash;
    const timer = setInterval(() => {
      if (location.hash !== here) { clearInterval(timer); return; }
      if (document.visibilityState === 'visible') refresh();
    }, 10000);
  }

  function problemCard(p) {
    const t = ctx.test, a = ctx.attempt;
    const locked = isLocked(p.n);
    const r = t.format === 'guts' ? roundOf(p.n) : null;
    const rs = t.relay ? t.sections.findIndex((s) => p.n >= s.from && p.n <= s.to) : -1;
    const relayPos = rs >= 0 ? p.n - t.sections[rs].from : -1;
    const prevT = relayPos > 0 ? ctx.attempt.answers[p.n - 1] : null;
    const label = relayPos >= 0
      ? `Problem ${rs + 1}-${relayPos + 1}.` + (relayPos > 0 ? ` (T is your answer to Problem ${rs + 1}-${relayPos}: ${prevT == null || prevT === '' ? 'no answer yet' : prevT}.)` : '')
      : r ? `Round ${r.i + 1}, Problem ${p.n - r.from + 1}.` : `Problem ${p.n}.`;
    const head = el('div', { class: 'prob-head' },
      el('span', { class: 'prob-n', id: `pn-${p.n}` }, label, r ? el('span', { class: 'prob-pts' }, plural(r.points, 'point')) : null),
      locked ? el('span', { class: 'tag' }, 'submitted')
        : el('button', { class: 'chip flag', type: 'button', 'aria-pressed': String(!!a.flags[p.n]), onclick: () => toggleFlag(p.n) }, 'Flag'));
    const card = el('li', { class: 'prob' + (locked ? ' is-locked' : ''), id: `p-${p.n}`, 'aria-labelledby': `pn-${p.n}` },
      head, el('div', { class: 'prob-text', html: p.html }));
    if (t.format === 'mc') card.append(mcChoices(p));
    else if (t.format === 'aime') card.append(intInput(p));
    else if (isTyped(t.format)) card.append(shortInput(p, locked));
    else card.append(uploadBox(p));
    return card;
  }

  function mcChoices(p) {
    const wrap = el('div', { class: 'choices', role: 'radiogroup', 'aria-label': `Answer choices for problem ${p.n}` });
    ['A', 'B', 'C', 'D', 'E'].forEach((L, i) => {
      wrap.append(el('button', {
        class: 'choice', type: 'button', role: 'radio', 'aria-checked': 'false', dataset: { letter: L },
        onclick: () => { setAnswer(p.n, ctx.attempt.answers[p.n] === L ? null : L); refreshProblem(p.n); }
      }, el('span', { class: 'bubble', 'aria-hidden': 'true' }, L), el('span', { class: 'choice-val', html: `<span class="sr">(${L}) </span>${p.choices[i]}` })));
    });
    return wrap;
  }

  function intInput(p) {
    const id = `ans-${p.n}`;
    const input = el('input', { id, class: 'int', type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: '3',
      placeholder: '000', value: pad3(ctx.attempt.answers[p.n]), 'aria-describedby': id + '-hint' });
    input.addEventListener('input', () => {
      const v = input.value.replace(/\D/g, '').slice(0, 3);
      input.value = v;
      setAnswer(p.n, v === '' ? null : String(Number(v)));
    });
    input.addEventListener('blur', () => { if (input.value !== '') input.value = pad3(Number(input.value)); });
    return el('div', { class: 'answer' }, el('label', { for: id }, 'Answer'), input, el('span', { class: 'hint', id: id + '-hint' }, 'an integer from 000 to 999'));
  }

  function shortInput(p, locked) {
    const id = `ans-${p.n}`;
    const input = el('input', { id, class: 'txt', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      maxlength: '120', placeholder: 'e.g. 3sqrt(2)/4', value: ctx.attempt.answers[p.n] ?? '', disabled: locked, 'aria-describedby': id + '-prev' });
    const prev = el('div', { class: 'preview', id: id + '-prev', 'aria-live': 'polite' });
    let timer = null;
    input.addEventListener('input', () => {
      const v = input.value.trim();
      setAnswer(p.n, v === '' ? null : v);
      clearTimeout(timer);
      timer = setTimeout(() => showPreview(input.value, prev), 250);
    });
    showPreview(input.value, prev);
    return el('div', { class: 'answer' }, el('label', { for: id }, 'Answer'), input, prev);
  }
  function showPreview(value, box) {
    const v = String(value || '').trim();
    if (!v) { box.replaceChildren(); return; }
    if (/^\(?\s*[a-e]\s*\)?$/i.test(v)) { box.replaceChildren(el('span', { class: 'lab' }, 'reads as'), `choice (${v.replace(/[()\s]/g, '').toUpperCase()})`); return; }
    const b = readBinom(v);
    let parsed;
    if (b) parsed = { tex: `\\binom{${b.n}}{${b.k}}` };
    else if (THOUSANDS.test(v)) parsed = { tex: v.replace(/,/g, '{,}') };
    else if (noDegrees(v) !== v && noDegrees(v)) try { parsed = { tex: MathIn.read(noDegrees(v)).tex + '^\\circ' }; } catch (e) { parsed = null; }
    if (!parsed) try { parsed = MathIn.read(v); } catch (e) {
      box.replaceChildren(el('span', { class: 'lab' }, 'check the format'), 'Use / for fractions, sqrt( ) for roots, pi for π, ^ for powers, and C(n, k) for binomial coefficients.');
      return;
    }
    const out = el('span', {}, `\\(${parsed.tex}\\)`);
    box.replaceChildren(el('span', { class: 'lab' }, 'reads as'), out);
    typeset(out);
  }

  function uploadBox(p) {
    const id = `up-${p.n}`;
    const input = el('input', { id, class: 'file-input', type: 'file', multiple: true, accept: 'image/*,.pdf,application/pdf' });
    const zone = el('label', { class: 'drop', for: id },
      el('span', { class: 'drop-title' }, `Upload your solution to problem ${p.n}`),
      el('span', { class: 'drop-sub' }, `photos or a PDF, up to ${CONFIG.maxUploadMB} MB each; drop files here or click to choose`));
    zone.addEventListener('click', () => { lock.picking = true; });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); addFiles(p.n, e.dataTransfer.files); });
    input.addEventListener('change', () => { addFiles(p.n, input.files); input.value = ''; });
    return el('div', {}, input, zone, el('ul', { class: 'file-list', id: `files-${p.n}` }), el('ul', { class: 'file-list remote', id: `remote-${p.n}` }));
  }
  async function addFiles(n, fileList) {
    const arr = ctx.files[n] || (ctx.files[n] = []);
    for (const f of Array.from(fileList || [])) {
      if (!/^image\//.test(f.type) && f.type !== 'application/pdf') { toast(`${f.name} is not a photo or PDF.`); continue; }
      if (f.size > CONFIG.maxUploadMB * 1048576) { toast(`${f.name} is larger than ${CONFIG.maxUploadMB} MB.`); continue; }
      arr.push({ name: f.name, type: f.type, size: f.size, blob: f });
    }
    await persistFiles();
    refreshProblem(n);
    updateProgress();
  }
  async function persistFiles() {
    try { await idb.put('files:' + ctx.attempt.id, ctx.files); } catch (e) { toast('Uploads could not be saved in this browser. Do not refresh the page.'); }
  }

  function refreshProblem(n) {
    const card = document.getElementById(`p-${n}`);
    if (!card) return;
    const a = ctx.attempt;
    const flag = card.querySelector('.flag');
    if (flag) flag.setAttribute('aria-pressed', String(!!a.flags[n]));
    card.querySelectorAll('.choice').forEach((b) => b.setAttribute('aria-checked', String(a.answers[n] === b.dataset.letter)));
    const list = document.getElementById(`files-${n}`);
    if (list) {
      list.replaceChildren(...(ctx.files[n] || []).map((f, i) => el('li', {},
        el('span', {}, `${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)`),
        el('button', { type: 'button', onclick: async () => { ctx.files[n].splice(i, 1); await persistFiles(); refreshProblem(n); updateProgress(); } }, 'remove'))));
    }
    const rl = document.getElementById(`remote-${n}`);
    if (rl) rl.replaceChildren(...(((ctx.remote || {})[n]) || []).map((f) => el('li', { class: 'from-phone' }, el('span', {}, `${f.name} (from your phone)`),
      f.id ? el('button', { type: 'button', onclick: async () => {
        const a = ctx.attempt;
        if (await removePhoneFile(ctx.test.id, a.id, a.upToken, f)) pollRemote();
      } }, 'remove') : null)));
    const cell = document.getElementById(`cell-${n}`);
    if (cell) {
      cell.classList.toggle('is-answered', isAnswered(n));
      cell.classList.toggle('is-flagged', !!a.flags[n]);
    }
  }
  function setAnswer(n, v) {
    if (isLocked(n)) return;
    if (v == null) delete ctx.attempt.answers[n]; else ctx.attempt.answers[n] = v;
    saveAttempt();
    const cell = document.getElementById(`cell-${n}`);
    if (cell) cell.classList.toggle('is-answered', isAnswered(n));
    updateProgress();
  }
  function toggleFlag(n) {
    if (ctx.attempt.flags[n]) delete ctx.attempt.flags[n]; else ctx.attempt.flags[n] = true;
    saveAttempt();
    refreshProblem(n);
  }
  function updateProgress() {
    if (!ctx || !ctx.ui) return;
    const probs = visibleProblems();
    const done = probs.filter((p) => isAnswered(p.n)).length;
    ctx.ui.progress.textContent = `${done} of ${probs.length} ${ctx.test.format === 'olympiad' ? 'uploaded' : 'answered'}`;
  }

  // ------------------------------------------------------------------ timer and finishing
  function startTicker() { stopTicker(); ctx.ticker = setInterval(tick, 250); tick(); }
  function stopTicker() { if (ctx && ctx.ticker) { clearInterval(ctx.ticker); ctx.ticker = null; } }
  function tick() {
    if (!ctx || !ctx.ui || ctx.attempt.status !== 'active') return;
    const sec = ctx.test.sections[ctx.attempt.section];
    const left = ctx.attempt.endsAt - Date.now();
    ctx.ui.timer.textContent = clock(left);
    if (ctx.test.relay) {
      const a = ctx.attempt, st = (a.sectionStarts || [])[a.section] ?? (a.section === 0 ? a.startedAt : null), half = a.relayHalf || (a.relayHalf = []);
      if (st && Date.now() - st >= 180000 && !half[a.section]) { half[a.section] = true; saveAttempt(); toast('3 minutes are up, so a correct answer on this relay is now worth 3 points instead of 5.'); }
    }
    ctx.ui.fuse.style.transform = `scaleX(${Math.max(0, Math.min(1, left / (sec.minutes * 60000)))})`;
    ctx.ui.bar.dataset.state = left < 120000 ? 'critical' : left < 600000 ? 'low' : 'ok';
    checkReminders(sec, left);
    if (left <= 0) endSection(true);
  }

  function reminderMarks(min) {
    const marks = min >= 180 ? [60, 30, 15, 5, 1] : min >= 75 ? [45, 15, 5, 1] : min >= 45 ? [30, 15, 5, 1] : [15, 5, 1];
    return marks.filter((m) => m < min);
  }
  function checkReminders(sec, left) {
    const a = ctx.attempt;
    a.reminded = a.reminded || {};
    const done = a.reminded[a.section] || (a.reminded[a.section] = []);
    for (const m of reminderMarks(sec.minutes)) {
      if (done.includes(m) || left > m * 60000) continue;
      done.push(m);
      saveAttempt();
      if (left > m * 60000 - 15000) remind(m === 1 ? '1 minute remaining' : `${m} minutes remaining`, m);
    }
  }
  let remindTimer = null;
  function remind(text, m) {
    remindEl.replaceChildren(el('span', { class: 'remind-k' }, ctx.test.sections.length > 1 ? ctx.test.sections[ctx.attempt.section].title : 'Time'), el('span', { class: 'remind-t' }, text));
    remindEl.classList.toggle('urgent', m <= 5);
    remindEl.classList.add('show');
    clearTimeout(remindTimer);
    remindTimer = setTimeout(() => remindEl.classList.remove('show'), 6000);
  }

  async function askFinish() {
    const t = ctx.test, a = ctx.attempt;
    if (t.format === 'guts' && (a.round || 0) < t.rounds.length - 1) {
      const r = t.rounds[a.round || 0];
      let open = 0;
      for (let n = r.from; n <= r.to; n++) if (!isAnswered(n)) open++;
      const ok = await confirmModal({
        title: `Submit Round ${(a.round || 0) + 1}?`,
        body: (open ? `${open} of ${r.to - r.from + 1} problems in this round are unanswered. ` : '') + `After you submit, these answers lock and Round ${(a.round || 0) + 2} appears.`,
        confirm: `Submit Round ${(a.round || 0) + 1}`
      });
      if (ok && ctx) { a.round = (a.round || 0) + 1; saveAttempt(); renderExam(a.round); }
      return;
    }
    const probs = visibleProblems();
    const open = probs.filter((p) => !isAnswered(p.n)).length;
    const last = a.section === t.sections.length - 1;
    const sec = t.sections[a.section];
    const what = t.format === 'olympiad' ? 'have no upload' : 'are unanswered';
    const body = (open ? `${open} of ${probs.length} problems ${what}. ` : `Every problem in ${last ? 'the test' : sec.title} has an answer. `) +
      (last ? 'Once you submit, you cannot change anything.' : `You will not be able to return to ${sec.title}.`);
    const ok = await confirmModal({ title: last ? 'Submit the test?' : `Finish ${sec.title}?`, body, confirm: finishLabel() });
    if (ok) endSection(false);
  }

  function endSection(timeUp) {
    if (!ctx || ctx.finishing) return;
    const a = ctx.attempt;
    (a.sectionEnds || (a.sectionEnds = []))[a.section] = Date.now();
    if (a.section < ctx.test.sections.length - 1) {
      a.section += 1;
      a.status = 'between';
      a.endsAt = null;
      saveAttempt();
      stopTicker();
      closeModal();
      renderBetween(timeUp);
    } else {
      finalize(timeUp ? 'Time ran out' : 'Submitted');
    }
  }

  function renderBetween(timeUp) {
    const t = ctx.test;
    const prev = t.sections[ctx.attempt.section - 1];
    const next = t.sections[ctx.attempt.section];
    document.body.classList.add('in-exam');
    setTitle(`${t.title}, before ${next.title}`);
    const go = el('button', { class: 'btn', type: 'button' }, `Start ${next.title}`);
    go.addEventListener('click', () => {
      fs.enter();
      const a = ctx.attempt;
      a.status = 'active';
      a.breakEndsAt = null;
      a.endsAt = Date.now() + next.minutes * 60000;
      a.sectionStarts.push(Date.now());
      saveAttempt();
      lockEl.hidden = true;
      document.body.classList.remove('is-paused');
      renderExam();
    });
    const brk = t.format === 'aime' ? 10 : 0;
    const breakNote = el('p', { class: 'note between-break' });
    let breakTimer = null;
    function tickBreak() {
      const a = ctx && ctx.attempt;
      if (!a || !document.body.contains(breakNote)) { clearInterval(breakTimer); return; }
      if (!a.breakEndsAt) { a.breakEndsAt = Date.now() + brk * 60000; saveAttempt(); }
      const ms = a.breakEndsAt - Date.now();
      if (ms <= 0) { clearInterval(breakTimer); go.click(); return; }
      breakNote.textContent = `You may take an optional break of up to ${brk} minutes, like the real AIME. Break time left: ${clock(ms)}. ${next.title} starts by itself when the break ends.`;
      if (!breakTimer) breakTimer = setInterval(tickBreak, 1000);
    }
    setPage(el('section', { class: 'between exam' },
      el('p', { class: 'eyebrow' }, t.title),
      el('h1', {}, timeUp ? `Time is up for ${prev.title}` : `${prev.title} is finished`),
      el('p', {}, t.relay ? `${prev.title} is handed in and locked. Take a breath! ${next.title} is three more problems in ${durationText(next.minutes)}, and its clock starts when you press the button.` : `Your work on problems ${prev.from}–${prev.to} is locked. ${next.title} has problems ${next.from}–${next.to} and lasts ${durationText(next.minutes)}. Its timer starts when you press the button.`),
      brk ? breakNote : null,
      go));
    if (brk) tickBreak();
  }

  // ------------------------------------------------------------------ lockdown, copy and screenshot deterrents
  const lock = { on: false, last: 0, picking: false };
  const blockable = ['contextmenu', 'copy', 'cut', 'selectstart', 'dragstart'];
  function lockOn() {
    if (lock.on) return;
    lock.on = true;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('webkitfullscreenchange', onFullscreen);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('mousemove', onPointer, true);
    document.addEventListener('pointerdown', onPointer, true);
    blockable.forEach((ev) => document.addEventListener(ev, block, true));
    window.addEventListener('beforeunload', onBeforeUnload);
  }
  function lockOff() {
    if (!lock.on) return;
    lock.on = false;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('fullscreenchange', onFullscreen);
    document.removeEventListener('webkitfullscreenchange', onFullscreen);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('keyup', onKeyUp, true);
    document.removeEventListener('mousemove', onPointer, true);
    document.removeEventListener('pointerdown', onPointer, true);
    blockable.forEach((ev) => document.removeEventListener(ev, block, true));
    window.removeEventListener('beforeunload', onBeforeUnload);
  }
  const inField = (node) => !!(node && node.closest && node.closest('input, textarea'));
  function block(e) { if (ctx && !inField(e.target)) e.preventDefault(); }
  function onBeforeUnload(e) { e.preventDefault(); e.returnValue = ''; }
  function onKeyDown(e) {
    const k = (e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (k === 'printscreen') { e.preventDefault(); screenshotAttempt(); return; }
    if (shotGuard && !e.metaKey && !e.ctrlKey && k !== 'shift' && k !== 'meta' && Date.now() - shotGuard > 800) { shotGuard = 0; shield(false); }
    if (e.metaKey && e.shiftKey) { // Cmd+Shift+3/4/5 (macOS) and Win+Shift+S start here; stay hidden until the mouse moves again
      shield(true);
      shotGuard = Date.now();
      if (['3', '4', '5', 's'].includes(k)) violation('Used a screenshot shortcut');
    }
    const always = ['s', 'p', 'u'], outside = ['c', 'x', 'a'];
    if (k === 'f12' || (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) || (mod && always.includes(k)) || (mod && outside.includes(k) && !inField(e.target))) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  function onKeyUp(e) {
    if ((e.key || '').toLowerCase() === 'printscreen') { screenshotAttempt(); return; }
    if (!shotGuard && !(e.metaKey && e.shiftKey) && document.hasFocus()) shield(false);
  }
  let lastShot = 0, shotGuard = 0;
  function screenshotAttempt() {
    shield(true);
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText('Screenshots are turned off during SSA mock exams.').catch(() => {}); } catch (e) { /* ignore */ }
    if (Date.now() - lastShot > 1500) { lastShot = Date.now(); violation('Pressed the screenshot key'); }
    setTimeout(() => { if (document.hasFocus()) shield(false); }, 1500);
  }
  function onPointer() {
    if (shotGuard && Date.now() - shotGuard > 800) { shotGuard = 0; if (document.hasFocus() && lockEl.hidden) shield(false); }
  }
  function shield(on) {
    const show = !!on && !!ctx;
    shieldEl.hidden = !show;
    document.body.classList.toggle('is-shielded', show);
  }
  function onVisibility() { if (document.visibilityState === 'hidden') { shield(true); violation('Switched to another tab or app'); } }
  function onBlur() {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return; // phones and tablets: only real page exits count
    if (lock.picking) return;
    shield(true);
    setTimeout(() => { if (!document.hasFocus()) violation('Clicked outside the test window'); }, 400);
  }
  function onFocus() {
    if (!shotGuard) shield(false);
    if (ctx && ctx.test.format === 'olympiad') pollRemote();
    if (lock.picking) setTimeout(() => {
      lock.picking = false;
      if (fs.supported() && !fs.active() && ctx && ctx.test.format !== 'olympiad' && ctx.attempt.status === 'active') showLock('The file picker closed full screen.', false);
    }, 600);
  }
  function onFullscreen() { if (!fs.active() && fs.supported()) violation('Left full screen'); }

  function violation(type, force) {
    if (!ctx || ctx.finishing) return;
    if (ctx.test.format === 'olympiad') return; // proof tests: leaving to photograph work is expected
    if (ctx.attempt.status !== 'active' && !force) return;
    if (lock.picking && !force) return;
    const now = Date.now();
    if (now - lock.last < 1500 && !force) return;
    lock.last = now;
    ctx.attempt.violations.push({ at: now, type });
    saveAttempt();
    const n = ctx.attempt.violations.length;
    if (CONFIG.autoSubmitAfterViolations && n >= CONFIG.autoSubmitAfterViolations) {
      toast('Too many exits were recorded, so the test was submitted.');
      finalize('Submitted automatically after repeated exits');
      return;
    }
    showLock(type, true);
  }

  function showLock(reason, counted) {
    if (!ctx) return;
    const n = ctx.attempt.violations.length;
    const left = CONFIG.autoSubmitAfterViolations ? CONFIG.autoSubmitAfterViolations - n : null;
    const back = el('button', { class: 'btn', type: 'button' }, fs.supported() ? 'Return to full screen' : 'Return to the test');
    back.addEventListener('click', () => {
      fs.enter();
      lockEl.hidden = true;
      document.body.classList.remove('is-paused');
      shield(false);
    });
    lockEl.replaceChildren(el('div', { class: 'lock-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'lock-title' },
      el('h2', { id: 'lock-title' }, 'The test is paused'),
      el('p', {}, counted ? `${reason}. This was recorded in your score report.` : `${reason} Return to full screen to keep working.`),
      counted ? el('p', {}, el('span', { class: 'lock-count' }, plural(n, 'recorded exit')), left != null ? ` After ${left} more, the test submits itself.` : '') : null,
      el('p', {}, 'The timer is still running.'),
      back));
    lockEl.hidden = false;
    document.body.classList.add('is-paused');
    back.focus();
  }

  // ------------------------------------------------------------------ modal
  let modalResolve = null;
  function confirmModal({ title, body, confirm, cancel = 'Keep working' }) {
    return new Promise((resolve) => {
      modalResolve = resolve;
      const yes = el('button', { class: 'btn', type: 'button', onclick: () => closeModal(true) }, confirm);
      modalEl.replaceChildren(el('div', { class: 'modal-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title' },
        el('h2', { id: 'modal-title' }, title), el('p', {}, body),
        el('div', { class: 'modal-actions' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => closeModal(false) }, cancel), yes)));
      modalEl.hidden = false;
      yes.focus();
    });
  }
  // The honor code before a leaderboard attempt. Each button starts the test from its own click,
  // because the browser only allows full screen right after a click.
  function honorModal(onAccept, onDecline) {
    modalResolve = null;
    const yes = el('button', { class: 'btn', type: 'button', onclick: () => { closeModal(true); onAccept(); } }, 'I agree, start the test');
    const no = el('button', { class: 'btn ghost', type: 'button', onclick: () => { closeModal(false); onDecline(); } }, 'No thanks, take it anonymously');
    modalEl.replaceChildren(el('div', { class: 'modal-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title' },
      el('h2', { id: 'modal-title' }, 'One quick promise'),
      el('p', {}, 'I\u2019ll take this test on my own, in one sitting, without looking at the solutions or getting help from anyone or anything: no people, AI, calculators, or internet.'),
      el('p', {}, 'I know only my first attempt counts, and that this is just a mock, so the only person I\u2019d be fooling is me :]'),
      el('div', { class: 'modal-actions' }, no, yes)));
    modalEl.hidden = false;
    yes.focus();
  }
  function closeModal(v) {
    if (modalEl.hidden) return;
    modalEl.hidden = true;
    modalEl.replaceChildren();
    if (modalResolve) { const r = modalResolve; modalResolve = null; r(!!v); }
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modalEl.hidden) closeModal(false); });

  // ------------------------------------------------------------------ grading and results
  function grade(a, t) {
    const base = {
      id: a.id, testId: t.id, title: t.title, comp: t.comp, compName: t.compName, format: t.format, name: a.name,
      anonymous: !!a.anonymous, leaderboard: !!t.leaderboard, preview: !!t.preview, pass: a.pass || '',
      startedAt: a.startedAt, submittedAt: a.submittedAt, reason: a.reason, violations: a.violations, pdf: t.pdf,
      sections: t.sections.map((s) => ({ title: s.title, from: s.from, to: s.to })), relay: !!t.relay
    };
    if (t.format === 'olympiad') {
      const rows = t.problems.map((p) => ({ n: p.n, files: (ctx.files[p.n] || []).map((f) => f.name).concat(((ctx.remote || {})[p.n] || []).map((f) => f.name + ' (phone)')) }));
      return Object.assign(base, { rows, uploaded: rows.filter((r) => r.files.length).length, max: t.problems.length });
    }
    const key = keyOf(t);
    let correct = 0, wrong = 0, blank = 0, points = 0;
    const rows = t.problems.map((p, i) => {
      const given = a.answers[p.n] ?? null;
      const k = key[i];
      let status, answer;
      if (isTyped(t.format)) { status = checkShort(given, k); answer = k.tex; }
      else {
        answer = k;
        status = given == null || given === '' ? 'blank' : (t.format === 'mc' ? given === k : Number(given) === Number(k)) ? 'correct' : 'wrong';
      }
      if (status === 'correct') correct++; else if (status === 'wrong') wrong++; else blank++;
      const row = { n: p.n, given, answer, status };
      if (t.format === 'guts') {
        const r = roundOf(p.n);
        row.round = r.i + 1;
        row.k = p.n - r.from + 1;
        row.worth = r.points;
        row.points = status === 'correct' ? r.points : 0;
        points += row.points;
      }
      return row;
    });
    let relayPts = 0, relayBy = null;
    if (t.relay) {
      const starts = a.sectionStarts || [], ends = a.sectionEnds || [];
      relayBy = t.sections.map((s, j) => {
        const st = starts[j] ?? (j === 0 ? a.startedAt : null), en = ends[j] ?? (j === t.sections.length - 1 ? a.submittedAt : null);
        const fast = st != null && en != null && en - st <= 180500;
        let got = 0;
        rows.forEach((row) => {
          if (row.n < s.from || row.n > s.to) return;
          row.relay = j + 1; row.k = row.n - s.from + 1; row.scored = row.n === s.to;
          row.worth = row.scored ? (fast ? 5 : 3) : 0; row.points = row.scored && row.status === 'correct' ? row.worth : 0; got += row.points;
        });
        relayPts += got;
        return { title: s.title, correct: got, of: 5 };
      });
    }
    const score = t.relay ? relayPts : t.format === 'mc' ? correct * t.scoring.correct + blank * t.scoring.blank : t.format === 'guts' ? points : correct;
    const groups = t.format === 'guts' ? t.rounds : t.sections;
    const bySection = t.relay ? relayBy : groups.length > 1 ? groups.map((s) => ({
      title: s.title, of: s.to - s.from + 1,
      correct: rows.filter((r) => r.n >= s.from && r.n <= s.to && r.status === 'correct').length
    })) : [];
    return Object.assign(base, { rows, correct, wrong, blank, score, max: t.scoring.max, bySection, perCorrect: t.scoring.correct, perBlank: t.scoring.blank || 0 });
  }
  function scoreText(r) {
    if (r.format === 'olympiad') return `${r.uploaded} of ${r.max} uploaded`;
    return `${r.format === 'mc' ? fmtScore(r.score) : r.score} / ${r.max}`;
  }

  async function finalize(reason) {
    if (!ctx || ctx.finishing) return;
    ctx.finishing = true;
    stopTicker();
    stopRemotePoll();
    closeModal();
    if (ctx.test.format === 'olympiad' && LB.shared()) await withTimeout(pollRemote(), 8000);
    const a = ctx.attempt, t = ctx.test;
    a.status = 'done';
    a.submittedAt = Date.now();
    a.reason = reason;
    const r = grade(a, t);
    store.set('result/' + a.id, r);
    const hist = store.get('history', []);
    hist.unshift({ id: a.id, testId: t.id, label: t.title, when: a.submittedAt, scoreText: scoreText(r) });
    store.set('history', hist.slice(0, 25));
    if (t.format === 'olympiad') await deliverOlympiad(r);
    if (t.leaderboard && t.format !== 'olympiad' && !a.anonymous && a.name) {
      pendingSubmit = (a.pass ? passHash(a.pass) : Promise.resolve('')).then((key) => LB.submit({ test: t.id, name: a.name, score: r.score, max: r.max,
        seconds: Math.round((a.submittedAt - a.startedAt) / 1000), attempt: a.id, at: a.submittedAt, key,
        answers: r.rows.map((x) => (x.status === 'correct' ? '1' : x.status === 'wrong' ? '0' : '-')).join('') }));
    }
    store.del('active');
    store.del('attempt/' + a.id);
    lockOff();
    fs.exit();
    shield(false);
    document.body.classList.remove('in-exam', 'is-paused');
    lockEl.hidden = true;
    ctx = null;
    location.hash = '#/r/' + a.id;
  }

  async function buildZip(r, files) {
    if (!window.JSZip) throw new Error('The zip tool did not load. Check your connection and use the download button again.');
    const zip = new window.JSZip();
    zip.file('README.txt', [
      `${r.title} submission`, `Name: ${r.anonymous || !r.name ? 'Anonymous' : r.name}`, `Started: ${dateText(r.startedAt)}`,
      `Submitted: ${dateText(r.submittedAt)} (${r.reason})`, `Recorded exits: ${r.violations.length}`,
      ...r.violations.map((v) => `  ${dateText(v.at)}  ${v.type}`), '',
      ...r.rows.map((row) => `Problem ${row.n}: ${row.files.length ? row.files.join(', ') : 'no upload'}`)
    ].join('\n'));
    for (const [n, arr] of Object.entries(files || {})) {
      arr.forEach((f, i) => zip.file(`P${n}/P${n}-${String(i + 1).padStart(2, '0')}-${f.name.replace(/[^\w.\-]+/g, '_')}`, f.blob));
    }
    return zip.generateAsync({ type: 'blob' });
  }
  const zipName = (r) => `${(r.name || 'student').replace(/\s+/g, '_')}_${r.testId}_receipt.zip`;

  async function deliverOlympiad(r) {
    const files = ctx.files;
    if (LB.shared()) {
      const a = ctx.attempt;
      if (!r.preview && !r.anonymous && r.name) {
        toast('Sending your solutions to the organizers…');
        r.sent = !!(await withTimeout(sendOlympiad(files), 120000));
      } else {
        try { await withTimeout(LB.jsonp({ action: 'close', test: ctx.test.id, attempt: a.id, token: a.upToken }), 8000); } catch (e) { /* nothing to grade */ }
      }
      store.set('result/' + r.id, r);
    }
    try { download(zipName(r), await buildZip(r, files)); } catch (e) { toast(e.message); }
    if (LB.shared()) return;
    if (CONFIG.olympiadEndpoint) {
      const form = new FormData();
      form.append('name', r.name || '');
      form.append('test', r.testId);
      form.append('attempt', r.id);
      for (const [n, arr] of Object.entries(files)) arr.forEach((f, i) => form.append(`P${n}`, f.blob, `P${n}-${i + 1}-${f.name}`));
      try { const res = await fetch(CONFIG.olympiadEndpoint, { method: 'POST', body: form }); r.sent = res.ok; } catch (e) { r.sent = false; }
      store.set('result/' + r.id, r);
    }
  }

  function resultsTable(r) {
    const tag = (s) => el('span', { class: `tag ${s === 'correct' ? 'tag--ok' : s === 'wrong' ? 'tag--bad' : ''}` }, { correct: 'correct', wrong: 'incorrect', blank: 'blank' }[s]);
    const shown = (row) => (row.given == null || row.given === '' ? '—' : r.format === 'aime' ? pad3(row.given) : String(row.given));
    const right = (row) => (isTyped(r.format) ? `\\(${row.answer}\\)` : r.format === 'aime' ? pad3(row.answer) : row.answer);
    let head, body;
    if (r.format === 'olympiad') {
      head = ['Problem', 'Files', 'Status'];
      body = r.rows.map((row) => el('tr', {}, el('td', { class: 'mono' }, String(row.n)), el('td', {}, row.files.join(', ') || '—'),
        el('td', {}, el('span', { class: `tag ${row.files.length ? 'tag--sent' : ''}` }, row.files.length ? 'uploaded' : 'no upload'))));
    } else if (r.relay) {
      head = ['Relay', 'Problem', 'Your answer', 'Correct answer', 'Points'];
      body = r.rows.map((row) => el('tr', {}, el('td', { class: 'mono' }, String(row.relay)), el('td', { class: 'mono' }, `${row.relay}-${row.k}`),
        el('td', { class: 'mono' }, shown(row)), el('td', {}, right(row)),
        el('td', {}, row.scored ? el('span', { class: `tag ${row.status === 'correct' ? 'tag--ok' : row.status === 'wrong' ? 'tag--bad' : ''}` }, `${row.points} of ${row.worth}`) : el('span', { class: 'tag' }, 'not scored'))));
    } else if (r.format === 'guts') {
      head = ['Round', 'Problem', 'Your answer', 'Correct answer', 'Points'];
      body = r.rows.map((row) => el('tr', {}, el('td', { class: 'mono' }, String(row.round)), el('td', { class: 'mono' }, String(row.k)),
        el('td', { class: 'mono' }, shown(row)), el('td', {}, right(row)),
        el('td', {}, el('span', { class: `tag ${row.status === 'correct' ? 'tag--ok' : row.status === 'wrong' ? 'tag--bad' : ''}` }, `${row.points} of ${row.worth}`))));
    } else {
      head = ['Problem', 'Your answer', 'Correct answer', 'Result'];
      body = r.rows.map((row) => el('tr', {}, el('td', { class: 'mono' }, String(row.n)), el('td', { class: 'mono' }, shown(row)),
        el('td', { class: isTyped(r.format) ? null : 'mono' }, right(row)), el('td', {}, tag(row.status))));
    }
    return el('div', { class: 'tablewrap' }, el('table', { class: 'booktabs' },
      el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, body)));
  }

  function scoreSteps(r) {
    let run = 0;
    return r.rows.map((row) => {
      if (r.format === 'olympiad') run += row.files.length ? 1 : 0;
      else if (r.format === 'guts' || r.relay) run += row.points || 0;
      else if (r.format === 'mc') {
        // each test's own scoring: SSAMC 8 is 1 per right answer and 0 per blank, SSAMC 10/12 is 6 and 1.5
        const amc8 = r.max === r.rows.length, c = r.perCorrect ?? (amc8 ? 1 : 6), b = r.perBlank ?? (amc8 ? 0 : 1.5);
        run += row.status === 'correct' ? c : row.status === 'blank' ? b : 0;
      }
      else run += row.status === 'correct' ? 1 : 0;
      return run;
    });
  }
  function tween(node, from, to, ms, fmt) {
    const t0 = performance.now();
    const f = (t) => { const p = Math.min(1, (t - t0) / ms); node.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }
  function buildReveal(r, animate) {
    const olymp = r.format === 'olympiad';
    const max = r.max || 1, final = olymp ? r.uploaded : r.score;
    const fmt = (x) => (r.format === 'mc' ? fmtScore(Math.round(x * 2) / 2) : String(Math.round(x)));
    const kind = (row) => (olymp ? (row.files.length ? 'ok' : 'blank') : row.status === 'correct' ? 'ok' : row.status === 'wrong' ? 'bad' : 'blank');
    const label = (row) => (r.relay ? `${row.relay}-${row.k}` : r.format === 'guts' ? `${row.round}.${row.k}` : String(row.n));
    const num = el('span', { class: 'rv-num' + (animate ? '' : ' final') }, animate ? '0' : fmt(final));
    const bar = el('span', { class: 'rv-bar' }, el('i'));
    const bubs = r.rows.map((row) => el('span', { class: 'bub' + (animate ? '' : ' on ' + kind(row)) }, label(row)));
    const node = el('section', { class: 'reveal' + (animate ? '' : ' done'), 'aria-label': 'Your score' },
      el('div', { class: 'rv-inner' },
        el('p', { class: 'eyebrow' }, r.title),
        el('p', { class: 'rv-label' }, olymp ? 'Problems uploaded' : 'Your score'),
        el('p', { class: 'rv-score' }, num, el('span', { class: 'rv-max' }, `/ ${max}`)),
        bar,
        el('div', { class: 'bubbles', 'aria-hidden': 'true' }, bubs),
        el('p', { class: 'rv-sum' }, olymp ? `${r.uploaded} of ${r.max} problems uploaded` : `${r.correct} correct, ${r.wrong} incorrect, ${r.blank} blank`)),
      el('button', { class: 'scroll-cue', type: 'button', onclick: () => { if (node.nextElementSibling) node.nextElementSibling.scrollIntoView({ behavior: 'smooth' }); } }, 'Scroll'));
    const setBar = (x) => { bar.firstChild.style.transform = `scaleX(${Math.max(0, Math.min(1, x / max))})`; };
    if (!animate) setBar(final);
    function start() {
      if (!animate) return;
      const steps = scoreSteps(r);
      const gap = Math.max(80, Math.min(190, 3400 / Math.max(1, r.rows.length)));
      let shown = 0;
      r.rows.forEach((row, i) => setTimeout(() => {
        bubs[i].classList.add('on', kind(row));
        tween(num, shown, steps[i], gap * 0.9, fmt);
        shown = steps[i];
        setBar(steps[i]);
        if (i === r.rows.length - 1) setTimeout(() => { num.textContent = fmt(final); num.classList.add('final'); node.classList.add('done'); }, 420);
      }, 900 + i * gap));
    }
    return { node, start };
  }
  function buildPlace(r) {
    const big = el('span', { class: 'pl-num' }, '—');
    const plLabel = el('p', { class: 'pl-label' }, r.anonymous ? 'Not ranked' : 'Your place');
    const sub = el('p', { class: 'pl-sub' }, r.anonymous ? 'You took this test anonymously, so your score is not on the leaderboard.' : 'Checking the leaderboard…');
    const rows = el('ol', { class: 'pl-rows' });
    const statsBox = el('div', { class: 'pl-stats' });
    const showStats = (res) => statsBox.replaceChildren(...[].concat(statsBlock(res && res.stats) || []));
    const node = el('section', { class: 'place', 'aria-label': 'Leaderboard place' },
      el('div', { class: 'rv-inner' },
        el('p', { class: 'eyebrow' }, 'Leaderboard'),
        plLabel,
        el('p', { class: 'pl-score' }, big), sub, rows, statsBox,
        r.pass ? el('p', { class: 'fine' }, `Your leaderboard password is ${r.pass}. It is also on your score report.`) : null,
        el('p', { class: 'fine' }, el('a', { href: `#/l/${r.testId}` }, 'Open the full leaderboard'))));
    let data = null, seen = false, played = false;
    function play() {
      if (!data || !seen || played) return;
      played = true;
      const { res, i } = data, n = res.rows.length;
      const t0 = performance.now(), ms = 1800;
      const f = (t) => { const p = Math.min(1, (t - t0) / ms); big.textContent = '#' + Math.round(n - (n - (i + 1)) * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); };
      requestAnimationFrame(f);
      const lo = Math.max(0, i - 2), hi = Math.min(n, i + 3);
      res.rows.slice(lo, hi).forEach((x, k) => rows.append(el('li', { class: lo + k === i ? 'me' : null, style: `--d:${300 + k * 110}ms` },
        el('span', { class: 'mono' }, '#' + rankAt(res.rows, lo + k)), el('span', {}, alexify(x.name)),
        el('span', { class: 'mono' }, `${r.format === 'mc' ? fmtScore(Number(x.score)) : x.score} / ${x.max}`))));
      requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('done')));
    }
    return {
      node,
      update(res, i, best, note) {
        showStats(res);
        if (note) { plLabel.textContent = 'Under review'; sub.textContent = note; return; }
        if (i < 0) {
          const again = r.name && res.rows.some((x) => String(x.name).trim().toLowerCase() === String(r.name).trim().toLowerCase());
          sub.textContent = again ? 'Only your first attempt counts on the leaderboard, so this one was practice.' : 'Your score was saved.';
          return;
        }
        data = { res, i };
        sub.textContent = `${best ? 'Your first attempt ranks' : 'You rank'} ${rankAt(res.rows, i)} of ${res.rows.length} ${res.shared ? 'on the leaderboard' : 'among scores saved on this device'}.`;
        play();
      },
      observe() {
        if (r.anonymous) return;
        const io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) { seen = true; play(); io.disconnect(); } }, { threshold: 0.3 });
        io.observe(node);
      }
    };
  }

  function renderResults(id) {
    const r = store.get('result/' + id);
    if (!r) return renderMissing('That result is not saved in this browser.');
    setTitle(`${r.title} results`);
    const olymp = r.format === 'olympiad';
    const who = r.anonymous || !r.name ? 'Anonymous' : r.name;
    const scoreBlock = olymp
      ? [el('p', { class: 'score-line' }, el('span', { class: 'score-num' }, String(r.uploaded)), el('span', { class: 'score-max' }, `of ${r.max} problems uploaded`)),
        el('p', { class: 'score-detail' }, r.sent === true ? 'Your solutions were sent to the organizers for grading. The receipt that downloaded is your own record.' : 'Your solutions were packaged into a zip file. Send it to the organizers for grading.'),
        r.sent === false ? el('p', { class: 'note' }, 'The automatic copy could not be sent, so please send the zip file yourself.') : null]
      : [el('p', { class: 'score-line' }, el('span', { class: 'score-num' }, r.format === 'mc' ? fmtScore(r.score) : String(r.score)), el('span', { class: 'score-max' }, `/ ${r.max}`)),
        el('p', { class: 'score-detail' }, `${r.correct} correct, ${r.wrong} incorrect, ${r.blank} blank.`),
        aimeText(r) ? el('p', { class: 'note' }, aimeText(r)) : null,
        r.bySection && r.bySection.length ? el('p', { class: 'split' }, r.bySection.map((s) => `${s.title}: ${s.correct} of ${s.of}`).join('   ')) : null];
    const fresh = !r.revealed && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!r.revealed) { r.revealed = true; store.set('result/' + id, r); }
    const rev = buildReveal(r, fresh);
    const place = r.leaderboard && !olymp ? buildPlace(r) : null;
    const rank = el('p', { class: 'rank note' });
    if (r.leaderboard && olymp) {
      rank.replaceChildren(r.anonymous ? 'You took this test anonymously, so it will not be graded for the leaderboard.'
        : r.sent ? 'Your score will appear on the leaderboard once the organizers grade your solutions. '
          : 'Your solutions were not sent automatically, so send the zip file to the organizers. ',
      r.anonymous ? '' : el('a', { href: `#/l/${r.testId}` }, 'See the leaderboard'));
    } else if (r.leaderboard) {
      if (r.anonymous) rank.textContent = 'You took this test anonymously, so it is not on the leaderboard.';
      else {
        rank.textContent = 'Checking the leaderboard…';
        Promise.resolve(pendingSubmit).then(() => LB.board(r.testId)).then((res) => {
          if ((res.review || []).includes(r.id)) { rank.textContent = 'Your score is under review because it came in really fast. It\u2019ll show up on the leaderboard once an organizer checks it.'; if (place) place.update(res, -1, false, 'This score came in really fast, so an organizer will check it before it goes on the leaderboard.'); return; }
          let i = res.rows.findIndex((x) => x.attempt === r.id);
          const best = i < 0;
          if (best) i = res.rows.findIndex((x) => String(x.name).toLowerCase() === String(r.name).toLowerCase());
          if (i < 0) { rank.textContent = 'Your score was saved.'; if (place) place.update(res, -1); return; }
          if (place) place.update(res, i, best);
          rank.replaceChildren(best ? `Your best score on this test ranks ${i + 1} of ${res.rows.length}` : `You rank ${i + 1} of ${res.rows.length}`,
            res.shared ? ' on the leaderboard. ' : ' among scores saved on this device. ', el('a', { href: `#/l/${r.testId}` }, 'See the leaderboard'));
        });
      }
    }
    const table = resultsTable(r);
    // Grading rubric, for tests that have one. Results saved before a test had one look it up in the current test.
    const rubricLink = (href) => el('a', { class: 'btn ghost', href, target: '_blank', rel: 'noopener' }, 'Rubric (PDF)');
    const rubric = r.pdf && r.pdf.rubric ? rubricLink(r.pdf.rubric) : el('span', { style: 'display:none' });
    if (!(r.pdf && r.pdf.rubric)) loadTest(r.testId).then((t) => { if (t.pdf && t.pdf.rubric) rubric.replaceWith(rubricLink(t.pdf.rubric)); }).catch(() => {});
    const links = el('div', { class: 'linkrow res-links' },
      olymp ? el('button', { class: 'btn', type: 'button', onclick: async () => {
        try { const files = await idb.get('files:' + r.id); download(zipName(r), await buildZip(r, files || {})); } catch (e) { toast(e.message || 'The receipt could not be built in this browser.'); }
      } }, 'Download your receipt')
        : el('button', { class: 'btn', type: 'button', onclick: () => download(`${r.testId}_score_report.html`, reportHTML(r), 'text/html') }, 'Download your score report'),
      el('button', { class: 'btn ghost', type: 'button', onclick: () => openReport(r.testId, r.rows.length) }, 'Report a problem'),
      r.pdf ? el('a', { class: 'btn ghost', href: r.pdf.problems, target: '_blank', rel: 'noopener' }, 'Problems (PDF)') : null,
      r.pdf ? el('a', { class: 'btn ghost', href: r.pdf.solutions, target: '_blank', rel: 'noopener' }, 'Solutions (PDF)') : null,
      rubric);
    setPage(
      rev.node, place ? place.node : null,
      pageHead({ trail: [{ label: 'Home', href: '#/' }, { label: r.comp }, { label: 'Results' }], eyebrow: r.comp, title: r.title,
        subtitle: who === 'Anonymous' ? 'Anonymous attempt' : `${who}’s results`,
        meta: `Submitted ${dateText(r.submittedAt)}. ${r.reason}. Time used ${clock(r.submittedAt - r.startedAt)}. Recorded exits: ${r.violations.length}.` }),
      band(olymp ? 'Submission' : 'Score', [scoreBlock, rank]),
      band('Problems', table),
      band('Downloads', [links, el('p', { class: 'fine' }, el('a', { href: `#/t/${r.testId}` }, 'Take this test again'), ' or ', el('a', { href: '#/' }, 'pick another test'), '.')], true));
    typeset(table);
    rev.start();
    if (place) place.observe();
    app.focus({ preventScroll: true });
  }

  function reportHTML(r) {
    const olymp = r.format === 'olympiad';
    const typed = isTyped(r.format);
    const ans = (v) => (r.format === 'aime' ? pad3(v) : String(v));
    const rows = r.rows.map((row) => {
      if (olymp) return `<tr><td>${row.n}</td><td>${esc(row.files.join(', ') || '—')}</td><td>${row.files.length ? 'uploaded' : 'no upload'}</td></tr>`;
      const given = row.given == null || row.given === '' ? '—' : esc(ans(row.given));
      const right = typed ? `\\(${esc(row.answer)}\\)` : esc(ans(row.answer));
      const res = r.format === 'guts' ? `${row.points} of ${row.worth}` : { correct: 'correct', wrong: 'incorrect', blank: 'blank' }[row.status];
      return `<tr class="${row.status}"><td>${r.format === 'guts' ? `${row.round}.${row.k}` : row.n}</td><td>${given}</td><td>${right}</td><td>${res}</td></tr>`;
    }).join('');
    const abs = (p) => new URL(p, location.href).href;
    const summary = olymp ? `${r.uploaded} of ${r.max} problems uploaded`
      : `${r.format === 'mc' ? fmtScore(r.score) : r.score} / ${r.max} &nbsp;(${r.correct} correct, ${r.wrong} incorrect, ${r.blank} blank)`;
    const split = !olymp && r.bySection && r.bySection.length ? `<p class="sub">${r.bySection.map((s) => `${esc(s.title)}: ${s.correct} of ${s.of}`).join(' &nbsp;|&nbsp; ')}</p>` : '';
    const vio = r.violations.length ? `<ul>${r.violations.map((v) => `<li>${esc(dateText(v.at))}: ${esc(v.type)}</li>`).join('')}</ul>` : '<p>None.</p>';
    const head = olymp ? '<th>Problem</th><th>Files</th><th>Status</th>' : `<th>Problem</th><th>Your answer</th><th>Correct answer</th><th>${r.format === 'guts' ? 'Points' : 'Result'}</th>`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(r.title)} score report</title>
<script>window.MathJax={tex:{inlineMath:[['\\\\(','\\\\)']]}};<\/script><script defer src="https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-svg.js"><\/script>
<style>body{font:17px/1.6 "STIX Two Text",Georgia,serif;color:#1a1b18;background:#f6f7f4;max-width:780px;margin:40px auto;padding:0 20px}
h1{font-weight:600;font-size:34px;line-height:1.1;margin:0 0 4px}.sub{font-family:"IBM Plex Mono",monospace;font-size:13px;color:#767869;margin:4px 0 18px}
.big{font-weight:600;font-size:46px;margin:10px 0 4px}table{width:100%;border-collapse:collapse;margin:16px 0}
th{font-family:"IBM Plex Mono",monospace;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#767869;font-weight:500;text-align:left;padding:7px 10px 6px 0;border-top:1.5px solid #1a1b18;border-bottom:1px solid #1a1b18}
td{padding:6px 10px 6px 0;border-bottom:1px dotted #d9dace}tbody tr:last-child td{border-bottom:1.5px solid #1a1b18}
tr.correct td:last-child{color:#2f6b3a}tr.wrong td:last-child{color:#9b2c2c}tr.blank td:last-child{color:#767869}
h2{font-weight:600;font-size:20px;margin:28px 0 6px}a{color:#2e3a8c}</style></head><body>
<h1>${esc(r.title)}</h1><p class="sub">${esc(r.compName)}</p>
<p><b>Name:</b> ${esc(r.anonymous || !r.name ? 'Anonymous' : r.name)}<br><b>Started:</b> ${esc(dateText(r.startedAt))}<br><b>Submitted:</b> ${esc(dateText(r.submittedAt))} (${esc(r.reason)})<br><b>Time used:</b> ${esc(clock(r.submittedAt - r.startedAt))}${r.pass ? `<br><b>Leaderboard password:</b> ${esc(r.pass)} (you need it to remove this score from the leaderboard)` : ''}</p>
<p class="big">${summary}</p>${split}${aimeText(r) ? `<p class="sub">${esc(aimeText(r))}</p>` : ''}
<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
<h2>Recorded exits from full screen or the test window</h2>${vio}
${r.pdf ? `<h2>Links</h2><p><a href="${esc(abs(r.pdf.problems))}">Problems (PDF)</a> &nbsp;|&nbsp; <a href="${esc(abs(r.pdf.solutions))}">Solutions (PDF)</a>${r.pdf.rubric ? ` &nbsp;|&nbsp; <a href="${esc(abs(r.pdf.rubric))}">Rubric (PDF)</a>` : ''}</p>` : ''}
<p class="sub" style="margin-top:32px">SSA Mock Exams by <a href="${CONFIG.authorUrl}">Alex Chen</a> and Ryan Gong. Attempt ${esc(r.id)}.</p></body></html>`;
  }

  // ------------------------------------------------------------------ boot (last, so everything above exists)
  let booted = false;
  function boot() { if (booted) return; booted = true; window.addEventListener('hashchange', route); route(); }
  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();
})();