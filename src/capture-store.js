import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export function createCaptureStore(env = process.env) {
  const root = path.resolve(env.CAPTURE_STORAGE_PATH || path.join(os.homedir(), ".mr-graphar", "work-captures"));
  return new PrivateFileCaptureStore(root);
}

class PrivateFileCaptureStore {
  constructor(root) { this.root = root; }

  async put(key, value) {
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, Buffer.from(value), { mode: 0o600 });
  }

  async get(key) {
    try { return { body: await readFile(this.resolve(key)) }; }
    catch (error) {
      if (error?.code === "ENOENT") return null;
      throw error;
    }
  }

  async delete(key) {
    await rm(this.resolve(key), { force: true });
  }

  resolve(key) {
    if (!/^[a-zA-Z0-9/_-]+\.(?:jpg|jpeg|png|webp)$/.test(key || "")) throw new Error("Invalid private capture key");
    const target = path.resolve(this.root, key);
    if (!target.startsWith(`${this.root}${path.sep}`)) throw new Error("Invalid private capture path");
    return target;
  }
}
