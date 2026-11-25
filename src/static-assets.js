import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

export function createStaticAssets() {
  return { fetch: serve };
}

async function serve(request) {
  const url = new URL(request.url);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return new Response("Bad request", { status: 400 }); }

  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  let target = path.resolve(root, relative);
  if (!target.startsWith(`${root}${path.sep}`) && target !== root) return new Response("Not found", { status: 404 });

  try {
    const info = await stat(target);
    if (info.isDirectory()) target = path.join(target, "index.html");
  } catch {
    target = path.join(root, "index.html");
  }

  try {
    const body = await readFile(target);
    const headers = new Headers({
      "Content-Type": types[path.extname(target).toLowerCase()] || "application/octet-stream",
      "Content-Length": String(body.byteLength),
    });
    return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

