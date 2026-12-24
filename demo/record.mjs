// Opens the demo pages against a host started by host.py and writes every answer the pages read to data.json.
// Usage: node demo/record.mjs <base> <token>   (needs dist/ and a Chromium; PLAYWRIGHT_CHANNEL=msedge uses Edge)
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import {PAGES} from './build.mjs';

const [base, token] = process.argv.slice(2);
const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon'};
const answers = {};
async function read(path) {
  if (answers[path]) return answers[path];
  const reply = await fetch(base + path, {headers: {Authorization: `Bearer ${token}`, Origin: base}});
  let body = null;
  try { body = JSON.parse(await reply.text()); } catch { /* An answer without JSON is recorded as null. */ }
  return (answers[path] = {status: reply.status, body});
}

const {chromium} = await import('playwright-core');
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? {channel: process.env.PLAYWRIGHT_CHANNEL} : {});
const context = await browser.newContext({viewport: {width: 1440, height: 900}});
await silenceBrowser(context);
await context.addInitScript(value => localStorage.setItem('bach_device_token', value), token);
await context.route(base + '/**', async route => {
  const request = route.request(), url = new URL(request.url());
  if (url.pathname.startsWith('/api/')) {
    if (request.method() !== 'GET') return route.fulfill({status: 405, json: {detail: 'demo'}});
    const {status, body} = await read(url.pathname + url.search);
    return route.fulfill({status, json: body});
  }
  const name = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = [name, name + '.html'].map(item => join(root, 'dist', item)).find(item => extname(item) && existsSync(item));
  return file ? route.fulfill({contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file)})
    : route.fulfill({status: 404});
});
const page = await context.newPage();
for (const path of PAGES) {
  await page.goto(base + path, {waitUntil: 'load'});
  await page.waitForTimeout(2500);
}
// What opens only after a click.
for (const {id} of (await read('/api/tasks')).body.tasks) await read(`/api/tasks/${id}`);
for (const role of (await read('/api/agent-studio/blueprints')).body.blueprints) {
  await read(`/api/agent-studio/blueprints/${role.id}`);
  await read(`/api/agent-studio/blueprints/${role.id}/revisions`);
  await read(`/api/agents/system-blueprint-${role.id}/memory`);
}
for (const {chat_id} of (await read('/api/chat-control/history')).body.sessions ?? [])
  await read('/api/chat-control/history?' + new URLSearchParams({chat_id, limit: 30, offset: 0}));
await browser.close();
const kept = Object.fromEntries(Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(new URL('data.json', import.meta.url), JSON.stringify(kept, null, 1) + '\n');
console.log(Object.entries(kept).map(([path, {status}]) => `${status} ${path}`).join('\n'));
