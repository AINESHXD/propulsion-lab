"""Give every static file changed since a git revision a new ?v= token wherever a page or script names it.

    python scripts/bump_tokens.py <deployed revision> <token>

Static files are served as immutable, so an edited file whose token stays the same reaches nobody who has been here before.
Files that are new since that revision have never been cached and are left alone. Run scripts/build_pages.py afterwards.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main(rev: str, token: str) -> None:
    out = subprocess.run(["git", "diff", "--name-only", "--diff-filter=M", rev, "--", "app/static"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    names = [n.removeprefix("app/static/") for n in out.split() if not n.endswith(".html")]
    places = [p for d in ("app/static", "scripts/pages", "teardown") for p in (ROOT / d).rglob("*") if p.suffix in {".html", ".js", ".css", ".py"} and "node_modules" not in p.parts]
    for name in names:
        find = re.compile(rf"(/lab/{re.escape(name)}\?v=)[A-Za-z0-9.-]+")
        hits = 0
        for p in places:
            raw = p.read_bytes().decode("utf-8")
            new, n = find.subn(rf"\g<1>{token}", raw)
            if n:
                hits += n
                if new != raw:
                    p.write_bytes(new.encode("utf-8"))
        print(f"{hits:3} {name}" + ("" if hits else "  <- named nowhere with a token"))


if __name__ == "__main__":
    main(*sys.argv[1:3])
