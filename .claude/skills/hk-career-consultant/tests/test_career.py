"""Each test plants one defect in the demo case and expects the matching check to catch it."""
import shutil
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import career  # noqa: E402

DEMO = ROOT / "examples" / "demo-sales-ops"


@pytest.fixture(autouse=True)
def no_libreoffice(monkeypatch, request):
    if "pdf" not in request.keywords:
        monkeypatch.setattr(career, "to_pdf", lambda docx: None)


@pytest.fixture
def case(tmp_path):
    shutil.copytree(DEMO, tmp_path / "c", ignore=shutil.ignore_patterns("out"))
    return tmp_path / "c"


def job(case):
    return case / "jobs" / "sales-ops-am"


def edit(path, change):
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    change(data)
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")


def bullet(case, text, n=0, role=0):
    edit(job(case) / "cv.yaml", lambda d: d["experience"][role]["bullets"][n].update(text=text))


def result(case, capsys, command="check"):
    code = career.main([command, str(job(case))])
    return code, capsys.readouterr().out


def expect_fail(case, capsys, fragment):
    code, out = result(case, capsys)
    assert code == 1
    assert any("FAIL" in line and fragment in line for line in out.splitlines()), out


def test_demo_is_clean(case, capsys):
    code, out = result(case, capsys)
    assert code == 0, out
    assert "可申請，先補落差" in out


@pytest.mark.parametrize("text, fragment", [
    ("Cut month-end closing time by 60% with Excel VBA", "60%"),
    ("Grew promoted SKU sales to HK$14.2M with Excel VBA", "14.2"),
    ("Responsible for month-end closing in Excel VBA", "職責式開頭"),
    ("Built my Excel VBA macros for month-end closing", "第一人稱"),
    ("Built Excel VBA macros as a results-driven analyst", "results-driven"),
    ("Built Excel VBA macros as a results-focused analyst", "results-focused"),
    ("Built Excel VBA macros for [Target Company Name]", "待補數位"),
    ("Cut closing time by [INSERT METRIC: %] with Excel VBA", "待補數位"),
    ("Built Excel VBA macros feeding Power BI dashboards", "Power BI"),
])
def test_bad_bullet_is_caught(case, capsys, text, fragment):
    bullet(case, text)
    expect_fail(case, capsys, fragment)


def test_confidential_figure_is_named_as_such(case, capsys):
    bullet(case, "Grew promoted SKU sales to HK$14,200,000 by reallocating 24 promoters", n=1)
    expect_fail(case, capsys, "機密")


def test_estimate_needs_hedge(case, capsys):
    bullet(case, "Reduced out-of-stock cases by 25% with a weekly inventory control alert", n=2)
    expect_fail(case, capsys, "估算")


def test_support_role_cannot_claim_lead(case, capsys):
    bullet(case, "Led an ERP migration", n=3)
    expect_fail(case, capsys, "誇大")


def test_start_month_does_not_license_a_number(case, capsys):
    bullet(case, "Supervised 7 merchandisers and won 07 awards, 3 of them regional", role=1)
    expect_fail(case, capsys, "「3」")


def test_cited_job_licenses_its_years_but_not_months(case, capsys):
    q = {"facts": ["R2"], "answer_en": "I left in 2021.", "answer_zh": ""}
    edit(job(case) / "interview.yaml", lambda d: d["questions"][3].update(q))
    assert result(case, capsys)[0] == 0
    edit(job(case) / "interview.yaml", lambda d: d["questions"][3].update(answer_en="I led 3 regions until 2021."))
    expect_fail(case, capsys, "「3」")


def test_fact_cannot_move_between_roles(case, capsys):
    edit(job(case) / "cv.yaml", lambda d: d["experience"][1]["bullets"][0].update(facts=["F01"]))
    expect_fail(case, capsys, "屬於 R1")


def test_unlisted_skill(case, capsys):
    edit(job(case) / "cv.yaml", lambda d: d["skills"][1]["items"].append("Tableau"))
    expect_fail(case, capsys, "Tableau")


def test_metric_arithmetic(case, capsys):
    edit(case / "profile.yaml", lambda d: d["facts"][0]["metrics"][0].update(value="55%"))
    expect_fail(case, capsys, "計數唔對")


def test_jd_quote_must_be_verbatim(case, capsys):
    edit(job(case) / "jd.yaml", lambda d: d["requirements"][3].update(quote="Expert in Power BI"))
    expect_fail(case, capsys, "搵唔到")


def test_years_are_computed(case, capsys):
    edit(job(case) / "jd.yaml", lambda d: d["requirements"][1].update(count_roles=["R2"]))
    expect_fail(case, capsys, "2.8 年")


def test_overlapping_roles_counted_once():
    roles = [{"start": "2020-01", "end": "2020-12"}, {"start": "2020-07", "end": "2021-06"}]
    assert career.years(roles) == 1.5


def test_blocker_means_hold(case, capsys):
    edit(job(case) / "jd.yaml", lambda d: d["requirements"][6].update(match="none", gap_plan="x"))
    assert "暫緩" in result(case, capsys)[1]


def test_interview_answer_is_traced_too(case, capsys):
    edit(job(case) / "interview.yaml", lambda d: d["questions"][3].update(answer_en="I supervised 15 merchandisers."))
    expect_fail(case, capsys, "「15」")


def test_gap_is_flagged_until_explained(case, capsys):
    edit(case / "profile.yaml", lambda d: d["roles"][1].update(end="2020-01"))
    assert "空窗期" in result(case, capsys)[1]
    edit(case / "profile.yaml", lambda d: d.update(gaps=[{"start": "2020-02", "end": "2021-03", "reason": "Study"}]))
    assert "空窗期" not in result(case, capsys)[1]


def test_failed_cv_is_only_saved_as_draft(case, capsys):
    assert result(case, capsys, "build")[0] == 0
    out = job(case) / "out"
    assert (out / "Sam_Demo_Assistant_Sales_Operations_Manager.docx").exists()
    bullet(case, "Cut closing time by 99% with Excel VBA")
    assert result(case, capsys, "build")[0] == 1
    assert [f.name for f in out.glob("*Sam_Demo*.docx")] == ["DRAFT_Sam_Demo_Assistant_Sales_Operations_Manager.docx"]
    assert (out / "interview_pack.docx").exists()


def test_secret_never_reaches_any_output(case, capsys):
    result(case, capsys, "build")
    for f in (job(case) / "out").glob("*.md"):
        assert "14.2" not in f.read_text(encoding="utf-8")


def test_template_scaffold_does_not_overwrite(tmp_path, capsys):
    root = tmp_path / "new"
    assert career.main(["new", str(root)]) == 0
    (root / "profile.yaml").write_text("person: {name: Kept}", encoding="utf-8")
    assert career.main(["new", str(root)]) == 0
    assert "Kept" in (root / "profile.yaml").read_text(encoding="utf-8")
    assert career.main(["check", str(root / "jobs" / "master")]) == 1


@pytest.mark.parametrize("text, hits", [("A123456(7)", 1), ("9123 4567", 1), ("a.b@gmail.com", 1),
                                        ("sam@example.com +852 5550 0000", 0), ("HK$12,000,000 in 2024", 0)])
def test_privacy_scan(tmp_path, capsys, text, hits):
    (tmp_path / "x.txt").write_text(text, encoding="utf-8")
    assert career.main(["privacy", str(tmp_path)]) == int(hits > 0)


def test_number_units():
    assert career.numbers("HK$1.2M").keys() == career.numbers("1,200,000").keys() == career.numbers("120萬").keys()
    assert career.numbers("12%").keys() != career.numbers("12").keys()
    assert not career.numbers("B2B in Q4")


def test_disputed_fact_cannot_be_used(case, capsys):
    edit(case / "profile.yaml", lambda d: d["facts"][5].update(disputed="two CVs name different employers"))
    expect_fail(case, capsys, "two CVs name different employers")


def test_placeholder_employer_blocks_final_cv(case, capsys):
    edit(case / "profile.yaml", lambda d: d["roles"][0].update(company="[MISSING DATA: employer]"))
    expect_fail(case, capsys, "employer")


def test_placeholder_language_level_blocks_final_cv(case, capsys):
    edit(case / "profile.yaml", lambda d: d["languages"][1].update(level="[MISSING DATA: level]"))
    expect_fail(case, capsys, "MISSING DATA: level")


def test_number_in_a_provenance_note_is_not_a_source(case, capsys):
    edit(case / "profile.yaml", lambda d: d["facts"][4].update(evidence="see file 77"))
    bullet(case, "Ran daily price and promotion checks across 77 channels", n=4)
    expect_fail(case, capsys, "「77」")


def test_years_claim_is_computed_from_dates(case, capsys):
    ok = "Sales operations specialist with 8+ years of experience."
    edit(job(case) / "cv.yaml", lambda d: d.update(summary=ok))
    assert result(case, capsys)[0] == 0
    edit(job(case) / "cv.yaml", lambda d: d.update(summary=ok.replace("8+", "15+")))
    expect_fail(case, capsys, "15+ years")


def test_plus_sign_on_exact_figure_warns(case, capsys):
    bullet(case, "Cut month-end closing time by 40%+ with Excel VBA macros")
    code, out = result(case, capsys)
    assert code == 0 and "40%+" in out


@pytest.mark.parametrize("change, fragment", [
    ({"headline": "Sales Operations Lead | Hong Kong"}, "Lead"),
    ({"headline": "x" * 221}, "上限 220"),
    ({"about": "I grew sales by 77%."}, "77%"),
    ({"top_skills": ["Power BI"]}, "Power BI"),
])
def test_linkedin_checks(case, capsys, change, fragment):
    edit(job(case) / "cv.yaml", lambda d: d["linkedin"].update(change))
    expect_fail(case, capsys, fragment)


def test_linkedin_experience_matches_cv_and_failure_keeps_cv_final(case, capsys):
    assert result(case, capsys, "build")[0] == 0
    out = job(case) / "out"
    cv_md = (out / "Sam_Demo_Assistant_Sales_Operations_Manager.md").read_text(encoding="utf-8")
    li = (out / "linkedin.md").read_text(encoding="utf-8")
    wanted = [x for x in cv_md.splitlines() if x.startswith(("### ", "- ", "Apr ", "Jul "))]
    assert len(wanted) > 8 and all(x in li for x in wanted)
    edit(job(case) / "cv.yaml", lambda d: d["linkedin"].update(headline="Sales Operations Lead"))
    assert result(case, capsys, "build")[0] == 1
    assert (out / "DRAFT_linkedin.md").exists() and not (out / "linkedin.md").exists()
    assert (out / "Sam_Demo_Assistant_Sales_Operations_Manager.docx").exists()


@pytest.mark.pdf
@pytest.mark.skipif(not (shutil.which("soffice") or shutil.which("libreoffice")), reason="needs LibreOffice")
def test_pdf_reads_back_in_order(case, capsys):
    code, out = result(case, capsys)
    assert code == 0 and "| pdf |" not in out and "CV 頁數：1" in out
