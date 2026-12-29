# Repository settings (maintainers)

GitHub settings that can't live in the repository. Set them once on **hanselomondi/dj-downloader-extension**, by hand in the GitHub web UI. The branch model they enforce is described in [releasing.md](releasing.md).

> Status checks only appear in the ruleset's search after they have run once. `CI gate` and `Conventional PR title` run on any PR; `Release gate` runs on the first PR into `main`. You can add a check later by editing the ruleset.

## 1. General settings

In **Settings → General**:

- **Default branch:** `develop`
- **Pull Requests:**
  - ✅ Allow merge commits (only for `develop` → `main`; the `main` ruleset enforces it)
  - ✅ Allow squash merging → default commit message: **Pull request title**
  - ⬜ Allow rebase merging
  - ✅ Always suggest updating pull request branches
  - ✅ Automatically delete head branches. `develop` and `main` are protected from deletion by the rulesets, so they're never deleted.
- **Features:** ✅ Issues. Discussions are optional.

## 2. Ruleset for `develop`

Go to **Settings → Rules → Rulesets → New ruleset → New branch ruleset** and fill in:

| Field              | Value                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Ruleset name       | `develop`                                                                                                     |
| Enforcement status | **Active**                                                                                                    |
| Bypass list        | Leave empty. To allow emergency fixes, add _Repository admin_ with **For pull requests only**, never "Always" |
| Target branches    | **Add target → Include default branch** (`develop`)                                                           |

Under **Branch rules**, tick:

- ✅ **Restrict deletions**
- ✅ **Require linear history**
- ✅ **Require a pull request before merging**
  - Required approvals: **0** while you're the only maintainer (GitHub doesn't let authors approve their own PRs). Raise it to **1** once there's a second maintainer.
  - ✅ Dismiss stale pull request approvals when new commits are pushed
  - ✅ Require conversation resolution before merging
  - Allowed merge methods: **Squash** only
- ✅ **Require status checks to pass**
  - ✅ Require branches to be up to date before merging
  - Add checks (source: GitHub Actions):
    - **`CI gate`**: passes only if every CI job passed (lint, types, 100% coverage, E2E, build). New CI jobs join it automatically.
    - **`Conventional PR title`**: the PR title becomes the squash commit that release-please reads.
- ✅ **Require code scanning results** → tool **CodeQL**, alerts: **Errors**, security alerts: **High or higher**
- ✅ **Block force pushes**

Click **Create**.

## 3. Ruleset for `main` (production)

Create a second ruleset the same way, with these differences:

| Field           | Value                                        |
| --------------- | -------------------------------------------- |
| Ruleset name    | `main (production)`                          |
| Target branches | **Add target → Include by pattern** → `main` |

Branch rules:

- ✅ **Restrict deletions**
- ⬜ **Require linear history**: leave **off**. Releases arrive as merge commits.
- ✅ **Require a pull request before merging**
  - Required approvals: as for `develop`
  - ✅ Require conversation resolution before merging
  - Allowed merge methods: **Merge commit** only
- ✅ **Require status checks to pass**
  - ⬜ **Require branches to be up to date**: leave **off**. Each release leaves a merge commit on `main` that `develop` never gets, so `develop` would always count as "behind" and couldn't be updated without breaking the `develop` rules. The **Release gate** already checks exactly what's being shipped.
  - Add checks:
    - **`CI gate`**
    - **`Conventional PR title`**
    - **`Release gate`**: the PR comes from `develop`, and `develop` holds a prepared release with nothing unreleased after it.
- ✅ **Require code scanning results** → **CodeQL**, as for `develop`
- ✅ **Block force pushes**

## 4. Security

**Settings → Advanced Security** (called _Code security_ on some accounts):

- ✅ Dependency graph
- ✅ Dependabot alerts and ✅ Dependabot security updates (version updates are configured in `.github/dependabot.yml`; their PRs go to `develop`)
- ✅ Secret scanning and ✅ Push protection
- ✅ Private vulnerability reporting (used by [SECURITY.md](../SECURITY.md))
- CodeQL: leave **Default setup off**. The repo's own `codeql.yml` workflow runs it.

## 5. Release token

PRs opened with the workflow's default `GITHUB_TOKEN` don't trigger other workflows, so release-please's release PR would never get a **CI gate** result and could never merge. Give it a token:

1. **Your profile → Settings → Developer settings → Fine-grained personal access tokens → Generate new token**
   - Repository access: **Only select repositories → dj-downloader-extension**
   - Permissions: **Contents: Read and write**, **Pull requests: Read and write**
   - Expiration: up to a year; set a reminder to rotate it.
2. **Repository Settings → Secrets and variables → Actions → New repository secret**
   - Name: `RELEASE_PLEASE_TOKEN`, value: the token.

## 6. Check that the gates work

1. **CI gate:** create a branch from `develop`, add a function under `extension/src/lib/` **without a test**, push, and open a PR into `develop` titled `test: check the CI gate`. Confirm **Extension unit tests** fails, its job summary lists the uncovered lines, **CI gate** fails, and **Merge** is blocked. Close the PR and delete the branch.
2. **Release gate:** open a PR from any feature branch into `main`. Confirm **Release gate** fails with "Only develop can be merged into main". Close it.
