"""Write the reading pages of the site: one head, header and footer around the bodies in scripts/pages/.

    python scripts/build_pages.py            # write app/static/{validation,research,learn,documentation,changelog}.html

tests/test_pages.py fails when a written page is not what this file produces. The changelog and the list of sources are drawn
from app/data, so neither is typed twice.
"""

from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app import seo  # noqa: E402

STATIC = ROOT / "app" / "static"
BODIES = Path(__file__).resolve().parent / "pages"
NAV = [("Research", "/research/"), ("Validation", "/validation/"), ("Methodology", "/lab/methodology.html"), ("Case studies", "/lab/case-studies/"),
       ("Exercises", "/learn/"), ("Documentation", "/documentation/"), ("API", "/docs"), ("Changelog", "/changelog/")]
LABS = [("PropulsionLab", "/lab/", "Jet engines"), ("PistonLab", "/piston/", "Petrol and diesel engines"), ("ThrustLab", "/thrust/", "Rockets, in development")]
PAGES = {
    "validation": ("/validation/", "Validation and verification: how far off the engine models are | DAS LABS",
                   "Every comparison DAS LABS makes with measured and published engine data, for jet, piston and rocket models: errors, intervals, assumptions, sources and downloads."),
    "research": ("/research/", "Research library: datasets, sources and engine studies | DAS LABS",
                 "Compare your own measurements with a model, keep engine studies with their inputs and results, and see every dataset and source DAS LABS uses."),
    "learn": ("/learn/", "Engine thermodynamics exercises on live solvers | DAS LABS",
              "Guided exercises on jet, piston and rocket engines. Predict an answer, run the solver, and check your reasoning against the numbers it returns."),
    "documentation": ("/documentation/", "Documentation: links, project files, exports and API | DAS LABS",
                      "How to use the DAS LABS engine simulators: links to a chosen engine, project files, studies, exports, report PDFs, chart tools and the API."),
    "changelog": ("/changelog/", "Changelog: what changed in the models and the site | DAS LABS",
                  "Dated changes to the DAS LABS solvers, numerical methods, validation and pages, with the effect on results where there was one."),
}


def esc(s: object) -> str:
    return html.escape(str(s if s is not None else ""), quote=True)


def header(current: str) -> str:
    labs = "".join(f'<a href="{h}">{n}<small>{t}</small></a>' for n, h, t in LABS)
    links = "".join(f'<a href="{h}"{" aria-current=\"page\"" if h == current else ""}>{n}</a>' for n, h in NAV)
    return (f'<header class="site"><a href="/" aria-label="DAS LABS home"><img src="/lab/assets/das_labs_logo_dark.png?v=1" width="822" height="116" alt="DAS LABS" /></a>'
            f'<nav aria-label="Site"><details><summary>Laboratories</summary><div>{labs}</div></details>{links}</nav></header>')


FOOTER = ('<footer class="site-foot"><span>DAS LABS, by Ainesh Das</span><a href="https://www.linkedin.com/in/ainesh-das/" target="_blank" rel="noopener">LinkedIn</a>'
          '<a href="https://www.instagram.com/das.labs/" target="_blank" rel="noopener">Instagram</a><a href="/lab/privacy.html">Privacy</a></footer>')

CHECKED = {"read": "Read", "record": "Record confirmed, text not read", "named": "Not checked"}


def sources() -> str:
    """The reference registry as a table: what each source is used for and how far it has been checked."""

    rows = []
    for r in sorted(json.loads((ROOT / "app" / "data" / "references.json").read_text(encoding="utf-8"))["references"], key=lambda r: (("read", "record", "named").index(r["status"]), r["title"])):
        title = f'<a href="{esc(r["url"])}" target="_blank" rel="noopener">{esc(r["title"])}</a>' if r.get("url") else esc(r["title"])
        where = ", ".join(str(x) for x in (r.get("publication"), r.get("year"), r.get("section")) if x)
        labs = ", ".join({"propulsion": "PropulsionLab", "piston": "PistonLab", "thrust": "ThrustLab", "all": "All"}[x] for x in r["labs"])
        rows.append(f'<tr id="ref-{esc(r["id"])}" data-status="{r["status"]}"><th scope="row">{title}<br /><small class="faint">{esc(r.get("authors"))}. {esc(where)}</small></th>'
                    f'<td>{esc(r.get("used_for"))}</td><td>{labs}</td><td>{esc(r.get("classification"))}</td><td>{CHECKED[r["status"]]}</td></tr>')
    return "\n".join(rows)


def changelog() -> str:
    out = []
    for e in json.loads((ROOT / "app" / "data" / "changelog.json").read_text(encoding="utf-8")):
        parts = "".join(f"<h3>{esc(k)}</h3><ul>{''.join(f'<li>{esc(x)}</li>' for x in v)}</ul>" for k, v in e["changes"].items())
        state = "" if e.get("released", True) else ' <span class="faint">not yet released</span>'
        name = e["date"] if f'id="{e["date"]}"' not in "".join(out) else f'{e["date"]}-{len(out) + 1}'
        out.append(f'<section id="{name}"><h2><time datetime="{e["date"]}">{esc(e["shown"])}</time>{state}</h2><p class="dim">Solver {esc(e["solver"])}. {esc(e["title"])}</p>{parts}</section>')
    return "\n".join(out)


def build(key: str) -> str:
    path, title, description = PAGES[key]
    body = (BODIES / f"{key}.html").read_text(encoding="utf-8")
    body = re.sub(r"<!--fill:(\w+)-->", lambda m: {"sources": sources, "changelog": changelog}[m[1]](), body)
    head = seo.head_tags(path, title, description, "daslabs.jpg", jsonld={"@context": "https://schema.org", "@type": "WebPage", "name": title, "url": seo.SITE + path, "description": description,
                                                                       "isPartOf": {"@type": "WebSite", "name": "DAS LABS", "url": seo.SITE + "/"}, "author": seo.AUTHOR})
    m = re.match(r"\s*<!--(.*?)-->", body, re.S)  # extra stylesheets and scripts, one path to a line
    extra = [x.strip() for x in m[1].split("\n") if x.strip()] if m else []
    body = body[m.end():] if m else body
    css = "".join(f'\n    <link rel="stylesheet" href="{x}" />' for x in extra if ".css" in x)
    js = "".join(f'\n    <script src="{x}" defer></script>' for x in extra if ".js" in x)
    return f"""<!doctype html>
<html lang="en">
  <!-- Written by scripts/build_pages.py. Edit scripts/pages/{key}.html, not this file. -->
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#07090c" />
    {head}
    <link rel="stylesheet" href="/lab/ds/page.css?v=1" />{css}
    <script src="/lab/launch.js?v=20260606-launch" defer></script>{js}
    <link rel="icon" href="/lab/favicon.ico" sizes="any" />
    <link rel="apple-touch-icon" sizes="180x180" href="/lab/apple-touch-icon.png" />
  </head>
  <body>
    <a class="skip" href="#main">Skip to the content</a>
    {header(path)}
{body.strip(chr(10))}
    {FOOTER}
  </body>
</html>
"""


if __name__ == "__main__":
    for k in PAGES:
        (STATIC / f"{k}.html").write_text(build(k), encoding="utf-8", newline="\n")
        print(k)
