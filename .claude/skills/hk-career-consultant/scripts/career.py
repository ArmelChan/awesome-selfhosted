#!/usr/bin/env python3
"""HK career consultant toolchain: fact bank -> JD analysis -> CV -> interview pack.

Usage:
  career.py new <candidate_dir> [--job <slug>]   scaffold profile.yaml and a job folder
  career.py check <candidate_dir>/jobs/<slug>    validate and audit only
  career.py build <candidate_dir>/jobs/<slug>    audit, then write files to <job>/out/
  career.py privacy <path>                       scan for HKID / phone / email before sharing

A job folder holds cv.yaml and, optionally, jd.yaml and interview.yaml.
Exit code: 0 = no FAIL, 1 = at least one FAIL, 2 = unreadable input.
Needs: PyYAML, python-docx. Optional: LibreOffice (PDF), pypdf (page count).
"""
from __future__ import annotations

import argparse
import datetime as dt
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

import yaml

ASSETS = Path(__file__).resolve().parent.parent / "assets"

# --------------------------------------------------------------- word lists
LEAD_VERBS = {"led", "spearheaded", "orchestrated", "headed", "directed", "owned", "drove", "managed",
              "supervised", "championed", "pioneered", "architected"}
SOLE_VERBS = {"spearheaded", "headed", "owned", "pioneered", "directed"}
WEAK_OPENERS = ("responsible for", "in charge of", "duties include", "helped with", "worked on",
                "assisted in", "tasked with", "負責", "協助處理")
CLICHES = ("good communicator", "team player", "can-do attitude", "hard working", "hard-working", "hardworking",
           "self-starter", "results-driven", "result-driven", "results-oriented", "results-focused", "result-focused", "track record of success", "detail-oriented", "go-getter",
           "proven track record", "think outside the box", "dynamic professional", "passionate about",
           "seasoned professional", "leverage synergies", "積極主動", "勤奮好學", "具團隊精神")
FIRST_PERSON = re.compile(r"(?<![A-Za-z/&.])(?:I|I'm|I've|my|My|me|we|We|our|Our)(?![A-Za-z/&.'])|(?<!自)我們?")
HEDGE = re.compile(r"\b(?:approx(?:\.|imately)?|about|around|roughly|circa|estimated|nearly|over|c\.)|~|約|估算|大概", re.I)
VAGUE_MULTIPLES = re.compile(r"\b(?:doubled|tripled|halved|quadrupled|dozens|hundreds|thousands|significant(?:ly)?|"
                             r"substantial(?:ly)?|numerous|various)\b", re.I)
PLACEHOLDER = re.compile(r"\[[^\]]+\]")  # also catches template leftovers such as [Target Company Name]
YEARS_CLAIM = re.compile(r"(\d+)\s*\+?\s*years?['’]?(?:\s+of)?(?:\s+[\w&/-]+){0,4}\s+experience|(\d+)\s*年(?:以上)?[^，。]{0,12}經驗", re.I)
SENIOR_WORDS = ("Lead", "Manager", "Head", "Director", "Chief", "VP")
ACRONYMS = {"KAM": "Key Account Management", "SSSG": "Same-Store Sales Growth", "UPT": "Units Per Transaction",
            "ATV": "Average Transaction Value", "CRM": "Customer Relationship Management",
            "EPOS": "Electronic Point of Sale", "VM": "Visual Merchandising", "NPS": "Net Promoter Score"}

LABELS = {
    "en": {"summary": "PROFESSIONAL SUMMARY", "skills": "CORE SKILLS & SYSTEMS", "experience": "PROFESSIONAL EXPERIENCE",
           "projects": "SELECTED PROJECTS", "education": "EDUCATION & CERTIFICATIONS", "languages": "LANGUAGES",
           "present": "Present", "availability": "Availability", "colon": ": "},
    "zh": {"summary": "履歷摘要", "skills": "核心技能與系統", "experience": "工作經驗", "projects": "專案經驗",
           "education": "學歷及專業資格", "languages": "語言能力", "present": "現在", "availability": "可到職時間", "colon": "："},
}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


class InputError(Exception):
    """Input that cannot be read at all, as opposed to content that fails the audit."""


# ------------------------------------------------------------------ helpers
def load(path: Path) -> dict:
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise InputError(f"[MISSING DATA: {path}]")
    except yaml.YAMLError as e:
        raise InputError(f"YAML 格式錯誤 {path}: {e}")
    if not isinstance(data, dict):
        raise InputError(f"{path} 係空檔或者唔係 key: value 結構")
    return data


def flat(x) -> str:
    if isinstance(x, dict):
        return " ".join(flat(v) for v in x.values())
    if isinstance(x, (list, tuple)):
        return " ".join(flat(v) for v in x)
    return "" if x is None else str(x)


def tidy(s) -> str:
    """Undo YAML line folding, including the stray space it leaves after full-width punctuation."""
    return re.sub(r"(?<=[，。；：、！？」）]) ", "", " ".join(str(s or "").split()))


def squash(s: str) -> str:
    return re.sub(r"\s+", " ", s or "").strip().lower()


NUM = re.compile(r"(?<![A-Za-z\d.,])(\d[\d,]*(?:\.\d+)?)\s*(%|pp\b|percentage points?|percent|[KkMm](?![A-Za-z])|million|thousand|萬|億|千)?")
SCALE = {"k": 1e3, "thousand": 1e3, "千": 1e3, "m": 1e6, "million": 1e6, "萬": 1e4, "億": 1e8}


def numbers(text) -> dict:
    """{(value, unit): literal}. 'HK$1.2M' equals '1,200,000'; '12%' never equals '12'."""
    out = {}
    for m in NUM.finditer(PLACEHOLDER.sub(" ", str(text or ""))):
        raw, unit = m.group(1).rstrip(",").replace(",", ""), (m.group(2) or "").lower()
        kind = "%" if unit.startswith(("%", "p")) else ""
        out[(round(float(raw) * SCALE.get(unit, 1), 6), kind)] = m.group(0).strip()
    return out


def first_number(text):
    found = list(numbers(text))
    return found[0][0] if found else None


def has_term(term: str, text: str) -> bool:
    t = re.escape(term.strip().lower())
    if re.search(r"[a-z0-9]", term.lower()):
        return re.search(rf"(?<![a-z0-9]){t}(?![a-z0-9])", text.lower()) is not None
    return term.strip() in text


def month(value, default=None):
    """'2021-03' -> months since year 0. 'present' -> this month."""
    if value is None:
        return default
    if str(value).strip().lower() in ("present", "now", "current", "現在"):
        today = dt.date.today()
        return today.year * 12 + today.month - 1
    m = re.fullmatch(r"(\d{4})-(\d{1,2})(?:-\d{1,2})?", str(value).strip())
    if not m or not 1 <= int(m.group(2)) <= 12:
        raise InputError(f"日期 '{value}' 要用 YYYY-MM 或 present")
    return int(m.group(1)) * 12 + int(m.group(2)) - 1


def show_month(value, lang):
    if str(value).strip().lower() in ("present", "now", "current", "現在"):
        return LABELS[lang]["present"]
    n = month(value)
    # "2021年4月" mixes two fonts per date and came out of a PDF text extractor in the wrong order.
    return f"{n // 12}/{n % 12 + 1:02d}" if lang == "zh" else f"{MONTHS[n % 12]} {n // 12}"


def span(item, lang):
    if not item.get("start"):
        return show_month(item["end"], lang) if item.get("end") else ""
    return f"{show_month(item['start'], lang)} – {show_month(item.get('end', 'present'), lang)}"


def pick(item, key, lang):
    """Prefer <key>_zh for a Chinese CV; fall back to <key>."""
    return (item.get(f"{key}_zh") if lang == "zh" else None) or item.get(key) or ""


DATES = ("id", "start", "end")  # never a source for quoted figures: "2021-03" must not license a "3"


class Audit:
    def __init__(self):
        self.rows = []

    def fail(self, where, msg):
        self.rows.append(("FAIL", where, msg))

    def warn(self, where, msg):
        self.rows.append(("WARN", where, msg))

    @property
    def failed(self):
        return any(r[0] == "FAIL" for r in self.rows)

    def blocks(self, interview: bool):
        """Interview problems must not hold back a clean CV, and the other way round."""
        return any(r[0] == "FAIL" and not r[1].startswith("linkedin") and (r[1].startswith("interview") == interview or r[1].startswith(("profile", "fact", "role")))
                   for r in self.rows)

    def markdown(self):
        n = {k: sum(r[0] == k for r in self.rows) for k in ("FAIL", "WARN")}
        head = "未可出街" if n["FAIL"] else "可出街"
        out = [f"# 出街前檢查：{head}", "", f"FAIL {n['FAIL']} 項（必須修正）｜WARN {n['WARN']} 項（自行判斷）", ""]
        if self.rows:
            out += ["| 級別 | 位置 | 問題 |", "|---|---|---|"]
            out += [f"| {a} | {cell(b)} | {cell(c)} |" for a, b, c in sorted(self.rows, key=lambda r: r[0])]
        return "\n".join(out) + "\n"


def cell(x):
    return tidy(x).replace("|", "\\|")


# ------------------------------------------------------------- 1. fact bank
class Profile:
    def __init__(self, data):
        self.data = data
        self.index, self.dupes = {}, []
        for kind in ("roles", "projects", "facts", "education", "certifications", "languages", "skills"):
            for item in data.get(kind) or []:
                if not isinstance(item, dict):
                    raise InputError(f"profile.yaml {kind} 每項都要係 key: value")
                key = item.get("id")
                if key:
                    if key in self.index:
                        self.dupes.append(key)
                    self.index[key] = (kind, item)

    def get(self, key, *kinds):
        kind, item = self.index.get(key, (None, None))
        return item if item is not None and (not kinds or kind in kinds) else None

    def metrics(self, fact):
        return [m for m in fact.get("metrics") or [] if isinstance(m, dict)]

    def allowed(self, ids, spoken=False):
        """Numbers that may be quoted for these ids -> (allowed, estimated, confidential).

        spoken=True (interview answers) also allows figures that explain how a metric was measured.
        """
        ok, est, secret = {}, {}, {}
        for i in ids or []:
            kind, item = self.index.get(i, (None, None))
            if item is None:
                continue
            notes = () if spoken else ("evidence", "disputed")  # provenance notes are not claims
            ok.update(numbers(flat({k: v for k, v in item.items() if k not in DATES + ("metrics",) + notes})))
            if kind in ("roles", "projects"):  # calendar years of a cited job are safe to quote; month numbers are not
                ok.update({(float(str(item[k])[:4]), ""): str(item[k])[:4] for k in ("start", "end") if re.match(r"\d{4}-", str(item.get(k)))})
            parent = self.get(item.get("role"), "roles", "projects") if kind == "facts" else None
            if parent:
                ok.update(numbers(flat({k: v for k, v in parent.items() if k not in DATES})))
            for m in self.metrics(item):
                vals = numbers(flat([m.get("value"), m.get("from"), m.get("to")]))
                public = numbers(m.get("public_form"))
                if m.get("status") == "missing":
                    continue
                if m.get("confidential"):
                    secret.update({k: v for k, v in vals.items() if k not in public})
                else:
                    ok.update(vals)
                ok.update(public)
                ok.update(numbers(flat([m.get("period"), m.get("name"), m.get("basis") if spoken else None])))
                if m.get("status") == "estimated":
                    est.update({**vals, **public})
        return {k: v for k, v in ok.items() if k not in secret}, est, secret


def check_profile(p: Profile, a: Audit):
    d = p.data
    person = d.get("person") or {}
    for f in ("name", "phone", "email", "location"):
        if not person.get(f):
            a.fail("profile.person", f"[MISSING DATA: {f}]")
    if not person.get("linkedin"):
        a.warn("profile.person", "冇 LinkedIn；如有，補上並核對職銜同日期一致")
    for f in ("hkid", "age", "date_of_birth", "marital_status", "photo"):
        if person.get(f):
            a.fail("profile.person", f"移除 {f}：招聘階段唔需要，亦會帶入偏見")
    for k in p.dupes:
        a.fail("profile", f"ID 重複：{k}")
    for r in (d.get("roles") or []):
        for f in ("id", "title", "company", "start", "end"):
            if not r.get(f):
                a.fail(f"role {r.get('id', '?')}", f"[MISSING DATA: {f}]")
        if r.get("start") and r.get("end") and month(r["start"]) > month(r["end"]):
            a.fail(f"role {r.get('id')}", "開始日期遲過完結日期")
    for f in d.get("facts") or []:
        where = f"fact {f.get('id', '?')}"
        if not f.get("id"):
            a.fail(where, "[MISSING DATA: id]")
        if not p.get(f.get("role"), "roles", "projects"):
            a.fail(where, f"role '{f.get('role')}' 唔存在")
        if f.get("contribution") not in ("led", "co-led", "contributed", "supported"):
            a.fail(where, "[MISSING DATA: contribution]，要填 led / co-led / contributed / supported")
        if not f.get("action"):
            a.fail(where, "[MISSING DATA: action]")
        if f.get("disputed"):
            a.warn(where, f"文件互相矛盾，未確認前唔可以用：{f['disputed']}")
        for m in p.metrics(f):
            name = f"{where} · {m.get('name', '?')}"
            if m.get("status") not in ("verified", "estimated", "missing"):
                a.fail(name, "status 要填 verified / estimated / missing")
            if m.get("status") in ("verified", "estimated"):
                if not m.get("basis"):
                    a.fail(name, "[MISSING DATA: basis]，寫明數字點計、來自邊份紀錄")
                if m.get("value") in (None, ""):
                    a.fail(name, "[MISSING DATA: value]")
            if m.get("status") == "missing":
                a.warn(name, f"待補數：{m.get('ask') or m.get('name')}")
            if m.get("confidential") and not m.get("public_form"):
                a.warn(name, "機密數字冇 public_form，CV 同面試都唔會用得")
            check_math(m, name, a)
    explained = d.get("gaps") or []
    for start, end in find_gaps(d.get("roles") or []):
        if not any(month(g["start"]) <= start + 1 and month(g["end"]) >= end - 1 for g in explained):
            a.warn("profile.gaps", f"{fmt(start)} 至 {fmt(end)} 空窗期超過 6 個月，未有解釋")


def check_math(m, where, a):
    kind = m.get("kind")
    if not kind:
        return
    v, x, y = (first_number(m.get(k)) for k in ("value", "from", "to"))
    if None in (v, x, y) or (kind == "pct_change" and x == 0):
        a.fail(where, "填咗 kind 就要有 value / from / to，而且 from 唔可以係 0")
        return
    calc = abs(y - x) / x * 100 if kind == "pct_change" else abs(y - x) if kind == "pp" else None
    if calc is None:
        a.fail(where, "kind 只接受 pct_change 或 pp")
    elif abs(calc - v) > 1:
        a.fail(where, f"計數唔對：{x:g} → {y:g} 應為 {calc:.1f}，填咗 {v:g}")


def fmt(n):
    return f"{MONTHS[n % 12]} {n // 12}"


def intervals(roles):
    out = []
    for s, e in sorted((month(r["start"]), month(r["end"])) for r in roles if r.get("start") and r.get("end")):
        if out and s <= out[-1][1] + 1:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out


def find_gaps(roles):
    iv = intervals(roles)
    return [(a[1] + 1, b[0] - 1) for a, b in zip(iv, iv[1:]) if b[0] - a[1] - 1 > 6]


def years(roles):
    return sum(e - s + 1 for s, e in intervals(roles)) / 12


# --------------------------------------------------------------- 2. JD side
CREDIT = {"strong": 1.0, "partial": 0.5, "none": 0.0}
MATCH_ZH = {"strong": "符合", "partial": "部分符合", "none": "未符合"}


def check_jd(jd, p: Profile, a: Audit):
    text = squash(jd.get("text"))
    job = jd.get("job") or {}
    for f in ("company", "title"):
        if not job.get(f):
            a.fail("jd.job", f"[MISSING DATA: {f}]")
    if not text:
        a.fail("jd.text", "[MISSING DATA: JD 原文]")
    if not jd.get("requirements"):
        a.fail("jd.requirements", "未拆解任何要求")
    for q in jd.get("requirements") or []:
        where = f"jd {q.get('id', '?')}"
        if squash(q.get("quote")) not in text or not squash(q.get("quote")):
            a.fail(where, f"quote 喺 JD 原文搵唔到：「{q.get('quote')}」")
        if q.get("type") not in ("must", "nice"):
            a.fail(where, "type 要填 must / nice")
        if q.get("match") not in CREDIT:
            a.fail(where, "match 要填 strong / partial / none")
        refs = q.get("evidence") or []
        for r in refs:
            if r not in p.index:
                a.fail(where, f"證據 {r} 喺 profile 唔存在")
        if q.get("match") in ("strong", "partial") and not refs:
            a.fail(where, "話符合但冇引用證據")
        if q.get("match") in ("partial", "none") and not q.get("gap_plan"):
            a.warn(where, "有落差但冇 gap_plan")
        if q.get("min_years"):
            bad = [r for r in q.get("count_roles") or [] if not p.get(r, "roles")]
            if bad or not q.get("count_roles"):
                a.fail(where, f"min_years 要配合有效嘅 count_roles {bad or ''}")
                continue
            got = years([p.get(r, "roles") for r in q["count_roles"]])
            q["_years"] = got
            if got < float(q["min_years"]) and q.get("match") == "strong":
                a.fail(where, f"相關年資計得 {got:.1f} 年，未到 {q['min_years']} 年，唔可以標 strong")


def score(jd):
    reqs = jd.get("requirements") or []

    def cov(kind):
        rows = [q for q in reqs if q.get("type") == kind]
        total = sum(q.get("weight", 1) for q in rows)
        return sum(q.get("weight", 1) * CREDIT.get(q.get("match"), 0) for q in rows) / total if total else None

    must, nice = cov("must"), cov("nice")
    blockers = [q for q in reqs if q.get("blocker") and q.get("match") == "none"]
    if must is None:
        verdict = "資料不足"
    elif blockers or must < 0.5:
        verdict = "暫緩"
    elif must < 0.7 or any(q.get("type") == "must" and q.get("match") == "none" for q in reqs):
        verdict = "可申請，先補落差"
    else:
        verdict = "建議申請"
    return {"must": must, "nice": nice, "blockers": blockers, "verdict": verdict}


def keyword_rows(jd, exp_text, skill_text):
    for q in jd.get("requirements") or []:
        for k in q.get("keywords") or []:
            place = "經驗內文" if has_term(k, exp_text) else "只在技能欄" if has_term(k, skill_text) else "未出現"
            yield q, k, place


def jd_report(jd, cv, p, text):
    s = score(jd)
    job = jd.get("job") or {}

    def pct(x):
        return "不適用" if x is None else f"{x:.0%}"

    out = [f"# 職位分析：{job.get('title')}｜{job.get('company')}", "",
           f"**決定：{s['verdict']}**", "",
           f"- 必備要求覆蓋率：{pct(s['must'])}",
           f"- 加分要求覆蓋率：{pct(s['nice'])}",
           f"- 硬性障礙：{'、'.join(cell(q['quote']) for q in s['blockers']) or '無'}",
           "- 計法：符合 = 1，部分符合 = 0.5，未符合 = 0，再按 weight 加權。低過 50% 或有硬性障礙 = 暫緩；低過 70% 或有必備要求未符合 = 先補落差。門檻係起步值，未經實際申請結果校準。"]
    if jd.get("rationale"):
        out += ["", tidy(jd["rationale"])]
    if jd.get("problems"):
        out += ["", "## 公司請人想解決嘅問題", "", "| 判斷 | JD 依據 | 可信度 |", "|---|---|---|"]
        out += [f"| {cell(x.get('problem'))} | {cell(x.get('basis'))} | {cell(x.get('confidence'))} |" for x in jd["problems"]]
    out += ["", "## 要求對照", "", "| ID | JD 原文 | 類別 | 對照 | 證據 | 補救方法 |", "|---|---|---|---|---|---|"]
    order = {"none": 0, "partial": 1, "strong": 2}
    for q in sorted(jd.get("requirements") or [], key=lambda q: (q.get("type") != "must", order.get(q.get("match"), 0))):
        note = f"（計得 {q['_years']:.1f} 年）" if q.get("_years") else ""
        out.append(f"| {q.get('id')} | {cell(q.get('quote'))} | {'必備' if q.get('type') == 'must' else '加分'}"
                   f"{'・硬性' if q.get('blocker') else ''} | {MATCH_ZH.get(q.get('match'), '?')}{note} | "
                   f"{', '.join(q.get('evidence') or []) or '—'} | {cell(q.get('gap_plan')) or '—'} |")
    if cv:
        out += ["", "## 關鍵字覆蓋（以現時 CV 計）", "", "| 關鍵字 | 要求 | 位置 |", "|---|---|---|"]
        out += [f"| {cell(k)} | {q.get('id')} | {place} |" for q, k, place in keyword_rows(jd, *text)]
    if jd.get("unknowns"):
        out += ["", "## 申請前要問清楚", ""] + [f"- {x}" for x in jd["unknowns"]]
    return "\n".join(out) + "\n"


# --------------------------------------------------------------- 3. CV side
def trace(text, ids, p, a, where, extra=(), spoken=False):
    """Every number must exist in the cited facts; estimates need a hedge; confidential values never appear."""
    ok, est, secret = p.allowed(ids, spoken)
    extra = numbers(flat(list(extra)))
    for key, literal in numbers(text).items():
        if key in extra:
            continue
        if key in secret:
            a.fail(where, f"「{literal}」標咗機密，改用 public_form")
        elif key not in ok:
            a.fail(where, f"「{literal}」喺引用嘅事實 {ids or '（未引用）'} 搵唔到出處")
        elif key in est and not HEDGE.search(str(text)):
            a.fail(where, f"「{literal}」係估算，要加 approx. / 約")


def trace_claims(text, ids, p, a, where):
    """trace(), plus 'N years of experience' computed from the dates and 'N+' claims that overstate an exact figure."""
    text = str(text or "")
    total = years(p.data.get("roles") or [])
    for m in YEARS_CLAIM.finditer(text):
        if total < int(m.group(1) or m.group(2)):
            a.fail(where, f"「{m.group(0)}」：按 profile 日期只計得 {total:.1f} 年")
    text = YEARS_CLAIM.sub(" ", text)
    trace(text, ids, p, a, where)
    for m in re.finditer(r"\d[\d,.]*\s*(?:%|[KkMm](?![A-Za-z]))?\+", text):
        a.warn(where, f"「{m.group(0)}」：有實數就寫實數，唔好加「+」")


def language_checks(text, where, a, first_person_ok=False):
    low = text.lower()
    if not first_person_ok and (m := FIRST_PERSON.search(text)):
        a.fail(where, f"用咗第一人稱「{m.group(0)}」")
    for c in CLICHES:
        if c in low:
            a.fail(where, f"空泛字眼「{c}」，改寫事例或刪除")
    if PLACEHOLDER.search(text):
        a.fail(where, f"仲有待補數位：{PLACEHOLDER.search(text).group(0)}")
    if m := VAGUE_MULTIPLES.search(text):
        a.warn(where, f"「{m.group(0)}」冇數字支持，寫返實數或刪除")


def cv_text(cv, p=None):
    """(experience text, skills text). Project and role headers count as experience."""
    exp = [cv.get("summary")]
    for sec in ("experience", "projects"):
        for e in cv.get(sec) or []:
            exp += [b.get("text") for b in e.get("bullets") or []]
            if p and (r := p.get(e.get("ref"))):
                exp += [r.get("title"), r.get("title_market"), r.get("name"), r.get("context")]
    skills = [cv.get("skills")]
    if p:
        skills += [p.data.get(k) for k in ("education", "certifications", "languages")]
    return flat(exp), flat(skills)


def known_skills(p):
    return {squash(n): s for s in p.data.get("skills") or [] for n in [s.get("name")] + (s.get("aliases") or [])}


def check_linkedin(cv, p: Profile, a: Audit):
    li, where = cv["linkedin"], "linkedin"
    head, about, top = tidy(li.get("headline")), tidy(li.get("about")), li.get("top_skills") or []
    for name, text, limit in (("headline", head, 220), ("about", about, 2600)):
        if not text:
            a.fail(f"{where}.{name}", f"[MISSING DATA: {name}]")
        elif len(text) > limit:
            a.fail(f"{where}.{name}", f"{len(text)} 字元，上限 {limit}")
        language_checks(text, f"{where}.{name}", a, first_person_ok=True)
        trace_claims(text, li.get("facts") or [], p, a, f"{where}.{name}")
    held = " ".join(f"{r.get('title')} {r.get('title_market') or ''}" for r in p.data.get("roles") or [])
    for w in SENIOR_WORDS:
        if has_term(w, head) and not has_term(w, held):
            a.fail(f"{where}.headline", f"「{w}」唔係任何一份工嘅職銜；想申請嘅職位寫 Open to …，唔好當成現職")
    if len(top) > 5:
        a.fail(f"{where}.top_skills", f"{len(top)} 項，上限 5 項")
    for x in top:
        if squash(x) not in known_skills(p):
            a.fail(f"{where}.top_skills", f"「{x}」喺 profile.skills 冇紀錄")


def linkedin_markdown(cv, p):
    """Experience is generated from the same entries as the CV, so titles, dates and figures cannot drift apart."""
    li, out = cv["linkedin"], ["# LinkedIn 更新稿", "", "逐欄複製；Experience 同 CV 用同一份資料產生。", ""]
    out += [f"## Headline（{len(tidy(li.get('headline')))}/220）", "", tidy(li.get("headline")), "",
            f"## About（{len(tidy(li.get('about')))}/2600）", "", str(li.get("about") or "").strip(), "",
            "## Top skills", "", *[f"- {x}" for x in li.get("top_skills") or []], ""]
    keep = False
    lines = []
    for k, v in cv_blocks(cv, p):
        if k == "h1":
            keep = v in (LABELS[cv.get("language", "en")][x] for x in ("experience", "projects"))
        if keep:
            lines.append((k, v))
    return "\n".join(out) + cv_markdown(lines)


def check_cv(cv, p: Profile, jd, a: Audit):
    lang = cv.get("language", "en")
    if lang not in LABELS:
        a.fail("cv.language", "只接受 en / zh")
        return
    summary = str(cv.get("summary") or "").strip()
    if not summary:
        a.fail("cv.summary", "[MISSING DATA: summary]")
    size = len(re.findall(r"[\u4e00-\u9fff]", summary)) if lang == "zh" else len(summary.split())
    low, high = (80, 250) if lang == "zh" else (50, 150)
    if summary and not low <= size <= high:
        a.warn("cv.summary", f"{size} 字，建議 {low}–{high}")
    language_checks(summary, "cv.summary", a)
    trace_claims(summary, cv.get("summary_facts") or [], p, a, "cv.summary")

    openers, used = {}, set(cv.get("summary_facts") or [])
    listed = [e.get("ref") for e in cv.get("experience") or []]
    for r in p.data.get("roles") or []:
        if r.get("id") not in listed and not r.get("omit_reason"):
            a.warn("cv.experience", f"{r.get('id')} {r.get('title')} 冇列出；刻意省略就喺 profile 填 omit_reason")
    for sec, kind in (("experience", "roles"), ("projects", "projects")):
        for pos, e in enumerate(cv.get(sec) or []):
            ref, bullets = e.get("ref"), e.get("bullets") or []
            if not p.get(ref, kind):
                a.fail(f"cv.{sec}", f"ref '{ref}' 喺 profile.{kind} 唔存在")
                continue
            if sec == "experience" and (len(bullets) > 6 or (pos == 0 and len(bullets) < 4)):
                a.warn(f"cv {ref}", f"{len(bullets)} 點；最近一份 4–6 點，舊工可以少啲")
            for n, b in enumerate(bullets, 1):
                where, t, ids = f"cv {ref} #{n}", str(b.get("text") or ""), b.get("facts") or []
                used.update(ids)
                if not ids:
                    a.fail(where, "冇引用任何事實")
                for i in ids:
                    f = p.get(i, "facts")
                    if not f:
                        a.fail(where, f"事實 {i} 唔存在")
                        continue
                    if f.get("disputed"):
                        a.fail(where, f"{i} 未確認：{f['disputed']}")
                    if f.get("role") != ref:
                        a.fail(where, f"{i} 屬於 {f.get('role')}，唔可以擺喺 {ref}")
                    verb = re.sub(r"[^a-z-]", "", (t.split() or [""])[0].lower())
                    c = f.get("contribution")
                    if (c in ("contributed", "supported") and verb in LEAD_VERBS) or (c == "co-led" and verb in SOLE_VERBS):
                        a.fail(where, f"動詞 '{verb}' 誇大咗角色，{i} 紀錄係 {c}")
                trace_claims(t, ids, p, a, where)
                language_checks(t, where, a)
                if t.lower().startswith(WEAK_OPENERS):
                    a.fail(where, "職責式開頭，改用動詞 + 結果")
                if lang == "en":
                    if len(t.split()) > 35:
                        a.warn(where, f"{len(t.split())} 字，建議 35 字內")
                    verb = (t.split() or [""])[0].lower()
                    if verb in openers:
                        a.warn(where, f"開頭動詞 '{verb}' 同 {openers[verb]} 重複")
                    openers.setdefault(verb, where)
    known = known_skills(p)
    for g in cv.get("skills") or []:
        for item in g.get("items") or []:
            s = known.get(squash(item))
            if not s:
                a.fail("cv.skills", f"「{item}」喺 profile.skills 冇紀錄")
            elif not s.get("evidence"):
                a.warn("cv.skills", f"「{item}」冇事例支持，面試會被追問")
    if cv.get("linkedin"):
        check_linkedin(cv, p, a)
    exp, skl = cv_text(cv, p)
    full = f"{summary} {exp} {skl}"
    for short, long in ACRONYMS.items():
        if lang == "en" and has_term(short, full) and long.lower() not in full.lower():
            a.warn("cv", f"{short} 首次出現要寫全稱：{long} ({short})")
    if jd:
        for q, k, place in keyword_rows(jd, exp, skl):
            if q.get("match") == "none" and place != "未出現":
                a.fail("cv.keywords", f"「{k}」標咗未符合，但 CV 有寫（{place}）")
            elif q.get("match") != "none" and place != "經驗內文":
                a.warn("cv.keywords", f"「{k}」{place}（{q.get('id')}）")
    return used


def cv_blocks(cv, p: Profile):
    """One linear block list feeds both DOCX and Markdown, so the two can never differ."""
    lang = cv.get("language", "en")
    L, d, person = LABELS[lang], p.data, p.data.get("person") or {}
    out = [("name", pick(person, "name", lang))]
    out.append(("contact", " | ".join(str(person[k]) for k in ("phone", "email", "location", "linkedin") if person.get(k))))
    out += [("h1", L["summary"]), ("p", tidy(cv.get("summary")))]
    if cv.get("skills"):
        out.append(("h1", L["skills"]))
        out += [("kv", (g.get("group"), ", ".join(map(str, g.get("items") or [])))) for g in cv["skills"]]
    for sec, kind in (("experience", "roles"), ("projects", "projects")):
        entries = [(p.get(e.get("ref"), kind), e) for e in cv.get(sec) or []]
        entries = [(i, e) for i, e in entries if i]
        gaps = [(g, None) for g in d.get("gaps") or [] if g.get("show_in_cv")] if sec == "experience" else []
        if not entries:
            continue
        out.append(("h1", L[sec]))
        for item, e in sorted(entries + gaps, key=lambda x: (-month(x[0].get("end"), 0), -month(x[0].get("start"), 0))):
            if e is None:
                out.append(("h2", f"{pick(item, 'reason', lang)} | {span(item, lang)}"))
                continue
            title = pick(item, "title" if kind == "roles" else "name", lang)
            if item.get("title_market"):
                title += f" ({item['title_market']})"
            out.append(("h2", " | ".join(x for x in (title, pick(item, "company", lang)) if x)))
            out.append(("sub", " | ".join(x for x in (span(item, lang), pick(item, "context", lang)) if x)))
            out += [("bullet", tidy(b.get("text"))) for b in e.get("bullets") or []]
    edu = [" | ".join(x for x in (pick(e, "name", lang), pick(e, "institution", lang), str(e.get("year") or "")) if x)
           for k in ("education", "certifications") for e in d.get(k) or []]
    if edu:
        out += [("h1", L["education"])] + [("p", x) for x in edu]
    if d.get("languages"):
        out += [("h1", L["languages"]),
                ("p", ", ".join(f"{pick(x, 'name', lang)} ({pick(x, 'level', lang)})" for x in d["languages"]))]
    if cv.get("show_availability") and person.get("availability"):
        out.append(("p", f"{L['availability']}{L['colon']}{pick(person, 'availability', lang)}"))
    return out


def check_leftovers(blocks, a: Audit):
    """Names, employers and dates come from the profile, so bullets alone do not cover every placeholder."""
    seen = " ".join(r[2] for r in a.rows)  # summary and bullets are already reported in place
    for m in PLACEHOLDER.finditer(" ".join(flat(v) for _, v in blocks)):
        if m.group(0) not in seen:
            a.fail("cv", f"仲有待補資料：{m.group(0)}")
            seen += m.group(0)


def cv_markdown(blocks):
    fmt_ = {"name": "# {}\n", "contact": "{}\n", "h1": "\n## {}\n", "h2": "\n### {}\n", "sub": "{}\n", "p": "{}\n", "bullet": "- {}"}
    lines = [f"**{v[0]}:** {v[1]}\n" if k == "kv" else fmt_[k].format(v) for k, v in blocks]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)) + "\n"


# ------------------------------------------------------------------ writers
def new_doc(size=10.5):
    from docx import Document
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt, RGBColor

    doc = Document()
    s = doc.sections[0]
    s.page_width, s.page_height = Cm(21), Cm(29.7)
    s.left_margin = s.right_margin = Cm(1.9)
    s.top_margin = s.bottom_margin = Cm(1.6)
    for name, pt, before, after, bold in (("Normal", size, 0, 3, False), ("Title", 16, 0, 2, True), ("Heading 1", 11.5, 9, 3, True),
                                          ("Heading 2", size, 6, 1, True), ("Heading 3", size, 4, 1, True), ("List Bullet", size, 0, 2, False)):
        st = doc.styles[name]
        st.font.name, st.font.size, st.font.bold = "Arial", Pt(pt), bold
        st.font.italic = False
        st.font.color.rgb = RGBColor(0, 0, 0)
        fonts = st.element.get_or_add_rPr().get_or_add_rFonts()
        for attr in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme"):
            fonts.attrib.pop(qn(f"w:{attr}"), None)
        fonts.set(qn("w:eastAsia"), "Microsoft JhengHei")
        f = st.paragraph_format
        f.space_before, f.space_after, f.line_spacing = Pt(before), Pt(after), 1.05
        f.keep_with_next = name.startswith("Heading")
    # The default Title style draws a rule under the text; ATS-neutral, but not wanted.
    ppr = doc.styles["Title"].element.get_or_add_pPr()
    for b in ppr.findall(qn("w:pBdr")):
        ppr.remove(b)
    return doc


def add_text(par, text):
    from docx.enum.text import WD_COLOR_INDEX
    at = 0
    for m in PLACEHOLDER.finditer(text):
        par.add_run(text[at:m.start()])
        par.add_run(m.group(0)).font.highlight_color = WD_COLOR_INDEX.YELLOW
        at = m.end()
    par.add_run(text[at:])


def write_cv_docx(blocks, path, title):
    doc = new_doc()
    doc.core_properties.title, doc.core_properties.author = title, blocks[0][1]
    styles = {"name": "Title", "h1": "Heading 1", "h2": "Heading 2", "bullet": "List Bullet"}
    for k, v in blocks:
        par = doc.add_paragraph(style=styles.get(k, "Normal"))
        if k == "kv":
            par.add_run(f"{v[0]}: ").bold = True
            par.add_run(v[1])
        else:
            add_text(par, v)
        if k == "sub":
            par.paragraph_format.keep_with_next = True
    doc.save(path)


def to_pdf(docx: Path):
    exe = shutil.which("soffice") or shutil.which("libreoffice")
    if not exe:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        try:
            subprocess.run([exe, f"-env:UserInstallation=file://{tmp}/lo", "--headless", "--convert-to", "pdf",
                            "--outdir", tmp, str(docx)], check=True, capture_output=True, timeout=180)
            pdf = docx.with_suffix(".pdf")
            shutil.move(f"{tmp}/{docx.stem}.pdf", pdf)
        except (subprocess.SubprocessError, OSError):
            return None
    return pdf


def check_pdf(pdf, blocks, a: Audit):
    if not pdf:
        a.warn("pdf", "呢部機冇 LibreOffice，未出 PDF、未核對頁數；用 Word 另存 PDF 再數頁")
        return None
    try:
        from pypdf import PdfReader
    except ImportError:
        a.warn("pdf", "冇 pypdf，未核對頁數")
        return None
    pages = PdfReader(str(pdf)).pages
    if len(pages) > 2:
        a.fail("pdf", f"{len(pages)} 頁，中階 CV 上限 2 頁")
    # Machine readability: every block has to survive text extraction, in reading order.
    # NFKC folds the CJK radical code points that some PDF fonts substitute (U+2F49 for U+6708).
    text, at = re.sub(r"\s+", "", unicodedata.normalize("NFKC", "".join(x.extract_text() for x in pages))), 0
    for k, v in blocks:
        want = re.sub(r"\s+", "", unicodedata.normalize("NFKC", f"{v[0]}: {v[1]}" if k == "kv" else str(v)))
        pos = text.find(want, at)
        if pos < 0:
            a.warn("pdf", f"抽取文字時搵唔到或次序唔同：「{want[:40]}」")
        else:
            at = pos + len(want)
    return len(pages)


# --------------------------------------------------------- 4. interview pack
def check_interview(iv, p, jd, used, a: Audit):
    qs = iv.get("questions") or []
    if not qs:
        a.fail("interview", "未有題目")
    pitch = iv.get("pitch") or {}
    for k in ("en", "zh"):
        trace(pitch.get(k), pitch.get("facts") or [], p, a, f"interview pitch.{k}", spoken=True)
    covered_req, covered_fact = set(), set()
    reqs = {q.get("id"): q for q in (jd or {}).get("requirements") or []}
    for n, q in enumerate(qs, 1):
        where = f"interview {q.get('id', n)}"
        covered_req.update(q.get("requirements") or [])
        covered_fact.update(q.get("facts") or [])
        for i in q.get("facts") or []:
            if i not in p.index:
                a.fail(where, f"證據 {i} 唔存在")
        for r in q.get("requirements") or []:
            if r not in reqs:
                a.fail(where, f"JD 要求 {r} 唔存在")
        if not (q.get("answer_en") or q.get("answer_zh")):
            a.fail(where, "未有答案")
        for k in ("answer_en", "answer_zh"):
            trace(q.get(k), q.get("facts") or [], p, a, f"{where} {k}", q.get("allow_numbers") or [], spoken=True)
            if m := PLACEHOLDER.search(str(q.get(k) or "")):
                a.warn(where, f"待候選人補答：{m.group(0)}")
    for r, q in reqs.items():
        if q.get("type") == "must" and r not in covered_req:
            a.warn("interview", f"必備要求 {r} 冇題目：{q.get('quote')}")
    for i in sorted(used or []):
        f = p.get(i, "facts")
        if f and any(m.get("status") != "missing" for m in p.metrics(f)) and i not in covered_fact:
            a.warn("interview", f"CV 用咗 {i} 嘅數字，但冇題目練過")


def number_defence(p, used):
    rows = []
    for i in sorted(used or []):
        for m in p.metrics(p.get(i, "facts") or {}):
            if m.get("status") == "missing":
                continue
            shown = m.get("public_form") if m.get("confidential") else m.get("value")
            if not shown:
                continue
            calc = f"{m['from']} → {m['to']}" if m.get("from") and m.get("to") and not m.get("confidential") else ""
            state = {"verified": "有紀錄可查", "estimated": "估算，要講明"}[m["status"]] if m.get("status") in ("verified", "estimated") else "?"
            rows.append([i, m.get("name"), shown, calc or "—", m.get("basis"), state + ("；原數機密，唔好講" if m.get("confidential") else "")])
    return rows


def interview_blocks(iv, p, jd, used):
    job = (jd or {}).get("job") or {}
    out = [("name", f"面試準備：{job.get('title', '通用')}{'｜' + job['company'] if job.get('company') else ''}")]
    pitch = iv.get("pitch") or {}
    out.append(("h1", "一分鐘自我介紹"))
    out += [("lab", (lab, pitch[k])) for k, lab in (("en", "EN"), ("zh", "廣東話")) if pitch.get(k)]
    defence = number_defence(p, used)
    if defence:
        out += [("h1", "CV 數字答辯表"), ("p", "CV 上每個數字都要答得出點計、來自邊度。"),
                ("table", (["事實", "指標", "CV 講法", "前後", "計法及來源", "狀態"], defence))]
    gaps = [q for q in (jd or {}).get("requirements") or [] if q.get("match") in ("partial", "none")]
    if gaps:
        out += [("h1", "落差應對"), ("table", (["JD 要求", "現況", "應對"],
                [[q.get("quote"), MATCH_ZH[q["match"]], q.get("gap_plan") or "[MISSING DATA: gap_plan]"] for q in gaps]))]
    out.append(("h1", "題目及答案"))
    for n, q in enumerate(iv.get("questions") or [], 1):
        out.append(("h2", f"{n}. {q.get('q_en') or q.get('q_zh')}"))
        for k, lab in (("q_zh", "中文問法"), ("why", "考官想知"), ("answer_en", "EN 答案"), ("answer_zh", "廣東話答案"), ("avoid", "避免")):
            if q.get(k) and not (k == "q_zh" and not q.get("q_en")):
                out.append(("lab", (lab, q[k])))
        if q.get("followups"):
            out.append(("lab", ("追問", "")))
            out += [("bullet", x) for x in q["followups"]]
        refs = (q.get("requirements") or []) + (q.get("facts") or [])
        if refs:
            out.append(("lab", ("依據", ", ".join(refs))))
    if iv.get("case_task"):
        out += [("h1", "實戰題"), ("p", tidy(iv["case_task"].get("brief")))]
        out += [("bullet", x) for x in iv["case_task"].get("rubric") or []]
    if iv.get("ask_them"):
        out += [("h1", "反問對方")] + [("bullet", f"{x.get('q')}（{x.get('why')}）") for x in iv["ask_them"]]
    if iv.get("logistics"):
        out += [("h1", "人工、通知期及文件")] + [("bullet", x) for x in iv["logistics"]]
    return out


def interview_markdown(blocks):
    out = []
    for k, v in blocks:
        if k == "table":
            head, rows = v
            out += ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
            out += ["| " + " | ".join(cell(c) for c in r) + " |" for r in rows] + [""]
        elif k == "lab":
            out.append(f"**{v[0]}：** {tidy(v[1])}\n")
        else:
            out.append({"name": "# {}\n", "h1": "\n## {}\n", "h2": "\n### {}\n", "p": "{}\n", "bullet": "- {}"}[k].format(v))
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)) + "\n"


def write_interview_docx(blocks, path):
    from docx.shared import Cm, Pt
    doc = new_doc(10)
    for k, v in blocks:
        if k == "table":
            head, rows = v
            t = doc.add_table(rows=1, cols=len(head), style="Table Grid")
            t.autofit = False
            widths = [1.2, 3.2, 2.8, 3.2, 4.3, 2.5] if len(head) == 6 else [5.6, 2.2, 9.4]
            for col, w in zip(t.columns, widths):
                col.width = Cm(w)
            for r, vals in enumerate([head] + rows):
                cells = t.rows[0].cells if r == 0 else t.add_row().cells
                for c, x, w in zip(cells, vals, widths):
                    c.width = Cm(w)
                    pf = c.paragraphs[0].paragraph_format
                    pf.line_spacing, pf.space_before = 1.0, Pt(3)
                    run = c.paragraphs[0].add_run(tidy(x) or "—")
                    run.font.size, run.bold = Pt(8.5), r == 0
            doc.add_paragraph()
        elif k == "lab":
            par = doc.add_paragraph()
            par.add_run(f"{v[0]}：").bold = True
            add_text(par, tidy(v[1]))
        else:
            add_text(doc.add_paragraph(style={"name": "Title", "h1": "Heading 1", "h2": "Heading 2",
                                              "bullet": "List Bullet"}.get(k, "Normal")), str(v))
    doc.save(path)


# ----------------------------------------------------------------- commands
def slug(s):
    return re.sub(r"[^\w]+", "_", str(s or "").strip()).strip("_")


def run(job: Path, write: bool) -> int:
    profile = job.parent.parent / "profile.yaml"
    p, a = Profile(load(profile)), Audit()
    jd = load(job / "jd.yaml") if (job / "jd.yaml").exists() else None
    cv = load(job / "cv.yaml") if (job / "cv.yaml").exists() else None
    iv = load(job / "interview.yaml") if (job / "interview.yaml").exists() else None
    if not (jd or cv):
        raise InputError(f"{job} 冇 jd.yaml 亦冇 cv.yaml")
    check_profile(p, a)
    used = set()
    if jd:
        check_jd(jd, p, a)
    if cv:
        used = check_cv(cv, p, jd, a) or set()
    if iv:
        check_interview(iv, p, jd, used, a)

    out, made = job / "out", []
    if write:
        out.mkdir(exist_ok=True)
    if cv and cv.get("language", "en") in LABELS:
        blocks = cv_blocks(cv, p)
        check_leftovers(blocks, a)
        name = "_".join(x for x in (slug(PLACEHOLDER.sub("", str((p.data.get("person") or {}).get("name") or ""))) or "CV", slug(cv.get("target_role"))) if x) or "CV"
        with tempfile.TemporaryDirectory() as tmp:
            docx = Path(tmp) / f"{name}.docx"
            write_cv_docx(blocks, docx, f"{blocks[0][1]} - {cv.get('target_role', 'CV')}")
            pdf = to_pdf(docx)
            pages = check_pdf(pdf, blocks, a)
            if write:
                # A CV that fails the audit is only ever saved under a DRAFT_ name.
                for old in (f"{pre}{name}{ext}" for pre in ("", "DRAFT_") for ext in (".docx", ".pdf", ".md")):
                    (out / old).unlink(missing_ok=True)
                stem = f"{'DRAFT_' if a.blocks(False) else ''}{name}"
                for src in filter(None, (docx, pdf)):
                    shutil.copy(src, out / f"{stem}{src.suffix}")
                    made.append(out / f"{stem}{src.suffix}")
                (out / f"{stem}.md").write_text(cv_markdown(blocks), encoding="utf-8")
                made.append(out / f"{stem}.md")
                for old in ("linkedin.md", "DRAFT_linkedin.md"):
                    (out / old).unlink(missing_ok=True)
                if cv.get("linkedin"):
                    bad = a.blocks(False) or any(x[0] == "FAIL" and x[1].startswith("linkedin") for x in a.rows)
                    made.append(out / f"{'DRAFT_' if bad else ''}linkedin.md")
                    made[-1].write_text(linkedin_markdown(cv, p), encoding="utf-8")
        print(f"CV 頁數：{pages or '未核對'}")
    if write:
        if jd:
            (out / "jd_analysis.md").write_text(jd_report(jd, cv, p, cv_text(cv, p) if cv else None), encoding="utf-8")
            made.append(out / "jd_analysis.md")
        if iv:
            b = interview_blocks(iv, p, jd, used)
            for old in ("interview_pack", "DRAFT_interview_pack"):
                for ext in (".md", ".docx"):
                    (out / f"{old}{ext}").unlink(missing_ok=True)
            stem = f"{'DRAFT_' if a.blocks(True) else ''}interview_pack"
            (out / f"{stem}.md").write_text(interview_markdown(b), encoding="utf-8")
            write_interview_docx(b, out / f"{stem}.docx")
            made += [out / f"{stem}.md", out / f"{stem}.docx"]
        (out / "audit.md").write_text(a.markdown(), encoding="utf-8")
        made.append(out / "audit.md")
    if jd:
        s = score(jd)
        print(f"職位決定：{s['verdict']}｜必備覆蓋 {'不適用' if s['must'] is None else format(s['must'], '.0%')}")
    print(a.markdown())
    for f in made:
        print(f"已輸出 {f}")
    return int(a.failed)


def new(root: Path, slug_: str) -> int:
    job = root / "jobs" / slug_
    job.mkdir(parents=True, exist_ok=True)
    for src, dst in (("profile", root), ("jd", job), ("cv", job), ("interview", job)):
        target = dst / f"{src}.yaml"
        if target.exists():
            print(f"保留現有 {target}")
        else:
            shutil.copy(ASSETS / f"{src}.template.yaml", target)
            print(f"已建立 {target}")
    return 0


PRIVATE = {
    "HKID": re.compile(r"(?<![A-Za-z0-9])[A-Z]{1,2}\d{6}\s?\(?[0-9A]\)?(?![A-Za-z0-9])"),
    "香港電話": re.compile(r"(?<!\d)(?:\+?852[\s-]?)?[2-9]\d{3}[\s-]?\d{4}(?!\d)"),
    "電郵": re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"),
}


def privacy(path: Path) -> int:
    """Text files only. Reserved example.* addresses and 0000-ended demo numbers are ignored."""
    if not path.exists():
        raise InputError(f"[MISSING DATA: {path}]")
    hits, skipped = 0, []
    for f in sorted([path] if path.is_file() else [x for x in path.rglob("*") if x.is_file()]):
        try:
            lines = f.read_text(encoding="utf-8").splitlines()
        except UnicodeDecodeError:
            skipped.append(f)
            continue
        for n, line in enumerate(lines, 1):
            for kind, rx in PRIVATE.items():
                for m in rx.finditer(line):
                    if re.search(r"@(?:[\w-]+\.)*example\.(?:com|org|net)$|0000$", m.group(0)):
                        continue
                    hits += 1
                    print(f"{f}:{n} {kind}")
    for f in skipped:
        print(f"未掃描（非文字檔）{f}")
    print(f"個人資料命中：{hits}；未掃描檔案：{len(skipped)}")
    return int(hits > 0)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["new", "check", "build", "privacy"])
    ap.add_argument("path", type=Path)
    ap.add_argument("--job", default="master")
    x = ap.parse_args(argv)
    try:
        if x.command == "new":
            return new(x.path, x.job)
        if x.command == "privacy":
            return privacy(x.path)
        return run(x.path.resolve(), x.command == "build")
    except InputError as e:
        print(e, file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
