// Read-only regression checks for the CRM shell. No server, accounts or emails.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const html = read('email-studio/index.html');
const css = read('email-studio/workspace-crm.css');
const send = read('email-studio/send.js');
const navigation = read('email-studio/crm.js');
const backend = read('src/email-studio.js');

assert.match(css,/--brand-blue:#0080ff/i,'Primary brand accent matches the supplied logo');
assert.match(css,/--brand-green:#32cd33/i,'Secondary brand accent matches sampled logo pixels');
assert.match(css,/--brand-action:#0066cc/i,'White-label buttons use a readable darker blue');
const luminance=hex=>{const values=hex.match(/\w\w/g).map(pair=>parseInt(pair,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return values[0]*.2126+values[1]*.7152+values[2]*.0722;};
const contrast=(a,b)=>{const values=[luminance(a),luminance(b)].sort((x,y)=>y-x);return(values[0]+.05)/(values[1]+.05);};
assert(contrast('0066cc','ffffff')>=4.5,'Primary buttons meet AA small-text contrast');
assert(contrast('1b6c24','e8fae8')>=4.5,'Reply status text remains readable');

const styles = [...html.matchAll(/<link\b[^>]*href="([^"]+\.css(?:\?[^"]*)?)"[^>]*>/g)].map(match => match[1].split('?')[0]);
assert.equal(styles.at(-1), 'workspace-crm.css', 'CRM redesign stylesheet must load last without changing the exported email template');
assert.match(css, /\.crm-nav\b/, 'Navigation must be styled in the workspace stylesheet');
assert.match(css, /@media\s*\(/, 'Responsive workspace layout must be present');
assert.match(css, /focus-visible/, 'Keyboard focus must remain visible');

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
assert.equal(new Set(ids).size, ids.length, 'Duplicate DOM IDs can bind controls to the wrong node');
for (const view of ['overview', 'compose', 'tracker', 'conversations', 'templates']) {
  assert(ids.includes(view + '-panel'), `Existing panel ID retained: ${view}`);
  assert.match(html, new RegExp('data-crm-view="' + view + '"'), `Existing view navigation retained: ${view}`);
}
for (const id of ['connect-gmail', 'direct-send', 'confirm-direct', 'direct-dialog', 'gmail-dialog', 'history-search', 'history-filter', 'refresh-history', 'conversation-sync', 'send-history-list', 'conversation-list', 'conversation-view', 'import', 'import-file']) {
  assert(ids.includes(id), `Existing workflow control ID retained: ${id}`);
}
assert.match(html, /<details\b[^>]*class="[^"]*\bmail-connections\b/, 'Connections must be grouped in a native disclosure');
assert.match(html, /data-tracker-filter="all"/, 'Quick filters must include an all-outreach reset');
assert.match(navigation + send, /data-tracker-filter/, 'Quick filters must be connected to the existing tracker behavior');
assert.match(html, /<dialog\b[^>]*id="outreach-drawer"/, 'Thread reader must use a native dialog');
for (const id of ['close-outreach', 'outreach-drawer-body']) assert(ids.includes(id), `Thread drawer control retained: ${id}`);
assert.match(send + navigation, /close-outreach/, 'Drawer must have an explicit working close control');
assert.match(send + navigation, /outreach-drawer-body/, 'Thread must render inside the drawer body');

// Exercise status semantics from the actual functions, without running any API calls.
const extract = (start, end) => send.slice(send.indexOf(start), send.indexOf(end, send.indexOf(start)));
const statusSource = extract('function historyState(', 'function crmDate(') + extract('function statusLabel(', 'function threadMessage(');
assert.match(statusSource, /function historyState/);
assert.match(statusSource, /function statusLabel/);
const context = vm.createContext({ Date });
vm.runInContext(statusSource, context);
const accepted = { status: 'accepted', thread_id: 'thread-1', reply_count: 0, created_at: new Date().toISOString() };
context.row = accepted;
assert.equal(vm.runInContext('historyState(row)', context), 'waiting', 'Internal waiting key must be preserved for APIs/filters');
assert.equal(vm.runInContext('statusLabel(row)', context), 'Awaiting reply');
context.row = { ...accepted, tracking_error: true };
assert.equal(vm.runInContext('historyState(row)', context), 'sent', 'Unchecked mail must not be reported as no reply');
assert.equal(vm.runInContext('statusLabel(row)', context), 'Sync needed');
context.row = { ...accepted, reply_count: 1 };
assert.equal(vm.runInContext('statusLabel(row)', context), 'Replied');
context.row = { ...accepted, stage: 'completed' };
assert.equal(vm.runInContext('historyState(row)', context), 'completed');

// Preserve the existing safety boundary: a visual redesign must not bypass it.
assert.match(send, /\$\('confirm-direct'\)\.onclick\s*=\s*async/, 'Send remains an explicit confirmation action');
assert.match(send, /officeMailAction\('\/send',\{\.\.\.reviewedMessage,request_id:lastRequest\}\)/, 'Send keeps its reviewed payload and idempotency ID');
assert.match(backend, /auth\?\.role!==\s*'admin'/, 'Hosted mail API stays administrator-only');
assert.match(backend, /request\.headers\.get\('Origin'\)!==origin/, 'Same-origin write protection stays intact');
assert.match(backend, /if\(previous\)/, 'Existing send-id deduplication remains enforced');
assert.match(backend, /Daily safety limit reached/, 'Existing daily safety limit stays enforced');

console.log('CRM redesign checks passed: stylesheet isolation, responsive/focus styles, stable controls, connection disclosure, quick filters, native thread drawer, honest status labels and existing send/auth safeguards. No accounts or email APIs used.');
