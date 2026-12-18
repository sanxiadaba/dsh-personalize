# dsh-personalize

My personal DeepSeek Harness (DSH) configuration, packaged as an installable
bundle. This repo is the single source of truth for my Harness personalization;
it contains **no secrets**.

## What this bundle configures

- **Models / providers** (`@deepseek-ai/dsh-llm-pi-ai`)
  - `hy4-flash` (Anthropic-compatible)
  - `minimax` — MiniMax M4 via the official Anthropic-compatible endpoint
  - `opendesign` — OpenAI-compatible gateway with two models:
    - `deepseek-v4.1-flash-1214` — default model, reasoning `high`, 512k context / 128k output
    - `minimax-m4` — 512k context / 128k output
- **Default model** (`@deepseek-ai/dsh-agent-default-model`): `opendesign / deepseek-v4.1-flash-1214`, `reasoningEffort: high`
- **Subagents** (`model-selection-settings`): inherit the parent model by default;
  model selection is enabled with `opendesign/deepseek-v4.1-flash-1214`,
  `opendesign/minimax-m4`, and `hy4-flash/hy4-flash` allowed
- **Computer use disabled** (`ui-cua`): `enabled: false`
- **Permission preset**: `danger-full-access` by default
- **Failover plugin** (`failover.js`): OpenDesign has a 3-account key pool
  (`OPENDESIGN_KEY_A` → `B` → `C` → `A`). When the active account runs out of
  quota, the plugin rotates to the next account and retries in the same turn.
  When all accounts are exhausted, it moves the agent to `hy4-flash` with
  `high` reasoning effort and continues in a fresh turn.

## Secrets / credentials

This repo stores only credential **reference names**. The actual values live in
`~/.dsh/.credentials.yaml` on the local machine and are never committed.

Required refs (see `credentials.example.yaml`):

- `DEEPSEEK_API_KEY`
- `HY4_FLASH_API_KEY`
- `APIZH_API_KEY`
- `MINIMAX_M4_API_KEY`
- `OPENDESIGN_API_KEY` — active pointer, must equal one of the source keys
- `OPENDESIGN_KEY_A`, `OPENDESIGN_KEY_B`, `OPENDESIGN_KEY_C` — the three
  OpenDesign account keys, rotated in that order

## Install / update

From the repo root:

```powershell
# install (first time)
plugin_manager install_bundle with target = <this repo directory>

# after a git pull, reload the linked bundle in DSH:
# Plugins page -> this bundle -> toggle off/on, or use plugin_manager set_plugin enabled:true
```

The profile must list `@local/dsh-personalize` in `dsh.profile.bundles` and must
not duplicate these config rows in `~/.dsh/profiles/desktop/cordis.patch.yml`
(bundles apply before the profile patch; a duplicate row there would override
this bundle). A thin `cordis.patch.yml` with only UI-app state is fine.

## Version / DSH compatibility

`engines.dsh` is `>=0.3.0-rc.3`. Tested on DSH `0.3.0-rc.3`.

When DSH is upgraded, check its upgrade guide for changes to any of these
surfaces: `@deepseek-ai/dsh-llm-pi-ai` provider config,
`@deepseek-ai/dsh-agent-default-model`, `dsh-tool-subagent/model-selection-settings`,
`@deepseek-ai/dsh-cua`, `agent/request-error` waterfall, and the credential seam.
Update this repo accordingly, then reload the bundle in DSH.

## License

MIT — see [LICENSE](LICENSE).
