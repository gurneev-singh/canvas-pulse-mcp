#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { browserManager } from './browser.js';
import { registerInspectPageTool } from './tools/inspect_page.js';
import { registerProfileFramesTool } from './tools/profile_frames.js';
import { registerInteractAndCaptureTool } from './tools/interact_and_capture.js';
import { registerDomSnapshotTool } from './tools/dom_snapshot.js';

const server = new McpServer({
  name: 'canvas-pulse-mcp',
  version: '1.0.1',
});

registerInspectPageTool(server);
registerProfileFramesTool(server);
registerInteractAndCaptureTool(server);
registerDomSnapshotTool(server);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.error(`[canvas-pulse-mcp] Received ${signal}, closing browser and server...`);

  try {
    await browserManager.close();
    await server.close();
  } catch (err) {
    console.error('[canvas-pulse-mcp] Error during shutdown:', err);
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

process.stdin.on('close', () => {
  void shutdown('stdin-close');
});

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[canvas-pulse-mcp] MCP stdio server ready.');
}

main().catch(async (err) => {
  console.error('[canvas-pulse-mcp] Fatal startup error:', err);
  await browserManager.close().catch(() => undefined);
  process.exit(1);
});
