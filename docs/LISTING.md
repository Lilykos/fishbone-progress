# Orca community catalog listing

What fishbone Progress needs for Orca's community catalog. The catalog's rules: <https://onorca.dev/plugins/add/>, the [listing policy](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-listing-policy.md) and the [catalog reference](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-catalog.md).

## How listing works

There is no form. The catalog lists a public GitHub repository with the `orca-plugin` topic and a `vX.Y.Z` tag, pinned to that tag's commit. It checks the manifest by machine. A listed tag never changes: a fix is a new version with a new tag. A release can be held for review; [stablyai/orca-community-plugins](https://github.com/stablyai/orca-community-plugins) records holds in `status.json`.

## Entry

| Field | Value |
| --- | --- |
| Name | fishbone Progress |
| Catalog id | `lilykos.fishbone-progress` |
| Repository | <https://github.com/Lilykos/fishbone-progress> |
| Version | `version` in [orca-plugin.json](../orca-plugin.json); the first tag is `v1.0.0` |
| License | MIT |
| Execution | `trusted-worker` (shown as "Full access") |
| Requires | Orca `>=1.4.274`, macOS |
| Topics | `orca-plugin`, `orca`, `ai-agents`, `progress-dashboard`, `claude-code` |

Catalog description (160 characters or fewer):

> A live progress dashboard for each worktree: tasks, questions for you, what's stuck and finished work. macOS.

## Capabilities

`workspace:read`, `agent:read`, `history:read`, `storage:own`, `settings:own`, `notifications:show`, `workspace:write` and `terminal:send`, plus the `agent.launch.before` hook. The [README](../README.md#your-data-and-its-access) and the [guide](https://lilykos.github.io/fishbone-progress/guide.html#access) say what each is used for. The worker also runs Orca's `orca` command, which the `trusted-worker` mode allows.

## Images

Made by `npm run catalog-images` from the shots `npm run screenshots` takes. All are 1600×1000. Alt text and captions are in `orca-plugin.json`.

| # | File | Shows |
| --- | --- | --- |
| Cover | `docs/catalog/cover.webp` | The lockup and the panel with its tasks |
| 1 | `docs/catalog/1-tasks.webp` | The panel with its tasks |
| 2 | `docs/catalog/2-question.webp` | A question |
| 3 | `docs/catalog/3-story.webp` | A task's story |

`docs/catalog/social-preview.png` (1280×640) is the repository's GitHub social preview.

## Release checklist

**Released:** `v1.0.0` and `v1.0.1` (the website in the description), both on 2026-12-04, `v1.0.2` (the working indicator fix), `v1.0.3` (links to a task's workspace), `v1.0.4` (the command and skill in an installed copy), `v1.0.5` (a claim records its agent while Orca is busy), `v1.0.6` (a sidebar icon that reads at 16 px) and `v1.0.7` (a removal path for the command and the skill). For each later version, ask the owner before you tag, push a tag or create a release.

1. `npm run verify` passes on the exact tree, with nothing uncommitted.
2. `orca plugin validate . --json` and `orca plugin check . --json` report valid.
3. `version` in `orca-plugin.json` and `package.json` match, and the README changelog has the entry. Commit with `dist/` and `panel/app.js` if the build changed them.
4. `git tag -a vX.Y.Z -m "fishbone Progress X.Y.Z"`, then `git push origin vX.Y.Z`.
5. Create the GitHub release with the notes below.
6. `orca plugin release-entry . --json`: its `commit` must equal `git rev-parse vX.Y.Z^{commit}`.
7. Check the listing at <https://orca.dev/plugins/Lilykos/fishbone-progress>. Allow 24 to 72 hours before deciding anything about a hold.

### Draft release notes for v1.0.0

> **fishbone Progress 1.0.0** is the first release: a live progress dashboard for every Orca worktree, inspired by Paseo Progress. Agents record their work with the `fishbone-progress` command, and the panel shows it as it happens.
>
> - Tasks sized in story points, with stages, agents, and quiet and blocked states.
> - Questions with lettered options, a recommendation and Record answer.
> - Deliverables to review, earlier runs, the status bar and notifications.
