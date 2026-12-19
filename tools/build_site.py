#!/usr/bin/env python3
"""Build the SSA Mocks website data.

Reads each test's LaTeX source, converts the problem statements to HTML (math is left
as LaTeX for MathJax), renders TikZ figures to SVG, pulls the answer keys, and writes
    data/catalog.js          the list of competitions, tracks, and tests
    data/tests/<id>.js       one file per test (loaded only when a student clicks Start)
    assets/figs/<id>/*.svg   figures

Run from anywhere:  python3 tools/build_site.py
Needs pdflatex and pdftocairo (poppler) for figures.
"""
import base64
import hashlib
import html as htmllib
import json
import os
import re
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SALT = "SSA-mocks-2027"
TMP = os.path.join(tempfile.gettempdir(), "ssa-mocks-figs")
REPORT = {"unknown": {}, "figfail": []}

# --------------------------------------------------------------------------- tests
MC = {"correct": 6, "blank": 1.5, "wrong": 0, "max": 150}
TESTS = [
    dict(id="ssamc-2026-10a", comp="ssamc", track="10", year=2026, version="A", title="2026 SSAMC 10A",
         tex="2026_SSAMC/A/P_2026ssamc-10a.tex", sol="2026_SSAMC/A/S_2026ssamc-10a.tex",
         pdf=["2026_SSAMC/A/P_2026ssamc-10a.pdf", "2026_SSAMC/A/S_2026ssamc-10a.pdf"]),
    dict(id="ssamc-2026-10b", comp="ssamc", track="10", year=2026, version="B", title="2026 SSAMC 10B",
         tex="2026_SSAMC/B/P_2026ssamc-10b.tex", sol="2026_SSAMC/B/S_2026ssamc-10b.tex",
         pdf=["2026_SSAMC/B/P_2026ssamc-10b.pdf", "2026_SSAMC/B/S_2026ssamc-10b.pdf"]),
    dict(id="armc-2025-12a", comp="ssamc", track="12", year=2025, version="A", title="2025 ARMC 12A",
         note="Released as the Alex and Ryan Mathematics Competition", builtin="armc",
         pdf=["2025_ARMC_12A/2025_ARMC_12A.pdf", "2025_ARMC_12A/2025_ARMC_12A_Solutions.pdf"]),
    dict(id="ssamc-2026-12a", comp="ssamc", track="12", year=2026, version="A", title="2026 SSAMC 12A",
         tex="2026_SSAMC/A/P_2026ssamc-12a.tex", sol="2026_SSAMC/A/S_2026ssamc-12a.tex",
         pdf=["2026_SSAMC/A/P_2026ssamc-12a.pdf", "2026_SSAMC/A/S_2026ssamc-12a.pdf"]),
    dict(id="ssaimme-2027", comp="ssaimme", track="aime", year=2027, version="", title="2027 SSAIMME",
         tex="2027_SSAIMME/P_2027ssaimme.tex", format="aime",
         key="540,022,756,105,990,646,231,840,156,825,883,067,506,980,429",
         pdf=["2027_SSAIMME/P_2027ssaimme.pdf", "2027_SSAIMME/S_2027ssaimme.pdf"]),
]

CATALOG = {
    "competitions": [
        {"id": "ssamc", "short": "SSAMC", "name": "Shady Side Academy Mathematics Competition",
         "about": "Twenty-five multiple-choice questions in 75 minutes, at the 10 and 12 levels.",
         "tracks": [
             {"id": "10", "name": "SSAMC 10", "about": "For students in grade 10 and below.", "tests": []},
             {"id": "12", "name": "SSAMC 12", "about": "For students in grade 12 and below.", "tests": []}]},
        {"id": "ssaimme", "short": "SSAIMME", "name": "Shady Side Academy Invitational Mock Mathematics Examination",
         "about": "Fifteen problems with integer answers, in two sections of 90 minutes each.",
         "tracks": [{"id": "aime", "name": "SSAIMME", "about": "Answers are integers from 000 to 999.", "tests": []}]},
        {"id": "ssajmmo", "short": "SSA(J)MMO", "name": "Shady Side Academy (Junior) Mock Mathematics Olympiad",
         "about": "Proof-based problems. You write your solutions by hand and upload a photo or PDF of each one.",
         "tracks": [
             {"id": "mmo", "name": "SSAMMO", "about": "Olympiad level.", "tests": []},
             {"id": "jmmo", "name": "SSAJMMO", "about": "Junior olympiad level.", "tests": []}],
         "preview": {"id": "ssajmmo-preview", "label": "Format preview", "year": 2027, "format": "olympiad",
                     "questions": 2, "sections": [{"title": "Format preview", "minutes": 30, "from": 1, "to": 2}],
                     "note": "Two classic warm-up proofs, so you can try the upload flow before a real olympiad."}},
    ]
}

# --------------------------------------------------------------------------- ARMC 12A (no LaTeX source in the zip)
ARMC_KEY = "E D E D C A D B C B D C A E C E C B B C D E D A D".split()
ARMC = [
    (r"What is the largest prime factor of $2025 + 67$?", ["$2$", "$3$", "$5$", "$67$", "$523$"]),
    (r"The units digit of $67^{2025}$ is", ["$1$", "$3$", "$5$", "$7$", "$9$"]),
    (r"Let $a$ be the number of positive integers less than $2025$ that are coprime to $67$, and $b$ be the number of positive integers less than $67$ that are coprime to $2025$. Find $a + b$.",
     ["$2025$", "$2026$", "$2027$", "$2028$", "$2029$"]),
    (r"The product of all real roots of $x^3 - 3x^2 + 9x - 27$ is", ["$-27$", "$-3$", "$1$", "$3$", "$27$"]),
    (r"What is the remainder when $5^{2025}$ is divided by $13$?", ["$1$", "$3$", "$5$", "$8$", "$10$"]),
    (r"On an island, there are three types of inhabitants: knights who always tell the truth, knaves who always lie, and normals who sometimes tell the truth and sometimes lie. You meet three inhabitants, $A$, $B$, and $C$. $A$ says, ``$B$ is a knight.'' $B$ says, ``$C$ is a knave.'' $C$ says, ``$A$ is a normal.'' Which of the following is possible?",
     [r"$A$ is a normal, $B$ is a knave, $C$ is a knight", r"$A$ is a knave, $B$ is a normal, $C$ is a knight",
      r"$A$ is a normal, $B$ is a knight, $C$ is a knave", r"$A$ is a knight, $B$ is a normal, $C$ is a knave",
      r"$A$ is a knight, $B$ is a knave, $C$ is a normal"]),
    (r"Let $a, b$ be positive real numbers satisfying \[a + \frac{1}{b} = 1, \qquad b + \frac{1}{a} = 4.\] Find the value of $a^2 + b^2$.",
     ["$1$", "$4$", r"$\frac{13}{4}$", r"$\frac{17}{4}$", "$4$"]),
    (r"There are $6$ married couples ($12$ people). A committee of $4$ is chosen from these $12$ people. After the committee is chosen, a chairman is selected from among the committee members. How many possible choices of committee-and-chair are there if the chairman must be a member of a couple whose both spouses are on the committee? (In other words, the committee must contain at least one married pair, and the chair must be one of the people in a married pair on the committee.)",
     ["$480$", "$540$", "$600$", "$660$", "$720$"]),
    (r"In triangle $\triangle ABC$, $AB = 9$, $AC = 7$, and the median from $A$ to $BC$ (that is, from $A$ to the midpoint of $BC$) has length $7$. Find the length $BC$.",
     ["$4$", "$6$", "$8$", "$10$", "$12$"]),
    (r"A train of length $120$ meters moves at constant speed. Alex runs along the track at a constant speed. \begin{itemize} \item When Alex runs toward the train (opposite direction), it takes him $6$ seconds to run from the front of the train to the back. \item When Alex runs in the same direction as the train, starting at the front, it takes $10$ seconds for the train to completely pass him. \end{itemize} Compute the product of Alex's speed and the train's speed.",
     ["$32$", "$64$", "$108$", "$124$", "$128$"]),
    (r"""In the game of ``hidden bishop,'' each of two players obtain one bishop, which can move diagonally across a $3 \times 3$ chessboard. The game begins with each player secretly placing their bishop on one of the board's cells, without knowing the opponent's placement. If both bishops occupy the same cell or if one can directly attack the other from their starting positions, the game results in a draw.

If the game does not end in a draw, play proceeds with each player making one move with their bishop. A player wins by checking their opponent's bishop (they are on the same diagonal as the opposing bishop after their move) or by correctly announcing that the game will definitely end without a check.

Alex and Ryan engaged in this game, both acting with perfect logic and selecting moves that maximize their probability of winning immediately following their action.

\textbf{Alex:} Announced that the game will definitely end without a check (failed).

Given the current information, how many possible starting positions of the game exist?""",
     ["$0$", "$4$", "$8$", "$12$", "$16$"]),
    (r"Let $a, b, c$ be real numbers (not necessarily distinct) satisfying \[a + b + c = 1, \qquad ab + bc + ca = -1, \qquad abc = 1.\] Compute the value of \[S = a^6 + b^6 + c^6.\]",
     ["$35$", "$37$", "$39$", "$41$", "$43$"]),
    (r"The sequence $a_1, a_2, a_3, \ldots$ is defined by $a_1 = 1$, $a_2 = 3$, and for $n \ge 3$, $a_n = 2a_{n-1} - a_{n-2} + 4$. What is the value of $a_{100}$?",
     ["$19{,}603$", "$19{,}604$", "$19{,}605$", "$19{,}606$", "$19{,}607$"]),
    (r"Find the sum of all positive real solutions to the equation \[2\cos 2x\left(\cos 2x - \cos\left(\frac{8\pi^2}{x}\right)\right) = \cos 4x - 1.\]",
     [r"$3\pi$", r"$4\pi$", r"$5\pi$", r"$6\pi$", r"$7\pi$"]),
    (r"""A frog, initially at cell $A$ in the figure below, wishes to travel to cell $B$. It only moves to the right, jumping to exactly one cell in each column. If the frog cannot land on a poisonous cell and there is a $\frac14$ chance that both the top and bottom cells in each column are poisonous, what is the expected value of the number of possible paths the frog can take to travel from $A$ to $B$?

\begin{center}
\begin{tikzpicture}[scale=0.95]
  \draw[thick] (0,0) rectangle (1,1); \node at (0.5,0.5) {\Large $A$};
  \foreach \x in {1,2,3,4} { \foreach \y in {-1,0,1} { \draw[thick] (\x,\y) rectangle (\x+1,\y+1); } }
  \draw[thick] (5,0) rectangle (6,1); \node at (5.5,0.5) {\Large $B$};
\end{tikzpicture}
\end{center}""",
     ["$8$", r"$\frac{125}{16}$", r"$\frac{625}{16}$", r"$\frac{625}{8}$", "$82$"]),
    (r"Let $x$, $y$, and $z$ be positive real numbers. What is the minimum value of \[\left(x + \frac{1}{y}\right)\left(y + \frac{1}{z}\right)\left(z + \frac{1}{x}\right)?\]",
     ["$4$", "$5$", "$6$", "$7$", "$8$"]),
    (r"Let $x > 0$, $x \ne 1$, satisfy \[\log_x 27 + \log_3 x = 4.\] Find the product of all possible values of $x^{\log_3 x}$.",
     ["$3^8$", "$3^9$", "$3^{10}$", "$3^{11}$", "$3^{12}$"]),
    (r"Triangle $ABC$ has incircle area $9\pi$ and circumcircle area $144\pi$. The three angles of the triangle form an arithmetic progression. Find the area of $\triangle ABC$.",
     [r"$30\sqrt3$", r"$45\sqrt3$", r"$54\sqrt3$", "$72$", "$81$"]),
    (r"Let \[f(x) = |x - 1| + |x - 2| + |x - 4| + |x - 8| + |x - 16|.\] The equation $f(x) = 31$ has finitely many real solutions. Find the sum of all such real solutions.",
     ["$5$", "$10$", "$15$", "$20$", "$25$"]),
    (r"Let $\omega = e^{\pi i/6}$ be a primitive $12$th root of unity, and let \[S = \{\omega^k : k = 0, 1, 2, \ldots, 11\}\] be the $12$ vertices of a regular $12$-gon in the complex plane. We call an ordered $6$-tuple $(z_1, z_2, z_3, z_4, z_5, z_6)$ \emph{skibidi} if $z_1, z_2, \ldots, z_6$ are distinct elements of $S$, their vector sum is zero: \[z_1 + z_2 + z_3 + z_4 + z_5 + z_6 = 0,\] and their product equals $1$: \[z_1 z_2 z_3 z_4 z_5 z_6 = 1.\] How many skibidi ordered $6$-tuples are there?",
     ["$720$", "$1{,}440$", "$2{,}880$", "$5{,}760$", "$11{,}520$"]),
    (r"Let $P(x)$ be a polynomial with integer coefficients such that $P(1) = 2023$, $P(2) = 2026$, $P(3) = 2027$, and $P(4) = 70$. What is the smallest positive integer that can be the value of $P(5)$?",
     ["$4$", "$5$", "$6$", "$7$", "$8$"]),
    (r"Let $\zeta$ be a primitive $2025$th root of unity, so $\zeta^{2025} - 1 = 0$. What is the value of \[2\left(\sum_{k=1}^{2024}\left(\Im(\zeta^k)\right)^2 + \sum_{k=1}^{2024}\left(\Re(\zeta^k)\right)^2\right),\] where $\Im(\zeta^k)$ and $\Re(\zeta^k)$ denote the imaginary part and real part, respectively, of $\zeta^k$?",
     ["$2{,}024$", "$2{,}025$", "$2{,}026$", "$4{,}047$", "$4{,}048$"]),
    (r"""Six snooker balls, each of radius $1$, are stacked in a triangular pyramid with three layers (one ball on top, two in the middle, three on the bottom). The balls are assigned masses equal to the entries of Pascal's triangle read row by row: the top ball has mass $1$; the middle row has masses $1$ and $1$; the bottom row has masses $1, 2, 1$. So the six masses are $\{1, 1, 1, 1, 2, 1\}$.

A ball of mass $m$ requires exactly $m$ successful hits to fall into a pocket. A player takes repeated shots; each shot selects one of the six balls uniformly at random. If the chosen ball has not yet fallen, that shot counts as a hit on that ball; when a ball has received as many hits as its mass it falls and is removed. If a shot selects a ball that has already fallen, that shot has no effect. Shots continue until all balls have fallen.

Find the expected number of shots required to sink all six balls. Express the expectation in lowest terms as $\frac{a}{b}$ and find $a + b$.""",
     ["$67$", "$69$", "$217$", "$363$", "$2{,}025$"]),
    (r"For any positive integer $n$, let $d(n)$ denote the number of divisors of $n$. Define the function $s_k(n) = d(s_{k-1}(n))$, and let $s_0(n) = n$. For how many positive integers $n$ less than or equal to $100$ is \[\sum_{k=1}^{2024} s_k(n)\] an even number?",
     ["$28$", "$29$", "$30$", "$31$", "$32$"]),
    (r"In acute triangle $\triangle ABC$, let $D$ be the foot of the perpendicular from $A$ onto $BC$, let $H$ be the orthocenter of $\triangle ABC$, and let $M$ be the midpoint of $BC$. Suppose $\angle DHM = 60^\circ$ and $\angle DAM = 30^\circ$. If $DM = \sqrt3$, what is the radius of the circumcircle of $\triangle ABC$?",
     [r"$\sqrt3$", r"$2\sqrt2$", r"$2\sqrt3$", r"$\sqrt7$", r"$2\sqrt7$"]),
]

PREVIEW = [
    r"Prove that there are infinitely many prime numbers.",
    r"Prove that for all positive real numbers $a$ and $b$, \[\frac{a + b}{2} \ge \sqrt{ab},\] and determine exactly when equality holds.",
]

# --------------------------------------------------------------------------- LaTeX helpers
def read_group(s, i):
    """s[i] == '{'; return (content, index after the matching '}')."""
    depth, j = 0, i
    while j < len(s):
        c = s[j]
        if c == "\\":
            j += 2
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return s[i + 1:j], j + 1
        j += 1
    raise ValueError("unbalanced braces near: " + s[i:i + 60])


def strip_comments(s):
    lines = []
    for line in s.split("\n"):
        out, i = [], 0
        while i < len(line):
            if line[i] == "\\" and i + 1 < len(line):
                out.append(line[i:i + 2])
                i += 2
                continue
            if line[i] == "%":
                break
            out.append(line[i])
            i += 1
        lines.append("".join(out))
    return "\n".join(lines)


def strip_solutions(s):
    """Replace every \\ifsolutions A \\else B \\fi by B (or by nothing if there is no \\else)."""
    tok = re.compile(r"\\(ifsolutions|else|fi)(?![A-Za-z@])")
    out, i = [], 0
    while True:
        j = s.find("\\ifsolutions", i)
        if j < 0:
            out.append(s[i:])
            return "".join(out)
        out.append(s[i:j])
        depth, k, else_at = 1, j + len("\\ifsolutions"), None
        while depth:
            m = tok.search(s, k)
            if not m:
                raise ValueError("unbalanced \\ifsolutions")
            if m.group(1) == "ifsolutions":
                depth += 1
            elif m.group(1) == "else" and depth == 1:
                else_at = m.end()
            elif m.group(1) == "fi":
                depth -= 1
            k = m.end()
        out.append(s[else_at:m.start()] if else_at else "")
        i = m.end()


def body_of(tex):
    return tex.split("\\begin{document}", 1)[1].split("\\end{document}", 1)[0]


def problem_items(body):
    marks = list(re.finditer(r"\\item\[(\d+)\.\]", body))
    res = []
    for k, m in enumerate(marks):
        chunk = body[m.end():marks[k + 1].start()] if k + 1 < len(marks) else body[m.end():]
        depth = 0
        for e in re.finditer(r"\\(begin|end)\{(enumerate|itemize)\}", chunk):
            if e.group(1) == "begin":
                depth += 1
            elif depth == 0:
                chunk = chunk[:e.start()]
                break
            else:
                depth -= 1
        res.append((int(m.group(1)), chunk))
    return res


def extract_choices(s):
    m = re.search(r"\\choices\s*(?=\{)", s)
    if not m:
        return s, None
    i, args = m.end(), []
    for _ in range(5):
        while s[i].isspace():
            i += 1
        a, i = read_group(s, i)
        args.append(a)
    return s[:m.start()] + s[i:], args


def fig_preamble(tex):
    keep = []
    for line in tex.split("\\begin{document}")[0].split("\n"):
        t = line.strip()
        if re.match(r"\\(usetikzlibrary|definecolor|pgfplotsset)\b", t) or (
                re.match(r"\\(newcommand|renewcommand|DeclareMathOperator)\b", t) and t.count("{") == t.count("}")
                and "center" not in t and "\\par" not in t and "\\ifsolutions" not in t):
            keep.append(t)
    return "\n".join(re.sub(r"^\\newcommand", r"\\providecommand", k) for k in keep)


STANDALONE = r"""\documentclass[border=4pt]{standalone}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath,amssymb,amsfonts,mathtools,bm}
\usepackage{xcolor}
\usepackage{tikz}
\usetikzlibrary{calc}
\usepackage{pgfplots}
\pgfplotsset{compat=1.16}
%%PRE%%
\begin{document}
%%BODY%%
\end{document}
"""


def tikz_svg(code, preamble, out_path):
    key = hashlib.sha1((preamble + code).encode()).hexdigest()[:16]
    work = os.path.join(TMP, key)
    os.makedirs(work, exist_ok=True)
    pdf = os.path.join(work, "f.pdf")
    if not os.path.exists(pdf):
        open(os.path.join(work, "f.tex"), "w").write(STANDALONE.replace("%%PRE%%", preamble).replace("%%BODY%%", code))
        r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "f.tex"],
                           cwd=work, capture_output=True, text=True)
        if r.returncode != 0:
            REPORT["figfail"].append(out_path)
            return False
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    subprocess.run(["pdftocairo", "-svg", pdf, out_path], check=True)
    return True


# --------------------------------------------------------------------------- LaTeX -> HTML
MATH_ENVS = ["align", "align*", "equation", "equation*", "gather", "gather*", "multline", "multline*",
             "eqnarray", "eqnarray*", "alignat", "alignat*", "flalign", "flalign*"]
BLOCK_ENVS = "center|flushleft|flushright|minipage|quote|figure|itemize|enumerate|description|tabular"
ONE = {"textbf": ("<strong>", "</strong>"), "emph": ("<em>", "</em>"), "textit": ("<em>", "</em>"),
       "textsl": ("<em>", "</em>"), "underline": ("<u>", "</u>"), "textsc": ('<span class="sc">', "</span>"),
       "texttt": ("<code>", "</code>"), "text": ("", ""), "mbox": ("", ""), "textrm": ("", ""), "textsf": ("", ""),
       "textup": ("", ""), "textnormal": ("", ""), "textmd": ("", ""), "fbox": ('<span class="fbox">', "</span>"),
       "footnote": (" (", ")")}
SKIP1 = {"vspace", "hspace", "label", "phantom", "hphantom", "vphantom", "addvspace", "thispagestyle", "pagestyle"}
SKIP2 = {"setlength", "rule"}
ZERO = {"bigskip": "", "medskip": "", "smallskip": "", "noindent": "", "centering": "", "hfill": " ", "indent": "",
        "newpage": "", "clearpage": "", "small": "", "large": "", "Large": "", "LARGE": "", "huge": "", "Huge": "",
        "normalsize": "", "footnotesize": "", "scriptsize": "", "tiny": "", "bfseries": "", "itshape": "",
        "normalfont": "", "sffamily": "", "rmfamily": "", "protect": "", "relax": "", "leavevmode": "", "null": "",
        "nopagebreak": "", "pagebreak": "", "allowbreak": "", "raggedright": "", "par": " ", "newline": "<br>",
        "linebreak": "<br>", "ldots": "\u2026", "dots": "\u2026", "quad": "\u2002", "qquad": "\u2003", "S": "\u00a7",
        "textbullet": "\u2022", "textendash": "\u2013", "textemdash": "\u2014", "LaTeX": "LaTeX", "TeX": "TeX",
        "item": "", "today": "", "smallbreak": "", "medbreak": "", "bigbreak": ""}
SYM = {"\\": "<br>", ",": "\u2009", ";": "\u2009", ":": "\u2009", "!": "", " ": " ", "&": "&amp;", "%": "%",
       "$": "\\$", "#": "#", "_": "_", "{": "{", "}": "}", "-": "", "/": "", "'": "", '"': "", "`": ""}


class Conv:
    def __init__(self, test_id, preamble):
        self.math, self.blocks, self.test_id, self.preamble = [], [], test_id, preamble

    def mtok(self, t):
        self.math.append(t)
        return "\x01M%d\x02" % (len(self.math) - 1)

    def btok(self, h):
        self.blocks.append(h)
        return "\n\n\x01B%d\x02\n\n" % (len(self.blocks) - 1)

    def restore(self, s):
        for _ in range(8):
            s2 = re.sub(r"\x01M(\d+)\x02", lambda m: htmllib.escape(self.math[int(m.group(1))], quote=False), s)
            s2 = re.sub(r"\x01B(\d+)\x02", lambda m: self.blocks[int(m.group(1))], s2)
            if s2 == s:
                return s
            s = s2
        return s

    # -- math protection
    def protect_math(self, s):
        out, i, n = [], 0, len(s)
        env_re = re.compile(r"\\begin\{(" + "|".join(re.escape(e) for e in MATH_ENVS) + r")\}")
        while i < n:
            c = s[i]
            if c == "\\" and i + 1 < n:
                if s[i + 1] in "[(":
                    close = "\\]" if s[i + 1] == "[" else "\\)"
                    j = s.find(close, i + 2)
                    out.append(self.mtok(s[i:j + 2]))
                    i = j + 2
                    continue
                m = env_re.match(s, i)
                if m:
                    end = "\\end{" + m.group(1) + "}"
                    j = s.find(end, i)
                    out.append(self.mtok(s[i:j + len(end)]))
                    i = j + len(end)
                    continue
                out.append(s[i:i + 2])
                i += 2
                continue
            if c == "$":
                if s.startswith("$$", i):
                    j = s.find("$$", i + 2)
                    out.append(self.mtok(s[i:j + 2]))
                    i = j + 2
                    continue
                j = i + 1
                while j < n and s[j] != "$":
                    j += 2 if s[j] == "\\" else 1
                out.append(self.mtok(s[i:j + 1]))
                i = j + 1
                continue
            out.append(c)
            i += 1
        return "".join(out)

    # -- inline text
    def inline(self, s):
        out, i, n = [], 0, len(s)
        while i < n:
            c = s[i]
            if c == "\x01":
                j = s.index("\x02", i)
                out.append(s[i:j + 1])
                i = j + 1
                continue
            if c == "\\" and i + 1 < n:
                d = s[i + 1]
                if not d.isalpha():
                    out.append(SYM.get(d, ""))
                    i += 2
                    continue
                name = re.match(r"[A-Za-z@]+\*?", s[i + 1:]).group(0)
                i += 1 + len(name)
                base = name.rstrip("*")
                if base in ONE or base in SKIP1 or base in SKIP2 or base in ("textcolor", "href"):
                    while i < n and s[i] in " \t\n":
                        i += 1
                    if i < n and s[i] == "[":
                        i = s.index("]", i) + 1
                        while i < n and s[i] in " \t\n":
                            i += 1
                    if base in SKIP1 and i < n and s[i] == "{":
                        _, i = read_group(s, i)
                    elif base in SKIP2:
                        for _ in range(2):
                            while i < n and s[i] in " \t\n":
                                i += 1
                            if i < n and s[i] == "{":
                                _, i = read_group(s, i)
                    elif base in ("textcolor", "href"):
                        first, i = read_group(s, i)
                        while s[i] in " \t\n":
                            i += 1
                        g, i = read_group(s, i)
                        if base == "href":
                            out.append('<a href="%s" target="_blank" rel="noopener">%s</a>' % (htmllib.escape(first), self.inline(g)))
                        else:
                            out.append('<span class="tc">%s</span>' % self.inline(g))
                    elif base in ONE and i < n and s[i] == "{":
                        g, i = read_group(s, i)
                        a, b = ONE[base]
                        out.append(a + self.inline(g) + b)
                    continue
                if base in ZERO:
                    out.append(ZERO[base])
                    continue
                REPORT["unknown"][base] = REPORT["unknown"].get(base, 0) + 1
                continue
            if c == "~":
                out.append("\u00a0")
            elif c in "{}":
                pass
            elif c == "<":
                out.append("&lt;")
            elif c == ">":
                out.append("&gt;")
            elif c == "&":
                out.append("&amp;")
            elif s.startswith("---", i):
                out.append("\u2014")
                i += 3
                continue
            elif s.startswith("--", i):
                out.append("\u2013")
                i += 2
                continue
            elif s.startswith("``", i):
                out.append("\u201c")
                i += 2
                continue
            elif s.startswith("''", i):
                out.append("\u201d")
                i += 2
                continue
            elif c == "`":
                out.append("\u2018")
            elif c == "'":
                out.append("\u2019")
            else:
                out.append(c)
            i += 1
        return re.sub(r"[ \t\n]+", " ", "".join(out))

    # -- blocks
    def paragraphs(self, s):
        s = re.sub(r"\\par(?![A-Za-z@])", "\n\n", s)
        out = []
        for part in re.split(r"\n\s*\n", s):
            part = part.strip()
            if not part:
                continue
            if re.fullmatch(r"\x01B\d+\x02", part):
                out.append(part)
                continue
            txt = self.inline(part).strip()
            if txt:
                out.append("<p>%s</p>" % txt)
        return "\n".join(out)

    def environments(self, s):
        while True:
            m_end = re.search(r"\\end\{(" + BLOCK_ENVS + r")\}", s)
            if not m_end:
                return s
            env = m_end.group(1)
            begins = list(re.finditer(r"\\begin\{" + re.escape(env) + r"\}", s[:m_end.start()]))
            if not begins:
                s = s[:m_end.start()] + s[m_end.end():]
                continue
            b = begins[-1]
            inner = s[b.end():m_end.start()]
            s = s[:b.start()] + self.btok(self.render_env(env, inner)) + s[m_end.end():]

    def render_env(self, env, inner):
        if env in ("itemize", "enumerate", "description"):
            parts = re.split(r"\\item(?:\[[^\]]*\])?", inner)[1:]
            lis = "".join("<li>%s</li>" % self.inline(p).strip() for p in parts if p.strip())
            tag = "ol" if env == "enumerate" else "ul"
            return "<%s>%s</%s>" % (tag, lis, tag)
        if env == "tabular":
            inner = inner.lstrip()
            if inner.startswith("{"):
                _, k = read_group(inner, 0)
                inner = inner[k:]
            inner = re.sub(r"\\(hline|toprule|midrule|bottomrule)", "", inner)
            inner = re.sub(r"\\cline\{[^}]*\}", "", inner)
            rows = [r for r in re.split(r"\\\\", inner) if r.strip()]
            trs = "".join("<tr>%s</tr>" % "".join("<td>%s</td>" % self.inline(c).strip()
                                                  for c in re.split(r"(?<!\\)&", r)) for r in rows)
            return '<div class="tabwrap"><table class="tab">%s</table></div>' % trs
        if env == "minipage":
            inner = inner.lstrip()
            if inner.startswith("["):
                inner = inner[inner.index("]") + 1:].lstrip()
            if inner.startswith("{"):
                _, k = read_group(inner, 0)
                inner = inner[k:]
            return '<div class="mini">%s</div>' % self.paragraphs(inner)
        if env == "figure" and inner.lstrip().startswith("["):
            inner = inner.lstrip()
            inner = inner[inner.index("]") + 1:]
        cls = {"center": "c", "flushright": "r", "flushleft": "l", "quote": "q", "figure": "c"}[env]
        return '<div class="%s">%s</div>' % (cls, self.paragraphs(inner))

    def figures(self, s, n):
        count = [0]

        def rep(m):
            count[0] += 1
            rel = "assets/figs/%s/p%d-%d.svg" % (self.test_id, n, count[0])
            ok = tikz_svg(m.group(0), self.preamble, os.path.join(ROOT, rel))
            if not ok:
                return self.btok('<p class="figmissing">[Figure: see the problems PDF]</p>')
            return self.btok('<img class="fig" src="%s" alt="Figure for problem %d" loading="lazy">' % (rel, n))
        return re.sub(r"\\begin\{tikzpicture\}.*?\\end\{tikzpicture\}", rep, s, flags=re.S)

    def statement(self, tex, n):
        s = self.figures(tex, n)
        s = self.protect_math(s)
        s = self.environments(s)
        return self.restore(self.paragraphs(s)).strip()

    def fragment(self, tex):
        return self.restore(self.inline(self.protect_math(tex))).strip()


# --------------------------------------------------------------------------- build
def obfuscate(answers):
    raw = ",".join(answers)
    x = bytes(ord(ch) ^ ord(SALT[i % len(SALT)]) for i, ch in enumerate(raw))
    return base64.b64encode(x).decode()


def build_from_tex(t):
    src = open(os.path.join(ROOT, t["tex"]), encoding="utf-8").read()
    conv = Conv(t["id"], fig_preamble(src))
    body = strip_solutions(body_of(strip_comments(src)))
    problems = []
    for n, chunk in problem_items(body):
        chunk, choices = extract_choices(chunk)
        p = {"n": n, "html": conv.statement(chunk, n)}
        if choices:
            p["choices"] = [conv.fragment(c) for c in choices]
        problems.append(p)
    return problems


def mc_key_from_solutions(path):
    body = body_of(strip_comments(open(os.path.join(ROOT, path), encoding="utf-8").read()))
    key = []
    for n, chunk in problem_items(body):
        m = re.search(r"\\ansbox\{([A-E])\}", chunk) or re.search(r"\\boxed\{\s*\\textbf\{\(([A-E])\)\}", chunk)
        key.append(m.group(1) if m else "?")
    return key


def write_js(path, prefix, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(prefix + json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + ");\n")


def main():
    shutil.rmtree(os.path.join(ROOT, "assets", "figs"), ignore_errors=True)
    comps = {c["id"]: c for c in CATALOG["competitions"]}
    summary = []
    for t in TESTS:
        fmt = t.get("format", "mc")
        if t.get("builtin") == "armc":
            conv = Conv(t["id"], "")
            problems = []
            for n, (stmt, ch) in enumerate(ARMC, 1):
                problems.append({"n": n, "html": conv.statement(stmt, n), "choices": [conv.fragment(c) for c in ch]})
            key = ARMC_KEY
        else:
            problems = build_from_tex(t)
            key = t["key"].split(",") if fmt == "aime" else mc_key_from_solutions(t["sol"])
        assert len(problems) == len(key), (t["id"], len(problems), len(key))
        assert "?" not in key, (t["id"], key)
        if fmt == "aime":
            sections = [{"title": "Section I", "minutes": 90, "from": 1, "to": 8},
                        {"title": "Section II", "minutes": 90, "from": 9, "to": 15}]
            scoring = {"correct": 1, "max": len(problems)}
        else:
            sections = [{"title": t["title"], "minutes": 75, "from": 1, "to": len(problems)}]
            scoring = MC
        comp = comps[t["comp"]]
        data = {"id": t["id"], "title": t["title"], "comp": comp["short"], "compName": comp["name"], "format": fmt,
                "sections": sections, "scoring": scoring, "pdf": {"problems": t["pdf"][0], "solutions": t["pdf"][1]},
                "problems": problems, "key": obfuscate(key)}
        write_js(os.path.join(ROOT, "data", "tests", t["id"] + ".js"), "SSA.register(", data)
        track = next(tr for tr in comp["tracks"] if tr["id"] == t["track"])
        entry = {"id": t["id"], "label": t["title"], "year": t["year"], "version": t["version"], "format": fmt,
                 "questions": len(problems), "sections": sections, "scoring": scoring}
        if t.get("note"):
            entry["note"] = t["note"]
        track["tests"].append(entry)
        nfig = sum(p["html"].count('class="fig"') for p in problems)
        summary.append("%-16s %2d problems  %2d figures  key=%s" % (t["id"], len(problems), nfig, "".join(key) if fmt == "mc" else "aime"))

    # olympiad format preview
    conv = Conv("ssajmmo-preview", "")
    prev = {"id": "ssajmmo-preview", "title": "SSA(J)MMO format preview", "comp": "SSA(J)MMO",
            "compName": comps["ssajmmo"]["name"], "format": "olympiad",
            "sections": comps["ssajmmo"]["preview"]["sections"], "scoring": {"max": 0}, "pdf": None,
            "problems": [{"n": n, "html": conv.statement(s, n)} for n, s in enumerate(PREVIEW, 1)], "key": ""}
    write_js(os.path.join(ROOT, "data", "tests", "ssajmmo-preview.js"), "SSA.register(", prev)

    for c in CATALOG["competitions"]:
        for tr in c["tracks"]:
            tr["tests"].sort(key=lambda e: (-e["year"], e["version"]))
    write_js(os.path.join(ROOT, "data", "catalog.js"), "window.SSA_CATALOG = (", CATALOG)
    print("\n".join(summary))
    print("unknown LaTeX commands dropped:", REPORT["unknown"] or "none")
    print("figures that failed to compile:", REPORT["figfail"] or "none")


if __name__ == "__main__":
    main()
