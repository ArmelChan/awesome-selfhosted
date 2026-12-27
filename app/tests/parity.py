"""Runs career.py's checks on cases sent by parity.test.js. Reads JSON on stdin, writes JSON on stdout."""
import json
import re
import sys
from pathlib import Path

import yaml

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / ".claude/skills/hk-career-consultant/scripts"))
import career as c  # noqa: E402


def run(case):
    p, a, used, out = c.Profile(case["profile"]), c.Audit(), set(), {}
    jd, cv, iv = case.get("jd"), case.get("cv"), case.get("interview")
    c.check_profile(p, a)
    if jd:
        c.check_jd(jd, p, a)
        s = c.score(jd)
        out["score"] = [s["verdict"], s["must"], s["nice"]]
    if cv:
        used = c.check_cv(cv, p, jd, a) or set()
    if iv:
        c.check_interview(iv, p, jd, used, a)
        out["interview_md"] = c.interview_markdown(c.interview_blocks(iv, p, jd, used))
    if cv and cv.get("language", "en") in c.LABELS:
        blocks = c.cv_blocks(cv, p)
        c.check_leftovers(blocks, a)
        out["cv_md"] = c.cv_markdown(blocks)
        if cv.get("linkedin"):
            out["linkedin_md"] = c.linkedin_markdown(cv, p)
    out.update(rows=[list(r) for r in a.rows], used=sorted(used), blocks=[a.blocks(False), a.blocks(True)])
    return out


def typed(x):
    """Type and value, so that yes -> True and "yes" -> "yes" cannot pass for each other."""
    if isinstance(x, dict):
        return {k: typed(v) for k, v in x.items()}
    if isinstance(x, list):
        return [typed(v) for v in x]
    if x is None or isinstance(x, bool):
        return x
    if isinstance(x, (int, float)):
        return float(x)
    return re.sub(r"T.*", "", x.isoformat()) if hasattr(x, "isoformat") else x


req = json.load(sys.stdin)
json.dump({"cases": [run(x) for x in req["cases"]], "yaml": [typed(yaml.safe_load(t)) for t in req["yaml"]]}, sys.stdout)
