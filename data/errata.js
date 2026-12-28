// Errata: corrections that show up on the Errata page (#/errata), newest first.
//
// To add one, copy an example into the list, fill it in, and upload this file. No rebuild needed!
//   test     the test's id, which is the end of its link (#/t/ssamc-2027-8 -> "ssamc-2027-8")
//   problem  the problem number (leave it out if the fix is about the whole test)
//   date     written as YYYY-MM-DD, so the newest ones sort to the top
//   text     what was wrong and how you fixed it. Math works just like on the tests: $\frac{1}{2}$ or \( x^2 \).
//            If the text has any TeX in it, wrap it in String.raw`...` (with backticks) so the backslashes
//            survive. The one thing to avoid in there is a $ right before a {, like ${}^2$; write $ {}^2$ instead.
//   figure   (optional) a picture to show under the text, like "assets/errata/ssamc-2027-8-p14.svg".
//            For a TikZ picture, run  python3 tools/errata_fig.py yourfile.tex  and upload the .svg it
//            makes into assets/errata/ (that folder is never touched by the site builder).
//   width    (optional) how wide to show the figure, in pixels (420 if you leave it out)
//
// Examples:
//   { test: "ssamc-2027-8", problem: 14, date: "2027-01-05", text: "Choice (D) was misprinted as 46°. It should be 45°." },
//   { test: "ssaimme-2027", problem: 7, date: "2027-01-06", text: String.raw`The probability is $\frac{86}{145}$, so the answer stays $231$.` },
//   { test: "ssamc-2027-8", problem: 10, date: "2027-01-07", text: "The figure was missing a label. Here is the fixed one:", figure: "assets/errata/ssamc-2027-8-p10.svg", width: 360 },

window.SSA_ERRATA = [
	{ test: "ssaimme-2027", problem: 7, date: "2027-01-06", text: String.raw`The probability is $\frac{86}{145}$, so the answer stays $231$.` },
];
