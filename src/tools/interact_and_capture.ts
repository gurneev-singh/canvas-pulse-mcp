import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { browserManager, captureCompressedScreenshot } from '../browser.js';

const clickActionSchema = z.object({
  type: z.literal('click'),
  selector: z.string().min(1).optional().describe('CSS selector to click'),
  x: z.number().optional().describe('Viewport X coordinate (used when selector is omitted)'),
  y: z.number().optional().describe('Viewport Y coordinate (used when selector is omitted)'),
  button: z.enum(['left', 'right', 'middle']).optional().describe('Mouse button (default: left)'),
});

const typeActionSchema = z.object({
  type: z.literal('type'),
  text: z.string().describe('Text to type'),
  selector: z
    .string()
    .min(1)
    .optional()
    .describe('Optional CSS selector to focus/click before typing'),
  delay_ms: z
    .number()
    .int()
    .min(0)
    .max(500)
    .optional()
    .describe('Optional per-character typing delay in ms'),
});

const pressActionSchema = z.object({
  type: z.literal('press'),
  key: z.string().min(1).describe('Key name to press (e.g., "Enter", "Space", "ArrowUp", "Escape")'),
  selector: z
    .string()
    .min(1)
    .optional()
    .describe('Optional CSS selector to focus before pressing key'),
});

const waitActionSchema = z.object({
  type: z.literal('wait'),
  ms: z.number().int().min(0).max(30000).describe('Duration in ms to wait'),
});

export const interactAndCaptureInputSchema = {
  url: z
    .string()
    .min(1)
    .describe('URL of the page to interact with'),
  actions: z
    .array(
      z.discriminatedUnion('type', [
        clickActionSchema,
        typeActionSchema,
        pressActionSchema,
        waitActionSchema,
      ])
    )
    .min(1)
    .max(50)
    .describe('Ordered list of deterministic actions: click (selector or x/y), type, press, or wait'),
};

export function registerInteractAndCaptureTool(server: McpServer): void {
  server.registerTool(
    'interact_and_capture',
    {
      title: 'Interact and Capture',
      description:
        'Executes a deterministic sequence of UI or game interactions (click selector or x/y, type text, press key, wait ms) in the active browser page, records newly triggered console/runtime errors or failed network requests during those steps, and returns an after-action PNG/JPEG screenshot plus an error diff.',
      inputSchema: interactAndCaptureInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ url, actions }) => {
      const { page } = await browserManager.ensurePage(url);
      const beforeCursor = browserManager.getCursor();

      const executedSteps: Array<{
        step: number;
        type: string;
        target: string;
        status: 'ok' | 'failed';
        error?: string;
      }> = [];

      for (let i = 0; i < actions.length; i += 1) {
        const action = actions[i]!;
        const stepNumber = i + 1;

        try {
          if (action.type === 'click') {
            const button = action.button ?? 'left';
            if (action.selector) {
              await page.locator(action.selector).first().click({ button, timeout: 10000 });
              executedSteps.push({
                step: stepNumber,
                type: 'click',
                target: `selector:${action.selector}`,
                status: 'ok',
              });
            } else if (action.x !== undefined && action.y !== undefined) {
              await page.mouse.click(action.x, action.y, { button });
              executedSteps.push({
                step: stepNumber,
                type: 'click',
                target: `coords:(${action.x},${action.y})`,
                status: 'ok',
              });
            } else {
              throw new Error('click action requires either "selector" or both "x" and "y".');
            }
          } else if (action.type === 'type') {
            if (action.selector) {
              const loc = page.locator(action.selector).first();
              await loc.click({ timeout: 10000 });
              await loc.pressSequentially(action.text, { delay: action.delay_ms ?? 15 });
              executedSteps.push({
                step: stepNumber,
                type: 'type',
                target: `selector:${action.selector}`,
                status: 'ok',
              });
            } else {
              await page.keyboard.type(action.text, { delay: action.delay_ms ?? 15 });
              executedSteps.push({
                step: stepNumber,
                type: 'type',
                target: 'focused-element',
                status: 'ok',
              });
            }
          } else if (action.type === 'press') {
            if (action.selector) {
              await page.locator(action.selector).first().focus({ timeout: 10000 });
            }
            await page.keyboard.press(action.key);
            executedSteps.push({
              step: stepNumber,
              type: 'press',
              target: action.selector ? `${action.key} on ${action.selector}` : action.key,
              status: 'ok',
            });
          } else if (action.type === 'wait') {
            await page.waitForTimeout(action.ms);
            executedSteps.push({
              step: stepNumber,
              type: 'wait',
              target: `${action.ms}ms`,
              status: 'ok',
            });
          }
        } catch (err) {
          executedSteps.push({
            step: stepNumber,
            type: action.type,
            target:
              action.type === 'click'
                ? action.selector ?? `(${action.x ?? '?'},${action.y ?? '?'})`
                : action.type === 'wait'
                  ? `${action.ms}ms`
                  : action.type === 'press'
                    ? action.key
                    : action.selector ?? 'keyboard',
            status: 'failed',
            error: err instanceof Error ? err.message : String(err),
          });
          break;
        }
      }

      // Allow async event handlers / rAF callbacks a brief tick to emit errors
      if (actions[actions.length - 1]?.type !== 'wait') {
        await page.waitForTimeout(150);
      }

      const diff = browserManager.getDiagnosticsSince(beforeCursor);
      const screenshot = await captureCompressedScreenshot(page);

      const summary = {
        url: page.url(),
        executedSteps,
        screenshot: {
          mimeType: screenshot.mimeType,
          byteLength: screenshot.byteLength,
        },
        baselineCounts: beforeCursor,
        newIssueCounts: {
          consoleErrors: diff.consoleErrors.length,
          consoleWarnings: diff.consoleWarnings.length,
          pageErrors: diff.pageErrors.length,
          failedRequests: diff.failedRequests.length,
          totalNewErrors:
            diff.consoleErrors.length +
            diff.pageErrors.length +
            diff.failedRequests.length,
        },
        newlyTriggered: diff,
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
