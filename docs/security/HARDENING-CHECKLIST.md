# TileGuard Security Hardening Checklist

Living document. Records what has been verified as safe and what remains open,
so the security posture survives releases and contributor turnover. Update it
whenever an item is closed, a new dependency surface is added, or a publish path
changes.

- **Last audited:** 2026-12-15, against `main` post-0.7.0 tag
- **Audited surfaces:** CI workflows, npm publish path, package manifests and
  tarball contents, config loading, CLI commands (incl. `hook install`),
  Inspector app, MVT decoder on untrusted tiles, reporter output rendering,
  repo secret hygiene.
- **Related policy:** [SECURITY.md](../../SECURITY.md) (public policy and
  reporting instructions). This file is the internal working ledger.

---

## Verified safe — evidence

### Repository and secrets

- [x] No secrets, tokens, or `.npmrc` committed anywhere in the tree. The only
  secret reference is `secrets.NPM_TOKEN` inside `.github/workflows/publish.yml`
  environment blocks.
- [x] Lockfile (`pnpm-lock.yaml`) committed; all CI jobs install with
  `--frozen-lockfile`, so builds cannot drift to unsolved dependency versions.
- [x] No `pull_request_target` triggers in any workflow; no `pull_request`
  workflows grant write permissions beyond `pull-requests: write` in the
  dependency-review job, whose comment body comes from the action itself.
- [x] No untrusted input (titles, branch names, PR bodies) is interpolated into
  `run:` blocks; workflow `run` steps contain only literal commands.
- [x] Non-publish workflows run least-privilege (`contents: read`), have job
  timeouts, and use concurrency groups to cancel superseded runs.

### Published packages (npm consumers)

- [x] No lifecycle scripts (`preinstall`/`postinstall`/`prepare`) in the root
  manifest or any of the nine package manifests. Consumers never execute code
  on `npm install` because of TileGuard.
- [x] Tarball contents whitelisted via `files: ["dist", "README.md",
  "LICENSE"]`; source, tests, fixtures, and configs never ship. Verified by
  inspecting packed manifests for `cli` and `tile-rules`.
- [x] Runtime dependencies of published packages are minimal: `@tileguard/core`
  has zero; `cli` runs `commander` and `fast-glob` at exact pins; `config`
  runs `jiti`. Nothing else reaches consumers.
- [x] No `bundleDependencies` and no `overrides`/`resolutions` tricks in
  manifests.
- [x] Inspector package is `private: true` and excluded from publishing; its
  large React dependency tree (including `^` ranges) is dev-only surface that
  never ships.

### Untrusted-input parsing

- [x] MVT decoder bounds-checks every read: varints are byte-capped and
  varint length-delimited fields call `ensure(length)` before slicing; key and
  value table indexes are validated against table lengths; truncated geometry
  parameter streams throw typed `DecodeError`s.
- [x] `MoveTo`/`LineTo` geometry commands consume two parameter varints per
  repeat, so decode cost for them is bounded by input bytes.
- [x] Style JSON is parsed with `JSON.parse` into a typed read-only model;
  parsed objects are only read, never merged into prototypes or used as sinks.
- [x] Inspector browser storage parsing (`SettingsService`, `WorkspaceService`)
  reads only the app's own keys and treats content as untrusted local data.

### Output rendering

- [x] HTML report rendering routes tile/style-derived strings through
  `escapeHtml` at every interpolation site audited in
  `reporters/src/report/reporters/HtmlReporter.ts`; layer names, rule ids,
  messages, and recommendations are all escaped.
- [x] SARIF and JSON reporters emit structured serialization rather than string
  concatenation, so tile property values cannot inject markup.

### Local tooling boundaries

- [x] `tileguard hook install` writes only a delimited block into
  `.git/hooks/pre-commit` (or `.husky/pre-commit` when Husky is detected),
  never overwrites existing hooks, and `uninstall` removes exactly the block.
  The hook invokes the locally installed `tileguard` binary — no network fetch
  happens at commit time.
- [x] Inspector never serves network traffic: `server.ts` is an unimplemented
  stub that throws, no `inspect` CLI command is wired, and the Vite dev server
  binds localhost by default.

### Dependency review

- [x] `dependency-review.yml` runs on every PR to `main`, fails on
  high-severity advisories, and posts the summary as a PR comment.

---

## Trust boundaries — documented by design, not defects

- [x] **Config files execute code.** `@tileguard/config` loads
  `tileguard.config.ts/.js/.mjs` through jiti (`moduleCache: false`,
  `interopDefault: true`); running TileGuard executes the repo's config with
  the user's privileges, exactly like an ESLint config. SECURITY.md must keep
  stating this. Users should treat config diffs as application code.
- [x] **Pre-commit hooks are local trust.** The installed hook runs a binary
  resolved from the user's PATH at commit time; that is inherent to any
  pre-commit integration.

---

## Open items — ranked

| # | Item | Priority | Owner | Verification when done |
|---|------|----------|-------|------------------------|
| 1 | **Decoder ClosePath amplification.** Command 7 honors `count` (up to 2^29) while consuming zero further input, so a crafted few-byte tile drives hundreds of millions of point allocations before any rule runs. Fix: reject `command === 7 && count > 1` with `DecodeError`; add malformed-tile regression tests; ship as `0.7.1`. Tracked in the GitHub issue. | P0 | maintainer | Regression test throws `DecodeError` on crafted count; `0.7.1` published with changelog + advisory. |
| 2 | **OIDC trusted publishing + provenance.** Replace the long-lived classic `NPM_TOKEN` with npm trusted publishing (per-package publisher config: repo, workflow, environment), add a GitHub `npm` environment with required reviewers, publish with provenance attestations, then revoke the classic token. `publish.yml` already grants `id-token: write`. | P0 | maintainer | `npm view @tileguard/<pkg> attestations` returns a provenance attestation; token revoked; publish still works. |
| 3 | **SHA-pin all workflow actions.** Mutable tags (`checkout@v4/@v6`, `setup-node@v4`, `pnpm/action-setup@v4`, `dependency-review-action@v5`, `softprops/action-gh-release@v2`) can be re-pointed by a tag rewrite. Pin each `uses:` to its commit SHA. Resolved SHAs at audit time: checkout `11bd71901bbe5b1630ceea73d27597364c9af683`, setup-node `49933ea5288caeca8642d1e84afbd3f7d6820020`, pnpm/action-setup `a7487c7e89a18df4991f7f222e4898a00d66ddda`, dependency-review-action `a1d282b36b6f3519aa1f3fc636f609c47dddb294`, gh-release `6cbd405e2c4e67a21c47fa9e383d020e4e28b836`. | P1 | repo | `grep -R "uses:.*@v" .github/workflows` returns nothing. |
| 4 | **SECURITY.md refresh.** Lists 0.5.x as supported (0.7.0 shipped), claims "all dependencies pinned to exact versions" (config's jiti is `^2.4.2`), and omits the config code-execution trust boundary. Rewrite: supported matrix to 0.7.x with best-effort bands, accurate practices section, both trust boundaries, decoder-robustness scope wording (crafted-input amplification is in scope; gigabyte-but-valid inputs are sizing). | P1 | repo | SECURITY.md matches package versions and dependency pinning reality; boundaries stated. |
| 5 | **Publish trigger tightening.** `publish.yml` fires on any `v*` tag push and also cuts GitHub releases. Restrict to `'v[0-9]+.[0-9]+.[0-9]+'`, add a publish concurrency group keyed on the tag, and keep `--no-git-checks` only with a comment noting it presumes tag == HEAD alignment. | P1 | repo | Pushing a non-release tag does not enqueue Publish; release tags still publish. |
| 6 | **npm account hardening.** Enforce 2FA for publishing; replace any remaining classic/granular tokens with short-lived, narrowly scoped ones; delete `NPM_TOKEN` once item 2 lands. | P1 | maintainer | `npm access ls`/account settings show enforcement; old token fails. |
| 7 | **GitHub repo settings.** Branch protection on `main` requiring tile-quality jobs and up-to-date branches; secret scanning and push protection enabled; CODEOWNERS merged so every PR requests maintainer review. | P1 | maintainer | Settings reflect protection; CODEOWNERS bot appears on next PR. |
| 8 | **Hook block robustness.** The generated pre-commit block greps staged names and pipes through `xargs`; filenames containing spaces split into bogus arguments. Rewrite the block template to iterate `git diff --cached --name-only -z -- '*.pbf'` with NUL-safe reads and quoted `"$@"` accumulation. Local-impact only, but it is code TileGuard injects into every user repo. | P2 | repo | Hook fixture test installs with a staged filename containing spaces and checks the block passes it intact. |
| 9 | **Trim unused root devDependencies.** `@mapbox/vector-tile` and `pbf` are no longer imported anywhere (the in-house decoder replaced them). Remove both and prune the lockfile to drop their CVE exposure. | P2 | repo | `pnpm install` updates lockfile; `pnpm build && pnpm test` green; `grep -R "mapbox/vector-tile\|from 'pbf'" packages scripts` empty. |
| 10 | **Pin `jiti` exact.** Make `@tileguard/config` depend on `jiti 2.4.2` exactly so the "runtime deps exact-pinned" claim in SECURITY.md is literally true across all published packages. | P2 | repo | Packed config manifest shows `"jiti": "2.4.2"` exact pin. |
| 11 | **Periodic audit cadence.** Add `pnpm audit --prod` (or `npm audit --workspaces`) to the dependency-review workflow or a scheduled job so advisories surface between PRs, not only on PR diff events. | P3 | repo | Scheduled audit run posts failures on new high advisories. |
| 12 | **Dependency drift policy for Inspector.** The private SPA's many `^` ranges are dev-only today; keep it that way — never add inspector deps to a published package's dependency graph. | P3 | repo | `files`/dep check: published manifests never reference inspector's dependency set. |

---

## Re-verify before every release

1. `grep -Rn "uses:.*@v" .github/workflows` — no mutable action tags.
2. Pack and inspect each published tarball: `pnpm --filter <pkg> pack`, then
   confirm `scripts` is empty of lifecycle hooks and `files` matches the
   whitelist.
3. Confirm publish ran from the tagged commit (tag == HEAD) so tarballs match
   the public source.
4. Run the malformed-tile decoder fixture suite; all crafted inputs must throw
   typed decode errors.
5. Re-read SECURITY.md version matrix against the version being released.
