# Contributing to CrateDigger

Thanks for helping! This guide covers setting up, the standards every change must meet, and how changes get merged and released. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Report a bug or request a feature:** [open an issue](https://github.com/hanselomondi/dj-downloader-extension/issues/new/choose) using a template.
- **Fix something:** look for issues labelled `good first issue` or `help wanted`. Comment on an issue before starting larger work, so nobody duplicates effort.
- **Report a security problem:** don't open a public issue; see [SECURITY.md](SECURITY.md).

## Project layout

| Path         | What                                                                 | Stack                                     |
| ------------ | -------------------------------------------------------------------- | ----------------------------------------- |
| `extension/` | The Chrome extension (side panel, Spotify button, background worker) | TypeScript, React, [WXT](https://wxt.dev) |
| `helper/`    | The local helper the extension talks to                              | Python, [uv](https://docs.astral.sh/uv/)  |
| `docs/`      | Architecture, protocol, installation and maintainer docs             | Markdown                                  |

Read [docs/architecture.md](docs/architecture.md) before changing how the parts talk to each other.

## Setting up

Prerequisites: Node.js 22 (see `.nvmrc`), [uv](https://docs.astral.sh/uv/getting-started/installation/), ffmpeg, Chrome or Chromium, and git.

```bash
git clone https://github.com/<you>/dj-downloader-extension.git
cd dj-downloader-extension
corepack enable pnpm     # provides the pinned pnpm version (see the note below if this fails)
pnpm install             # JS dependencies; also installs git hooks
(cd helper && uv sync)   # Python dependencies
```

> **`corepack enable` fails with a permission error?** That happens when Node is installed system-wide (e.g. `/usr/bin/node` from apt). Put the `pnpm` command in a folder you own that's on your `PATH` instead: `corepack enable --install-directory ~/.local/bin pnpm`. The git hooks call `pnpm` directly, so commits fail with `pnpm: not found` until this is done.

Common commands:

| Task                  | Extension (`cd extension`)                          | Helper (`cd helper`)               |
| --------------------- | --------------------------------------------------- | ---------------------------------- |
| Run in development    | `pnpm dev` (opens Chrome with the extension loaded) | `uv run cratedigger-helper --help` |
| Unit tests + coverage | `pnpm test:coverage`                                | `uv run pytest`                    |
| Lint                  | `pnpm lint`                                         | `uv run ruff check .`              |
| Format                | `pnpm format` (from the repo root)                  | `uv run ruff format .`             |
| Type check            | `pnpm typecheck`                                    | `uv run mypy`                      |
| End-to-end tests      | `pnpm build && pnpm e2e`                            | —                                  |

The first E2E run needs a browser: `pnpm exec playwright install chromium`. E2E tests run on Linux and use a fake helper, so you don't need the real one installed.

Regenerate the README screenshots and hero GIF from the built extension with `pnpm docs:screenshots` (from the repo root; needs ffmpeg).

## Standards every change must meet

CI enforces all of these; a pull request can't merge until the **CI gate** check passes.

- **100% test coverage** (lines, branches, functions) for the extension's `src/` and the whole helper. If CI fails on coverage, the job summary lists the files and line numbers that aren't covered. Add tests rather than exclusions.
  - The only code excluded is thin glue in `extension/entrypoints/` that just wires Chrome APIs to code in `src/`. It's tested end to end with Playwright instead. Keep logic out of entrypoints.
- **Lint and format clean:** ESLint (strict, type-checked), Prettier, Ruff and mypy `--strict`, with zero warnings.
- **Tests don't touch the network:** fake YouTube and Spotify at module boundaries. Tests that genuinely need the network are marked `@pytest.mark.network` and don't run in CI; run them before touching search or download code with `uv run pytest -m network --no-cov`.
- **Docs stay current:** if you change behaviour users see, update the README or `docs/`. If you change messages between the extension and helper, update [docs/protocol.md](docs/protocol.md).

The git hooks run formatting, lint and commit-message checks on each commit, so most problems are caught before you push.

## Commits and pull requests

1. Fork the repository and create a branch from **`develop`** (the default branch; `main` only receives releases): `feat/history-export`, `fix/feat-parsing`, `docs/windows-install`.
2. Write commits using [Conventional Commits](https://www.conventionalcommits.org/):

   ```text
   type(scope): short summary in the imperative
   ```

   - **Types:** `feat` (user-facing feature), `fix` (bug fix), `docs`, `refactor`, `perf`, `test`, `ci`, `chore`.
   - **Scopes** (optional): `extension`, `helper`, `ci`, `docs`, `deps`, `release`, `repo`.
   - A breaking change adds `!` (`feat(helper)!: …`) and a `BREAKING CHANGE:` footer explaining how to migrate.

3. Open a pull request into **`develop`** and fill in the template. **The PR title must also follow Conventional Commits.** PRs are squash-merged, so the title becomes the commit on `develop` and decides the next version number and changelog entry.
4. Make sure the **CI gate** is green and resolve all review conversations.

Keep PRs small and focused. One feature or fix per PR is easier to review and to revert.

## Releases

Maintainers release with release-please; contributors don't need to do anything beyond writing good PR titles. See [docs/releasing.md](docs/releasing.md).

## Dependency notes

- TypeScript is held at 6.0.x and ESLint at 9.x until `typescript-eslint` and `eslint-plugin-jsx-a11y` support newer versions. Dependabot is configured to skip those upgrades.

## Licence

By contributing, you agree that your contributions are licensed under the [MIT licence](LICENSE).
