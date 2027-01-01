# SSA Mock Exams

Timed, full-screen mock exams from the Shady Side Academy Math Team, written by
[Alex Chen](https://alexanderbchen.github.io), Ryan Gong, and the 2026–27 math team:
SSAMC (mock AMC 10/12), SSAIMME (mock AIME), SSA(J)MMO (mock USA(J)MO), and past SSAMO rounds.

## Publish on GitHub Pages
1. Upload the contents of this folder to a GitHub repository (index.html at the top level).
2. Settings > Pages > "Deploy from a branch", main branch, `/ (root)`. Save.
3. The site appears at `https://<username>.github.io/<repository>/` within a minute or two.

The site is plain HTML, CSS, and JavaScript. It loads MathJax, Google Fonts, and JSZip from CDNs.

## Turn on the shared leaderboard
Without setup, each student's scores are saved only in their own browser. To share one leaderboard:
1. Follow the steps at the top of `tools/leaderboard.gs` (a Google Sheet plus Apps Script, free).
2. Paste the web app URL as `leaderboardEndpoint` near the top of `assets/js/app.js`.

Only named attempts go on the leaderboard; anonymous attempts stay private. Each person's best score
per test is shown, ties broken by time. Delete a row in the sheet to remove an entry. Scores are
sent from the browser, so a determined student could fake one; treat the board as friendly.

## How a test runs
- At Start, the student chooses to test with their name (leaderboard) or anonymously.
- The problems load only after Start and open in full screen with a timer that survives refreshes.
- Leaving full screen, switching tabs, or clicking away hides the problems and is logged. After 5
  logged exits the test submits itself (`autoSubmitAfterViolations` in `assets/js/app.js`).
- Copying, selecting, right-clicking, printing, and save shortcuts are blocked. The problems hide
  while screenshot keys are held or the window loses focus, and stay hidden after Cmd+Shift until the
  mouse moves. No website can stop a phone camera or every screenshot tool.
- Time reminders: 45, 15, 5, and 1 minutes for SSAMC and SSAIMME; other tests get reminders
  scaled to their length (30/15/5/1 for 60 minutes, 15/5/1 for 30, 60/30/15/5/1 for 4.5 hours).
- Formats: SSAMC multiple choice; SSAIMME integers in two 90-minute sections; SSAMO short answer
  (typed as fractions, sqrt( ), pi, ^, checked by value); guts rounds that open one at a time;
  SSA(J)MMO and SSAMO finals proofs uploaded per problem and downloaded as one zip.
- After submitting: score, a table of every problem, a score report download, and the PDFs.

## SSA Super Relay
One problem a day through 2027, at `#/relay`. Problems and answers are in the Google Sheet (tab
`RelayProblems`), never in this repository, so nothing can be read early. Each day's answer is the
next day's T, answers are integers 000 to 999, and the site never says whether an answer is right.
Day k is worth k^k points; totals are kept in the sheet's `RelayStandings` tab and not shown on the site.
To switch it on, update the Apps Script with `tools/leaderboard.gs` (steps at the top of the file),
run `setupRelay` once, and add a row per day to `RelayProblems`.
**Do not add the relay's .tex files or solutions to this repository: everything here is public.**

## SSAMO notes
- 2026 rounds are the real tests (folder `SSAMO/2026`). The 2026 individual round is scored here as
  one point per problem; the official formula weights problems by how many contestants solve them.
- 2027 rounds are format previews with sample problems. The real 2027 files are not in this folder,
  so nothing leaks before the contest. After the contest, add them and edit `tools/build_site.py`.
- Format differences: the guts round was 75 minutes in 2026 and is 45 minutes in 2027. The
  finals are three proofs: 75 minutes in 2026 and 60 minutes in 2027.

## SSA(J)MMO format
USA(J)MO and IMO style: six problems over two days, three problems in 4.5 hours each day.

## Add or update a test
1. Put the LaTeX and PDFs in a folder like the existing ones (`\item[n.]` per problem;
   `\choices{}{}{}{}{}` and `\ansbox{X}{...}` for multiple choice; `\ans \boxed{...}` for short answer).
2. Add an entry to `TESTS` near the top of `tools/build_site.py`.
3. Run `python3 tools/build_site.py` (needs pdflatex and pdftocairo). It rewrites `data/` and `assets/figs/`.
