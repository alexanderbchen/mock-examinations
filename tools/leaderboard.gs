/**
 * SSA Mock Exams backend: a Google Apps Script web app attached to a Google Sheet.
 * It runs the shared leaderboards, receives olympiad photos (from the test computer or a phone),
 * records olympiad submissions so the organizers can grade them, and runs the SSA Super Relay.
 *
 * Updating an existing deployment (keeps the same /exec URL):
 *  1. Open the Google Sheet, then Extensions > Apps Script.
 *  2. Replace all of the code with this file and click Save.
 *  3. Deploy > Manage deployments > pencil (Edit) > Version: New version > Deploy.
 *  4. When Google asks, allow access. This version also needs Google Drive, to store uploaded photos.
 *
 * Tabs it uses (created automatically):
 *  - "Scores": one row per auto-graded score (multiple choice, AIME, short answer, guts).
 *  - "Olympiad": one row per submitted proof test. Open the folder link, grade each problem 0 to 7 (0 to 5 for SSAMTS),
 *    and type the scores in the P1, P2, ... columns. A row appears on the leaderboard as soon as
 *    every problem of that test has a score. Delete a row to remove the submission.
 *  - Scores that come in suspiciously fast (at least 5 right, at under 20 seconds per right answer, or 60 on the
 *    SSAIMME) get "pending" in the review column and stay off the leaderboard and out of the stats. Change it to
 *    "ok" to approve the score, or put "yes" in the removed column to reject it. Either way it stays that
 *    person's first attempt.
 *  - "Scores", "Olympiad" and "Relay" end in a "country" column, worked out from the device's time zone.
 *    It is for the organizers only and is never sent back to the site.
 *  - "RelayProblems": the Super Relay, one row per day: date (2027-01-01), problem (text with $math$),
 *    answer (0 to 999). The site shows a row only once its date arrives (Eastern time), so you can add
 *    problems days ahead. Correct answers are never sent to the site.
 *  - "Relay": one row per person per day, laid out like "Scores". The test column is relay-<date>,
 *    Day k is worth k^k points: score is k^k or 0 (written as "14^14" from day 14 on, where the number gets
 *    too long for a cell), seconds is the time since that problem posted, answers is what they typed.
 *    Fixed a wrong answer key? Run regradeRelay from the editor.
 *  - "RelayStandings": totals, ranked, rebuilt after every answer. Exact even when astronomically large.
 *    Each account has one relay name: changing it renames all of that account's rows.
 *  - Run setupRelay once from the editor to create the two relay tabs.
 * Uploaded photos go to the Drive folder "SSA Mock Exams uploads", one subfolder per test and attempt.
 *
 * Google sign-in: put the site's OAuth client ID in CLIENT_ID below (the same one as googleClientId in assets/js/app.js).
 * Students then sign in with Google before a leaderboard attempt, and only the first attempt from each Google account
 * counts, whatever name they type. The "Tickets" tab records which account started each attempt; it stores a scrambled
 * ID, never the email. This version checks sign-ins with Google, so Google will ask you to allow it to
 * "connect to an external service" when you deploy.
 */
var SHEET_NAME = 'Scores';
var OLY_SHEET = 'Olympiad';
var HEADERS = ['time', 'test', 'name', 'score', 'max', 'seconds', 'attempt', 'key', 'answers', 'removed', 'review', 'country'];
var OLY_HEADERS = ['time', 'test', 'name', 'attempt', 'key', 'seconds', 'problems', 'folder', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'total', 'removed', 'country'];
var FOLDER_NAME = 'SSA Mock Exams uploads';
var KEY_RE = /^([0-9a-f]{64}|f[0-9a-f]{16}|g[0-9a-f]{64})$/;
var TOKEN_RE = /^[0-9a-f]{24}$/;
var VERSION = 'google-6';
var CLIENT_ID = '69247996361-blp0mjms0rac72p206fdg8rikbk699fm.apps.googleusercontent.com';   // the Google sign-in client ID; empty = leaderboard passwords, as before
var ID_SALT = 'SSA-mocks-google-2027';

// Points per proof problem: SSAMTS problems are out of 5, every other proof test is out of 7.
function perProblem_(test) { return /^ssamts/.test(String(test)) ? 5 : 7; }

function doGet(e) {
  var p = (e && e.parameter) || {};
  var out;
  try {
    if (p.action === 'submit') out = submit_(p);
    else if (p.action === 'board') out = board_(String(p.test || ''));
    else if (p.action === 'remove') out = remove_(p);
    else if (p.action === 'files') out = files_(p);
    else if (p.action === 'olysubmit') out = olysubmit_(p);
    else if (p.action === 'close') out = close_(p);
    else if (p.action === 'delete') out = delete_(p);
    else if (p.action === 'report') out = report_(p);
    else if (p.action === 'auth') out = auth_(p);
    else if (p.action === 'relay') out = relay_(p);
    else if (p.action === 'relaysubmit') out = relaySubmit_(p);
    else if (p.action === 'relayrename') out = relayRename_(p);
    else if (p.action === 'version') out = { ok: true, version: VERSION, google: !!CLIENT_ID };
    else out = { ok: false, error: 'unknown action' };
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  return reply_(out, p.callback);
}

// Photo uploads arrive as POST requests whose body is JSON text.
function doPost(e) {
  var out;
  try {
    var p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = p.action === 'upload' ? upload_(p) : { ok: false, error: 'unknown action' };
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  return reply_(out, '');
}

function reply_(out, callback) {
  var json = JSON.stringify(out);
  var cb = String(callback || '');
  if (/^[A-Za-z_$][\w$]{0,63}$/.test(cb)) {
    return ContentService.createTextOutput(cb + '(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function tab_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
  }
  return sh;
}
function sheet_() {
  var sh = tab_(SHEET_NAME, HEADERS);
  if (sh.getRange(1, 9).getValue() === '') sh.getRange(1, 9).setValue('answers');
  if (sh.getRange(1, 10).getValue() === '') sh.getRange(1, 10).setValue('removed');
  if (sh.getRange(1, 11).getValue() === '') sh.getRange(1, 11).setValue('review');
  if (sh.getRange(1, 12).getValue() === '') sh.getRange(1, 12).setValue('country');
  return sh;
}
function olySheet_() {
  var sh = tab_(OLY_SHEET, OLY_HEADERS);
  if (sh.getRange(1, 16).getValue() === '') sh.getRange(1, 16).setValue('removed');
  if (sh.getRange(1, 17).getValue() === '') sh.getRange(1, 17).setValue('country');
  return sh;
}

function clean_(s, n) {
  return String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
}

// ------------------------------------------------------------------ auto-graded scores
function submit_(p) {
  var test = clean_(p.test, 64), name = clean_(p.name, 40), attempt = clean_(p.attempt, 40);
  var score = Number(p.score), max = Number(p.max), seconds = Math.round(Number(p.seconds));
  var key = String(p.key || ''), answers = String(p.answers || '');
  if (CLIENT_ID) {
    var tk = ticketKey_(test, attempt);
    if (!tk) return { ok: false, error: 'not signed in' };
    key = tk;
  }
  if (!/^[01-]{0,100}$/.test(answers)) answers = '';
  if (key && !KEY_RE.test(key)) return { ok: false, error: 'bad key' };
  if (!/^[a-z0-9-]+$/.test(test) || !name || !attempt) return { ok: false, error: 'bad entry' };
  if (!isFinite(score) || !isFinite(max) || score < 0 || max <= 0 || score > max || !(seconds >= 0)) {
    return { ok: false, error: 'bad score' };
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = sheet_();
    var last = sh.getLastRow();
    if (last > 1) {
      var ids = sh.getRange(2, 7, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === attempt) return { ok: true, duplicate: true };
    }
    // Too fast to be real? At least 5 right, at under 20 seconds per right answer (60 on the SSAIMME). Relays are meant to be fast.
    var right = (answers.match(/1/g) || []).length, per = /^ssaimme/.test(test) ? 60 : 20;
    var held = !/relay/.test(test) && right >= 5 && seconds < per * right;
    sh.appendRow([new Date(), test, name, score, max, seconds, attempt, key, answers, '', held ? 'pending' : '', country_(p.tz)]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// One entry per person (name plus password fingerprint): only that person's first attempt counts.
// Also returns the score distribution and per-problem solve rates of the counted attempts.
function board_(test) {
  var first = {}, olyFirst = {};
  function keep(map, k, row) { var cur = map[k]; if (!cur || row.at < cur.at) map[k] = row; }
  var sh = sheet_(), last = sh.getLastRow();
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 11).getValues().forEach(function (r) {
      if (String(r[1]) !== test) return;
      keep(first, who_(r[2], r[7]), {
        at: new Date(r[0]).getTime(), name: String(r[2]), score: Number(r[3]), max: Number(r[4]),
        seconds: Number(r[5]), attempt: String(r[6]), answers: String(r[8] || ''), removed: String(r[9] || '') !== '',
        held: String(r[10] || '') !== '' && String(r[10]).trim().toLowerCase() !== 'ok' });
    });
  }
  var os = olySheet_(), olast = os.getLastRow();
  if (olast > 1) {
    os.getRange(2, 1, olast - 1, 16).getValues().forEach(function (r) {
      if (String(r[1]) !== test) return;
      var n = Number(r[6]) || 0, pts = [], graded = n > 0;
      for (var j = 0; j < n; j++) {
        var v = r[8 + j];
        if (v === '' || v === null || !isFinite(Number(v))) { graded = false; break; }
        pts.push(Number(v));
      }
      keep(olyFirst, who_(r[2], r[4]), {
        at: new Date(r[0]).getTime(), name: String(r[2]), seconds: Number(r[5]), attempt: String(r[3]), n: n, pts: graded ? pts : null,
        removed: String(r[15] || '') !== '' });
    });
  }
  var rows = Object.keys(first).map(function (k) { return first[k]; }), pending = 0;
  Object.keys(olyFirst).forEach(function (k) {
    var o = olyFirst[k];
    if (!o.pts) { pending++; return; }
    rows.push({ at: o.at, name: o.name, score: o.pts.reduce(function (t, x) { return t + x; }, 0), max: perProblem_(test) * o.n,
                seconds: o.seconds, attempt: o.attempt, pts: o.pts, removed: o.removed });
  });
  rows.sort(function (a, b) { return (b.score - a.score) || (a.at - b.at); });
  // Scores under review still count as first attempts, but stay off the board and out of the stats until approved.
  var heldRows = rows.filter(function (r) { return r.held; });
  rows = rows.filter(function (r) { return !r.held; });
  var problems = [], withAnswers = rows.filter(function (r) { return r.answers; });
  if (withAnswers.length) {
    var len = Math.max.apply(null, withAnswers.map(function (r) { return r.answers.length; }));
    for (var q = 0; q < len; q++) {
      var c = 0, tot = 0;
      withAnswers.forEach(function (r) { var ch = r.answers.charAt(q); if (ch) { tot++; if (ch === '1') c++; } });
      problems.push({ n: q + 1, correct: c, total: tot });
    }
  } else {
    var graded = rows.filter(function (r) { return r.pts; });
    if (graded.length) {
      for (var p = 0; p < graded[0].pts.length; p++) {
        var sum = 0;
        graded.forEach(function (r) { sum += r.pts[p] || 0; });
        problems.push({ n: p + 1, avg: Math.round(sum / graded.length * 100) / 100, total: graded.length });
      }
    }
  }
  // Removed scores stay in the stats and still count as that person's first attempt; they just aren't listed.
  var out = rows.filter(function (r) { return !r.removed; }).map(function (r) { return { at: r.at, name: r.name, score: r.score, max: r.max, seconds: r.seconds, attempt: r.attempt }; });
  return { ok: true, rows: out.slice(0, 200), pending: pending, review: heldRows.map(function (r) { return r.attempt; }),
           stats: { count: rows.length, max: rows.length ? rows[0].max : 0, scores: rows.map(function (r) { return r.score; }), problems: problems } };
}

// Removes a person's entries for one test, if the name and password fingerprint match.
function remove_(p) {
  if (p.credential) {
    var gk = verifyGoogle_(p.credential);
    if (!gk) return { ok: false, error: 'bad sign-in' };
    return removeByKey_(clean_(p.test, 64), gk);
  }
  var test = clean_(p.test, 64), name = clean_(p.name, 40).toLowerCase(), key = String(p.key || '');
  if (!test || !name || !KEY_RE.test(key)) return { ok: false, error: 'bad request' };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var removed = 0;
    // [sheet, test column, name column, key column] (0-based), checked from the bottom up
    [[sheet_(), 1, 2, 7], [olySheet_(), 1, 2, 4]].forEach(function (spec) {
      var sh = spec[0], last = sh.getLastRow();
      if (last < 2) return;
      var values = sh.getRange(2, 1, last - 1, Math.max(spec[3] + 1, 8)).getValues();
      for (var i = values.length - 1; i >= 0; i--) {
        var r = values[i];
        if (String(r[spec[1]]) === test && String(r[spec[2]]).toLowerCase() === name && String(r[spec[3]]) === key) {
          sh.deleteRow(i + 2);
          removed++;
        }
      }
    });
    return { ok: true, removed: removed };
  } finally {
    lock.releaseLock();
  }
}

// ------------------------------------------------------------------ olympiad uploads
// Each attempt gets a private token from the test page; uploads and listings must present it.
function ids_(p) {
  var test = clean_(p.test, 64), attempt = clean_(p.attempt, 40), token = String(p.token || '');
  if (!/^[a-z0-9-]+$/.test(test) || !/^[a-z0-9]+$/.test(attempt) || !TOKEN_RE.test(token)) return null;
  return { test: test, attempt: attempt, token: token };
}
function record_(attempt) {
  var v = PropertiesService.getScriptProperties().getProperty('att:' + attempt);
  return v ? JSON.parse(v) : null;
}
function saveRecord_(attempt, rec) {
  PropertiesService.getScriptProperties().setProperty('att:' + attempt, JSON.stringify(rec));
}
function folder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
// Returns the attempt's record, creating it and its Drive folder on first use; null if the token is wrong.
function claim_(id) {
  var rec = record_(id.attempt);
  if (rec) return rec.token === id.token && rec.test === id.test ? rec : null;
  var root = folder_(DriveApp.getRootFolder(), FOLDER_NAME);
  var f = folder_(folder_(root, id.test), id.attempt);
  rec = { token: id.token, test: id.test, folder: f.getId(), done: false };
  saveRecord_(id.attempt, rec);
  return rec;
}

function upload_(p) {
  var id = ids_(p);
  if (!id) return { ok: false, error: 'bad request' };
  var problem = Math.round(Number(p.problem));
  if (!(problem >= 1 && problem <= 30)) return { ok: false, error: 'bad problem' };
  var mime = String(p.mime || '');
  if (!/^(image\/[a-z0-9.+-]+|application\/pdf)$/.test(mime)) return { ok: false, error: 'bad type' };
  var data = String(p.data || '');
  if (!data || data.length > 40 * 1024 * 1024) return { ok: false, error: 'bad file' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var rec;
  try { rec = claim_(id); } finally { lock.releaseLock(); }
  if (!rec) return { ok: false, error: 'bad token' };
  if (rec.done) return { ok: false, error: 'closed' };
  if (!rec.folder) return { ok: false, error: 'closed' };
  var name = 'P' + problem + ' - ' + (clean_(p.name, 80).replace(/[\/\\]/g, '_') || 'photo');
  DriveApp.getFolderById(rec.folder).createFile(Utilities.newBlob(Utilities.base64Decode(data), mime, name));
  return { ok: true };
}

function files_(p) {
  var id = ids_(p);
  if (!id) return { ok: false, error: 'bad request' };
  var rec = record_(id.attempt);
  if (!rec) return { ok: true, files: [], closed: false };
  if (rec.token !== id.token) return { ok: false, error: 'bad token' };
  if (!rec.folder) return { ok: true, files: [], closed: !!rec.done };
  var out = [], it;
  try { it = DriveApp.getFolderById(rec.folder).getFiles(); } catch (err) { return { ok: true, files: [], closed: !!rec.done }; }
  while (it.hasNext()) {
    var f = it.next(), m = /^P(\d+) - (.*)$/.exec(f.getName());
    if (f.isTrashed()) continue;
    if (m) out.push({ problem: Number(m[1]), name: m[2], size: f.getSize(), id: f.getId() });
  }
  out.sort(function (a, b) { return (a.problem - b.problem) || (a.name < b.name ? -1 : 1); });
  return { ok: true, files: out, closed: !!rec.done };
}

// Records a finished olympiad attempt for grading and closes it to further uploads.
function olysubmit_(p) {
  var id = ids_(p);
  var name = clean_(p.name, 40), key = String(p.key || '');
  var seconds = Math.round(Number(p.seconds)), problems = Math.round(Number(p.problems));
  if (!id || !name || !(seconds >= 0) || !(problems >= 1 && problems <= 6)) return { ok: false, error: 'bad entry' };
  if (key && !KEY_RE.test(key)) return { ok: false, error: 'bad key' };
  if (CLIENT_ID) {
    var tk = ticketKey_(id.test, id.attempt);
    if (!tk) return { ok: false, error: 'not signed in' };
    key = tk;
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var rec = claim_(id);
    if (!rec) return { ok: false, error: 'bad token' };
    var sh = olySheet_(), last = sh.getLastRow();
    if (last > 1) {
      var ids = sh.getRange(2, 4, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id.attempt) return { ok: true, duplicate: true };
    }
    var folder = DriveApp.getFolderById(rec.folder);
    folder.setName(name + ' (' + id.attempt + ')');
    rec.done = true;
    saveRecord_(id.attempt, rec);
    sh.appendRow([new Date(), id.test, name, id.attempt, key, seconds, problems, folder.getUrl(), '', '', '', '', '', '', '', '', country_(p.tz)]);
    var row = sh.getLastRow();
    sh.getRange(row, 15).setFormula('=IF(COUNT(I' + row + ':N' + row + ')>=G' + row + ', SUM(I' + row + ':N' + row + '), "")');
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// Closes an attempt to further phone uploads without recording it for grading (previews, anonymous tests).
function close_(p) {
  var id = ids_(p);
  if (!id) return { ok: false, error: 'bad request' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var rec = record_(id.attempt);
    if (rec && rec.token !== id.token) return { ok: false, error: 'bad token' };
    rec = rec || { token: id.token, test: id.test, folder: '', done: false };
    rec.done = true;
    saveRecord_(id.attempt, rec);
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// Moves one uploaded file to the trash, as long as the test has not been submitted yet.
function delete_(p) {
  var id = ids_(p);
  if (!id) return { ok: false, error: 'bad request' };
  var rec = record_(id.attempt);
  if (!rec || rec.token !== id.token || !rec.folder) return { ok: false, error: 'bad token' };
  if (rec.done) return { ok: false, error: 'closed' };
  var fid = String(p.id || '');
  if (!/^[A-Za-z0-9_-]{10,}$/.test(fid)) return { ok: false, error: 'bad file' };
  var it = DriveApp.getFolderById(rec.folder).getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getId() === fid) { f.setTrashed(true); return { ok: true }; }
  }
  return { ok: false, error: 'not found' };
}

// "Report a problem" messages from results pages go to the Reports tab.
function report_(p) {
  var test = clean_(p.test, 64), problem = clean_(p.problem, 10), message = clean_(p.message, 1500), contact = clean_(p.contact, 120);
  if (!/^[a-z0-9-]+$/.test(test) || !message) return { ok: false, error: 'bad report' };
  tab_('Reports', ['time', 'test', 'problem', 'message', 'contact']).appendRow([new Date(), test, problem, message, contact]);
  return { ok: true };
}

// ------------------------------------------------------------------ Google sign-in
// A person is their Google account when they signed in (keys starting with "g"), and their name plus
// password fingerprint otherwise (older scores).
function who_(name, key) {
  key = String(key || '');
  return /^g/.test(key) ? key : String(name).trim().toLowerCase() + '|' + key;
}
function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}
// Asks Google whether a sign-in is real and meant for this site. Returns the account's scrambled key, or null.
function verifyGoogle_(cred) {
  cred = String(cred || '');
  if (!CLIENT_ID || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(cred)) return null;
  // The token goes in the request body: Apps Script caps fetched web addresses at 2 KB, and tokens get close.
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { method: 'post', payload: { id_token: cred }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  var c = JSON.parse(res.getContentText());
  if (c.aud !== CLIENT_ID) return null;
  if (c.iss !== 'accounts.google.com' && c.iss !== 'https://accounts.google.com') return null;
  if (!(Number(c.exp) * 1000 > Date.now())) return null;
  if (String(c.email_verified) !== 'true') return null;
  return 'g' + sha256Hex_(String(c.sub) + '|' + ID_SALT);
}
function ticketSheet_() { return tab_('Tickets', ['time', 'test', 'attempt', 'key']); }
function ticketKey_(test, attempt) {
  var sh = ticketSheet_(), last = sh.getLastRow();
  if (last < 2) return '';
  var v = sh.getRange(2, 1, last - 1, 4).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][2]) === attempt && String(v[i][1]) === test) return String(v[i][3]);
  return '';
}
// True if this account already has a score (or a proof submission) on this test.
function hasCounted_(test, key) {
  var found = false;
  [[sheet_(), 7], [olySheet_(), 4]].forEach(function (spec) {
    var sh = spec[0], last = sh.getLastRow();
    if (found || last < 2) return;
    sh.getRange(2, 1, last - 1, spec[1] + 1).getValues().forEach(function (r) {
      if (String(r[1]) === test && String(r[spec[1]]) === key) found = true;
    });
  });
  return found;
}
// The site calls this right after a student signs in, before the test starts.
function auth_(p) {
  if (!CLIENT_ID) return { ok: false, error: 'sign-in is not set up' };
  var test = clean_(p.test, 64), attempt = clean_(p.attempt, 40);
  if (!/^[a-z0-9-]+$/.test(test) || !/^[a-z0-9]+$/.test(attempt)) return { ok: false, error: 'bad request' };
  var key = verifyGoogle_(p.credential);
  if (!key) return { ok: false, error: 'bad sign-in' };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var have = ticketKey_(test, attempt);
    if (have && have !== key) return { ok: false, error: 'attempt in use' };
    if (!have) ticketSheet_().appendRow([new Date(), test, attempt, key]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, practice: hasCounted_(test, key) };
}
// Takes this Google account's name and score off one test's leaderboard. The rows stay in the sheet, marked
// "removed", so the attempt still counts as the account's first and any retake stays practice.
function removeByKey_(test, key) {
  if (!/^[a-z0-9-]+$/.test(test)) return { ok: false, error: 'bad request' };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var removed = 0;
    [[sheet_(), 7, 10], [olySheet_(), 4, 16]].forEach(function (spec) {
      var sh = spec[0], last = sh.getLastRow();
      if (last < 2) return;
      var v = sh.getRange(2, 1, last - 1, spec[2]).getValues();
      for (var i = 0; i < v.length; i++) {
        if (String(v[i][1]) === test && String(v[i][spec[1]]) === key && String(v[i][spec[2] - 1] || '') === '') {
          sh.getRange(i + 2, spec[2]).setValue('yes');
          removed++;
        }
      }
    });
    return { ok: true, removed: removed };
  } finally {
    lock.releaseLock();
  }
}

// ------------------------------------------------------------------ SSA Super Relay
var RELAY_TAB = 'Relay';
var RELAY_PROBLEMS = 'RelayProblems';
var RELAY_ZONE = 'America/New_York';

function relayProblemsSheet_() { return tab_(RELAY_PROBLEMS, ['date', 'problem', 'answer']); }
function relaySheet_() {
  var sh = tab_(RELAY_TAB, ['time', 'test', 'name', 'score', 'max', 'seconds', 'attempt', 'key', 'answers', 'country']);
  if (sh.getRange(1, 10).getValue() === '') sh.getRange(1, 10).setValue('country');
  return sh;
}

function relayToday_() { return Utilities.formatDate(new Date(), RELAY_ZONE, 'yyyy-MM-dd'); }

// A date cell may hold text or a real date; either way, return yyyy-MM-dd.
function relayDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    return Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  return String(v).trim();
}
// Day 1 is January 1, 2027.
function relayDay_(date) {
  return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse('2027-01-01T00:00:00Z')) / 86400000) + 1;
}
// Problems whose date has arrived, with their answers. Answers stay on the server.
function relayReleased_() {
  var sh = relayProblemsSheet_(), last = sh.getLastRow(), today = relayToday_(), seen = {}, out = [];
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 3).getValues().forEach(function (r) {
    var date = relayDate_(r[0]), html = String(r[1] || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !html || date > today || seen[date]) return;
    var day = relayDay_(date);
    if (!(day >= 1 && day <= 365)) return;
    seen[date] = true;
    out.push({ day: day, date: date, html: html, answer: String(r[2]).trim() });
  });
  return out;
}
function relayRows_() {
  var sh = relaySheet_(), last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, 9).getValues();
}
// Day k is worth k^k points. BigInt keeps it exact: ordinary numbers lose digits by day 14 and overflow at day 144.
function relayPoints_(day) {
  var base = BigInt(day), total = BigInt(1);
  for (var i = 0; i < day; i++) total = total * base;
  return total;
}
// What goes in a Relay cell: the number itself while a cell can show it exactly, then "14^14".
function relayWorth_(day) { return day <= 13 ? Number(relayPoints_(day)) : day + '^' + day; }
function relayScore_(given, correct, day) { return correct === '' ? '' : (Number(given) === Number(correct) ? relayWorth_(day) : 0); }

// A readable size for a huge total, such as "≈ 1.11 × 10^16".
function relayShort_(n) {
  var s = n.toString();
  return s.length <= 15 ? Number(s) : '≈ ' + s.charAt(0) + '.' + s.substr(1, 2) + ' × 10^' + (s.length - 1);
}
// Rebuilds the RelayStandings tab from the Relay tab: highest total first, then least total time.
function updateRelayStandings() {
  var people = {};
  relayRows_().forEach(function (r) {
    var key = String(r[7]), day = relayDay_(String(r[1]).replace(/^relay-/, '')), score = String(r[3]);
    if (!key || !(day >= 1 && day <= 365)) return;
    var who = people[key] || (people[key] = { name: '', total: BigInt(0), right: 0, best: 0, seconds: 0 });
    who.name = String(r[2]);
    if (score === '' || score === '0') return;
    who.total = who.total + relayPoints_(day);
    who.right++;
    who.best = Math.max(who.best, day);
    who.seconds += Number(r[5]) || 0;
  });
  var list = Object.keys(people).map(function (k) { return people[k]; });
  list.sort(function (a, b) { return a.total === b.total ? a.seconds - b.seconds : (a.total > b.total ? -1 : 1); });
  var sh = tab_('RelayStandings', ['rank', 'name', 'points', 'days correct', 'highest day', 'exact points']), last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 6).clearContent();
  if (!list.length) return;
  sh.getRange(2, 1, list.length, 6).setValues(list.map(function (p, i) {
    var name = /^[=+\-@]/.test(p.name) ? "'" + p.name : p.name;
    return [i + 1, name, relayShort_(p.total), p.right, p.best || '', "'" + p.total.toString()];
  }));
}

// A name starting with = + - @ would be read by Sheets as a formula: force text.
function relayText_(name) { return /^[=+\-@]/.test(name) ? "'" + name : name; }
// The name on this account's latest relay row, or ''.
function relayName_(rows, key) {
  var name = '';
  rows.forEach(function (r) { if (String(r[7]) === key) name = String(r[2]); });
  return name;
}
// Puts one name on every relay row of this account. Call while holding the lock.
function relayRenameRows_(key, name) {
  var sh = relaySheet_(), changed = 0;
  relayRows_().forEach(function (r, i) {
    if (String(r[7]) !== key || String(r[2]) === name) return;
    sh.getRange(i + 2, 3).setValue(relayText_(name));
    changed++;
  });
  return changed;
}
// The "Save name" button on the relay page.
function relayRename_(p) {
  var key = verifyGoogle_(p.credential);
  if (!key) return { ok: false, error: 'bad sign-in' };
  var name = clean_(p.name, 40);
  if (!name) return { ok: false, error: 'bad entry' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var changed = relayRenameRows_(key, name);
    if (changed) { try { updateRelayStandings(); } catch (err) { console.error(err); } }
  } finally {
    lock.releaseLock();
  }
  return { ok: true, name: name };
}

// Released problems, plus this Google account's own earlier answers if signed in.
function relay_(p) {
  var key = p.credential ? verifyGoogle_(p.credential) : null;
  var mine = {}, name = '';
  if (key) {
    relayRows_().forEach(function (r) {
      if (String(r[7]) !== key) return;
      var date = String(r[1]).replace(/^relay-/, '');
      if (mine[date] === undefined) mine[date] = String(r[8]);
      name = String(r[2]);
    });
  }
  var now = new Date();
  var passed = Number(Utilities.formatDate(now, RELAY_ZONE, 'H')) * 3600 + Number(Utilities.formatDate(now, RELAY_ZONE, 'm')) * 60
    + Number(Utilities.formatDate(now, RELAY_ZONE, 's'));
  return {
    ok: true, today: relayToday_(), nextInMs: (86400 - passed) * 1000, signedIn: !!key, mine: mine, name: name,
    problems: relayReleased_().map(function (x) { return { day: x.day, date: x.date, html: x.html }; })
  };
}

// Records one answer. The first answer from each Google account for each day is final.
function relaySubmit_(p) {
  var key = verifyGoogle_(p.credential);
  if (!key) return { ok: false, error: 'bad sign-in' };
  var date = clean_(p.date, 10), answer = String(p.answer || ''), name = clean_(p.name, 40);
  if (!/^\d{1,3}$/.test(answer) || !name) return { ok: false, error: 'bad entry' };
  var problem = relayReleased_().filter(function (x) { return x.date === date; })[0];
  if (!problem) return { ok: false, error: 'not released' };
  var test = 'relay-' + date;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var rows = relayRows_();
    var had = rows.filter(function (r) { return String(r[1]) === test && String(r[7]) === key; })[0];
    if (had) return { ok: false, error: 'already answered', answer: String(had[8]) };
    var now = new Date();
    var seconds = Math.max(0, Math.round((now.getTime() - Utilities.parseDate(date + ' 00:00:00', RELAY_ZONE, 'yyyy-MM-dd HH:mm:ss').getTime()) / 1000));
    // Keep the account's current name unless the student just typed a new one, so that a page left open
    // on another device can't put an old name back.
    var current = relayName_(rows, key);
    if (current && p.renamed !== '1') name = current;
    else if (current) relayRenameRows_(key, name);
    // 025 would be read by Sheets as the number 25, so the answer is forced to text.
    relaySheet_().appendRow([now, test, relayText_(name), relayScore_(answer, problem.answer, problem.day), relayWorth_(problem.day), seconds,
      Utilities.getUuid().replace(/-/g, '').slice(0, 14), key, "'" + answer, country_(p.tz)]);
    try { updateRelayStandings(); } catch (err) { console.error(err); }  // the answer is already saved
  } finally {
    lock.releaseLock();
  }
  return { ok: true, answer: answer, name: name };
}

// Run once from the editor to create the relay tabs.
function setupRelay() {
  relayProblemsSheet_();
  relaySheet_();
}
// Run from the editor after correcting an answer in RelayProblems: rescores every recorded answer.
function regradeRelay() {
  var problems = {};
  relayReleased_().forEach(function (x) { problems['relay-' + x.date] = x; });
  var sh = relaySheet_();
  relayRows_().forEach(function (r, i) {
    var x = problems[String(r[1])];
    if (x) sh.getRange(i + 2, 4, 1, 2).setValues([[relayScore_(r[8], x.answer, x.day), relayWorth_(x.day)]]);
  });
  updateRelayStandings();
}

// Run this once from the editor (pick it in the function dropdown, then click Run) so Google asks for
// permission to "connect to an external service", which the sign-in check needs. It changes nothing.
function authorizeOnce() {
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { method: 'post', payload: { id_token: 'x' }, muteHttpExceptions: true });
  Logger.log('All set: the script can now check Google sign-ins.');
}

// ------------------------------------------------------------------ country
// Turns a device time zone such as "America/New_York" into a country name. Unknown zones give ''.
// Only the country is saved, not the time zone.
function country_(tz) {
  tz = String(tz || '');
  for (var name in ZONES) {
    if (ZONES[name].split(' ').indexOf(tz) >= 0) return name;
  }
  return '';
}
var ZONES = {
  'Afghanistan': 'Asia/Kabul',
  'Albania': 'Europe/Tirane',
  'Algeria': 'Africa/Algiers',
  'Andorra': 'Europe/Andorra',
  'Angola': 'Africa/Luanda',
  'Anguilla': 'America/Anguilla',
  'Antarctica': 'Antarctica/Casey Antarctica/Davis Antarctica/DumontDUrville Antarctica/Mawson Antarctica/McMurdo Antarctica/Palmer Antarctica/Rothera Antarctica/South_Pole Antarctica/Syowa Antarctica/Troll Antarctica/Vostok',
  'Antigua & Barbuda': 'America/Antigua',
  'Argentina': 'America/Argentina/Buenos_Aires America/Argentina/Catamarca America/Argentina/ComodRivadavia America/Argentina/Cordoba America/Argentina/Jujuy America/Argentina/La_Rioja America/Argentina/Mendoza America/Argentina/Rio_Gallegos America/Argentina/Salta America/Argentina/San_Juan America/Argentina/San_Luis America/Argentina/Tucuman America/Argentina/Ushuaia America/Buenos_Aires America/Catamarca America/Cordoba America/Jujuy America/Mendoza America/Rosario',
  'Armenia': 'Asia/Yerevan',
  'Aruba': 'America/Aruba',
  'Australia': 'Antarctica/Macquarie Australia/ACT Australia/Adelaide Australia/Brisbane Australia/Broken_Hill Australia/Canberra Australia/Currie Australia/Darwin Australia/Eucla Australia/Hobart Australia/LHI Australia/Lindeman Australia/Lord_Howe Australia/Melbourne Australia/NSW Australia/North Australia/Perth Australia/Queensland Australia/South Australia/Sydney Australia/Tasmania Australia/Victoria Australia/West Australia/Yancowinna',
  'Austria': 'Europe/Vienna',
  'Azerbaijan': 'Asia/Baku',
  'Bahamas': 'America/Nassau',
  'Bahrain': 'Asia/Bahrain',
  'Bangladesh': 'Asia/Dacca Asia/Dhaka',
  'Barbados': 'America/Barbados',
  'Belarus': 'Europe/Minsk',
  'Belgium': 'Europe/Brussels',
  'Belize': 'America/Belize',
  'Benin': 'Africa/Porto-Novo',
  'Bermuda': 'Atlantic/Bermuda',
  'Bhutan': 'Asia/Thimbu Asia/Thimphu',
  'Bolivia': 'America/La_Paz',
  'Bosnia & Herzegovina': 'Europe/Sarajevo',
  'Botswana': 'Africa/Gaborone',
  'Brazil': 'America/Araguaina America/Bahia America/Belem America/Boa_Vista America/Campo_Grande America/Cuiaba America/Eirunepe America/Fortaleza America/Maceio America/Manaus America/Noronha America/Porto_Acre America/Porto_Velho America/Recife America/Rio_Branco America/Santarem America/Sao_Paulo Brazil/Acre Brazil/DeNoronha Brazil/East Brazil/West',
  'British Indian Ocean Territory': 'Indian/Chagos',
  'Brunei': 'Asia/Brunei',
  'Bulgaria': 'Europe/Sofia',
  'Burkina Faso': 'Africa/Ouagadougou',
  'Burundi': 'Africa/Bujumbura',
  'Cambodia': 'Asia/Phnom_Penh',
  'Cameroon': 'Africa/Douala',
  'Canada': 'America/Atikokan America/Blanc-Sablon America/Cambridge_Bay America/Coral_Harbour America/Creston America/Dawson America/Dawson_Creek America/Edmonton America/Fort_Nelson America/Glace_Bay America/Goose_Bay America/Halifax America/Inuvik America/Iqaluit America/Moncton America/Montreal America/Nipigon America/Pangnirtung America/Rainy_River America/Rankin_Inlet America/Regina America/Resolute America/St_Johns America/Swift_Current America/Thunder_Bay America/Toronto America/Vancouver America/Whitehorse America/Winnipeg America/Yellowknife Canada/Atlantic Canada/Central Canada/Eastern Canada/Mountain Canada/Newfoundland Canada/Pacific Canada/Saskatchewan Canada/Yukon',
  'Cape Verde': 'Atlantic/Cape_Verde',
  'Caribbean NL': 'America/Kralendijk',
  'Cayman Islands': 'America/Cayman',
  'Central African Rep.': 'Africa/Bangui',
  'Chad': 'Africa/Ndjamena',
  'Chile': 'America/Coyhaique America/Punta_Arenas America/Santiago Chile/Continental Chile/EasterIsland Pacific/Easter',
  'China': 'Asia/Chongqing Asia/Chungking Asia/Harbin Asia/Kashgar Asia/Shanghai Asia/Urumqi PRC',
  'Christmas Island': 'Indian/Christmas',
  'Cocos (Keeling) Islands': 'Indian/Cocos',
  'Colombia': 'America/Bogota',
  'Comoros': 'Indian/Comoro',
  'Congo (Dem. Rep.)': 'Africa/Kinshasa Africa/Lubumbashi',
  'Congo (Rep.)': 'Africa/Brazzaville',
  'Cook Islands': 'Pacific/Rarotonga',
  'Costa Rica': 'America/Costa_Rica',
  'Croatia': 'Europe/Zagreb',
  'Cuba': 'America/Havana Cuba',
  'Curaçao': 'America/Curacao',
  'Cyprus': 'Asia/Famagusta Asia/Nicosia Europe/Nicosia',
  'Czech Republic': 'Europe/Prague',
  'Côte d’Ivoire': 'Africa/Abidjan',
  'Denmark': 'Europe/Copenhagen',
  'Djibouti': 'Africa/Djibouti',
  'Dominica': 'America/Dominica',
  'Dominican Republic': 'America/Santo_Domingo',
  'East Timor': 'Asia/Dili',
  'Ecuador': 'America/Guayaquil Pacific/Galapagos',
  'Egypt': 'Africa/Cairo Egypt',
  'El Salvador': 'America/El_Salvador',
  'Equatorial Guinea': 'Africa/Malabo',
  'Eritrea': 'Africa/Asmara Africa/Asmera',
  'Estonia': 'Europe/Tallinn',
  'Eswatini (Swaziland)': 'Africa/Mbabane',
  'Ethiopia': 'Africa/Addis_Ababa',
  'Falkland Islands': 'Atlantic/Stanley',
  'Faroe Islands': 'Atlantic/Faeroe Atlantic/Faroe',
  'Fiji': 'Pacific/Fiji',
  'Finland': 'Europe/Helsinki',
  'France': 'Europe/Paris',
  'French Guiana': 'America/Cayenne',
  'French Polynesia': 'Pacific/Gambier Pacific/Marquesas Pacific/Tahiti',
  'French S. Terr.': 'Indian/Kerguelen',
  'Gabon': 'Africa/Libreville',
  'Gambia': 'Africa/Banjul',
  'Georgia': 'Asia/Tbilisi',
  'Germany': 'Europe/Berlin Europe/Busingen',
  'Ghana': 'Africa/Accra',
  'Gibraltar': 'Europe/Gibraltar',
  'Greece': 'Europe/Athens',
  'Greenland': 'America/Danmarkshavn America/Godthab America/Nuuk America/Scoresbysund America/Thule',
  'Grenada': 'America/Grenada',
  'Guadeloupe': 'America/Guadeloupe',
  'Guam': 'Pacific/Guam',
  'Guatemala': 'America/Guatemala',
  'Guernsey': 'Europe/Guernsey',
  'Guinea': 'Africa/Conakry',
  'Guinea-Bissau': 'Africa/Bissau',
  'Guyana': 'America/Guyana',
  'Haiti': 'America/Port-au-Prince',
  'Honduras': 'America/Tegucigalpa',
  'Hong Kong': 'Asia/Hong_Kong Hongkong',
  'Hungary': 'Europe/Budapest',
  'Iceland': 'Atlantic/Reykjavik Iceland',
  'India': 'Asia/Calcutta Asia/Kolkata',
  'Indonesia': 'Asia/Jakarta Asia/Jayapura Asia/Makassar Asia/Pontianak Asia/Ujung_Pandang',
  'Iran': 'Asia/Tehran Iran',
  'Iraq': 'Asia/Baghdad',
  'Ireland': 'Eire Europe/Dublin',
  'Isle of Man': 'Europe/Isle_of_Man',
  'Israel': 'Asia/Jerusalem Asia/Tel_Aviv Israel',
  'Italy': 'Europe/Rome',
  'Jamaica': 'America/Jamaica Jamaica',
  'Japan': 'Asia/Tokyo Japan',
  'Jersey': 'Europe/Jersey',
  'Jordan': 'Asia/Amman',
  'Kazakhstan': 'Asia/Almaty Asia/Aqtau Asia/Aqtobe Asia/Atyrau Asia/Oral Asia/Qostanay Asia/Qyzylorda',
  'Kenya': 'Africa/Nairobi',
  'Kiribati': 'Pacific/Enderbury Pacific/Kanton Pacific/Kiritimati Pacific/Tarawa',
  'Kuwait': 'Asia/Kuwait',
  'Kyrgyzstan': 'Asia/Bishkek',
  'Laos': 'Asia/Vientiane',
  'Latvia': 'Europe/Riga',
  'Lebanon': 'Asia/Beirut',
  'Lesotho': 'Africa/Maseru',
  'Liberia': 'Africa/Monrovia',
  'Libya': 'Africa/Tripoli Libya',
  'Liechtenstein': 'Europe/Vaduz',
  'Lithuania': 'Europe/Vilnius',
  'Luxembourg': 'Europe/Luxembourg',
  'Macau': 'Asia/Macao Asia/Macau',
  'Madagascar': 'Indian/Antananarivo',
  'Malawi': 'Africa/Blantyre',
  'Malaysia': 'Asia/Kuala_Lumpur Asia/Kuching',
  'Maldives': 'Indian/Maldives',
  'Mali': 'Africa/Bamako Africa/Timbuktu',
  'Malta': 'Europe/Malta',
  'Marshall Islands': 'Kwajalein Pacific/Kwajalein Pacific/Majuro',
  'Martinique': 'America/Martinique',
  'Mauritania': 'Africa/Nouakchott',
  'Mauritius': 'Indian/Mauritius',
  'Mayotte': 'Indian/Mayotte',
  'Mexico': 'America/Bahia_Banderas America/Cancun America/Chihuahua America/Ciudad_Juarez America/Ensenada America/Hermosillo America/Matamoros America/Mazatlan America/Merida America/Mexico_City America/Monterrey America/Ojinaga America/Santa_Isabel America/Tijuana Mexico/BajaNorte Mexico/BajaSur Mexico/General',
  'Micronesia': 'Pacific/Chuuk Pacific/Kosrae Pacific/Pohnpei Pacific/Ponape Pacific/Truk Pacific/Yap',
  'Moldova': 'Europe/Chisinau Europe/Tiraspol',
  'Monaco': 'Europe/Monaco',
  'Mongolia': 'Asia/Choibalsan Asia/Hovd Asia/Ulaanbaatar Asia/Ulan_Bator',
  'Montenegro': 'Europe/Podgorica',
  'Montserrat': 'America/Montserrat',
  'Morocco': 'Africa/Casablanca',
  'Mozambique': 'Africa/Maputo',
  'Myanmar (Burma)': 'Asia/Rangoon Asia/Yangon',
  'Namibia': 'Africa/Windhoek',
  'Nauru': 'Pacific/Nauru',
  'Nepal': 'Asia/Kathmandu Asia/Katmandu',
  'Netherlands': 'Europe/Amsterdam',
  'New Caledonia': 'Pacific/Noumea',
  'New Zealand': 'NZ NZ-CHAT Pacific/Auckland Pacific/Chatham',
  'Nicaragua': 'America/Managua',
  'Niger': 'Africa/Niamey',
  'Nigeria': 'Africa/Lagos',
  'Niue': 'Pacific/Niue',
  'Norfolk Island': 'Pacific/Norfolk',
  'North Korea': 'Asia/Pyongyang',
  'North Macedonia': 'Europe/Skopje',
  'Northern Mariana Islands': 'Pacific/Saipan',
  'Norway': 'Atlantic/Jan_Mayen Europe/Oslo',
  'Oman': 'Asia/Muscat',
  'Pakistan': 'Asia/Karachi',
  'Palau': 'Pacific/Palau',
  'Palestine': 'Asia/Gaza Asia/Hebron',
  'Panama': 'America/Panama',
  'Papua New Guinea': 'Pacific/Bougainville Pacific/Port_Moresby',
  'Paraguay': 'America/Asuncion',
  'Peru': 'America/Lima',
  'Philippines': 'Asia/Manila',
  'Pitcairn': 'Pacific/Pitcairn',
  'Poland': 'Europe/Warsaw Poland',
  'Portugal': 'Atlantic/Azores Atlantic/Madeira Europe/Lisbon Portugal',
  'Puerto Rico': 'America/Puerto_Rico',
  'Qatar': 'Asia/Qatar',
  'Romania': 'Europe/Bucharest',
  'Russia': 'Asia/Anadyr Asia/Barnaul Asia/Chita Asia/Irkutsk Asia/Kamchatka Asia/Khandyga Asia/Krasnoyarsk Asia/Magadan Asia/Novokuznetsk Asia/Novosibirsk Asia/Omsk Asia/Sakhalin Asia/Srednekolymsk Asia/Tomsk Asia/Ust-Nera Asia/Vladivostok Asia/Yakutsk Asia/Yekaterinburg Europe/Astrakhan Europe/Kaliningrad Europe/Kirov Europe/Moscow Europe/Samara Europe/Saratov Europe/Ulyanovsk Europe/Volgograd W-SU',
  'Rwanda': 'Africa/Kigali',
  'Réunion': 'Indian/Reunion',
  'Samoa (American)': 'Pacific/Pago_Pago Pacific/Samoa US/Samoa',
  'Samoa (western)': 'Pacific/Apia',
  'San Marino': 'Europe/San_Marino',
  'Sao Tome & Principe': 'Africa/Sao_Tome',
  'Saudi Arabia': 'Asia/Riyadh',
  'Senegal': 'Africa/Dakar',
  'Serbia': 'Europe/Belgrade',
  'Seychelles': 'Indian/Mahe',
  'Sierra Leone': 'Africa/Freetown',
  'Singapore': 'Asia/Singapore Singapore',
  'Slovakia': 'Europe/Bratislava',
  'Slovenia': 'Europe/Ljubljana',
  'Solomon Islands': 'Pacific/Guadalcanal',
  'Somalia': 'Africa/Mogadishu',
  'South Africa': 'Africa/Johannesburg',
  'South Georgia & the South Sandwich Islands': 'Atlantic/South_Georgia',
  'South Korea': 'Asia/Seoul ROK',
  'South Sudan': 'Africa/Juba',
  'Spain': 'Africa/Ceuta Atlantic/Canary Europe/Madrid',
  'Sri Lanka': 'Asia/Colombo',
  'St Barthelemy': 'America/St_Barthelemy',
  'St Helena': 'Atlantic/St_Helena',
  'St Kitts & Nevis': 'America/St_Kitts',
  'St Lucia': 'America/St_Lucia',
  'St Maarten (Dutch)': 'America/Lower_Princes',
  'St Martin (French)': 'America/Marigot',
  'St Pierre & Miquelon': 'America/Miquelon',
  'St Vincent': 'America/St_Vincent',
  'Sudan': 'Africa/Khartoum',
  'Suriname': 'America/Paramaribo',
  'Svalbard & Jan Mayen': 'Arctic/Longyearbyen',
  'Sweden': 'Europe/Stockholm',
  'Switzerland': 'Europe/Zurich',
  'Syria': 'Asia/Damascus',
  'Taiwan': 'Asia/Taipei ROC',
  'Tajikistan': 'Asia/Dushanbe',
  'Tanzania': 'Africa/Dar_es_Salaam',
  'Thailand': 'Asia/Bangkok',
  'Togo': 'Africa/Lome',
  'Tokelau': 'Pacific/Fakaofo',
  'Tonga': 'Pacific/Tongatapu',
  'Trinidad & Tobago': 'America/Port_of_Spain',
  'Tunisia': 'Africa/Tunis',
  'Turkey': 'Asia/Istanbul Europe/Istanbul Turkey',
  'Turkmenistan': 'Asia/Ashgabat Asia/Ashkhabad',
  'Turks & Caicos Is': 'America/Grand_Turk',
  'Tuvalu': 'Pacific/Funafuti',
  'US minor outlying islands': 'Pacific/Midway Pacific/Wake',
  'Uganda': 'Africa/Kampala',
  'Ukraine': 'Europe/Kiev Europe/Kyiv Europe/Simferopol Europe/Uzhgorod Europe/Zaporozhye',
  'United Arab Emirates': 'Asia/Dubai',
  'United Kingdom': 'Europe/Belfast Europe/London GB GB-Eire',
  'United States': 'America/Adak America/Anchorage America/Atka America/Boise America/Chicago America/Denver America/Detroit America/Fort_Wayne America/Indiana/Indianapolis America/Indiana/Knox America/Indiana/Marengo America/Indiana/Petersburg America/Indiana/Tell_City America/Indiana/Vevay America/Indiana/Vincennes America/Indiana/Winamac America/Indianapolis America/Juneau America/Kentucky/Louisville America/Kentucky/Monticello America/Knox_IN America/Los_Angeles America/Louisville America/Menominee America/Metlakatla America/New_York America/Nome America/North_Dakota/Beulah America/North_Dakota/Center America/North_Dakota/New_Salem America/Phoenix America/Shiprock America/Sitka America/Yakutat Navajo Pacific/Honolulu Pacific/Johnston US/Alaska US/Aleutian US/Arizona US/Central US/East-Indiana US/Eastern US/Hawaii US/Indiana-Starke US/Michigan US/Mountain US/Pacific',
  'Uruguay': 'America/Montevideo',
  'Uzbekistan': 'Asia/Samarkand Asia/Tashkent',
  'Vanuatu': 'Pacific/Efate',
  'Vatican City': 'Europe/Vatican',
  'Venezuela': 'America/Caracas',
  'Vietnam': 'Asia/Ho_Chi_Minh Asia/Saigon',
  'Virgin Islands (UK)': 'America/Tortola',
  'Virgin Islands (US)': 'America/St_Thomas America/Virgin',
  'Wallis & Futuna': 'Pacific/Wallis',
  'Western Sahara': 'Africa/El_Aaiun',
  'Yemen': 'Asia/Aden',
  'Zambia': 'Africa/Lusaka',
  'Zimbabwe': 'Africa/Harare',
  'Åland Islands': 'Europe/Mariehamn'
};
