#!/usr/bin/env python3
"""Turn a TikZ picture into an SVG for the Errata page.

    python3 tools/errata_fig.py path/to/figure.tex [name]

The .tex file can hold just a tikzpicture, or a whole document (its \\usetikzlibrary and
\\newcommand lines are kept). The picture is saved as assets/errata/<name>.svg, where <name>
defaults to the file's name, and the line to add to the entry in data/errata.js is printed.
Needs pdflatex and pdftocairo, just like tools/build_site.py.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_site as B


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    src = open(sys.argv[1], encoding="utf-8").read()
    name = sys.argv[2] if len(sys.argv) > 2 else os.path.splitext(os.path.basename(sys.argv[1]))[0]
    name = re.sub(r"[^A-Za-z0-9_-]+", "-", name)
    pics = re.findall(r"\\begin\{tikzpicture\}.*?\\end\{tikzpicture\}", src, re.S)
    if not pics:
        print("No tikzpicture found in", sys.argv[1])
        sys.exit(1)
    rel = "assets/errata/%s.svg" % name
    try:
        w = B.tikz_svg(pics[0], B.fig_preamble(src), os.path.join(B.ROOT, rel))
    except FileNotFoundError:
        print("This needs pdflatex and pdftocairo installed.")
        sys.exit(1)
    if w is False:
        print("pdflatex could not compile the picture. Check that it compiles on its own first.")
        sys.exit(1)
    px = int(round(min(B.FIG_MAX, max(B.FIG_MIN, w * 4 / 3 * B.FIG_SCALE)))) if w else 420
    print("Saved", rel)
    print('Add this to the entry in data/errata.js:  figure: "%s", width: %d' % (rel, px))


if __name__ == "__main__":
    main()
