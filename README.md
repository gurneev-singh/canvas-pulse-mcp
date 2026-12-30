<div align="center">
<table>
<tr>
<td>
<pre>
   ______                               ____        __
  / ____/___ _____ _   ______ ______   / __ \__  __/ /_____ ___
 / /   / __ `/ __ \ | / / __ `/ ___/  / /_/ / / / / / ___/ _ \
/ /___/ /_/ / / / / |/ / /_/ (__  )  / ____/ /_/ / (__  )  __/
\____/\__,_/_/ /_/|___/\__,_/____/  /_/    \__,_/_/____/\___/
</pre>
</td>
</tr>
</table>

<p><strong>Zero-Config MCP Server for Live Web Apps, HTML5 Canvas, and WebGL Game Debugging</strong></p>

<p>
  <a href="https://www.npmjs.com/package/canvas-pulse-mcp"><img src="https://img.shields.io/npm/v/canvas-pulse-mcp?color=38bdf8&style=flat-square" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/canvas-pulse-mcp"><img src="https://img.shields.io/npm/dm/canvas-pulse-mcp?color=a855f7&style=flat-square" alt="npm downloads" /></a>
  <a href="https://registry.modelcontextprotocol.io/v0.1/servers?search=canvas-pulse-mcp"><img src="https://img.shields.io/badge/MCP_Registry-io.github.gurneev--singh-22c55e?style=flat-square" alt="MCP Registry" /></a>
  <a href="https://glama.ai/mcp/servers/gurneev-singh/canvas-pulse-mcp"><img src="https://glama.ai/mcp/servers/gurneev-singh/canvas-pulse-mcp/badges/score.svg" alt="canvas-pulse-mcp MCP server" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-64748b?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square" alt="Node 20+" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square" alt="TypeScript" />
</p>

<p>
  <a href="#one-line-install">One-Line Install</a> •
  <a href="#live-demo-pulse-defender">Live Demo</a> •
  <a href="#how-the-closed-loop-works">How It Works</a> •
  <a href="#tool-reference">4 MCP Tools</a> •
  <a href="#3-copy-pasteable-demo-prompts">Demo Prompts</a>
</p>
</div>

---

AI coding agents write frontend, Canvas, and WebGL code **blind**—they can't tell when a CSS change overflows a `1280x720` laptop viewport, when a button click throws an uncaught exception, or when a render loop drops to 20 FPS on 1% lows.

Instead of exposing 30 noisy micro-tools that eat up your context window, **`canvas-pulse-mcp`** packs everything into **4 high-signal tools** over `stdio` using Playwright + your local Chrome/Chromium.

---

## One-Line Install

### Run directly (zero install)
```bash
npx -y canvas-pulse-mcp
```

### Claude Code
```bash
claude mcp add canvas-pulse -- npx -y canvas-pulse-mcp
```

### OpenAI Codex CLI
```bash
codex mcp add canvas-pulse -- npx -y canvas-pulse-mcp
```

<details>
<summary>Alternative: Codex TOML config (<code>~/.codex/config.toml</code>)</summary>

```toml
[mcp_servers.canvas-pulse]
command = "npx"
args = ["-y", "canvas-pulse-mcp"]
```

</details>

### Claude Desktop / Cursor / VS Code / MCP Clients
Add to your MCP config JSON (`claude_desktop_config.json`, `.cursor/mcp.json`, etc.):
```json
{
  "mcpServers": {
    "canvas-pulse": {
      "command": "npx",
      "args": ["-y", "canvas-pulse-mcp"]
    }
  }
}
```

### Clone from GitHub (for local hacking)
```bash
git clone https://github.com/gurneev-singh/canvas-pulse-mcp.git && cd canvas-pulse-mcp && npm install && npm run build
```

---

## How the Closed Loop Works

```mermaid
flowchart LR
    Agent["AI Coding Agent (Claude / Codex / Cursor)"] -->|"1. inspect_page / profile_frames"| MCP["canvas-pulse-mcp (stdio)"]
    MCP -->|"2. Launches local Chrome (zero config)"| Browser["Headless Chromium + WebGL"]
    Browser -->|"3. Screenshot + FPS/Jank + Overflow + Error Diff"| Agent
    Agent -->|"4. Patches code & verifies 0 errors via interact_and_capture"| MCP
```

- **Zero-config launch**: Prefers locally installed Chrome (`channel: 'chrome'`) and falls back to Playwright Chromium automatically.
- **Payload-safe screenshots**: Captures crisp viewport PNGs and auto-switches to compressed JPEG on heavy WebGL/textured pages so responses never hit MCP size limits.
- **Token-efficient**: `dom_snapshot` strips `<script>`, `<style>`, and invisible nodes into a tiny bounding-box + overflow tree; `interact_and_capture` diffs *only newly triggered* errors.
- **Clean shutdown**: Handles `SIGINT`, `SIGTERM`, and `stdin` close so no zombie Chrome processes remain.

---

## Live Demo: Pulse Defender

This repo includes **Pulse Defender** ([`examples/broken-game.html`](examples/broken-game.html)), a neon HTML5 Canvas arcade shooter with 3 intentional bugs ready to inspect and fix:

1. **Hidden Laptop Overflow**: `#hud-ticker` is `1560px` wide—looks fine on a `1920px` monitor, but overflows `1280x720` by `440px`.
2. **Periodic Frame Jank**: A `58ms` CPU stall every 10th frame drops 1% low FPS to `20 FPS`.
3. **Click-Triggered Crash**: Clicking `#boost-btn` (*Activate Overdrive*) throws `Uncaught TypeError: Cannot read properties of undefined (reading 'spawnRate')`.

<table>
  <tr>
    <th width="50%">1. Broken Build (<code>inspect_page</code> + <code>interact_and_capture</code>)</th>
    <th width="50%">2. Fixed Build (Verified by <code>canvas-pulse-mcp</code>)</th>
  </tr>
  <tr>
    <td><img src="docs/demo-inspect.png" alt="Pulse Defender broken build with horizontal overflow" /></td>
    <td><img src="docs/demo-fixed.png" alt="Pulse Defender fixed build with 0px overflow and Overdrive active" /></td>
  </tr>
  <tr>
    <td>Catches <code>440px</code> horizontal overflow (red banner clipped off right edge), <code>8</code> jank spikes (<code>20 FPS</code> 1% low), and the <code>spawnRate</code> crash on click.</td>
    <td><code>0px</code> overflow (banner fits cleanly inside viewport), <code>0</code> jank spikes, and <strong>Overdrive Active</strong> running with <code>0</code> runtime errors.</td>
  </tr>
</table>

<details>
<summary>Sample <code>profile_frames</code> JSON output on Pulse Defender</summary>

```json
{
  "fps": {
    "average": 49.7,
    "onePercentLow": 20
  },
  "frameTimeMs": {
    "min": 16.3,
    "average": 19.59,
    "p95": 49.9,
    "max": 49.9
  },
  "jank": {
    "thresholdMs": 33.3,
    "spikeCount": 8,
    "worstSpikesMs": [49.9, 49.9, 49.8]
  },
  "bottlenecks": [
    "Detected 8 jank spike(s) > 33.3ms (max frame time: 49.9ms).",
    "Average frame rate is 49.7 FPS (below 60 FPS target).",
    "1% low FPS dropped to 20 FPS, indicating periodic frame stalls."
  ]
}
```

</details>

### Run the Demo Yourself in 10 Seconds
```bash
# Run all 4 MCP tools end-to-end against Pulse Defender (no AI client needed)
node examples/demo-verify.mjs

# Or explore interactively in your browser with MCP Inspector
npx @modelcontextprotocol/inspector npx -y canvas-pulse-mcp
```

---

## Tool Reference

| Tool | Required Inputs | Optional Inputs | What It Returns |
| --- | --- | --- | --- |
| `inspect_page` | `url` | `wait_ms` (`1500`), `viewport` (`1280x720`) | Console/page/network errors, `1280x720` overflow delta + offending selectors, `<canvas>` list, compressed screenshot |
| `profile_frames` | `url` | `duration_ms` (`3000`, max `10000`) | Average FPS, 1% low FPS, jank spikes (`>33.3ms`), `<canvas>` sizes, WebGL draw calls & GL/context errors |
| `interact_and_capture` | `url`, `actions` | `click` (`selector` or `x`/`y`), `type`, `press`, `wait` | Step execution log, diff of *newly triggered* errors, compressed after-action screenshot |
| `dom_snapshot` | `url` | `selector` (`"body"`) | Pruned accessibility + bounding-box tree (`overflowsViewport` & `interactive` flags, zero script/style bloat) |

---

## 3 Copy-Pasteable Demo Prompts

### 1. Full Bug Hunt & Auto-Fix on Pulse Defender
> Inspect `examples/broken-game.html` using `inspect_page`, `profile_frames`, `dom_snapshot`, and `interact_and_capture` (click `#boost-btn`). Find every layout overflow, frame-time jank spike, and runtime crash, patch `examples/broken-game.html`, and re-verify until there are 0 errors, 0 overflow, and 0 jank spikes.

### 2. Profile & Fix Canvas / WebGL Frame Drops
> Profile my local game at `http://localhost:5173` with `profile_frames` (`duration_ms: 4000`). Report average FPS, 1% low FPS, jank spikes over 33.3ms, and WebGL draw calls/errors. Then inspect the render loop and eliminate the frame spikes.

### 3. Reproduce a UI Crash & Verify the Fix
> Open `http://localhost:3000`, use `dom_snapshot` to locate the checkout button, then run `interact_and_capture` to click it and enter a test email. Show me the newly triggered console/page errors and after-action screenshot, fix the handler, and re-run `interact_and_capture` to confirm zero new errors.

---

## Development

```bash
npm install
npm run typecheck
npm run build
```

## License

[MIT](LICENSE)
