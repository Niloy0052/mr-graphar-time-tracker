import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const context = vm.createContext({});
for (const name of ["escapeHtml", "linkifySubscriptionNote"]) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n}", start) + 2;
  vm.runInContext(source.slice(start, end), context);
}

const rendered = context.linkifySubscriptionNote("Open https://2fa.live.\n<script>alert(1)</script>");
assert.match(rendered, /href="https:\/\/2fa\.live"/);
assert.match(rendered, /target="_blank"/);
assert.match(rendered, /Open Direct Link/);
assert.match(rendered, /data-copy-subscription-link="https:\/\/2fa\.live"/);
assert.match(rendered, /Copy Link/);
assert.match(rendered, /2fa\.live/);
assert.match(rendered, /https:\/\/2fa\.live/);
assert.match(rendered, /<\/div>\./);
assert.doesNotMatch(rendered, /<script>/);
assert.doesNotMatch(context.linkifySubscriptionNote("javascript:alert(1)"), /<a /);
console.log("Subscription note link tests passed");
