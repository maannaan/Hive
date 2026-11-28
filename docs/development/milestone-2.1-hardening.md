# Milestone 2.1 — hardening (not a full milestone)

Small follow-up on Milestone 2 secure context capture:

1. **Typed deletions** — connector `--delete itemType:path` (bare path still defaults to `document`)
2. **Approval single-use** — approval token consumed immediately after auth validation; failed hash/deletion checks mark the run `failed` and cannot be replayed
3. **Secret denylist** — additional filename/content high-confidence patterns (`.npmrc`, `github_pat_`, `sk-`, …)
4. **Eye guidance** — disconnect remains CLI-only; revoke is the admin kill switch

Out of scope: OS keychain adapter, full secret scanners, git history/diff, Milestone 3 shared project context model.
