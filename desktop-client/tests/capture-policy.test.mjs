import assert from "node:assert/strict";
import { captureDelay, shouldCapture } from "../src/capture-policy.js";

assert.equal(captureDelay(20), 1_200_000);
assert.equal(captureDelay(1), 300_000);
assert.equal(captureDelay(90), 3_600_000);
assert.equal(shouldCapture({ authenticated: true, monitoringEnabled: true, screenLocked: false, serverActive: true }), true);
assert.equal(shouldCapture({ authenticated: true, monitoringEnabled: true, screenLocked: true, serverActive: true }), false);
assert.equal(shouldCapture({ authenticated: true, monitoringEnabled: true, screenLocked: false, serverActive: false }), false);
console.log("Desktop capture policy tests passed");
