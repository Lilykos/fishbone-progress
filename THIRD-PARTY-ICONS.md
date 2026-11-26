# Third-party icons

The Progress panel draws each ticket owner's agent with that agent's own mark. The marks are
vendored as 24×24 path data in [`client/agent-icons.ts`](client/agent-icons.ts), so the panel needs
no network and no new dependency at runtime. Nothing here is a wordmark, and nothing is redrawn: the
paths are lifted from the source file named for each mark.

## Source and license

All marks come from **Lobe Icons**, `@lobehub/icons-static-svg`, from its
[`packages/static-svg/icons`](https://github.com/lobehub/lobe-icons/tree/master/packages/static-svg/icons)
folder at `master` (the `1.106.0` generation).

- Project: https://github.com/lobehub/lobe-icons
- License: **MIT** — Copyright (c) 2023 LobeHub (full text below, from
  [`LICENSE`](https://github.com/lobehub/lobe-icons/blob/master/LICENSE); the icon package's own
  `license` field is `MIT`).
- The marks themselves are the brands' trademarks, used to name the agent they belong to, as the
  brands' own icon sets do. No endorsement is implied.

Orca's own agent icons were the first preference, but the Orca application and its repository do not
publish a license that permits reusing its bundled artwork in this plugin, so no Orca asset is
vendored. Simple Icons (CC0) does not carry most of these agents (no OpenAI/Codex, Grok, Muse,
Antigravity, and its `pi` is Raspberry Pi, not this agent), so it is not used either.

## The marks

`colour` means the brand's own colour art is vendored. `currentColor` means the mark is drawn in the
row's colour instead, because the brand is black or white by design, or because its colour art does
not survive at 12px without the blur filters/masks it ships with.

| Agent kind(s) | Mark | Source file | Drawing |
|---|---|---|---|
| `claude`, `claude-agent-teams`, `openclaude` | Claude | [`claude-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/claude-color.svg) | colour (`#D97757`) |
| `codex` | Codex | [`codex.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/codex.svg) | currentColor — black/white by design |
| `pi`, `omp` | Pi | [`pi.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/pi.svg) | currentColor — Lobe publishes no colour variant |
| `antigravity` | Antigravity | [`antigravity.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/antigravity.svg) | currentColor — its colour file needs blur filters and a mask |
| `grok` | Grok | [`grok.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/grok.svg) | currentColor — black/white by design |
| `deepseek` | DeepSeek | [`deepseek-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/deepseek-color.svg) | colour (`#4D6BFE`) |
| `muse` | Muse | [`muse-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/muse-color.svg) | colour (blue gradient) |
| `opencode`, `opencode2` | OpenCode | [`opencode.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/opencode.svg) | currentColor — Lobe publishes no colour variant |
| `gemini` | Gemini | [`gemini-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/gemini-color.svg) | colour (blue, green/red/yellow gradient) |
| `trae` | Trae | [`trae-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/trae-color.svg) | colour (`#32F08C`) |
| `kimi` | Kimi | [`kimi-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/kimi-color.svg) | colour (`#1783FF`) with one currentColor path |
| `mistral-vibe` | Mistral | [`mistral-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/mistral-color.svg) | colour (gold → `#E10500` bands) |
| `qwen-code` | Qwen | [`qwen-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/qwen-color.svg) | colour (`#082DFF`) |
| `kiro` | Kiro | [`kiro.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/kiro.svg) | currentColor — its colour file is black plus white, unreadable on one theme |
| `kilo` | Kilo Code | [`kilocode.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/kilocode.svg) | currentColor — Lobe publishes no colour variant |
| `goose` | Goose | [`goose.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/goose.svg) | currentColor — Lobe publishes no colour variant |
| `amp` | Amp | [`amp-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/amp-color.svg) | colour (`#F34E3F`) |
| `cline` | Cline | [`cline.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/cline.svg) | currentColor — Lobe publishes no colour variant |
| `cursor` | Cursor | [`cursor.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/cursor.svg) | currentColor — Lobe publishes no colour variant |
| `copilot` | GitHub Copilot | [`githubcopilot.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/githubcopilot.svg) | currentColor — Lobe publishes no colour variant |
| `codebuddy` | CodeBuddy | [`codebuddy.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/codebuddy.svg) | currentColor — its colour file is white over a radial gradient |
| `command-code` | Command Code | [`commandcode.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/commandcode.svg) | currentColor — Lobe publishes no colour variant |
| `qoder`, `qoder-cn` | Qoder | [`qoder-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/qoder-color.svg) | colour (`#2ADB5C`) with one currentColor path |
| `devin` | Devin | [`devin-color.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/devin-color.svg) | colour (`#3969CA`, `#0294DE`, `#21C19A`) |
| `mimo-code` | MiMo | [`xiaomimimo.svg`](https://github.com/lobehub/lobe-icons/blob/master/packages/static-svg/icons/xiaomimimo.svg) | currentColor — Lobe publishes no colour variant |

Gradient ids in the colour files (`lobe-icons-…-_R_0_`) were renamed to `orca-agent-<name>-<n>` so the
panel never depends on a build-time id; every coordinate, stop and path is otherwise verbatim. A
brand mark is drawn `fill="currentColor"` at the mark's root, so a monochrome brand follows the row's
colour on both Orca themes.

## Agents with no vendored mark

These Orca agent kinds keep the fallback: the brand's letter where we have one, otherwise Orca's plain
bot glyph, with the agent's own title from Orca. Lobe Icons publishes no mark for them:

`aider`, `ante`, `aug`, `autohand`, `codebuff`, `continue`, `crush`, `droid`, `dsh`, `freebuff`,
`hermes` (its Lobe mark is a 19 KB illustration, too heavy for a 12px row), `jcode`, `openclaw` (its
mark needs clip paths), `prime-agent`, `rovo`, `zcode`.

If one of those is published later under a license that permits bundling, add its path data to
`client/agent-icons.ts` and a row to this table.

## Lobe Icons license

```text
MIT License

Copyright (c) 2023 LobeHub

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
