# Releasing

CrateDigger uses [Semantic Versioning](https://semver.org/) and [release-please](https://github.com/googleapis/release-please). The extension and helper share **one version number** and are always released together.

## Branches

| Branch              | Role                                                | Changes arrive by                                      |
| ------------------- | --------------------------------------------------- | ------------------------------------------------------ |
| `feat/*`, `fix/*`…  | One change each                                     | Your commits                                           |
| `develop` (default) | Integration: everything merged but not yet released | Pull request, **squash-merged**                        |
| `main`              | Production: exactly what's published on Releases    | Pull request **from `develop` only**, **merge commit** |

Feature PRs are squash-merged, so each becomes one Conventional Commit on `develop`, and release-please turns those commits into the changelog. `develop` → `main` uses a merge commit so those individual commits reach `main` intact.

## Version numbers

| Change                                             | Before 1.0            | From 1.0  |
| -------------------------------------------------- | --------------------- | --------- |
| `fix:`                                             | patch (0.4.0 → 0.4.1) | patch     |
| `feat:`                                            | minor (0.4.1 → 0.5.0) | minor     |
| breaking (`feat!:` or a `BREAKING CHANGE:` footer) | minor                 | **major** |

A change is **breaking** if users have to do something when they upgrade: a protocol MAJOR bump (see [protocol.md](protocol.md)), a storage format change that needs migrating, or a change to installation. The release notes must say what to do.

The plan: one `0.x` minor release per development phase, then `1.0.0-rc.1` → `1.0.0` once the full flow is polished.

## How a release happens

1. **Feature PRs merge into `develop`.** On every push to `develop`, the **Release** workflow updates an open release PR into `develop` titled `chore(release): release X.Y.Z`. It contains the version bump (in `extension/package.json`, `helper/pyproject.toml`, `helper/uv.lock` and `.release-please-manifest.json`) and the new `CHANGELOG.md` section.
2. **Prepare the release.** Review the changelog in that PR, wait for the **CI gate**, and squash-merge it into `develop`. Nothing is published yet.
3. **Ship to production.** Open a PR from `develop` into `main`, titled e.g. `chore(release): ship 0.2.0`, and merge it with a **merge commit**. The **Release gate** check only allows this when the PR comes from `develop` and `develop`'s latest change is that release commit; only `ci`, `docs` or `test` commits may follow it.
4. **Publish.** On the push to `main`, the Release workflow tags `vX.Y.Z` on the `develop` commit that was merged, and publishes a GitHub Release with the changelog section as notes and these files attached:
   - `cratedigger-extension-vX.Y.Z.zip`
   - `cratedigger_helper-X.Y.Z-py3-none-any.whl` and the sdist
   - `SHA256SUMS`

Don't edit version numbers or `CHANGELOG.md` by hand; release-please owns them.

## Pre-releases

To cut a release candidate, merge a PR into `develop` containing an empty commit with a `Release-As` footer:

```bash
git commit --allow-empty -m "chore(release): prepare 1.0.0-rc.1" -m "Release-As: 1.0.0-rc.1"
```

The release PR then proposes `1.0.0-rc.1`. When it reaches `main`, the GitHub Release is marked as a **pre-release** automatically, because the version contains `-`.

## Before merging a release PR

- [ ] The CI gate is green on the release PR.
- [ ] The changelog reads well to users. To reword an entry, edit the **original merged PR's** description to add a `BEGIN_COMMIT_OVERRIDE` … `END_COMMIT_OVERRIDE` block with the corrected commit message. release-please picks it up on its next run.
- [ ] Breaking changes have migration notes.
- [ ] For minor and major releases: install the previous release, upgrade to this build following [installation.md#updating](installation.md#updating), and check the crate and history survive.

## Hotfixes

A fix needed in production goes the same way as everything else: `fix/*` → `develop` → merge the release PR → `develop` → `main`. Nothing is ever committed to `main` directly.
