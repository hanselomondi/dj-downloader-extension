# Releasing

CrateDigger uses [Semantic Versioning](https://semver.org/) and [release-please](https://github.com/googleapis/release-please). The extension and helper share **one version number** and are always released together.

## Version numbers

| Change                                             | Before 1.0            | From 1.0  |
| -------------------------------------------------- | --------------------- | --------- |
| `fix:`                                             | patch (0.4.0 → 0.4.1) | patch     |
| `feat:`                                            | minor (0.4.1 → 0.5.0) | minor     |
| breaking (`feat!:` or a `BREAKING CHANGE:` footer) | minor                 | **major** |

A change is **breaking** if users have to do something when they upgrade: a protocol MAJOR bump (see [protocol.md](protocol.md)), a storage format change that needs migrating, or a change to installation. The release notes must say what to do.

The plan: one `0.x` minor release per development phase, then `1.0.0-rc.1` → `1.0.0` once the full flow is polished.

## How a release happens

1. PRs are squash-merged into `main` with Conventional Commit titles.
2. On every push to `main`, the **Release** workflow updates an open release PR titled `chore(release): release X.Y.Z`. It contains the version bump (in `extension/package.json`, `helper/pyproject.toml`, `helper/uv.lock` and `.release-please-manifest.json`) and the new `CHANGELOG.md` section.
3. When you're ready to ship, review the changelog in that PR, wait for the **CI gate** and merge it.
4. release-please tags `vX.Y.Z` and publishes a GitHub Release with the changelog as release notes.
5. The workflow's `artifacts` job builds from the tag and attaches:
   - `cratedigger-extension-vX.Y.Z.zip`
   - `cratedigger_helper-X.Y.Z-py3-none-any.whl` and the sdist
   - `SHA256SUMS`

Don't edit version numbers or `CHANGELOG.md` by hand; release-please owns them.

## Pre-releases

To cut a release candidate, add a commit to `main` with an empty body and a `Release-As` footer:

```bash
git commit --allow-empty -m "chore(release): release 1.0.0-rc.1" -m "Release-As: 1.0.0-rc.1"
```

(through a PR like any other change). Mark the resulting GitHub Release as a **pre-release**.

## Before merging a release PR

- [ ] The CI gate is green on the release PR.
- [ ] The changelog reads well to users. To reword an entry, edit the **original merged PR's** description to add a `BEGIN_COMMIT_OVERRIDE` … `END_COMMIT_OVERRIDE` block with the corrected commit message. release-please picks it up on its next run.
- [ ] Breaking changes have migration notes.
- [ ] For minor and major releases: install the previous release, upgrade to this build following [installation.md#updating](installation.md#updating), and check the crate and history survive.

## Hotfixes

Fix on `main` with a `fix:` PR and merge the release PR that follows. There are no long-lived release branches.
