import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCaptureStore } from "../src/capture-store.js";

const root = await mkdtemp(path.join(os.tmpdir(), "mr-graphar-captures-"));

try {
  const store = createCaptureStore({ CAPTURE_STORAGE_PATH: root });
  const key = "desktop/2026-07-21/E01/test-capture.jpg";
  const source = Buffer.from("private-capture-test");

  await store.put(key, source);
  assert.deepEqual((await store.get(key)).body, source);
  assert.equal((await stat(path.join(root, key))).mode & 0o777, 0o600);
  assert.rejects(() => store.put("../outside.jpg", source), /Invalid private capture key/);

  await store.delete(key);
  assert.equal(await store.get(key), null);
  console.log("Capture storage tests passed.");
} finally {
  await rm(root, { recursive: true, force: true });
}
