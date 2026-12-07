// Draws a ticket in a headless browser by opening the app's own "?render=<token>" page, so the bot
// sends exactly the PNG / PDF the web export buttons produce.
import { randomBytes } from 'crypto';
import { chromium, type Browser } from 'playwright-core';
import type { TicketRenderPayload } from '../../src/utils/telegramFormat';

// Globals set by src/TicketRenderPage.tsx inside the headless page.
interface RenderWindow {
  __ticketReady?: boolean;
  __ticketError?: string;
  __exportTicket?: (kind: 'png' | 'pdf') => Promise<string>;
}

const PAYLOAD_TTL_MS = 2 * 60 * 1000;
const payloads = new Map<string, { payload: TicketRenderPayload; expiresAt: number }>();

/** Read by GET /api/telegram/render/:token (local requests only). */
export function readRenderPayload(token: string): TicketRenderPayload | null {
  const entry = payloads.get(token);
  if (!entry || entry.expiresAt < Date.now()) return null;
  return entry.payload;
}

let browserPromise: Promise<Browser> | null = null;

// Uses a browser already on the machine: TELEGRAM_RENDER_BROWSER (path), else Playwright's cached
// Chromium, else the installed Google Chrome. Nothing is downloaded at runtime.
async function launchBrowser(): Promise<Browser> {
  const executablePath = process.env.TELEGRAM_RENDER_BROWSER?.trim();
  if (executablePath) return chromium.launch({ executablePath });
  try {
    return await chromium.launch();
  } catch {
    return chromium.launch({ channel: 'chrome' });
  }
}

function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = launchBrowser().then((browser) => {
      browser.on('disconnected', () => {
        browserPromise = null;
      });
      return browser;
    });
    browserPromise.catch(() => {
      browserPromise = null;
    });
  }
  return browserPromise;
}

// One ticket at a time: html2canvas at 3x is heavy and a desk rarely needs more.
let queue: Promise<unknown> = Promise.resolve();

export function renderTicket(payload: TicketRenderPayload, kind: 'png' | 'pdf', baseUrl: string): Promise<Buffer> {
  const job = queue.then(() => renderNow(payload, kind, baseUrl));
  queue = job.catch(() => undefined);
  return job;
}

async function renderNow(payload: TicketRenderPayload, kind: 'png' | 'pdf', baseUrl: string): Promise<Buffer> {
  const token = randomBytes(18).toString('base64url');
  payloads.set(token, { payload, expiresAt: Date.now() + PAYLOAD_TTL_MS });
  const browser = await getBrowser();
  const page = await browser.newPage({ viewport: { width: 640, height: 1000 } });
  try {
    await page.goto(`${baseUrl}/?render=${token}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForFunction(
      () => {
        const w = window as unknown as RenderWindow;
        return Boolean(w.__ticketReady || w.__ticketError);
      },
      null,
      { timeout: 60_000 },
    );
    const pageError = await page.evaluate(() => (window as unknown as RenderWindow).__ticketError);
    if (pageError) throw new Error(`Trang vẽ phiếu lỗi: ${pageError}`);
    const base64 = await page.evaluate((k) => (window as unknown as RenderWindow).__exportTicket!(k), kind);
    return Buffer.from(base64, 'base64');
  } finally {
    payloads.delete(token);
    await page.close().catch(() => undefined);
  }
}

export async function closeRenderer(): Promise<void> {
  const browser = await browserPromise?.catch(() => null);
  await browser?.close().catch(() => undefined);
}
