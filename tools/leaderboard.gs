/**
 * SSA Mock Exams shared leaderboard, as a Google Apps Script web app backed by a Google Sheet.
 *
 * One-time setup (about five minutes):
 *  1. Create a new Google Sheet (any name). Open Extensions > Apps Script.
 *  2. Delete the sample code, paste this whole file, and click Save.
 *  3. Click Deploy > New deployment. Choose the type "Web app".
 *     Execute as: Me.  Who has access: Anyone.  Click Deploy and allow access.
 *  4. Copy the Web app URL (it ends in /exec) and paste it as leaderboardEndpoint
 *     near the top of assets/js/app.js. Commit that one-line change to GitHub.
 *
 * Every named score becomes one row in the "Scores" tab. To remove an entry, delete its row.
 * If you edit this script later, use Deploy > Manage deployments > Edit > New version,
 * so the /exec URL stays the same.
 */
var SHEET_NAME = 'Scores';
var HEADERS = ['time', 'test', 'name', 'score', 'max', 'seconds', 'attempt', 'key'];
var KEY_RE = /^([0-9a-f]{64}|f[0-9a-f]{16})$/;

function doGet(e) {
  var p = (e && e.parameter) || {};
  var out;
  try {
    if (p.action === 'submit') out = submit_(p);
    else if (p.action === 'board') out = board_(String(p.test || ''));
    else if (p.action === 'remove') out = remove_(p);
    else out = { ok: false, error: 'unknown action' };
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  var json = JSON.stringify(out);
  var cb = String(p.callback || '');
  if (/^[A-Za-z_$][\w$]{0,63}$/.test(cb)) {
    return ContentService.createTextOutput(cb + '(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADERS);
  }
  return sh;
}

function clean_(s, n) {
  return String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
}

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

function board_(test) {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2) return { ok: true, rows: [] };
  var values = sh.getRange(2, 1, last - 1, 7).getValues();
  var best = {};
  values.forEach(function (r) {
    if (String(r[1]) !== test) return;
    var row = { at: new Date(r[0]).getTime(), name: String(r[2]), score: Number(r[3]), max: Number(r[4]),
                seconds: Number(r[5]), attempt: String(r[6]) };
    var k = row.name.toLowerCase();
    var cur = best[k];
    if (!cur || row.score > cur.score || (row.score === cur.score && row.seconds < cur.seconds)) best[k] = row;
  });
  var rows = Object.keys(best).map(function (k) { return best[k]; });
  rows.sort(function (a, b) { return (b.score - a.score) || (a.seconds - b.seconds) || (a.at - b.at); });
  return { ok: true, rows: rows.slice(0, 200) };
}

// Removes a person's scores for one test, if the name and password fingerprint match.
function remove_(p) {
  var test = clean_(p.test, 64), name = clean_(p.name, 40).toLowerCase(), key = String(p.key || '');
  if (!test || !name || !KEY_RE.test(key)) return { ok: false, error: 'bad request' };
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = sheet_(), last = sh.getLastRow(), removed = 0;
    if (last < 2) return { ok: true, removed: 0 };
    var values = sh.getRange(2, 1, last - 1, 8).getValues();
    for (var i = values.length - 1; i >= 0; i--) {
      var r = values[i];
      if (String(r[1]) === test && String(r[2]).toLowerCase() === name && String(r[7]) === key) {
        sh.deleteRow(i + 2);
        removed++;
      }
    }
    return { ok: true, removed: removed };
  } finally {
    lock.releaseLock();
  }
}
