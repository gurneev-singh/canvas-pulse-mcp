# canvas-pulse-mcp

**Zero-config Model Context Protocol (MCP) server for inspecting and debugging live web apps, HTML5 Canvas, and WebGL games locally.**

AI coding agents write frontend, Canvas, and WebGL code blind—they can't see when a layout overflows a `1280x720` laptop viewport, when a button click throws an uncaught exception, or when a render loop drops to 20 FPS on 1% lows. `canvas-pulse-mcp` gives agents eyes, an input runner, and a `requestAnimationFrame` profiler in **4 focused tools** instead of 30 bloated micro-tools.

- **npm:** `canvas-pulse-mcp` (`npx -y canvas-pulse-mcp`)
- **Official MCP Registry:** `io.github.gurneev-singh/canvas-pulse-mcp`
- **GitHub:** [gurneev-singh/canvas-pulse-mcp](https://github.com/gurneev-singh/canvas-pulse-mcp)

---

## One-Line Install & Run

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

Or add to `~/.codex/config.toml`:
```toml
[mcp_servers.canvas-pulse]
command = "npx"
args = ["-y", "canvas-pulse-mcp"]
```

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

## Why 4 Tools Instead of 30?

- **Zero-config launch**: Reuses a single headless local Chrome instance (`channel: 'chrome'`) and falls back to Playwright's bundled Chromium automatically.
- **Safe screenshot sizing**: Captures crisp viewport PNGs and automatically switches to compressed JPEG on heavy WebGL/textured scenes so responses never hit MCP payload limits.
- **Token-efficient**: `dom_snapshot` strips `<script>`, `<style>`, and invisible nodes into a tiny bounding-box + overflow tree; `interact_and_capture` returns a diff of *only newly triggered* errors.
- **Clean shutdown**: Handles `SIGINT`, `SIGTERM`, and `stdin` close so no zombie Chrome processes stay running.

---

## Try It Locally in 10 Seconds

This repo ships with **Pulse Defender** ([`examples/broken-game.html`](examples/broken-game.html)), a neon HTML5 Canvas arcade game with 3 intentional bugs:
1. **Horizontal overflow**: `#hud-ticker` is fixed at `1560px` wide (looks fine on wide monitors, overflows `1280x720` by `440px`).
2. **Frame jank spikes**: A `58ms` CPU stall every 10th frame drops 1% low FPS to ~20 FPS.
3. **Uncaught crash on click**: Clicking `#boost-btn` (*Activate Overdrive*) throws `TypeError: Cannot read properties of undefined (reading 'spawnRate')`.

Run the built-in end-to-end verification script (no external AI client required):
```bash
node examples/demo-verify.mjs
```

Or inspect the server interactively in your browser via MCP Inspector:
```bash
npx @modelcontextprotocol/inspector npx -y canvas-pulse-mcp
```

---

## 3 Copy-Pasteable Demo Prompts

### 1. Full Bug Hunt & Auto-Fix on the Broken Demo
> Inspect `examples/broken-game.html` using `inspect_page`, `profile_frames`, `dom_snapshot`, and `interact_and_capture` (click `#boost-btn`). Find every layout overflow, frame-time jank spike, and runtime crash, patch `examples/broken-game.html`, and re-verify until there are 0 errors, 0 overflow, and 0 jank spikes.

### 2. Profile & Fix Canvas / WebGL Frame Drops
> Profile my local game at `http://localhost:5173` with `profile_frames` (`duration_ms: 4000`). Report average FPS, 1% low FPS, jank spikes over 33.3ms, and WebGL draw calls/errors. Then inspect the render loop and eliminate the frame spikes.

### 3. Reproduce a UI Crash & Verify the Fix
> Open `http://localhost:3000`, use `dom_snapshot` to locate the checkout button, then run `interact_and_capture` to click it and enter a test email. Show me the newly triggered console/page errors and after-action screenshot, fix the handler, and re-run `interact_and_capture` to confirm zero new errors.

---

## Tool Reference

| Tool | Required Inputs | Optional Inputs | Output |
| --- | --- | --- | --- |
| `inspect_page` | `url` | `wait_ms` (`1500`), `viewport` (`1280x720`) | Console/page/network errors, `1280x720` overflow check, `<canvas>` list, compressed screenshot |
| `profile_frames` | `url` | `duration_ms` (`3000`, max `10000`) | Average FPS, 1% low FPS, jank spikes (`>33.3ms`), `<canvas>` sizes, WebGL draw calls & GL/context errors |
| `interact_and_capture` | `url`, `actions` | `click` (`selector` or `x`/`y`), `type`, `press`, `wait` | Step log, diff of *newly triggered* errors, compressed after-action screenshot |
| `dom_snapshot` | `url` | `selector` (`"body"`) | Pruned accessibility + pixel bounding-box tree with `overflowsViewport` & `interactive` flags |

## Development

```bash
npm install
npm run typecheck
npm run build
```
