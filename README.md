# canvas-pulse-mcp

Zero-config Model Context Protocol (MCP) server for inspecting and debugging live web apps, HTML5 Canvas, and WebGL games locally.

`canvas-pulse-mcp` gives AI coding agents eyes and a frame profiler inside a real headless Chromium browser—capturing visual screenshots, console/runtime errors, failed network requests, horizontal layout overflow, `requestAnimationFrame` FPS & jank spikes, interactive error diffs, and token-efficient DOM/accessibility bounding-box trees.

## Features

- **Zero-config launch**: Uses your locally installed Google Chrome (`channel: 'chrome'`) and automatically falls back to Playwright's bundled Chromium.
- **4 focused, high-impact MCP tools**:
  1. `inspect_page` — Navigates to a URL, captures `console.error`, `console.warn`, uncaught `pageerror` exceptions, failed network requests (`HTTP >= 400` or aborted), horizontal overflow (`scrollWidth > innerWidth` + offending elements), and returns a structured JSON summary + PNG screenshot.
  2. `profile_frames` — Injects a `requestAnimationFrame` + WebGL draw-call monitor to measure average FPS, 1% low FPS, jank spikes (`> 33.3ms`), `<canvas>` dimensions, and WebGL context/GL errors over `duration_ms` (default `3000ms`, max `10000ms`).
  3. `interact_and_capture` — Runs deterministic steps (`click` selector or `x`/`y`, `type`, `press`, `wait`), diffs newly triggered console/runtime/network errors, and returns an after-action PNG screenshot.
  4. `dom_snapshot` — Returns a pruned, token-efficient accessibility + pixel bounding-box tree (skipping `script`/`style` and invisible nodes) so agents can pinpoint broken or overflowing elements without blowing up context.
- **Clean stdio lifecycle**: Graceful `SIGINT`/`SIGTERM` and `stdin` close handling closes browser instances cleanly with no zombie processes.

---

## Quick Install

Run directly via `npx` without global installation:

```bash
npx -y canvas-pulse-mcp
```

### Claude Code

```bash
claude mcp add canvas-pulse -- npx -y canvas-pulse-mcp
```

### Claude Desktop

Add to your `claude_desktop_config.json`:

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

---

## Try It Locally with the Broken Game Demo

This repo includes [`examples/broken-game.html`](examples/broken-game.html) with three intentional bugs ready to inspect and fix:
1. Horizontal layout overflow (`#hud-ticker` fixed at `1560px` wide inside a `1280x720` viewport)
2. Canvas frame-time jank spikes (`> 33.3ms` CPU stall every 12th frame)
3. Uncaught `TypeError` runtime crash when clicking `#boost-btn` ("Activate Overdrive")

Serve it locally (or pass its `file://` URL directly):

```bash
npx serve examples
```

---

## 3 Copy-Pasteable Demo Prompts

### 1. Full Bug Hunt & Auto-Fix on the Broken Demo
> Inspect `examples/broken-game.html` using `inspect_page`, `profile_frames`, `dom_snapshot`, and `interact_and_capture` (click `#boost-btn`). Identify every visual overflow, frame-time jank spike, and runtime crash, then patch `examples/broken-game.html` and re-verify with all tools until there are 0 errors, 0 overflow, and 0 jank spikes.

### 2. Profile & Fix Canvas / WebGL Frame Drops
> Profile my local game at `http://localhost:5173` with `profile_frames` (`duration_ms: 4000`). Report average FPS, 1% low FPS, jank spikes over 33.3ms, and WebGL draw calls/errors. Then inspect the render loop in the codebase and eliminate the frame spikes.

### 3. Reproduce a UI Crash & Verify the Fix
> Open `http://localhost:3000`, use `dom_snapshot` to find the checkout button, then run `interact_and_capture` to click it and enter a test email. Show me the newly triggered console/page errors and after-action screenshot, fix the handler, and re-run `interact_and_capture` to confirm zero new errors.

---

## Tool Reference

| Tool | Required Inputs | Optional Inputs | Output |
| --- | --- | --- | --- |
| `inspect_page` | `url` | `wait_ms` (`1500`), `viewport` (`{ width: 1280, height: 720 }`) | JSON diagnostics + overflow check + PNG screenshot |
| `profile_frames` | `url` | `duration_ms` (`3000`, max `10000`) | JSON FPS, 1% low, jank spikes (`>33.3ms`), canvas & WebGL report |
| `interact_and_capture` | `url`, `actions` | Action-specific fields (`selector`, `x`, `y`, `text`, `key`, `ms`, `delay_ms`, `button`) | JSON error diff + step log + after-action PNG screenshot |
| `dom_snapshot` | `url` | `selector` (`"body"`) | Pruned accessibility + bounding-box JSON tree |

## Development

```bash
npm install
npm run build
npm run typecheck
```
