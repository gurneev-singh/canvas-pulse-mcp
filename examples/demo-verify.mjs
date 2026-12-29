import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const saveDocs = process.argv.includes('--docs');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(__dirname, '..');
const serverEntry = path.join(projectDir, 'dist', 'index.js');
const demoUrl = pathToFileURL(path.join(projectDir, 'examples', 'broken-game.html')).href;
const fixedUrl = `${demoUrl}?fixed=1`;

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverEntry],
  cwd: projectDir,
  stderr: 'pipe',
});

if (transport.stderr) {
  transport.stderr.on('data', (chunk) => {
    process.stderr.write(`[server] ${chunk.toString()}`);
  });
}

const client = new Client(
  { name: 'canvas-pulse-demo', version: '1.0.0' },
  { capabilities: {} }
);

try {
  console.log('1) Connecting to canvas-pulse-mcp over stdio...');
  await client.connect(transport);

  const { tools } = await client.listTools();
  console.log('2) Registered MCP tools:', tools.map((t) => t.name));

  console.log('\n3) Calling inspect_page...');
  const inspectRes = await client.callTool({
    name: 'inspect_page',
    arguments: { url: demoUrl, wait_ms: 800 },
  });
  const inspectData = JSON.parse(inspectRes.content[0].text);
  console.log('   Horizontal overflow:', inspectData.horizontalOverflow, `(delta: ${inspectData.overflowDeltaPx}px)`);
  console.log('   Warnings:', inspectData.counts.consoleWarnings, '| Canvases:', inspectData.canvases.length);
  const inspectExt = inspectRes.content[1].mimeType === 'image/jpeg' ? 'jpg' : 'png';
  const inspectPngPath = path.join(projectDir, 'examples', `inspect-screenshot.${inspectExt}`);
  writeFileSync(inspectPngPath, Buffer.from(inspectRes.content[1].data, 'base64'));
  console.log('   Saved screenshot:', inspectPngPath, `(${inspectRes.content[1].mimeType})`);

  console.log('\n4) Calling profile_frames (1500ms)...');
  const profileRes = await client.callTool({
    name: 'profile_frames',
    arguments: { url: demoUrl, duration_ms: 1500 },
  });
  const profileData = JSON.parse(profileRes.content[0].text);
  console.log('   FPS:', profileData.fps, '| Jank spikes (>33.3ms):', profileData.jank.spikeCount);
  console.log('   Bottlenecks:', profileData.bottlenecks);

  console.log('\n5) Calling dom_snapshot...');
  const snapshotRes = await client.callTool({
    name: 'dom_snapshot',
    arguments: { url: demoUrl, selector: 'body' },
  });
  const snapshotData = JSON.parse(snapshotRes.content[0].text);
  console.log('   Pruned nodes:', snapshotData.nodeCount, '| Truncated:', snapshotData.truncated);

  console.log('\n6) Calling interact_and_capture (click #boost-btn)...');
  const interactRes = await client.callTool({
    name: 'interact_and_capture',
    arguments: {
      url: demoUrl,
      actions: [
        { type: 'click', selector: '#boost-btn' },
        { type: 'wait', ms: 200 },
      ],
    },
  });
  const interactData = JSON.parse(interactRes.content[0].text);
  console.log('   New page errors triggered:', interactData.newlyTriggered.pageErrors.map((e) => e.message));
  const clickExt = interactRes.content[1].mimeType === 'image/jpeg' ? 'jpg' : 'png';
  const clickPngPath = path.join(projectDir, 'examples', `after-click-screenshot.${clickExt}`);
  writeFileSync(clickPngPath, Buffer.from(interactRes.content[1].data, 'base64'));
  console.log('   Saved after-click screenshot:', clickPngPath, `(${interactRes.content[1].mimeType})`);

  if (saveDocs) {
    const docsDir = path.join(projectDir, 'docs');
    mkdirSync(docsDir, { recursive: true });
    writeFileSync(
      path.join(docsDir, `demo-inspect.${inspectExt}`),
      Buffer.from(inspectRes.content[1].data, 'base64')
    );

    console.log('\n7) Capturing fixed build screenshot (?fixed=1)...');
    const fixedRes = await client.callTool({
      name: 'inspect_page',
      arguments: { url: fixedUrl, wait_ms: 900 },
    });
    const fixedData = JSON.parse(fixedRes.content[0].text);
    const fixedExt = fixedRes.content[1].mimeType === 'image/jpeg' ? 'jpg' : 'png';
    writeFileSync(
      path.join(docsDir, `demo-fixed.${fixedExt}`),
      Buffer.from(fixedRes.content[1].data, 'base64')
    );
    console.log(
      '   Fixed build overflow:',
      fixedData.horizontalOverflow,
      '| Warnings:',
      fixedData.counts.consoleWarnings,
      '| Errors:',
      fixedData.counts.pageErrors
    );
  }

  console.log('\nDone! Open the two PNG screenshots above to see what the MCP server captured.');
} finally {
  await client.close();
  await transport.close();
}
