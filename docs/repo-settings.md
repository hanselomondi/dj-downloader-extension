# Repository settings (maintainers)

GitHub settings that can't live in the repository. Set them once on **hanselomondi/dj-downloader-extension**. They're applied by hand in the GitHub web UI.

> Do this **after** the first push to `main`, and after CI has run at least once, so the check names (`CI gate`, `Conventional PR title`) appear in the status-check search.

## 1. General settings

In **Settings → General**:

- **Pull Requests:**
  - ✅ Allow squash merging → default commit message: **Pull request title**
  - ⬜ Allow merge commits
  - ⬜ Allow rebase merging
  - ✅ Always suggest updating pull request branches
  - ✅ Automatically delete head branches
- **Features:** ✅ Issues. Discussions are optional.

## 2. Ruleset for `main`

Go to **Settings → Rules → Rulesets → New ruleset → New branch ruleset** and fill in:

| Field              | Value                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Ruleset name       | `main protection`                                                                                             |
| Enforcement status | **Active**                                                                                                    |
| Bypass list        | Leave empty. To allow emergency fixes, add _Repository admin_ with **For pull requests only**, never "Always" |
| Target branches    | **Add target → Include default branch**                                                                       |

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
  - Add checks: **`CI gate`** and **`Conventional PR title`**, both from GitHub Actions. `CI gate` already depends on every CI job, so new jobs don't need adding here.
- ✅ **Block force pushes**

Click **Create**.

## 3. Security

**Settings → Advanced Security** (called _Code security_ on some accounts):

- ✅ Dependency graph
- ✅ Dependabot alerts and ✅ Dependabot security updates (version updates are configured in `.github/dependabot.yml`)
- ✅ Secret scanning and ✅ Push protection
- ✅ Private vulnerability reporting (used by [SECURITY.md](../SECURITY.md))
- CodeQL: leave **Default setup off**. The repo's own `codeql.yml` workflow runs it.

## 4. Release token

PRs opened with the workflow's default `GITHUB_TOKEN` don't trigger other workflows, so release-please's release PR would never get a **CI gate** result and could never merge. Give it a token:

1. **Your profile → Settings → Developer settings → Fine-grained personal access tokens → Generate new token**
   - Repository access: **Only select repositories → dj-downloader-extension**
   - Permissions: **Contents: Read and write**, **Pull requests: Read and write**
   - Expiration: up to a year; set a reminder to rotate it.
2. **Repository Settings → Secrets and variables → Actions → New repository secret**
   - Name: `RELEASE_PLEASE_TOKEN`, value: the token.

## 5. Check that the gate works

1. Create a branch, add a function under `extension/src/lib/` **without a test**, push, and open a PR titled `test: check the CI gate`.
2. Confirm that **Extension unit tests** fails, its job summary lists the uncovered lines, **CI gate** fails, and the **Merge** button is blocked.
3. Close the PR without merging and delete the branch.
