/* SSA Mock Exams: single-page app for GitHub Pages (no build step needed in the browser). */
(() => {
  'use strict';

  // ------------------------------------------------------------------ settings
  const CONFIG = {
    autoSubmitAfterViolations: 5, // recorded exits before the test submits itself; 0 = never
    olympiadEndpoint: '',         // optional URL that accepts multipart POSTs of olympiad uploads
    maxUploadMB: 20,
    store: 'ssa-mocks/v1/'
  };

  const CAT = window.SSA_CATALOG || { competitions: [] };
  const app = document.getElementById('app');
  const lockEl = document.getElementById('lock');
  const modalEl = document.getElementById('modal');
  const toastEl = document.getElementById('toast');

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
    set(k, v) { try { localStorage.setItem(CONFIG.store + k, JSON.stringify(v)); } catch (e) { toast('Your browser storage is full, so progress may not survive a refresh.'); } },
    del(k) { try { localStorage.removeItem(CONFIG.store + k); } catch (e) { /* ignore */ } }
  };
  const pad3 = (v) => (v == null || v === '' ? '' : String(v).padStart(3, '0'));
  function clock(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
  }
  function minutesText(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  }
  const dateText = (t) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const fmtScore = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function setTitle(t) { document.title = t ? `${t} | SSA Mock Exams` : 'SSA Mock Exams'; }
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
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
  function decodeKey(s) {
    const salt = 'SSA-mocks-2027';
    const raw = atob(s || '');
    let out = '';
    for (let i = 0; i < raw.length; i++) out += String.fromCharCode(raw.charCodeAt(i) ^ salt.charCodeAt(i % salt.length));
    return out.split(',');
  }
  function findTest(id) {
    for (const c of CAT.competitions) {
      for (const tr of c.tracks) for (const t of tr.tests) if (t.id === id) return { comp: c, track: tr, test: t };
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

  // ------------------------------------------------------------------ test data (loaded only on Start)
  const TESTS = {};
  window.SSA = { register(t) { TESTS[t.id] = t; } };
  function loadTest(id) {
    if (TESTS[id]) return Promise.resolve(TESTS[id]);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `data/tests/${encodeURIComponent(id)}.js`;
      s.onload = () => (TESTS[id] ? resolve(TESTS[id]) : reject(new Error('The test file loaded but is empty.')));
      s.onerror = () => reject(new Error('The test could not be loaded. Check your connection and try again.'));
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
  let ctx = null;          // current exam: { attempt, test, files, ticker, finishing }
  let bootResume = true;   // the first route after a page load

  let booted = false;
  function boot() { if (booted) return; booted = true; window.addEventListener('hashchange', route); route(); }
  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();

  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const active = store.get('active');
    if (active && store.get('attempt/' + active.attemptId)) {
      if (parts[0] !== 'exam' || parts[1] !== active.testId) {
        location.replace('#/exam/' + encodeURIComponent(active.testId));
        return;
      }
      openExam(active);
      return;
    }
    if (active) store.del('active');
    bootResume = false;
    leaveExamMode();
    window.scrollTo(0, 0);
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
    if (parts[0] === 'exam') return renderMissing('That test is not in progress. Pick a test and press Start.');
    return renderMissing();
  }

  function crumbs(items) {
    const out = [];
    items.forEach((it, i) => {
      if (i) out.push(el('span', { 'aria-hidden': 'true' }, '/'));
      out.push(it.href ? el('a', { href: it.href }, it.label) : el('span', { 'aria-current': 'page' }, it.label));
    });
    return el('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, out);
  }
  function testCount(c) { return c.tracks.reduce((a, t) => a + t.tests.length, 0); }
  function sectionsText(t) {
    if (t.sections.length === 1) return `${t.sections[0].minutes} minutes`;
    return t.sections.map((s) => `${s.minutes} min`).join(' + ');
  }
  const FORMAT_WORD = { mc: 'multiple choice', aime: 'integer answers', olympiad: 'proofs, uploaded' };

  // ------------------------------------------------------------------ pages
  function renderHome() {
    setTitle('');
    const recent = store.get('history', []).slice(0, 5);
    app.replaceChildren(
      el('section', { class: 'hero' },
        el('h1', { class: 'hero-title' }, 'Mock exams from the Shady Side Academy Math Team'),
        el('p', { class: 'hero-lede' }, 'Timed, full-screen practice for the AMC, AIME, and USA(J)MO. Multiple-choice and integer answers are graded the moment you submit.')),
      el('nav', { class: 'comp-list', 'aria-label': 'Competitions' },
        CAT.competitions.map((c) => {
          const n = testCount(c);
          return el('a', { class: 'comp', href: `#/c/${c.id}` },
            el('span', { class: 'comp-short' }, c.short),
            el('span', { class: 'comp-body' }, el('span', { class: 'comp-name' }, c.name), el('span', { class: 'comp-about' }, c.about)),
            el('span', { class: 'comp-count' }, n ? `${n} ${n === 1 ? 'test' : 'tests'}` : 'Preview'));
        })),
      recent.length ? el('section', { class: 'recent', 'aria-label': 'Your recent results' },
        el('h2', {}, 'Your recent results'),
        el('ul', {}, recent.map((h) => el('li', {}, el('a', { href: `#/r/${h.id}` },
          el('span', {}, el('b', {}, h.label), ' ', h.scoreText ? `${h.scoreText}` : ''),
          el('span', { class: 'when' }, dateText(h.when))))))) : null);
    app.focus({ preventScroll: true });
  }

  function renderCompetition(c) {
    if (c.tracks.length === 1 && !c.preview) return renderTrack(c, c.tracks[0], true);
    setTitle(c.short);
    app.replaceChildren(el('section', { class: 'wrap' },
      crumbs([{ label: 'Home', href: '#/' }, { label: c.short }]),
      el('h1', { class: 'page-title' }, c.short),
      el('p', { class: 'page-sub' }, c.name + '. ' + c.about),
      el('div', { class: 'tracks' }, c.tracks.map((tr) => el('a', { class: 'track', href: `#/c/${c.id}/${tr.id}` },
        el('span', { class: 'track-name' }, tr.name),
        el('span', { class: 'track-about' }, tr.about),
        el('span', { class: 'track-count' }, tr.tests.length ? `${tr.tests.length} ${tr.tests.length === 1 ? 'test' : 'tests'}` : 'No tests released yet')))),
      c.preview ? el('div', { class: 'empty', style: 'margin-top:28px' },
        el('p', { style: 'margin:0' }, c.preview.note),
        el('a', { class: 'btn btn--ghost', href: `#/t/${c.preview.id}` }, 'Try the format preview')) : null));
    app.focus({ preventScroll: true });
  }

  function renderTrack(c, tr, skipTrackCrumb) {
    setTitle(tr.name);
    const byYear = {};
    tr.tests.forEach((t) => (byYear[t.year] = byYear[t.year] || []).push(t));
    const years = Object.keys(byYear).sort((a, b) => b - a);
    const trail = [{ label: 'Home', href: '#/' }, { label: c.short, href: skipTrackCrumb ? null : `#/c/${c.id}` }];
    if (!skipTrackCrumb) trail.push({ label: tr.name });
    app.replaceChildren(el('section', { class: 'wrap' },
      crumbs(trail),
      el('h1', { class: 'page-title' }, tr.name),
      el('p', { class: 'page-sub' }, skipTrackCrumb ? `${c.name}. ${c.about}` : tr.about),
      years.length ? el('div', { class: 'years' }, years.map((y) => el('section', { class: 'year', 'aria-label': y },
        el('h2', { class: 'year-label' }, y),
        byYear[y].map((t) => el('a', { class: 'test-row', href: `#/t/${t.id}` },
          el('span', {},
            el('span', { class: 'test-name' }, t.label),
            el('span', { class: 'test-meta' }, `${t.questions} problems, ${sectionsText(t)}, ${FORMAT_WORD[t.format]}${t.note ? '. ' + t.note : ''}`)),
          el('span', { class: 'test-go' }, 'Open')))))) :
        el('div', { class: 'empty' },
          el('p', { style: 'margin:0' }, `No ${tr.name} has been released yet.`),
          c.preview ? el('a', { class: 'btn btn--ghost', href: `#/t/${c.preview.id}` }, 'Try the format preview') : null)));
    app.focus({ preventScroll: true });
  }

  function renderMissing(msg) {
    setTitle('Not found');
    app.replaceChildren(el('section', { class: 'wrap' },
      el('h1', { class: 'page-title' }, 'Nothing here'),
      el('p', { class: 'page-sub' }, msg || 'That page does not exist. Go back to the list of competitions.'),
      el('a', { class: 'btn', href: '#/' }, 'Go to the competitions')));
  }

  function briefingFacts(t) {
    if (t.format === 'mc') return [[t.questions, 'questions'], [t.sections[0].minutes, 'minutes'], ['6 / 1.5 / 0', 'points: correct / blank / wrong']];
    if (t.format === 'aime') return [[t.questions, 'questions'], ['2 × 90', 'minutes, in two sections'], ['000–999', 'integer answers, 1 point each']];
    return [[t.questions, 'problems'], [t.sections[0].minutes, 'minutes'], ['Upload', 'a photo or PDF per problem']];
  }
  function briefingRules(t) {
    const rules = [];
    if (t.format === 'mc') rules.push('Choose one answer for each question, or leave it blank. A blank earns 1.5 points and a wrong answer earns 0, so guess only when you can eliminate choices.');
    if (t.format === 'aime') rules.push('Section I is problems 1–8 and Section II is problems 9–15. When Section I ends, its answers lock and you cannot return to it.');
    if (t.format === 'olympiad') rules.push('Write your solutions on paper. Before time runs out, photograph or scan each solution and upload it under its problem.');
    rules.push('The test opens in full screen. Leaving full screen, switching tabs, or switching windows hides the problems and is recorded in your score report.');
    if (CONFIG.autoSubmitAfterViolations) rules.push(`After ${CONFIG.autoSubmitAfterViolations} recorded exits, the test submits itself.`);
    rules.push('The timer keeps running if you refresh or close the tab. Reopen this site in the same browser to continue.');
    rules.push('No calculators, notes, other people, or AI tools.');
    return rules;
  }

  function renderBriefing(id) {
    const found = findTest(id);
    if (!found) return renderMissing('That test does not exist.');
    const { comp: c, track: tr, test: t } = found;
    setTitle(t.label);
    const nameInput = el('input', { id: 'cand', type: 'text', autocomplete: 'name', placeholder: 'First and last name', value: store.get('name', '') });
    const start = el('button', { class: 'btn btn--gold', type: 'button' }, 'Start the test');
    start.addEventListener('click', () => beginAttempt(id, nameInput.value.trim(), start));
    const trail = [{ label: 'Home', href: '#/' }, { label: c.short, href: `#/c/${c.id}` }];
    if (tr && c.tracks.length > 1) trail.push({ label: tr.name, href: `#/c/${c.id}/${tr.id}` });
    trail.push({ label: t.label });
    app.replaceChildren(el('section', { class: 'wrap brief' },
      crumbs(trail),
      el('div', { class: 'brief-grid' },
        el('div', {},
          el('h1', { class: 'page-title' }, t.label),
          el('p', { class: 'page-sub' }, c.name),
          el('div', { class: 'facts' }, briefingFacts(t).map(([b, s]) => el('div', { class: 'fact' }, el('b', {}, String(b)), el('span', {}, s)))),
          el('h2', {}, 'Before you start'),
          el('ul', { class: 'rules' }, briefingRules(t).map((r) => el('li', {}, r)))),
        el('aside', { class: 'brief-card', 'aria-label': 'Start the test' },
          el('label', { for: 'cand' }, 'Your name'),
          nameInput,
          el('p', { class: 'fine' }, 'Your name appears on your score report. It stays on this device.'),
          start,
          el('p', { class: 'fine' }, 'The problems appear only after you press Start.')))));
    app.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ attempt lifecycle
  async function beginAttempt(id, name, button) {
    fs.enter(); // must run inside the click
    button.disabled = true;
    button.textContent = 'Loading the test…';
    try {
      const t = await loadTest(id);
      store.set('name', name);
      const a = {
        id: uid(), testId: id, name, startedAt: Date.now(), section: 0, status: 'active',
        endsAt: Date.now() + t.sections[0].minutes * 60000, sectionStarts: [Date.now()],
        answers: {}, flags: {}, violations: []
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
    if (opening || (ctx && ctx.attempt.id === active.attemptId)) return; // already open (for example after Back)
    opening = true;
    try { await openExamNow(active); } finally { opening = false; }
  }
  async function openExamNow(active) {
    const a = store.get('attempt/' + active.attemptId);
    let t;
    try { t = await loadTest(active.testId); } catch (e) {
      app.replaceChildren(el('section', { class: 'wrap' }, el('h1', { class: 'page-title' }, 'The test could not load'),
        el('p', { class: 'page-sub' }, e.message + ' Your answers and timer are saved.'),
        el('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Try again')));
      return;
    }
    ctx = { attempt: a, test: t, files: {}, ticker: null, finishing: false };
    if (t.format === 'olympiad') {
      try { ctx.files = (await idb.get('files:' + a.id)) || {}; } catch (e) { ctx.files = {}; }
    }
    lockOn();
    const resumed = bootResume;
    bootResume = false;
    if (a.status === 'between') renderBetween(false);
    else renderExam();
    if (resumed) violation('Reloaded or reopened the test page', true);
    else setTimeout(() => {
      if (ctx && ctx.attempt.status === 'active' && lockEl.hidden && fs.supported() && !fs.active()) showLock('Full screen is off.', false);
    }, 1500);
  }

  function saveAttempt() { if (ctx) store.set('attempt/' + ctx.attempt.id, ctx.attempt); }

  function leaveExamMode() {
    stopTicker();
    lockOff();
    document.body.classList.remove('in-exam', 'is-paused');
    lockEl.hidden = true;
  }

  // ------------------------------------------------------------------ exam view
  function sectionProblems() {
    const s = ctx.test.sections[ctx.attempt.section];
    return ctx.test.problems.filter((p) => p.n >= s.from && p.n <= s.to);
  }
  function isAnswered(n) {
    if (ctx.test.format === 'olympiad') return !!(ctx.files[n] && ctx.files[n].length);
    const v = ctx.attempt.answers[n];
    return v != null && v !== '';
  }

  function renderExam() {
    const { attempt: a, test: t } = ctx;
    const sec = t.sections[a.section];
    const probs = sectionProblems();
    const last = a.section === t.sections.length - 1;
    setTitle(`${t.title}, ${sec.title}`);
    document.body.classList.add('in-exam');

    const timer = el('div', { class: 'timer', role: 'timer', 'aria-live': 'off' }, '--:--');
    const progress = el('span', { class: 'progress' });
    const finishBtn = el('button', { class: 'btn btn--gold btn--small', type: 'button', onclick: () => askFinish() },
      last ? 'Submit the test' : `Finish ${sec.title}`);
    const bar = el('header', { class: 'exam-bar' },
      el('div', {}, el('span', { class: 'exam-title' }, t.title),
        el('span', { class: 'exam-section' }, t.sections.length > 1 ? `${sec.title}: problems ${sec.from}–${sec.to}` : `${probs.length} problems`)),
      timer,
      el('div', { class: 'exam-actions' }, progress, finishBtn));
    const fuse = el('div', { class: 'fuse', 'aria-hidden': 'true' }, el('span'));

    const list = el('ol', { class: 'problems' }, probs.map((p) => problemCard(p)));
    const grid = el('div', { class: 'sheet-grid' }, probs.map((p) =>
      el('button', { class: 'cell', type: 'button', id: `cell-${p.n}`, 'aria-label': `Go to problem ${p.n}`,
        onclick: () => document.getElementById(`p-${p.n}`).scrollIntoView({ behavior: 'smooth', block: 'start' }) }, String(p.n))));
    const sheet = el('aside', { class: 'sheet', 'aria-label': 'Answer sheet' },
      el('h2', {}, 'Answer sheet'), grid,
      el('div', { class: 'sheet-legend' }, el('span', {}, el('i', { class: 'a' }), 'Answered'), el('span', {}, el('i', { class: 'f' }), 'Flagged')),
      el('button', { class: 'btn btn--small', type: 'button', onclick: () => askFinish() }, last ? 'Submit the test' : `Finish ${sec.title}`));

    const exam = el('div', { class: 'exam' }, bar, fuse, el('div', { class: 'exam-body' }, list, sheet));
    app.replaceChildren(exam);
    ctx.ui = { timer, bar, fuse: fuse.firstChild, progress };
    requestAnimationFrame(() => document.documentElement.style.setProperty('--bar-h', bar.offsetHeight + 'px'));
    probs.forEach((p) => refreshProblem(p.n));
    updateProgress();
    typeset(list);
    startTicker();
    window.scrollTo(0, 0);
  }

  function problemCard(p) {
    const fmt = ctx.test.format;
    const flag = el('button', { class: 'flag', type: 'button', 'aria-pressed': String(!!ctx.attempt.flags[p.n]),
      onclick: () => toggleFlag(p.n) }, 'Flag for review');
    const card = el('li', { class: 'prob', id: `p-${p.n}`, 'aria-labelledby': `pn-${p.n}` },
      el('div', { class: 'prob-head' }, el('span', { class: 'prob-n', id: `pn-${p.n}` }, `Problem ${p.n}`), flag),
      el('div', { class: 'prob-text', html: p.html }));
    if (fmt === 'mc') card.append(mcChoices(p));
    else if (fmt === 'aime') card.append(intInput(p));
    else card.append(uploadBox(p));
    return card;
  }

  function mcChoices(p) {
    const wrap = el('div', { class: 'choices', role: 'radiogroup', 'aria-label': `Answer choices for problem ${p.n}` });
    ['A', 'B', 'C', 'D', 'E'].forEach((L, i) => {
      wrap.append(el('button', { class: 'choice', type: 'button', role: 'radio', 'aria-checked': 'false', dataset: { n: p.n, letter: L },
        onclick: () => { setAnswer(p.n, ctx.attempt.answers[p.n] === L ? null : L); refreshProblem(p.n); } },
        el('span', { class: 'bubble', 'aria-hidden': 'true' }, L),
        el('span', { class: 'choice-val', html: `<span class="sr">(${L}) </span>${p.choices[i]}` })));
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
    return el('div', { class: 'int-wrap' }, el('label', { for: id }, 'Your answer'), input,
      el('span', { class: 'hint', id: id + '-hint' }, 'An integer from 000 to 999'));
  }

  function uploadBox(p) {
    const id = `up-${p.n}`;
    const input = el('input', { id, class: 'file-input', type: 'file', multiple: true, accept: 'image/*,.pdf,application/pdf' });
    const zone = el('label', { class: 'drop', for: id },
      el('span', { class: 'drop-title' }, `Upload your solution to problem ${p.n}`),
      el('span', { class: 'drop-sub' }, `Photos or a PDF, up to ${CONFIG.maxUploadMB} MB each. Drop files here or click to choose.`));
    zone.addEventListener('click', () => { lock.picking = true; });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); addFiles(p.n, e.dataTransfer.files); });
    input.addEventListener('change', () => { addFiles(p.n, input.files); input.value = ''; });
    return el('div', {}, input, zone, el('ul', { class: 'file-list', id: `files-${p.n}` }));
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
    try { await idb.put('files:' + ctx.attempt.id, ctx.files); } catch (e) { toast('Uploads could not be saved to this browser. Do not refresh the page.'); }
  }

  function refreshProblem(n) {
    const card = document.getElementById(`p-${n}`);
    if (!card) return;
    const a = ctx.attempt;
    card.classList.toggle('is-flagged', !!a.flags[n]);
    const flag = card.querySelector('.flag');
    if (flag) flag.setAttribute('aria-pressed', String(!!a.flags[n]));
    card.querySelectorAll('.choice').forEach((b) => b.setAttribute('aria-checked', String(a.answers[n] === b.dataset.letter)));
    const list = document.getElementById(`files-${n}`);
    if (list) {
      list.replaceChildren(...(ctx.files[n] || []).map((f, i) => el('li', {},
        el('span', {}, `${f.name} (${Math.max(1, Math.round(f.size / 1024))} KB)`),
        el('button', { type: 'button', onclick: async () => { ctx.files[n].splice(i, 1); await persistFiles(); refreshProblem(n); updateProgress(); } }, 'Remove'))));
    }
    const cell = document.getElementById(`cell-${n}`);
    if (cell) {
      cell.classList.toggle('is-answered', isAnswered(n));
      cell.classList.toggle('is-flagged', !!a.flags[n]);
    }
  }

  function setAnswer(n, v) {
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
    const probs = sectionProblems();
    const done = probs.filter((p) => isAnswered(p.n)).length;
    ctx.ui.progress.textContent = `${done} of ${probs.length} ${ctx.test.format === 'olympiad' ? 'uploaded' : 'answered'}`;
  }

  // ------------------------------------------------------------------ timer
  function startTicker() { stopTicker(); ctx.ticker = setInterval(tick, 250); tick(); }
  function stopTicker() { if (ctx && ctx.ticker) { clearInterval(ctx.ticker); ctx.ticker = null; } }
  function tick() {
    if (!ctx || !ctx.ui || ctx.attempt.status !== 'active') return;
    const sec = ctx.test.sections[ctx.attempt.section];
    const left = ctx.attempt.endsAt - Date.now();
    ctx.ui.timer.textContent = clock(left);
    ctx.ui.fuse.style.transform = `scaleX(${Math.max(0, Math.min(1, left / (sec.minutes * 60000)))})`;
    ctx.ui.bar.dataset.state = left < 120000 ? 'critical' : left < 600000 ? 'low' : 'ok';
    if (left <= 0) endSection(true);
  }

  async function askFinish() {
    const probs = sectionProblems();
    const open = probs.filter((p) => !isAnswered(p.n)).length;
    const last = ctx.attempt.section === ctx.test.sections.length - 1;
    const sec = ctx.test.sections[ctx.attempt.section];
    const what = ctx.test.format === 'olympiad' ? 'have no upload' : 'are unanswered';
    const body = (open ? `${open} of ${probs.length} problems ${what}. ` : `Every problem in ${last ? 'the test' : sec.title} has an answer. `) +
      (last ? 'Once you submit, you cannot change anything.' : `You will not be able to return to ${sec.title}.`);
    const ok = await confirmModal({ title: last ? 'Submit the test?' : `Finish ${sec.title}?`, body, confirm: last ? 'Submit the test' : `Finish ${sec.title}` });
    if (ok) endSection(false);
  }

  function endSection(timeUp) {
    if (!ctx || ctx.finishing) return;
    const a = ctx.attempt;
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
    const go = el('button', { class: 'btn btn--gold', type: 'button' }, `Start ${next.title}`);
    go.addEventListener('click', () => {
      fs.enter();
      const a = ctx.attempt;
      a.status = 'active';
      a.endsAt = Date.now() + next.minutes * 60000;
      a.sectionStarts.push(Date.now());
      saveAttempt();
      lockEl.hidden = true;
      document.body.classList.remove('is-paused');
      renderExam();
    });
    app.replaceChildren(el('section', { class: 'between exam' },
      el('h1', {}, timeUp ? `Time is up for ${prev.title}` : `${prev.title} is finished`),
      el('p', {}, `Your answers to problems ${prev.from}–${prev.to} are locked. ${next.title} has problems ${next.from}–${next.to} and lasts ${next.minutes} minutes. Its timer starts when you press the button.`),
      go));
  }

  // ------------------------------------------------------------------ lockdown
  const lock = { on: false, last: 0, picking: false };
  function lockOn() {
    if (lock.on) return;
    lock.on = true;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('webkitfullscreenchange', onFullscreen);
    document.addEventListener('contextmenu', block);
    document.addEventListener('copy', block);
    document.addEventListener('cut', block);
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
    document.removeEventListener('contextmenu', block);
    document.removeEventListener('copy', block);
    document.removeEventListener('cut', block);
    window.removeEventListener('beforeunload', onBeforeUnload);
  }
  function block(e) { if (ctx && !e.target.closest('input')) e.preventDefault(); }
  function onBeforeUnload(e) { e.preventDefault(); e.returnValue = ''; }
  function onVisibility() { if (document.visibilityState === 'hidden') violation('Switched to another tab or app'); }
  function onBlur() { setTimeout(() => { if (!document.hasFocus()) violation('Clicked outside the test window'); }, 400); }
  function onFocus() {
    if (lock.picking) setTimeout(() => {
      lock.picking = false;
      if (fs.supported() && !fs.active() && ctx && ctx.attempt.status === 'active') showLock('The file picker closed full screen.', false);
    }, 600);
  }
  function onFullscreen() { if (!fs.active() && fs.supported()) violation('Left full screen'); }

  function violation(type, force) {
    if (!ctx || ctx.finishing) return;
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
    const back = el('button', { class: 'btn btn--gold', type: 'button' }, fs.supported() ? 'Return to full screen' : 'Return to the test');
    back.addEventListener('click', () => {
      fs.enter().then(() => { lockEl.hidden = true; document.body.classList.remove('is-paused'); });
      lockEl.hidden = true;
      document.body.classList.remove('is-paused');
    });
    lockEl.replaceChildren(el('div', { class: 'lock-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'lock-title' },
      el('h2', { id: 'lock-title' }, 'The test is paused'),
      el('p', {}, counted ? `${reason}. This was recorded in your score report.` : `${reason} Return to full screen to keep working.`),
      counted ? el('p', {}, el('span', { class: 'lock-count' }, `${n} recorded ${n === 1 ? 'exit' : 'exits'}`),
        left != null ? ` After ${left} more, the test submits itself.` : '') : null,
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
      const yes = el('button', { class: 'btn btn--gold', type: 'button', onclick: () => closeModal(true) }, confirm);
      modalEl.replaceChildren(el('div', { class: 'modal-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title' },
        el('h2', { id: 'modal-title' }, title), el('p', {}, body),
        el('div', { class: 'modal-actions' }, el('button', { class: 'btn btn--ghost', type: 'button', onclick: () => closeModal(false) }, cancel), yes)));
      modalEl.hidden = false;
      yes.focus();
    });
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
      startedAt: a.startedAt, submittedAt: a.submittedAt, reason: a.reason, violations: a.violations, pdf: t.pdf,
      sections: t.sections.map((s) => ({ title: s.title, from: s.from, to: s.to }))
    };
    if (t.format === 'olympiad') {
      const rows = t.problems.map((p) => ({ n: p.n, files: (ctx.files[p.n] || []).map((f) => f.name) }));
      return Object.assign(base, { rows, uploaded: rows.filter((r) => r.files.length).length, max: t.problems.length });
    }
    const key = decodeKey(t.key);
    let correct = 0, wrong = 0, blank = 0;
    const rows = t.problems.map((p, i) => {
      const given = a.answers[p.n] ?? null;
      const answer = key[i];
      let status = 'blank';
      if (given == null || given === '') blank++;
      else if (t.format === 'mc' ? given === answer : Number(given) === Number(answer)) { status = 'correct'; correct++; }
      else { status = 'wrong'; wrong++; }
      return { n: p.n, given, answer, status };
    });
    const score = t.format === 'mc' ? correct * t.scoring.correct + blank * t.scoring.blank : correct;
    const bySection = t.sections.map((s) => ({ title: s.title, correct: rows.filter((r) => r.n >= s.from && r.n <= s.to && r.status === 'correct').length, of: s.to - s.from + 1 }));
    return Object.assign(base, { rows, correct, wrong, blank, score, max: t.scoring.max, bySection });
  }

  function scoreText(r) {
    if (r.format === 'mc') return `${fmtScore(r.score)} / ${r.max}`;
    if (r.format === 'aime') return `${r.score} / ${r.max}`;
    return `${r.uploaded} of ${r.max} uploaded`;
  }

  async function finalize(reason) {
    if (!ctx || ctx.finishing) return;
    ctx.finishing = true;
    stopTicker();
    closeModal();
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
    store.del('active');
    store.del('attempt/' + a.id);
    lockOff();
    fs.exit();
    document.body.classList.remove('in-exam', 'is-paused');
    lockEl.hidden = true;
    ctx = null;
    location.hash = '#/r/' + a.id;
  }

  async function buildZip(r, files) {
    if (!window.JSZip) throw new Error('The zip tool did not load. Check your connection and use the download button again.');
    const zip = new window.JSZip();
    zip.file('README.txt', [
      `${r.title} submission`, `Name: ${r.name || '(not given)'}`, `Started: ${dateText(r.startedAt)}`,
      `Submitted: ${dateText(r.submittedAt)} (${r.reason})`, `Recorded exits: ${r.violations.length}`,
      ...r.violations.map((v) => `  ${dateText(v.at)}  ${v.type}`), '',
      ...r.rows.map((row) => `Problem ${row.n}: ${row.files.length ? row.files.join(', ') : 'no upload'}`)
    ].join('\n'));
    for (const [n, arr] of Object.entries(files || {})) {
      arr.forEach((f, i) => zip.file(`P${n}/P${n}-${String(i + 1).padStart(2, '0')}-${f.name.replace(/[^\w.\-]+/g, '_')}`, f.blob));
    }
    return zip.generateAsync({ type: 'blob' });
  }
  function zipName(r) { return `${(r.name || 'student').replace(/\s+/g, '_')}_${r.testId}_submission.zip`; }

  async function deliverOlympiad(r) {
    const files = ctx.files;
    try { download(zipName(r), await buildZip(r, files)); } catch (e) { toast(e.message); }
    if (CONFIG.olympiadEndpoint) {
      const form = new FormData();
      form.append('name', r.name || '');
      form.append('test', r.testId);
      form.append('attempt', r.id);
      for (const [n, arr] of Object.entries(files)) arr.forEach((f, i) => form.append(`P${n}`, f.blob, `P${n}-${i + 1}-${f.name}`));
      try {
        const res = await fetch(CONFIG.olympiadEndpoint, { method: 'POST', body: form });
        r.sent = res.ok;
      } catch (e) { r.sent = false; }
      store.set('result/' + r.id, r);
    }
  }

  function renderResults(id) {
    const r = store.get('result/' + id);
    if (!r) return renderMissing('That result is not saved in this browser.');
    setTitle(`${r.title} results`);
    const olymp = r.format === 'olympiad';
    const head = olymp
      ? el('div', { class: 'score' },
          el('div', {}, el('p', { class: 'score-label' }, 'Uploaded'),
            el('p', { class: 'score-big' }, el('span', { class: 'score-num' }, String(r.uploaded)), el('span', { class: 'score-max' }, `/ ${r.max}`))),
          el('div', {}, el('p', { class: 'score-detail' }, 'Your solutions were packaged into a zip file. Send it to the organizers for grading.'),
            r.sent === true ? el('p', { class: 'score-note' }, 'A copy was also sent to the organizers automatically.') : null,
            r.sent === false ? el('p', { class: 'score-note' }, 'The automatic copy could not be sent, so please send the zip file yourself.') : null))
      : el('div', { class: 'score' },
          el('div', {}, el('p', { class: 'score-label' }, r.name ? `${r.name}’s score` : 'Your score'),
            el('p', { class: 'score-big' }, el('span', { class: 'score-num' }, r.format === 'mc' ? fmtScore(r.score) : String(r.score)),
              el('span', { class: 'score-max' }, `/ ${r.max}`))),
          el('div', {},
            el('p', { class: 'score-detail' }, el('b', {}, `${r.correct} correct`), `, ${r.wrong} incorrect, ${r.blank} blank.`),
            r.bySection && r.bySection.length > 1 ? el('div', { class: 'split' }, r.bySection.map((s) => el('span', {}, `${s.title}: ${s.correct} of ${s.of}`))) : null,
            el('p', { class: 'score-note' }, `${r.reason}. Time used: ${minutesText(r.submittedAt - r.startedAt)}. Recorded exits: ${r.violations.length}.`)));

    const table = olymp
      ? el('table', { class: 'res-table' }, el('thead', {}, el('tr', {}, el('th', {}, 'Problem'), el('th', {}, 'Files'), el('th', {}, 'Status'))),
          el('tbody', {}, r.rows.map((row) => el('tr', {}, el('td', {}, String(row.n)), el('td', {}, row.files.join(', ') || '—'),
            el('td', {}, el('span', { class: `tag ${row.files.length ? 'tag--sent' : 'tag--blank'}` }, row.files.length ? 'Uploaded' : 'No upload'))))))
      : el('table', { class: 'res-table' }, el('thead', {}, el('tr', {}, el('th', {}, 'Problem'), el('th', {}, 'Your answer'), el('th', {}, 'Correct answer'), el('th', {}, 'Result'))),
          el('tbody', {}, r.rows.map((row) => el('tr', {}, el('td', {}, String(row.n)),
            el('td', { class: 'ans' }, row.given == null ? '—' : r.format === 'aime' ? pad3(row.given) : row.given),
            el('td', { class: 'ans' }, r.format === 'aime' ? pad3(row.answer) : row.answer),
            el('td', {}, el('span', { class: `tag tag--${row.status}` }, { correct: 'Correct', wrong: 'Incorrect', blank: 'Blank' }[row.status]))))));

    const reportBtn = el('button', { class: 'btn', type: 'button', onclick: () => download(`${r.testId}_score_report.html`, reportHTML(r), 'text/html') },
      olymp ? 'Download your receipt' : 'Download your score report');
    const links = el('div', { class: 'links' }, reportBtn,
      olymp ? el('button', { class: 'btn', type: 'button', onclick: async () => {
        try { const files = await idb.get('files:' + r.id); download(zipName(r), await buildZip(r, files || {})); } catch (e) { toast(e.message || 'The uploads are no longer in this browser.'); }
      } }, 'Download your submission (.zip)') : null,
      r.pdf ? el('a', { class: 'btn btn--ghost', href: r.pdf.problems, target: '_blank', rel: 'noopener' }, 'Problems (PDF)') : null,
      r.pdf ? el('a', { class: 'btn btn--ghost', href: r.pdf.solutions, target: '_blank', rel: 'noopener' }, 'Solutions (PDF)') : null);

    app.replaceChildren(el('section', { class: 'wrap results' },
      crumbs([{ label: 'Home', href: '#/' }, { label: r.comp }, { label: `${r.title} results` }]),
      el('h1', { class: 'page-title' }, r.title),
      el('p', { class: 'page-sub' }, `${r.compName}. Submitted ${dateText(r.submittedAt)}.`),
      head,
      el('div', { class: 'res-wrap' }, table),
      links,
      el('p', { class: 'after' }, el('a', { href: `#/t/${r.testId}` }, 'Take this test again'), ' or ', el('a', { href: '#/' }, 'pick another test'), '.')));
    app.focus({ preventScroll: true });
  }

  function reportHTML(r) {
    const olymp = r.format === 'olympiad';
    const rows = r.rows.map((row) => olymp
      ? `<tr><td>${row.n}</td><td>${esc(row.files.join(', ') || '—')}</td><td>${row.files.length ? 'Uploaded' : 'No upload'}</td></tr>`
      : `<tr class="${row.status}"><td>${row.n}</td><td>${row.given == null ? '—' : esc(r.format === 'aime' ? pad3(row.given) : row.given)}</td><td>${esc(r.format === 'aime' ? pad3(row.answer) : row.answer)}</td><td>${{ correct: 'Correct', wrong: 'Incorrect', blank: 'Blank' }[row.status]}</td></tr>`).join('');
    const abs = (p) => new URL(p, location.href).href;
    const summary = olymp ? `${r.uploaded} of ${r.max} problems uploaded`
      : `${r.format === 'mc' ? fmtScore(r.score) : r.score} / ${r.max} &nbsp;(${r.correct} correct, ${r.wrong} incorrect, ${r.blank} blank)`;
    const sections = !olymp && r.bySection && r.bySection.length > 1 ? `<p>${r.bySection.map((s) => `${esc(s.title)}: ${s.correct} of ${s.of}`).join(' &nbsp;|&nbsp; ')}</p>` : '';
    const vio = r.violations.length ? `<ul>${r.violations.map((v) => `<li>${esc(dateText(v.at))}: ${esc(v.type)}</li>`).join('')}</ul>` : '<p>None.</p>';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(r.title)} score report</title>
<style>body{font:16px/1.5 Georgia,serif;color:#142236;max-width:760px;margin:40px auto;padding:0 20px}h1{font:800 34px/1.1 system-ui,sans-serif;margin:0 0 4px}
.sub{color:#5b6878;margin:0 0 24px}.big{font:800 54px/1 system-ui,sans-serif;margin:8px 0}table{width:100%;border-collapse:collapse;margin:16px 0}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #cfd8e3;font-family:system-ui,sans-serif}th{background:#f1f4f8;font-size:14px}
tr.correct td:last-child{color:#17734a;font-weight:700}tr.wrong td:last-child{color:#a8231b;font-weight:700}tr.blank td:last-child{color:#5b6878}
h2{font:700 20px system-ui,sans-serif;margin:28px 0 6px}a{color:#1f3f95}</style></head><body>
<h1>${esc(r.title)}</h1><p class="sub">${esc(r.compName)}</p>
<p><b>Name:</b> ${esc(r.name || '(not given)')}<br><b>Started:</b> ${esc(dateText(r.startedAt))}<br><b>Submitted:</b> ${esc(dateText(r.submittedAt))} (${esc(r.reason)})<br><b>Time used:</b> ${esc(minutesText(r.submittedAt - r.startedAt))}</p>
<p class="big">${summary}</p>${sections}
<table><thead><tr>${olymp ? '<th>Problem</th><th>Files</th><th>Status</th>' : '<th>Problem</th><th>Your answer</th><th>Correct answer</th><th>Result</th>'}</tr></thead><tbody>${rows}</tbody></table>
<h2>Recorded exits from full screen or the test window</h2>${vio}
${r.pdf ? `<h2>Links</h2><p><a href="${esc(abs(r.pdf.problems))}">Problems (PDF)</a> &nbsp;|&nbsp; <a href="${esc(abs(r.pdf.solutions))}">Solutions (PDF)</a></p>` : ''}
<p class="sub" style="margin-top:32px">Generated by SSA Mock Exams. Attempt ${esc(r.id)}.</p></body></html>`;
  }
})();
