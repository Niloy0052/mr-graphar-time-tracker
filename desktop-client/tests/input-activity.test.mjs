import assert from "node:assert/strict";
import { createInputActivityCounter } from "../src/input-activity.js";

const counter = createInputActivityCounter();
counter.recordKeyboard();
counter.recordKeyboard();
counter.recordMouseClick();
assert.deepEqual(counter.snapshot(), { keyboardCount: 2, mouseClickCount: 1 });
assert.deepEqual(counter.take(), { keyboardCount: 2, mouseClickCount: 1 });
assert.deepEqual(counter.snapshot(), { keyboardCount: 0, mouseClickCount: 0 });
counter.restore({ keyboardCount: 3, mouseClickCount: 4 });
assert.deepEqual(counter.take(), { keyboardCount: 3, mouseClickCount: 4 });
console.log("Anonymous input activity counter tests passed");
