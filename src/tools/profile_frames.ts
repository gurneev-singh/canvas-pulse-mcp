import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { browserManager } from '../browser.js';

export const profileFramesInputSchema = {
  url: z
    .string()
    .min(1)
    .describe('URL of the page or canvas/WebGL game to profile'),
  duration_ms: z
    .number()
    .int()
    .min(250)
    .max(10000)
    .default(3000)
    .describe('Profiling duration in milliseconds (default: 3000, max: 10000)'),
};

export function registerProfileFramesTool(server: McpServer): void {
  server.registerTool(
    'profile_frames',
    {
      title: 'Profile Frames',
      description:
        'Injects a non-destructive requestAnimationFrame and WebGL draw-call monitor into the active page to measure average FPS, 1% low FPS, frame-time jank spikes (> 33.3ms), active <canvas> dimensions, and WebGL draw-call/context errors over duration_ms. Cleans up injected hooks when finished.',
      inputSchema: profileFramesInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ url, duration_ms }) => {
      const { page } = await browserManager.ensurePage(url);
      const cursor = browserManager.getCursor();

      const report = await page.evaluate(async (durationMs: number) => {
        const JANK_THRESHOLD_MS = 33.3;

        type DrawFn = (...args: unknown[]) => unknown;
        const restoreHooks: Array<() => void> = [];
        let drawCalls = 0;

        const hookPrototype = (proto: Record<string, unknown> | undefined) => {
          if (!proto) return;
          const methods = [
            'drawArrays',
            'drawElements',
            'drawArraysInstanced',
            'drawElementsInstanced',
          ];
          for (const method of methods) {
            const original = proto[method];
            if (typeof original === 'function') {
              const origFn = original as DrawFn;
              proto[method] = function (this: unknown, ...args: unknown[]) {
                drawCalls += 1;
                return origFn.apply(this, args);
              };
              restoreHooks.push(() => {
                proto[method] = origFn;
              });
            }
          }
        };

        if (typeof WebGLRenderingContext !== 'undefined') {
          hookPrototype(WebGLRenderingContext.prototype as unknown as Record<string, unknown>);
        }
        if (typeof WebGL2RenderingContext !== 'undefined') {
          hookPrototype(WebGL2RenderingContext.prototype as unknown as Record<string, unknown>);
        }

        let contextLostDuringWindow = 0;
        const onContextLost = () => {
          contextLostDuringWindow += 1;
        };
        window.addEventListener('webglcontextlost', onContextLost, true);

        const timestamps: number[] = [];

        try {
          await new Promise<void>((resolve) => {
            const start = performance.now();
            const step = (now: number) => {
              timestamps.push(now);
              if (now - start >= durationMs) {
                resolve();
                return;
              }
              requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          });
        } finally {
          window.removeEventListener('webglcontextlost', onContextLost, true);
          for (const restore of restoreHooks) {
            restore();
          }
        }

        const deltas: number[] = [];
        for (let i = 1; i < timestamps.length; i += 1) {
          const prev = timestamps[i - 1]!;
          const curr = timestamps[i]!;
          deltas.push(curr - prev);
        }

        const elapsedMs =
          timestamps.length >= 2
            ? timestamps[timestamps.length - 1]! - timestamps[0]!
            : durationMs;

        const round1 = (v: number) => Math.round(v * 10) / 10;
        const round2 = (v: number) => Math.round(v * 100) / 100;

        let avgFrameTimeMs = 0;
        let minFrameTimeMs = 0;
        let maxFrameTimeMs = 0;
        let p95FrameTimeMs = 0;
        let avgFps = 0;
        let onePercentLowFps = 0;
        const jankSpikesMs: number[] = [];

        if (deltas.length > 0) {
          const total = deltas.reduce((acc, d) => acc + d, 0);
          avgFrameTimeMs = total / deltas.length;
          avgFps = avgFrameTimeMs > 0 ? 1000 / avgFrameTimeMs : 0;

          const sortedAsc = [...deltas].sort((a, b) => a - b);
          minFrameTimeMs = sortedAsc[0]!;
          maxFrameTimeMs = sortedAsc[sortedAsc.length - 1]!;
          const p95Index = Math.min(
            sortedAsc.length - 1,
            Math.floor(sortedAsc.length * 0.95)
          );
          p95FrameTimeMs = sortedAsc[p95Index]!;

          const sortedDesc = [...sortedAsc].reverse();
          const worstCount = Math.max(1, Math.ceil(sortedDesc.length * 0.01));
          const worstSlice = sortedDesc.slice(0, worstCount);
          const worstAvgMs =
            worstSlice.reduce((acc, d) => acc + d, 0) / worstSlice.length;
          onePercentLowFps = worstAvgMs > 0 ? 1000 / worstAvgMs : 0;

          for (const dt of deltas) {
            if (dt > JANK_THRESHOLD_MS) {
              jankSpikesMs.push(round2(dt));
            }
          }
        }

        const glErrorName = (gl: WebGLRenderingContext | WebGL2RenderingContext, code: number): string => {
          if (code === gl.INVALID_ENUM) return 'INVALID_ENUM';
          if (code === gl.INVALID_VALUE) return 'INVALID_VALUE';
          if (code === gl.INVALID_OPERATION) return 'INVALID_OPERATION';
          if (code === gl.OUT_OF_MEMORY) return 'OUT_OF_MEMORY';
          if (code === gl.INVALID_FRAMEBUFFER_OPERATION) return 'INVALID_FRAMEBUFFER_OPERATION';
          if (code === gl.CONTEXT_LOST_WEBGL) return 'CONTEXT_LOST_WEBGL';
          return `GL_ERROR_${code}`;
        };

        const glErrors: Array<{ canvasIndex: number; error: string }> = [];
        let webglContextsDetected = 0;

        const canvases = Array.from(document.querySelectorAll('canvas')).map((c, index) => {
          let contextType: 'webgl2' | 'webgl' | '2d_or_none' = '2d_or_none';
          let webglContextLost = false;

          let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
          try {
            const gl2 = c.getContext('webgl2');
            if (gl2) {
              gl = gl2;
              contextType = 'webgl2';
            } else {
              const gl1 = c.getContext('webgl');
              if (gl1) {
                gl = gl1;
                contextType = 'webgl';
              }
            }
          } catch {
            // Ignore context inspection errors
          }

          if (gl) {
            webglContextsDetected += 1;
            webglContextLost = gl.isContextLost();
            const errCode = gl.getError();
            if (errCode !== gl.NO_ERROR) {
              glErrors.push({
                canvasIndex: index,
                error: glErrorName(gl, errCode),
              });
            }
          }

          return {
            index,
            id: c.id || null,
            className: typeof c.className === 'string' && c.className.trim() ? c.className.trim() : null,
            width: c.width,
            height: c.height,
            clientWidth: c.clientWidth,
            clientHeight: c.clientHeight,
            contextType,
            webglContextLost,
          };
        });

        const totalContextLost =
          ((window as unknown as { __canvasPulseContextLostCount?: number })
            .__canvasPulseContextLostCount ?? 0) + contextLostDuringWindow;

        const bottlenecks: string[] = [];
        if (deltas.length === 0) {
          bottlenecks.push('No animation frames recorded during profiling window (main thread may be blocked).');
        } else {
          if (jankSpikesMs.length > 0) {
            bottlenecks.push(
              `Detected ${jankSpikesMs.length} jank spike(s) > ${JANK_THRESHOLD_MS}ms (max frame time: ${round1(maxFrameTimeMs)}ms).`
            );
          }
          if (avgFps < 55) {
            bottlenecks.push(
              `Average frame rate is ${round1(avgFps)} FPS (below 60 FPS target).`
            );
          }
          if (onePercentLowFps < 30 && deltas.length >= 10) {
            bottlenecks.push(
              `1% low FPS dropped to ${round1(onePercentLowFps)} FPS, indicating periodic frame stalls.`
            );
          }
        }
        if (canvases.length === 0) {
          bottlenecks.push('No <canvas> elements detected on the page.');
        }
        if (glErrors.length > 0 || totalContextLost > 0) {
          bottlenecks.push(
            `WebGL errors detected (glErrors: ${glErrors.length}, contextLostEvents: ${totalContextLost}).`
          );
        }

        const topWorstSpikesMs = [...jankSpikesMs].sort((a, b) => b - a).slice(0, 10);

        return {
          url: window.location.href,
          durationMs: round1(elapsedMs),
          frameCount: deltas.length,
          fps: {
            average: round1(avgFps),
            onePercentLow: round1(onePercentLowFps),
          },
          frameTimeMs: {
            min: round2(minFrameTimeMs),
            average: round2(avgFrameTimeMs),
            p95: round2(p95FrameTimeMs),
            max: round2(maxFrameTimeMs),
          },
          jank: {
            thresholdMs: JANK_THRESHOLD_MS,
            spikeCount: jankSpikesMs.length,
            spikePercentage: deltas.length > 0 ? round1((jankSpikesMs.length / deltas.length) * 100) : 0,
            worstSpikesMs: topWorstSpikesMs,
          },
          canvases,
          webgl: {
            contextsDetected: webglContextsDetected,
            drawCalls,
            drawCallsPerSec: elapsedMs > 0 ? round1((drawCalls / elapsedMs) * 1000) : 0,
            contextLostEvents: totalContextLost,
            glErrors,
          },
          bottlenecks,
        };
      }, duration_ms);

      const newDiagnostics = browserManager.getDiagnosticsSince(cursor);
      const webglConsoleIssues = [
        ...newDiagnostics.consoleErrors,
        ...newDiagnostics.consoleWarnings,
      ].filter((e) => /webgl|gl_|shader|context lost/i.test(e.message));

      const fullReport = {
        ...report,
        webgl: {
          ...report.webgl,
          consoleWebGLErrors: webglConsoleIssues,
        },
        runtimeErrorsDuringProfile: newDiagnostics.pageErrors,
      };

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(fullReport, null, 2),
          },
        ],
      };
    }
  );
}
