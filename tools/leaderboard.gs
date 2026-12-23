/**
 * SSA Mock Exams backend: a Google Apps Script web app attached to a Google Sheet.
 * It runs the shared leaderboards, receives olympiad photos (from the test computer or a phone),
 * and records olympiad submissions so the organizers can grade them.
 *
 * Updating an existing deployment (keeps the same /exec URL):
 *  1. Open the Google Sheet, then Extensions > Apps Script.
 *  2. Replace all of the code with this file and click Save.
 *  3. Deploy > Manage deployments > pencil (Edit) > Version: New version > Deploy.
 *  4. When Google asks, allow access. This version also needs Google Drive, to store uploaded photos.
 *
 * Tabs it uses (created automatically):
 *  - "Scores": one row per auto-graded score (multiple choice, AIME, short answer, guts).
 *  - "Olympiad": one row per submitted proof test. Open the folder link, grade each problem 0 to 7,
 *    and type the scores in the P1, P2, ... columns. A row appears on the leaderboard as soon as
 *    every problem of that test has a score. Delete a row to remove the submission.
 * Uploaded photos go to the Drive folder "SSA Mock Exams uploads", one subfolder per test and attempt.
 */
var SHEET_NAME = 'Scores';
var OLY_SHEET = 'Olympiad';
var HEADERS = ['time', 'test', 'name', 'score', 'max', 'seconds', 'attempt', 'key'];
var OLY_HEADERS = ['time', 'test', 'name', 'attempt', 'key', 'seconds', 'problems', 'folder', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'total'];
var FOLDER_NAME = 'SSA Mock Exams uploads';
var KEY_RE = /^([0-9a-f]{64}|f[0-9a-f]{16})$/;
var TOKEN_RE = /^[0-9a-f]{24}$/;
var VERSION = 'olympiad-3';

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
    else if (p.action === 'version') out = { ok: true, version: VERSION };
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
function sheet_() { return tab_(SHEET_NAME, HEADERS); }
function olySheet_() { return tab_(OLY_SHEET, OLY_HEADERS); }

function clean_(s, n) {
  return String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
}

// ------------------------------------------------------------------ auto-graded scores
function submit_(p) {
  var test = clean_(p.test, 64), name = clean_(p.name, 40), attempt = clean_(p.attempt, 40);
  var score = Number(p.score), max = Number(p.max), seconds = Math.round(Number(p.seconds));
  var key = String(p.key || '');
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
    sh.appendRow([new Date(), test, name, score, max, seconds, attempt, key]);
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

// Best score per person for one test: auto-graded rows plus fully graded olympiad rows.
function board_(test) {
  var best = {};
  function add(row) {
    var k = row.name.toLowerCase(), cur = best[k];
    if (!cur || row.score > cur.score || (row.score === cur.score && row.seconds < cur.seconds)) best[k] = row;
  }
  var sh = sheet_(), last = sh.getLastRow();
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 7).getValues().forEach(function (r) {
      if (String(r[1]) !== test) return;
      add({ at: new Date(r[0]).getTime(), name: String(r[2]), score: Number(r[3]), max: Number(r[4]),
            seconds: Number(r[5]), attempt: String(r[6]) });
    });
  }
  var pending = 0, os = olySheet_(), olast = os.getLastRow();
  if (olast > 1) {
    os.getRange(2, 1, olast - 1, 14).getValues().forEach(function (r) {
      if (String(r[1]) !== test) return;
      var n = Number(r[6]) || 0, total = 0, graded = n > 0;
      for (var j = 0; j < n; j++) {
        var v = r[8 + j];
        if (v === '' || v === null || !isFinite(Number(v))) { graded = false; break; }
        total += Number(v);
      }
      if (!graded) { pending++; return; }
      add({ at: new Date(r[0]).getTime(), name: String(r[2]), score: total, max: 7 * n,
            seconds: Number(r[5]), attempt: String(r[3]) });
    });
  }
  var rows = Object.keys(best).map(function (k) { return best[k]; });
  rows.sort(function (a, b) { return (b.score - a.score) || (a.seconds - b.seconds) || (a.at - b.at); });
  return { ok: true, rows: rows.slice(0, 200), pending: pending };
}

// Removes a person's entries for one test, if the name and password fingerprint match.
function remove_(p) {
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
    sh.appendRow([new Date(), id.test, name, id.attempt, key, seconds, problems, folder.getUrl(), '', '', '', '', '', '', '']);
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
