import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { browserManager, captureCompressedScreenshot, DEFAULT_VIEWPORT } from '../browser.js';

export const inspectPageInputSchema = {
  url: z
    .string()
    .min(1)
    .describe('URL of the web app or game to inspect (http://, https://, file://, or absolute path)'),
  wait_ms: z
    .number()
    .int()
    .min(0)
    .max(30000)
    .default(1500)
    .describe('Milliseconds to wait after navigation before capturing diagnostics and screenshot'),
  viewport: z
    .object({
      width: z.number().int().min(320).max(3840),
      height: z.number().int().min(200).max(2160),
    })
    .optional()
    .describe('Optional viewport dimensions (default: 1280x720)'),
};

export function registerInspectPageTool(server: McpServer): void {
  server.registerTool(
    'inspect_page',
    {
      title: 'Inspect Page',
      description:
        'Navigates a headless browser to a URL, captures console errors/warnings, uncaught page exceptions, failed network requests (HTTP >= 400 or aborted), layout overflow checks (scrollWidth > innerWidth), and returns a structured JSON summary plus a compressed PNG/JPEG viewport screenshot. Read-only inspection that does not modify source files.',
      inputSchema: inspectPageInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ url, wait_ms, viewport }) => {
      const targetViewport = viewport ?? DEFAULT_VIEWPORT;
      const page = await browserManager.navigateFresh(url, targetViewport);

      if (wait_ms > 0) {
        await page.waitForTimeout(wait_ms);
      }

      const diagnostics = browserManager.getDiagnostics();

      const pageCheck = await page.evaluate(() => {
        const docEl = document.documentElement;
        const innerWidth = window.innerWidth;
        const innerHeight = window.innerHeight;
        const scrollWidth = docEl.scrollWidth;
        const scrollHeight = docEl.scrollHeight;

        const overflowingElements: Array<{
          tag: string;
          id: string | null;
          className: string | null;
          right: number;
          left: number;
          width: number;
        }> = [];

        const candidates = document.querySelectorAll('body *');
        for (const el of candidates) {
          if (overflowingElements.length >= 10) {
            break;
          }
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') {
            continue;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) {
            continue;
          }
          if (rect.right > innerWidth + 1 || rect.left < -1) {
            overflowingElements.push({
              tag: el.tagName.toLowerCase(),
              id: el.id || null,
              className: typeof el.className === 'string' && el.className.trim() ? el.className.trim() : null,
              right: Math.round(rect.right),
              left: Math.round(rect.left),
              width: Math.round(rect.width),
            });
          }
        }

        const canvases = Array.from(document.querySelectorAll('canvas')).map((c, index) => ({
          index,
          id: c.id || null,
          width: c.width,
          height: c.height,
          clientWidth: c.clientWidth,
          clientHeight: c.clientHeight,
        }));

        return {
          title: document.title,
          finalUrl: window.location.href,
          viewport: { width: innerWidth, height: innerHeight },
          scroll: { scrollWidth, scrollHeight },
          horizontalOverflow: scrollWidth > innerWidth,
          overflowDeltaPx: Math.max(0, scrollWidth - innerWidth),
          overflowingElements,
          canvases,
        };
      });

      const screenshot = await captureCompressedScreenshot(page);

      const summary = {
        ...pageCheck,
        browser: browserManager.getBrowserInfo(),
        waitMs: wait_ms,
        screenshot: {
          mimeType: screenshot.mimeType,
          byteLength: screenshot.byteLength,
        },
        counts: {
          consoleErrors: diagnostics.consoleErrors.length,
          consoleWarnings: diagnostics.consoleWarnings.length,
          pageErrors: diagnostics.pageErrors.length,
          failedRequests: diagnostics.failedRequests.length,
        },
        diagnostics,
      };

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(summary, null, 2),
          },
          {
            type: 'image',
            data: screenshot.data,
            mimeType: screenshot.mimeType,
          },
        ],
      };
    }
  );
}
