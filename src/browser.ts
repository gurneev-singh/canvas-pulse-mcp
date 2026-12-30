import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

export interface ViewportSize {
  width: number;
  height: number;
}

export interface CapturedScreenshot {
  data: string;
  mimeType: 'image/png' | 'image/jpeg';
  byteLength: number;
}

export interface ConsoleEntry {
  level: 'error' | 'warning';
  message: string;
  location?: string;
  timestamp: string;
}

export interface PageErrorEntry {
  message: string;
  stack?: string;
  timestamp: string;
}

export interface FailedRequestEntry {
  url: string;
  method: string;
  resourceType: string;
  status?: number;
  statusText?: string;
  failureText?: string;
  timestamp: string;
}

export interface DiagnosticsSnapshot {
  consoleErrors: ConsoleEntry[];
  consoleWarnings: ConsoleEntry[];
  pageErrors: PageErrorEntry[];
  failedRequests: FailedRequestEntry[];
}

export interface DiagnosticsCursor {
  consoleErrors: number;
  consoleWarnings: number;
  pageErrors: number;
  failedRequests: number;
}

export const DEFAULT_VIEWPORT: ViewportSize = { width: 1280, height: 720 };

const CHROMIUM_ARGS = [
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--disable-dev-shm-usage',
  ...(process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0
    ? ['--no-sandbox', '--disable-setuid-sandbox']
    : []),
];

const MAX_CAPTURED_ENTRIES = 200;

/**
 * Normalizes and validates http(s)://, file://, or absolute filesystem paths into a URL string.
 */
export function normalizeTargetUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('URL cannot be empty.');
  }

  // Support local absolute file paths seamlessly (Windows drive path or POSIX path)
  if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) {
    return pathToFileURL(path.resolve(trimmed)).href;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Invalid URL "${rawUrl}". Expected http://, https://, file://, or an absolute file path.`
    );
  }

  if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
    throw new Error(
      `Unsupported URL protocol "${parsed.protocol}". Expected http:, https:, or file:.`
    );
  }

  return parsed.href;
}

function pushBounded<T>(list: T[], item: T): void {
  if (list.length >= MAX_CAPTURED_ENTRIES) {
    list.shift();
  }
  list.push(item);
}

/**
 * Manages a single shared headless Chromium browser, context, and active page
 * with bounded diagnostic event capture and idempotent cleanup.
 */
export class BrowserManager {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private launchPromise: Promise<Browser> | null = null;
  private closing = false;
  private launchChannel: string = 'chrome';

  private consoleErrors: ConsoleEntry[] = [];
  private consoleWarnings: ConsoleEntry[] = [];
  private pageErrors: PageErrorEntry[] = [];
  private failedRequests: FailedRequestEntry[] = [];

  private async launchBrowser(): Promise<Browser> {
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }
    if (this.launchPromise) {
      return this.launchPromise;
    }

    this.launchPromise = (async () => {
      try {
        // Zero-config: prefer locally installed Chrome first
        const chromeBrowser = await chromium.launch({
          headless: true,
          channel: 'chrome',
          args: CHROMIUM_ARGS,
        });
        this.launchChannel = 'chrome';
        this.browser = chromeBrowser;
        return chromeBrowser;
      } catch (chromeErr) {
        try {
          // Fallback to Playwright's bundled Chromium
          const bundledBrowser = await chromium.launch({
            headless: true,
            args: CHROMIUM_ARGS,
          });
          this.launchChannel = 'chromium';
          this.browser = bundledBrowser;
          return bundledBrowser;
        } catch (fallbackErr) {
          const chromeMsg = chromeErr instanceof Error ? chromeErr.message : String(chromeErr);
          const fallbackMsg =
            fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
          throw new Error(
            `Failed to launch headless Chrome or Playwright Chromium.\n` +
              `- Chrome error: ${chromeMsg}\n` +
              `- Chromium fallback error: ${fallbackMsg}\n` +
              `Install Google Chrome or run: npx playwright install chromium`
          );
        }
      } finally {
        this.launchPromise = null;
      }
    })();

    return this.launchPromise;
  }

  private attachPageListeners(page: Page): void {
    page.on('console', (msg) => {
      const type = msg.type();
      if (type !== 'error' && type !== 'warning') {
        return;
      }
      const loc = msg.location();
      const locationStr =
        loc.url ? `${loc.url}:${loc.lineNumber ?? 0}:${loc.columnNumber ?? 0}` : undefined;
      const entry: ConsoleEntry = {
        level: type,
        message: msg.text(),
        ...(locationStr ? { location: locationStr } : {}),
        timestamp: new Date().toISOString(),
      };
      if (type === 'error') {
        pushBounded(this.consoleErrors, entry);
      } else {
        pushBounded(this.consoleWarnings, entry);
      }
    });

    page.on('pageerror', (err) => {
      pushBounded(this.pageErrors, {
        message: err.message,
        ...(err.stack ? { stack: err.stack } : {}),
        timestamp: new Date().toISOString(),
      });
    });

    page.on('response', (res) => {
      const status = res.status();
      if (status >= 400) {
        const req = res.request();
        pushBounded(this.failedRequests, {
          url: res.url(),
          method: req.method(),
          resourceType: req.resourceType(),
          status,
          statusText: res.statusText(),
          timestamp: new Date().toISOString(),
        });
      }
    });

    page.on('requestfailed', (req) => {
      pushBounded(this.failedRequests, {
        url: req.url(),
        method: req.method(),
        resourceType: req.resourceType(),
        failureText: req.failure()?.errorText ?? 'Request failed',
        timestamp: new Date().toISOString(),
      });
    });
  }

  private async ensureContextAndPage(viewport?: ViewportSize): Promise<Page> {
    if (this.closing) {
      throw new Error('BrowserManager is shutting down.');
    }

    const browser = await this.launchBrowser();

    if (!this.context) {
      this.context = await browser.newContext({
        viewport: viewport ?? DEFAULT_VIEWPORT,
      });
    }

    if (!this.page || this.page.isClosed()) {
      this.page = await this.context.newPage();
      await this.page.addInitScript(() => {
        const globalAny = window as unknown as {
          __canvasPulseContextLostCount?: number;
        };
        globalAny.__canvasPulseContextLostCount = 0;
        window.addEventListener(
          'webglcontextlost',
          () => {
            globalAny.__canvasPulseContextLostCount =
              (globalAny.__canvasPulseContextLostCount ?? 0) + 1;
          },
          true
        );
      });
      this.attachPageListeners(this.page);
    }

    if (viewport) {
      const current = this.page.viewportSize();
      if (!current || current.width !== viewport.width || current.height !== viewport.height) {
        await this.page.setViewportSize(viewport);
      }
    }

    return this.page;
  }

  public resetDiagnostics(): void {
    this.consoleErrors = [];
    this.consoleWarnings = [];
    this.pageErrors = [];
    this.failedRequests = [];
  }

  public getCursor(): DiagnosticsCursor {
    return {
      consoleErrors: this.consoleErrors.length,
      consoleWarnings: this.consoleWarnings.length,
      pageErrors: this.pageErrors.length,
      failedRequests: this.failedRequests.length,
    };
  }

  public getDiagnostics(): DiagnosticsSnapshot {
    return {
      consoleErrors: [...this.consoleErrors],
      consoleWarnings: [...this.consoleWarnings],
      pageErrors: [...this.pageErrors],
      failedRequests: [...this.failedRequests],
    };
  }

  public getDiagnosticsSince(cursor: DiagnosticsCursor): DiagnosticsSnapshot {
    return {
      consoleErrors: this.consoleErrors.slice(cursor.consoleErrors),
      consoleWarnings: this.consoleWarnings.slice(cursor.consoleWarnings),
      pageErrors: this.pageErrors.slice(cursor.pageErrors),
      failedRequests: this.failedRequests.slice(cursor.failedRequests),
    };
  }

  public getBrowserInfo(): { channel: string } {
    return { channel: this.launchChannel };
  }

  /**
   * Navigates cleanly to target URL (always reloading fresh) and resets diagnostic buffers.
   */
  public async navigateFresh(rawUrl: string, viewport?: ViewportSize): Promise<Page> {
    const targetUrl = normalizeTargetUrl(rawUrl);
    const page = await this.ensureContextAndPage(viewport ?? DEFAULT_VIEWPORT);
    this.resetDiagnostics();

    await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });

    // Give subresources a brief window to settle without hanging on persistent connections
    await page.waitForLoadState('load', { timeout: 5000 }).catch(() => undefined);
    return page;
  }

  /**
   * Reuses the active page if already on the normalized target URL; otherwise navigates to it.
   */
  public async ensurePage(rawUrl: string): Promise<{ page: Page; navigated: boolean }> {
    const targetUrl = normalizeTargetUrl(rawUrl);
    const page = await this.ensureContextAndPage();
    const currentUrl = page.url();

    if (currentUrl && currentUrl !== 'about:blank') {
      try {
        if (new URL(currentUrl).href === targetUrl) {
          return { page, navigated: false };
        }
      } catch {
        // Ignore parse failures and navigate
      }
    }

    this.resetDiagnostics();
    await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });
    await page.waitForLoadState('load', { timeout: 5000 }).catch(() => undefined);
    return { page, navigated: true };
  }

  /**
   * Cleanly shuts down page, context, and browser processes. Idempotent.
   */
  public async close(): Promise<void> {
    if (this.closing) {
      return;
    }
    this.closing = true;

    try {
      if (this.page && !this.page.isClosed()) {
        await this.page.close().catch(() => undefined);
      }
      if (this.context) {
        await this.context.close().catch(() => undefined);
      }
      if (this.browser && this.browser.isConnected()) {
        await this.browser.close().catch(() => undefined);
      }
    } finally {
      this.page = null;
      this.context = null;
      this.browser = null;
    }
  }
}

export const browserManager = new BrowserManager();

const MAX_PNG_BYTES = 500 * 1024;
const MAX_JPEG_BYTES = 700 * 1024;

/**
 * Captures a viewport screenshot as crisp PNG when compact, or compressed JPEG
 * on complex/WebGL pages to stay safely under MCP response size limits.
 */
export async function captureCompressedScreenshot(page: Page): Promise<CapturedScreenshot> {
  const pngBuffer = await page.screenshot({ type: 'png', fullPage: false });
  if (pngBuffer.byteLength <= MAX_PNG_BYTES) {
    return {
      data: pngBuffer.toString('base64'),
      mimeType: 'image/png',
      byteLength: pngBuffer.byteLength,
    };
  }

  let jpegBuffer = await page.screenshot({ type: 'jpeg', quality: 80, fullPage: false });
  if (jpegBuffer.byteLength > MAX_JPEG_BYTES) {
    jpegBuffer = await page.screenshot({ type: 'jpeg', quality: 60, fullPage: false });
  }

  return {
    data: jpegBuffer.toString('base64'),
    mimeType: 'image/jpeg',
    byteLength: jpegBuffer.byteLength,
  };
}
