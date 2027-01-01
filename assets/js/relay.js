/* SSA Super Relay: one problem a day, each using the previous day's answer.
   Problems and answers live in the organizers' Google Sheet, never in this repository: the script in
   tools/leaderboard.gs sends a problem only once its date arrives, and never sends the correct answers. */
(() => {
  'use strict';

  const CRED_KEY = 'ssa-relay/credential';
  const NAME_KEY = 'ssa-relay/name';
  const TOTAL = 365;

  let ui = null;       // helpers handed over by app.js
  let data = null;     // last reply from the script
  let root = null;     // the page's container
  let ticker = null;
  let side = null;     // sign-in box, beside the header

  const read = (s, k) => { try { return s.getItem(k) || ''; } catch (e) { return ''; } };
  const write = (s, k, v) => { try { if (v) s.setItem(k, v); else s.removeItem(k); } catch (e) { /* private window */ } };

  let credential = read(window.sessionStorage, CRED_KEY);
  const fresh = () => !!credential && (ui.jwtClaims(credential).exp || 0) * 1000 > Date.now() + 30000;
  function signOut() {
    credential = '';
    write(window.sessionStorage, CRED_KEY, '');
    if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect();
  }

  // "2027-01-05" -> "Tuesday, January 5" (built in UTC so the date never shifts with the reader's time zone)
  const longDate = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const pad3 = (v) => String(v).padStart(3, '0');

  // Day k is worth k^k points. Long values are shown as k^k with their size.
  function worth(day) {
    const el = ui.el;
    const n = BigInt(day) ** BigInt(day);
    const s = String(n);
    if (s.length <= 12) return el('span', { class: 'fine relay-worth' }, `Worth ${n.toLocaleString('en-US')} point${day === 1 ? '' : 's'}`);
    return el('span', { class: 'fine relay-worth' }, `Worth ${day}`, el('sup', {}, String(day)), ` \u2248 ${s[0]}.${s.slice(1, 3)} \u00d7 10`, el('sup', {}, String(s.length - 1)), ' points');
  }

  function render(helpers) {
    ui = helpers;
    ui.setTitle('SSA Super Relay');
    root = ui.el('div', { class: 'relay' });
    ui.setPage(head(), root);
    load();
  }

  function head() {
    const el = ui.el;
    side = el('aside', { class: 'relay-side' });
    return el('header', { class: 'band hero' }, el('div', { class: 'wrap' }, el('div', { class: 'hero-inner hero-inner--page relay-head' }, el('div', {},
      el('p', { class: 'eyebrow' }, 'Shady Side Academy Math Team'),
      el('h1', { class: 'title title--page' }, 'SSA Super Relay'),
      el('p', { class: 'subtitle' }, 'One problem a day for 365 days. Each answer is the next day\u2019s T.'),
      el('p', { class: 'abstract' }, el('span', { class: 'abs-label' }, 'How it works.'),
        'A new problem posts at midnight Eastern. TNYWR means \u201cthe number you will receive\u201d: it is your own answer to the day before. Every answer is an integer from 000 to 999. Sign in with Google to submit. Day k is worth k\u1d4f points. An answer is final, and neither results nor scores are shown, since a score would give away which answers were right.')), side)));
  }

  const here = () => root && root.isConnected;

  async function load() {
    root.replaceChildren(ui.el('div', { class: 'wrap' }, ui.el('p', { class: 'meta relay-status' }, 'Loading the relay\u2026')));
    if (credential && !fresh()) signOut();
    let r = null;
    try { r = await ui.jsonp(credential ? { action: 'relay', credential } : { action: 'relay' }, 25000); } catch (e) { /* handled below */ }
    if (!here()) return;
    if (!r || !r.ok) return fail(r && r.error === 'unknown action'
      ? 'The relay isn\u2019t switched on yet. Check back soon.'
      : 'Couldn\u2019t load the relay. Check your connection and try again.');
    if (credential && !r.signedIn) signOut();
    data = r;
    data.nextAt = Date.now() + Number(r.nextInMs || 0);
    draw();
  }

  function fail(text) {
    root.replaceChildren(ui.el('div', { class: 'wrap' }, ui.el('p', { class: 'meta relay-status' }, text),
      ui.el('p', {}, ui.el('button', { class: 'btn ghost', type: 'button', onclick: load }, 'Try again'))));
  }

  function draw() {
    const el = ui.el;
    const days = data.problems.slice().sort((a, b) => b.day - a.day);   // newest on top
    side.replaceChildren(account());
    root.replaceChildren(
      el('div', { class: 'wrap' }, chain(days)),
      el('div', { class: 'wrap relay-feed' }, days.length ? days.map(card) : el('p', { class: 'note' }, 'The first problem hasn\u2019t posted yet.')));
    ui.typeset(root);
  }

  function account() {
    const el = ui.el;
    if (!data.signedIn) {
      const box = el('div', { class: 'gsi' });
      ui.googleButton(box, (cred) => { credential = cred; write(window.sessionStorage, CRED_KEY, cred); load(); });
      return el('div', { class: 'card relay-account' }, el('h3', {}, 'Sign in to answer'), box,
        el('p', { class: 'fine' }, 'Your answers are saved to your Google account, so you can pick up the chain tomorrow on any device.'));
    }
    const name = el('input', { type: 'text', id: 'relay-name', maxlength: '40', autocomplete: 'nickname', placeholder: 'A name or nickname' });
    name.value = data.name || read(window.localStorage, NAME_KEY) || '';
    name.addEventListener('input', () => write(window.localStorage, NAME_KEY, name.value.trim()));
    const note = el('p', { class: 'fine', role: 'status' }, 'A new name replaces the old one on all your relay answers.');
    const save = el('button', { class: 'chip', type: 'button' }, 'Save name');
    save.addEventListener('click', async () => {
      const value = name.value.trim().replace(/\s+/g, ' ');
      if (!value) { note.textContent = 'Type a name first.'; name.focus(); return; }
      if (!fresh()) { signOut(); ui.toast('Your sign-in expired. Sign in again.'); load(); return; }
      save.disabled = true;
      note.textContent = 'Saving\u2026';
      let r = null;
      try { r = await ui.jsonp({ action: 'relayrename', credential, name: value }, 25000); } catch (e) { /* handled below */ }
      if (r && r.error === 'bad sign-in') { signOut(); ui.toast('Your sign-in expired. Sign in again.'); load(); return; }
      save.disabled = false;
      if (!r || !r.ok) { note.textContent = 'That didn\u2019t save. Check your connection and try again.'; return; }
      data.name = name.value = r.name;
      write(window.localStorage, NAME_KEY, r.name);
      note.textContent = 'Saved on all your relay answers.';
    });
    return el('div', { class: 'card relay-account' }, el('h3', {}, 'Signed in'),
      el('p', { class: 'signed-in' }, ui.jwtClaims(credential).email || 'Google account'),
      el('label', { class: 'field' }, el('span', {}, 'Name to record with your answers'), name),
      el('div', { class: 'relay-inputs' }, save, el('button', { class: 'chip', type: 'button', onclick: () => { signOut(); load(); } }, 'Sign out')), note);
  }

  // The year as 365 links in a chain: filled = answered, outlined = open, faint = still to come.
  function chain(days) {
    const el = ui.el;
    const released = new Map(days.map((d) => [d.day, d]));
    const cells = [];
    for (let n = 1; n <= TOTAL; n++) {
      const d = released.get(n);
      if (!d) { cells.push(el('span', { class: 'cell', 'aria-hidden': 'true' })); continue; }
      const done = data.mine && data.mine[d.date] != null;
      cells.push(el('button', { type: 'button', class: 'cell open' + (done ? ' done' : ''), title: `Day ${n}${done ? ', answered' : ''}`,
        'aria-label': `Go to day ${n}${done ? ', answered' : ''}`,
        onclick: () => { const t = document.getElementById('relay-day-' + n); if (t) t.scrollIntoView({ behavior: 'smooth' }); } }));
    }
    const count = data.mine ? Object.keys(data.mine).length : 0;
    const left = el('span', {});
    clearInterval(ticker);
    const tick = () => {
      if (!left.isConnected && left.dataset.live) { clearInterval(ticker); return; }
      if (left.isConnected) left.dataset.live = '1';
      const ms = data.nextAt - Date.now();
      if (ms <= 0) {
        left.replaceChildren(el('button', { class: 'chip', type: 'button', onclick: load }, 'A new problem is up. Load it'));
        clearInterval(ticker);
        return;
      }
      const s = Math.floor(ms / 1000);
      left.textContent = `Next problem in ${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    };
    if (days.length < TOTAL) { tick(); ticker = setInterval(tick, 1000); }
    return el('div', { class: 'relay-chain' }, el('div', { class: 'cells' }, cells),
      el('p', { class: 'meta' }, `Day ${days.length ? days[0].day : 0} of ${TOTAL}`, data.signedIn ? ` \u00b7 ${count} answered` : '', ' \u00b7 ', left));
  }

  function card(d) {
    const el = ui.el;
    const mine = data.mine || {};
    let t = null;
    if (d.day > 1) {
      const prev = data.problems.find((x) => x.day === d.day - 1);
      const value = prev && mine[prev.date];
      t = el('p', { class: 'relay-t' + (value != null ? ' has' : '') },
        !data.signedIn ? `T is your answer to Day ${d.day - 1}.`
          : value != null ? [`Your T (your Day ${d.day - 1} answer): `, el('b', {}, pad3(value))]
            : `Answer Day ${d.day - 1} first to get your T.`);
    }
    return el('article', { class: 'relay-day', id: 'relay-day-' + d.day },
      el('div', { class: 'relay-when' }, el('span', { class: 'relay-num' }, `Day ${d.day}`), el('span', { class: 'fine' }, longDate(d.date)), worth(d.day)),
      el('div', { class: 'relay-body' }, t, el('div', { class: 'relay-problem', html: d.html }), answerRow(d)));
  }

  function answerRow(d) {
    const el = ui.el;
    const saved = data.mine && data.mine[d.date];
    if (saved != null) return el('p', { class: 'relay-saved' }, 'Your answer: ', el('b', {}, pad3(saved)), el('span', { class: 'tag' }, 'recorded'));
    if (!data.signedIn) return el('p', { class: 'fine' }, 'Sign in at the top of the page to answer.');
    const input = el('input', { type: 'text', inputmode: 'numeric', maxlength: '3', placeholder: '000', autocomplete: 'off', 'aria-label': `Your answer to day ${d.day}` });
    const go = el('button', { class: 'btn', type: 'submit' }, 'Submit answer');
    const msg = el('p', { class: 'fine', role: 'status' });
    const form = el('form', { class: 'relay-form' }, el('div', { class: 'relay-inputs' }, input, go), msg);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const answer = input.value.trim();
      const nameBox = document.getElementById('relay-name');
      const name = (nameBox ? nameBox.value : '').trim().replace(/\s+/g, ' ');
      if (!/^\d{1,3}$/.test(answer)) { msg.textContent = 'Enter an integer from 000 to 999.'; input.focus(); return; }
      if (!name) { msg.textContent = 'Type your name in the sign-in box at the top first.'; if (nameBox) nameBox.focus(); return; }
      if (!fresh()) { signOut(); ui.toast('Your sign-in expired. Sign in again.'); load(); return; }
      const sure = await ui.confirmModal({ title: `Submit ${pad3(answer)} for Day ${d.day}?`,
        body: 'This is final. It also becomes your T for the next day.', confirm: 'Submit', cancel: 'Go back' });
      if (!sure) return;
      go.disabled = true;
      msg.textContent = 'Recording\u2026';
      let r = null;
      try { r = await ui.jsonp({ action: 'relaysubmit', credential, date: d.date, answer: pad3(answer), name, renamed: data.name && name !== data.name ? '1' : '' }, 25000); } catch (err) { /* handled below */ }
      if (!here()) return;
      if (r && (r.ok || r.error === 'already answered')) {
        data.mine = data.mine || {};
        data.mine[d.date] = r.answer;
        if (r.name) { data.name = r.name; write(window.localStorage, NAME_KEY, r.name); }
        if (!r.ok) ui.toast('You had already answered this day. Your first answer stands.');
        draw();
        return;
      }
      if (r && r.error === 'bad sign-in') { signOut(); ui.toast('Your sign-in expired. Sign in again.'); load(); return; }
      go.disabled = false;
      msg.textContent = 'That didn\u2019t go through. Check your connection and submit again.';
    });
    return form;
  }

  window.SSARelay = { render };
})();
