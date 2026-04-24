"""Structural + reconciliation tests for the Acme demo seeder (M3).

Validates:
- Narrative beats exist with real shas from optimis-labs/acme-demo
- Dollar reconciliation: sum of attribution deltas == sum of bucket targets
- Bad/ambiguous/organic/initial/baseline shapes are right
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
        importlib.reload(mod)
        return mod
    finally:
        sys.path.pop(0)


def test_commits_are_real_acme_demo_shas():
    seed = _load_seed_module()
    shas = {c["sha"] for c in seed.ACME_COMMITS}
    # Known real shas from optimis-labs/acme-demo, verified via `gh api`
    expected = {
        "929c462bac1c15c45c5b4dfca930fe4edc281eba",  # bad
        "946681c94cb48729c05520c8ae13ede55c130650",  # ambiguous 1
        "2cbaa330ed132da6b112f29c39c0f8dc0eb88639",  # ambiguous 2
        "e018d7c125ad2de5132f5b214a026b29bcf46456",  # initial
    }
    assert expected.issubset(shas)


def test_each_narrative_role_present():
    seed = _load_seed_module()
    roles = {c["role"] for c in seed.ACME_COMMITS}
    assert "bad" in roles
    assert "ambiguous" in roles
    assert "initial" in roles
    assert "baseline" in roles
    assert sum(1 for c in seed.ACME_COMMITS if c["role"] == "ambiguous") == 2


def test_attribution_reconciles_to_targets():
    """The critical guarantee: summed deltas == summed targets, to the cent."""
    seed = _load_seed_module()
    rows = seed._attribution_rows()
    total = round(sum(r["cost_delta_usd"] for r in rows), 2)
    target_total = round(sum(seed.TARGETS.values()), 2)
    assert total == target_total, f"reconciliation failed: got ${total}, expected ${target_total}"


def test_bucket_subtotals_reconcile():
    seed = _load_seed_module()
    rows = seed._attribution_rows()

    def _sum(bucket: str) -> float:
        return round(sum(r["cost_delta_usd"] for r in rows if r["bucket"] == bucket), 2)

    # Within a penny of the targets (rounding across many rows)
    assert abs(_sum("A") - (seed.TARGETS["bad"] + seed.TARGETS["initial"])) < 0.02
    assert abs(_sum("B") - seed.TARGETS["baseline"]) < 0.02
    assert abs(_sum("C") - seed.TARGETS["organic"]) < 0.02
    assert abs(_sum("ambiguous") - seed.TARGETS["ambiguous"]) < 0.02


def test_ambiguous_hour_same_hour_same_candidates():
    seed = _load_seed_module()
    rows = seed._attribution_rows()
    amb = [r for r in rows if r["bucket"] == "ambiguous"]
    assert len(amb) == 2
    assert len({r["hour"] for r in amb}) == 1
    # Each row must list both shas as candidates
    for r in amb:
        assert len(r["plausible_candidates"]) == 2
        assert r["commit_sha"] in r["plausible_candidates"]


def test_bad_commit_is_highest_delta_single_commit():
    seed = _load_seed_module()
    rows = seed._attribution_rows()
    by_sha: dict[str, float] = {}
    for r in rows:
        if r["commit_sha"]:
            by_sha[r["commit_sha"]] = by_sha.get(r["commit_sha"], 0) + r["cost_delta_usd"]
    top = max(by_sha.items(), key=lambda x: x[1])
    assert top[0] == "929c462bac1c15c45c5b4dfca930fe4edc281eba"


def test_organic_has_no_commit_sha():
    seed = _load_seed_module()
    rows = seed._attribution_rows()
    for r in rows:
        if r["bucket"] == "C":
            assert r["commit_sha"] is None
            assert r["confidence"] == "N/A"
            assert r["method"] == "organic"


def test_commit_rows_use_seed_scope():
    seed = _load_seed_module()
    rows = seed._commit_rows()
    assert all(r["org_id"] == seed.SEED_ORG_ID for r in rows)
    assert all(r["repo"] == "optimis-labs/acme-demo" for r in rows)
