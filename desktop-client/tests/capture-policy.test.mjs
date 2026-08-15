import assert from "node:assert/strict";
import { captureDelay, shouldCapture } from "../src/capture-policy.js";

assert.equal(captureDelay(0), 180_000);
assert.equal(captureDelay(0.5), 240_000);
assert.equal(captureDelay(0.999999), 300_000);
assert.equal(shouldCapture({ authenticated: true, screenLocked: false, serverActive: true }), true);
assert.equal(shouldCapture({ authenticated: true, screenLocked: true, serverActive: true }), false);
assert.equal(shouldCapture({ authenticated: true, screenLocked: false, serverActive: false }), false);
console.log("Desktop capture policy tests passed");
