import assert from "node:assert/strict";
import { captureDelay, shouldCapture } from "../src/capture-policy.js";

assert.equal(captureDelay(0), 600_000);
assert.equal(captureDelay(0.5), 1_200_000);
assert.equal(captureDelay(0.999999), 1_800_000);
assert.equal(shouldCapture({ authenticated: true, screenLocked: false, serverActive: true }), true);
assert.equal(shouldCapture({ authenticated: true, screenLocked: true, serverActive: true }), false);
assert.equal(shouldCapture({ authenticated: true, screenLocked: false, serverActive: false }), false);
console.log("Desktop capture policy tests passed");
