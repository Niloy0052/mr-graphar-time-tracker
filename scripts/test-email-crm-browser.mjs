// Local-only browser regression checks. All Gmail/API traffic is intercepted.
// Requires Playwright and its Chromium browser; never uses production data.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const output = '/private/tmp/mr-graphar-crm-qa';
const reportOnly = process.argv.includes('--report-only');
const now = Date.now();
const ago = days => new Date(now - days * 86400000).toISOString();
const history = [
  { request_id: 'fixture-1', recipient: 'jordan@northstar.example', subject: 'A clearer visual direction for your product listing', created_at: ago(0.2), reply_count: 2, last_reply_from: 'Jordan Lee <jordan@northstar.example>', last_reply_text: 'Thanks, Niloy. Could you share your availability and a sample direction for our new collection?', last_reply_at: ago(0.1) },
  { request_id: 'fixture-2', recipient: 'alexandra.morgan.partnerships@long-client-name.example', subject: 'Product imagery and an intentionally long subject that should remain readable without overlapping other columns', created_at: ago(1), reply_count: 1, last_reply_from: 'Alexandra Morgan <alexandra.morgan.partnerships@long-client-name.example>', last_reply_text: 'This is helpful. Let’s discuss the details of the project.', last_reply_at: ago(0.5) },
  { request_id: 'fixture-3', recipient: 'hello@atlas.example', subject: 'A focused idea for your Amazon listing', created_at: ago(4), reply_count: 0 },
  { request_id: 'fixture-4', recipient: 'team@evergreen.example', subject: 'A visual suggestion for Evergreen', created_at: ago(1), reply_count: 0 },
  { request_id: 'fixture-5', recipient: 'creative@studio.example', subject: 'New collection — listing imagery', created_at: ago(8), reply_count: 1, stage: 'completed', last_reply_from: 'Studio Team <creative@studio.example>', last_reply_text: 'All set, thank you for the update.', last_reply_at: ago(7) },
  { request_id: 'fixture-6', recipient: 'team@untracked.example', subject: '<img src=x onerror="window.__crmUnsafe=true"> is plain text, never markup', created_at: ago(2), thread_id: '', tracking_error: 'Older message is not available for tracking.' },
  { request_id: 'fixture-7', recipient: 'buyer@pending.example', subject: 'Delivery confirmation pending', created_at: ago(0.4), status: 'pending' },
].map(row => ({ status: 'accepted', sender: 'studio@example.invalid', thread_id: row.request_id, stage: 'contacted', ...row }));

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    let path = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) path = resolve(path, 'index.html');
    if (!path.startsWith(root + sep)) { response.writeHead(403).end(); return; }
    const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
    response.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream' });
    response.end(await readFile(path));
  } catch { response.writeHead(404).end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
await mkdir(output, { recursive: true });
let browser;
const violations = [];
const errors = [];
const posts = [];
let emptyFixture = false;
try {
  browser = await chromium.launch({ headless: true, channel: process.env.CRM_QA_BROWSER || 'chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const origin = `http://127.0.0.1:${server.address().port}`;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const path = url.pathname.replace('/api/admin/email-studio', '');
    if (route.request().method() !== 'GET') {
      posts.push(path);
      return route.fulfill({ status: 403, json: { error: 'Browser fixture never sends email or changes server data.' } });
    }
    if (path === '/status') return route.fulfill({ json: { gmail: { connected: true, configured: true, replies_enabled: true, email: 'studio@example.invalid', daily_limit: 20 } } });
    if (path === '/history') return route.fulfill({ json: { history: emptyFixture ? [] : history, tracking: true } });
    if (path === '/thread') {
      const row = history.find(item => item.request_id === url.searchParams.get('request_id'));
      return route.fulfill({ json: { messages: [
        { is_reply: false, from: 'MR Graphar <studio@example.invalid>', date: ago(1), text: 'Hi there,\n\nI noticed an opportunity to make your product’s key benefit clearer at a glance. I would be happy to share a short visual direction.\n\nBest,\nNiloy' },
        { is_reply: true, from: row?.last_reply_from || row?.recipient, date: ago(0.5), text: row?.last_reply_text || 'Thank you for reaching out. Could you share more details?' },
      ] } });
    }
    return route.fulfill({ status: 404, json: { error: 'Unknown mocked endpoint' } });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/email-studio/');
  await page.evaluate(() => document.body.classList.add('office-embedded'));
  await page.waitForFunction(() => Number(document.getElementById('history-sent-count').textContent) > 0);

  async function show(view) {
    await page.locator('.crm-nav [data-crm-view="' + view + '"]').click();
    await page.locator('#' + view + '-panel').waitFor({ state: 'visible' });
  }
  async function inspect(view, width) {
    const measurement = await page.evaluate(() => {
      const root = document.documentElement;
      return { width: root.clientWidth, scrollWidth: root.scrollWidth };
    });
    if (measurement.scrollWidth > measurement.width + 1) violations.push(`${view} at ${width}px: horizontal overflow ${measurement.scrollWidth - measurement.width}px`);
    await page.screenshot({ path: `${output}/${view}-${width}.png`, fullPage: true });
  }

  for (const width of [1440, 1024, 768, 390, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const view of ['overview', 'tracker', 'conversations', 'templates', 'compose']) {
      await show(view);
      if (view === 'conversations') {
        if(width<=680)await page.evaluate(()=>document.querySelector('.conversation-shell').classList.remove('has-selection'));
        await page.locator('.conversation-card').first().click();
        await page.locator('#conversation-view .conversation-actions textarea').waitFor();
      }
      await inspect(view, width);
    }
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  await show('tracker');
  await page.locator('#history-search').fill('no-match-unique');
  assert.equal(await page.locator('#send-history-list .history-summary').count(), 0);
  await page.locator('#history-search').fill('');
  await page.locator('#send-history-list [data-request-id="fixture-1"]').click();
  await page.locator('.history-conversation textarea').first().waitFor();
  await page.locator('.history-conversation textarea').first().fill('Draft kept during background sync.');
  await page.evaluate(() => refreshSendHistory());
  const trackerDraft = await page.locator('.history-conversation textarea').first().inputValue().catch(() => '');
  if (trackerDraft !== 'Draft kept during background sync.') violations.push('Tracker draft was lost during background sync.');
  assert.equal(await page.evaluate(() => Boolean(window.__crmUnsafe)), false, 'Subjects must stay text, not executable markup');

  await page.locator('#close-outreach').click();

  await show('conversations');
  await page.locator('#conversation-search').fill('Alexandra');
  assert.equal(await page.locator('.conversation-card:visible').count(),1);
  await page.locator('#conversation-search').fill('no-matching-client');
  assert.equal(await page.locator('.conversation-card:visible').count(),0);
  assert.equal(await page.locator('#conversation-search-empty').isVisible(),true);
  await page.locator('#conversation-search').fill('');
  await page.locator('.conversation-card').first().click();
  await page.locator('#conversation-view .conversation-actions textarea').waitFor();
  await page.locator('#conversation-view .conversation-actions textarea').fill('Inbox draft stays with this client.');
  await page.locator('.conversation-card').nth(1).click();
  await page.locator('#conversation-view .conversation-actions textarea').waitFor();
  await page.locator('.conversation-card').first().click();
  await page.locator('#conversation-view .conversation-actions textarea').waitFor();
  const inboxDraft = await page.locator('#conversation-view .conversation-actions textarea').inputValue();
  if (inboxDraft !== 'Inbox draft stays with this client.') violations.push('Inbox draft was lost when switching conversations.');

  emptyFixture = true;
  await page.evaluate(() => refreshSendHistory());
  await show('tracker');
  assert.equal(await page.locator('.history-summary').count(), 0);
  await inspect('empty-tracker', 1440);
  await show('conversations');
  assert.equal(await page.locator('.conversation-card').count(), 0);
  await inspect('empty-inbox', 1440);
  assert.deepEqual(posts, [], 'Browser QA must not trigger mutations or send email');
  assert.deepEqual(errors, [], 'No browser JavaScript exceptions');
  console.log(JSON.stringify({ screenshots: output, widths: [1440, 1024, 768, 390, 375], violations, errors, posts }, null, 2));
  if (!reportOnly) assert.deepEqual(violations, [], 'CRM browser regressions');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
