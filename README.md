# SSA Mock Exams

Timed, full-screen mock exams by the Shady Side Academy Math Team:
SSAMC (mock AMC 10/12), SSAIMME (mock AIME), and SSA(J)MMO (mock olympiad).

## Publish on GitHub Pages
1. Create a GitHub repository and upload the contents of this folder (index.html at the top level).
2. In the repository, open Settings, then Pages. Under "Build and deployment", choose
   "Deploy from a branch", pick your main branch and the `/ (root)` folder, and save.
3. The site appears at `https://<your-username>.github.io/<repository-name>/` after a minute or two.

The site is plain HTML, CSS, and JavaScript: there is nothing to install or compile in the browser.
It loads MathJax, Google Fonts, and JSZip from public CDNs.

## How a test runs
- The problems load only after the student presses Start; the test then opens in full screen.
- Leaving full screen, switching tabs, or clicking outside the window hides the problems and is
  recorded. After 5 recorded exits the test submits itself (change `autoSubmitAfterViolations`
  at the top of `assets/js/app.js`; 0 means warn and record only).
- The timer is based on the clock, so refreshing does not reset it. Answers are saved in the browser.
- SSAIMME runs as two 90-minute sections; Section I answers lock when Section II starts.
- After submitting, students see their score, a table of every problem, and buttons for the
  score report, the problems PDF, and the solutions PDF.
- SSA(J)MMO students upload a photo or PDF per problem. On submit, the site downloads one zip with
  every upload and a cover sheet. To collect uploads automatically instead, set
  `olympiadEndpoint` in `assets/js/app.js` to a URL that accepts multipart POSTs
  (for example a Google Apps Script web app or a Formspree form that accepts files).

Answer keys are scrambled in the data files, but any static site can be reverse-engineered by
a determined student. Treat these as practice tests, not proctored exams.

## Add or update a test
1. Put the LaTeX and PDFs in a folder like the existing ones, using the same `\item[n.]`,
   `\choices{}{}{}{}{}` and `\ansbox{X}{...}` conventions.
2. Add an entry to the `TESTS` list near the top of `tools/build_site.py`.
3. Run `python3 tools/build_site.py` (needs pdflatex and pdftocairo for figures). It rewrites
   `data/catalog.js`, `data/tests/*.js`, and `assets/figs/`.
4. For a new SSA(J)MMO test, add it to the `mmo` or `jmmo` track in `CATALOG` with
   `"format": "olympiad"`.
