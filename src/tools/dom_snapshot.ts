import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { browserManager } from '../browser.js';

export const domSnapshotInputSchema = {
  url: z
    .string()
    .min(1)
    .describe('URL of the page to snapshot'),
  selector: z
    .string()
    .min(1)
    .default('body')
    .describe('Root CSS selector to snapshot (default: "body")'),
};

export function registerDomSnapshotTool(server: McpServer): void {
  server.registerTool(
    'dom_snapshot',
    {
      title: 'DOM Snapshot',
      description:
        'Returns a pruned, token-efficient accessibility and pixel bounding-box tree rooted at selector (ignoring script/style tags and invisible nodes, and flagging interactive or viewport-overflowing elements) so coding agents can locate UI/canvas targets without bloating context.',
      inputSchema: domSnapshotInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ url, selector }) => {
      const { page } = await browserManager.ensurePage(url);

      const snapshot = await page.evaluate((rootSelector: string) => {
        const IGNORED_TAGS = new Set([
          'SCRIPT',
          'STYLE',
          'NOSCRIPT',
          'TEMPLATE',
          'META',
          'LINK',
          'HEAD',
          'TITLE',
          'BR',
          'HR',
        ]);

        const IMPLICIT_ROLES: Record<string, string> = {
          A: 'link',
          ARTICLE: 'article',
          ASIDE: 'complementary',
          BODY: 'document',
          BUTTON: 'button',
          CANVAS: 'canvas',
          FOOTER: 'contentinfo',
          FORM: 'form',
          H1: 'heading',
          H2: 'heading',
          H3: 'heading',
          H4: 'heading',
          H5: 'heading',
          H6: 'heading',
          HEADER: 'banner',
          IMG: 'img',
          INPUT: 'input',
          LI: 'listitem',
          MAIN: 'main',
          NAV: 'navigation',
          OL: 'list',
          OPTION: 'option',
          SECTION: 'region',
          SELECT: 'combobox',
          TABLE: 'table',
          TEXTAREA: 'textbox',
          UL: 'list',
        };

        const MAX_NODES = 250;
        const MAX_DEPTH = 12;
        let nodeCount = 0;
        let truncated = false;

        const root = document.querySelector(rootSelector);
        if (!root) {
          return {
            found: false,
            selector: rootSelector,
            url: window.location.href,
            error: `No element matched selector "${rootSelector}".`,
          };
        }

        const innerWidth = window.innerWidth;
        const innerHeight = window.innerHeight;

        interface SnapshotNode {
          tag: string;
          role: string;
          id?: string;
          class?: string;
          name?: string;
          bbox: { x: number; y: number; w: number; h: number };
          overflowsViewport?: boolean;
          interactive?: boolean;
          disabled?: boolean;
          children?: SnapshotNode[];
        }

        function getDirectText(el: Element): string {
          let text = '';
          for (const child of el.childNodes) {
            if (child.nodeType === Node.TEXT_NODE && child.textContent) {
              text += child.textContent + ' ';
            }
          }
          return text.replace(/\s+/g, ' ').trim();
        }

        function getAccessibleName(el: Element): string | undefined {
          const ariaLabel = el.getAttribute('aria-label')?.trim();
          if (ariaLabel) return ariaLabel.slice(0, 120);

          const alt = el.getAttribute('alt')?.trim();
          if (alt) return alt.slice(0, 120);

          const placeholder = el.getAttribute('placeholder')?.trim();
          if (placeholder) return placeholder.slice(0, 120);

          const title = el.getAttribute('title')?.trim();
          if (title) return title.slice(0, 120);

          const directText = getDirectText(el);
          if (directText) return directText.slice(0, 120);

          return undefined;
        }

        function isVisibleElement(el: Element): { visible: boolean; rect: DOMRect } {
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            parseFloat(style.opacity || '1') === 0
          ) {
            return { visible: false, rect };
          }
          if (el.getAttribute('aria-hidden') === 'true') {
            return { visible: false, rect };
          }
          if (style.display !== 'contents' && (rect.width <= 0 || rect.height <= 0)) {
            return { visible: false, rect };
          }
          return { visible: true, rect };
        }

        function walk(el: Element, depth: number): SnapshotNode | null {
          if (nodeCount >= MAX_NODES) {
            truncated = true;
            return null;
          }
          if (IGNORED_TAGS.has(el.tagName)) {
            return null;
          }
          if (el.tagName === 'SVG') {
            // Keep SVG root only as a leaf summary, skip deep vector paths
            const { visible, rect } = isVisibleElement(el);
            if (!visible) return null;
            nodeCount += 1;
            return {
              tag: 'svg',
              role: el.getAttribute('role') || 'img',
              ...(el.id ? { id: el.id } : {}),
              bbox: {
                x: Math.round(rect.left),
                y: Math.round(rect.top),
                w: Math.round(rect.width),
                h: Math.round(rect.height),
              },
            };
          }

          const { visible, rect } = isVisibleElement(el);
          if (!visible) {
            return null;
          }

          nodeCount += 1;
          const explicitRole = el.getAttribute('role')?.trim();
          const role = explicitRole || IMPLICIT_ROLES[el.tagName] || 'generic';
          const name = getAccessibleName(el);
          const classStr =
            typeof el.className === 'string' && el.className.trim()
              ? el.className.trim().split(/\s+/).slice(0, 4).join(' ')
              : undefined;

          const interactive =
            ['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'CANVAS'].includes(el.tagName) ||
            el.hasAttribute('tabindex') ||
            explicitRole === 'button' ||
            explicitRole === 'link';

          const overflowsViewport =
            rect.right > innerWidth + 1 || rect.left < -1;

          const children: SnapshotNode[] = [];
          if (depth < MAX_DEPTH) {
            for (const child of el.children) {
              if (nodeCount >= MAX_NODES) {
                truncated = true;
                break;
              }
              const visited = walk(child, depth + 1);
              if (visited) {
                children.push(visited);
              }
            }
          }

          // Collapse redundant generic wrapper divs with 1 child and no identity/overflow/text
          if (
            role === 'generic' &&
            !el.id &&
            !name &&
            !interactive &&
            !overflowsViewport &&
            children.length === 1
          ) {
            return children[0]!;
          }

          const node: SnapshotNode = {
            tag: el.tagName.toLowerCase(),
            role,
            ...(el.id ? { id: el.id } : {}),
            ...(classStr ? { class: classStr } : {}),
            ...(name ? { name } : {}),
            bbox: {
              x: Math.round(rect.left),
              y: Math.round(rect.top),
              w: Math.round(rect.width),
              h: Math.round(rect.height),
            },
            ...(overflowsViewport ? { overflowsViewport: true } : {}),
            ...(interactive ? { interactive: true } : {}),
            ...((el as HTMLButtonElement).disabled ? { disabled: true } : {}),
            ...(children.length > 0 ? { children } : {}),
          };

          return node;
        }

        const tree = walk(root, 0);

        return {
          found: true,
          url: window.location.href,
          selector: rootSelector,
          viewport: { width: innerWidth, height: innerHeight },
          nodeCount,
          truncated,
          tree,
        };
      }, selector);

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(snapshot, null, 2),
          },
        ],
      };
    }
  );
}
