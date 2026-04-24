"""Structural tests for the Acme demo seeder (M3).

Verifies the narrative beats are encoded correctly in the generated rows
without writing to Supabase.
"""
from __future__ import annotations

import importlib
import sys
from pathlib import Path


def _load_seed_module():
    scripts_dir = Path(__file__).resolve().parents[1] / "scripts"
    sys.path.insert(0, str(scripts_dir))
    try:
        mod = importlib.import_module("seed_acme_demo")
        importlib.reload(mod)  # in case earlier test mutated it
        return mod
    finally:
        sys.path.pop(0)


def test_commits_include_all_narrative_beats():
    seed = _load_seed_module()
    commits = seed._commits()
    shas = {c["sha"] for c in commits}
    # Beat 1
    assert any(s.startswith("bad1") for s in shas)
    # Beat 2 — three ambiguous
    assert sum(1 for s in shas if s.startswith("amb")) == 3
    # Beat 4 — routine baseline
    assert sum(1 for s in shas if s.startswith("base")) >= 8


def test_deploys_have_iac_changes_for_bad_commit():
    seed = _load_seed_module()
    commits = seed._commits()
    deploys = seed._deploys(commits)
    bad = [d for d in deploys if d["commit_sha"].startswith("bad1")]
    assert len(bad) == 1
    assert bad[0]["iac_changes"], "bad commit deploy must carry iac_changes"
    assert bad[0]["iac_changes"][0]["action"] == "modify"
    assert bad[0]["bucket_a_estimate_usd"] == 420.0


def test_ambiguous_hour_three_deploys_same_hour():
    seed = _load_seed_module()
    commits = seed._commits()
    deploys = seed._deploys(commits)
    amb = [d for d in deploys if d["commit_sha"].startswith("amb")]
    assert len(amb) == 3
    hours = {d["deployed_at"][:13] for d in amb}
    assert len(hours) == 1, f"ambiguous deploys spanned multiple hours: {hours}"


def test_attribution_beats_coverage():
    seed = _load_seed_module()
    commits = seed._commits()
    attrs = seed._attributions(commits)

    by_method: dict[str, list] = {}
    for a in attrs:
        by_method.setdefault(a["method"], []).append(a)

    assert by_method.get("iac_modify"), "missing bad-commit attributions"
    assert all(a["confidence"] == "HIGH" and a["bucket"] == "A" for a in by_method["iac_modify"])

    assert len(by_method.get("deploy_window_multiple", [])) == 3
    for a in by_method["deploy_window_multiple"]:
        assert a["confidence"] == "LOW"
        assert a["bucket"] == "ambiguous"
        assert len(a["plausible_candidates"]) == 3

    organic = by_method.get("organic", [])
    assert len(organic) == 6
    for a in organic:
        assert a["commit_sha"] is None
        assert a["confidence"] == "N/A"
        assert a["bucket"] == "C"

    assert by_method.get("deploy_window_single"), "missing baseline attributions"
    for a in by_method["deploy_window_single"]:
        assert a["confidence"] == "MEDIUM" and a["bucket"] == "B"


def test_resource_costs_volume_reasonable():
    seed = _load_seed_module()
    rcs = seed._resource_costs()
    # 3 resources × ~180 hours (every 2h over 15 days) ≈ 540
    assert 400 < len(rcs) < 700
    assert all(r["account_id"] == seed.SEED_ACCOUNT_ID for r in rcs)
