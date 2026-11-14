import { createServer } from "node:http";
import { Readable } from "node:stream";
import worker from "./src/worker.js";
import { createMysqlD1 } from "./src/mysql-d1.js";
import { createStaticAssets } from "./src/static-assets.js";
import { createCaptureStore } from "./src/capture-store.js";
import { hostingerSmtp } from "./src/hostinger-smtp.js";
import { hostingerImap } from "./src/hostinger-imap.js";

const DB = createMysqlD1(process.env);
const env = {
  DB,
  ASSETS: createStaticAssets(),
  WORK_CAPTURES: createCaptureStore(process.env),
  CAPTURE_INTERVAL_MINUTES: Number(process.env.CAPTURE_INTERVAL_MINUTES || 20),
  BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD || "",
  CREDENTIALS_ENCRYPTION_KEY: process.env.CREDENTIALS_ENCRYPTION_KEY || [process.env.MYSQL_DATABASE, process.env.MYSQL_USER, process.env.MYSQL_PASSWORD, "mr-graphar-credentials-v1"].filter(Boolean).join("|"),
  EMAIL_STUDIO_ENCRYPTION_KEY: process.env.EMAIL_STUDIO_ENCRYPTION_KEY || "",
  EMAIL_STUDIO_ORIGIN: process.env.EMAIL_STUDIO_ORIGIN || "https://office.mrgraphar.com",
  EMAIL_STUDIO_DAILY_LIMIT: Number(process.env.EMAIL_STUDIO_DAILY_LIMIT || 20),
  EMAIL_STUDIO_SMTP: hostingerSmtp,
  EMAIL_STUDIO_IMAP: hostingerImap,
};

const server = createServer(async (incoming, outgoing) => {
  try {
    if (incoming.url === "/healthz") {
      outgoing.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      outgoing.end(JSON.stringify({ ok: true }));
      return;
    }

    const request = toWebRequest(incoming);
    const response = await worker.fetch(request, env);
    outgoing.statusCode = response.status;
    outgoing.statusMessage = response.statusText;
    response.headers.forEach((value, key) => outgoing.setHeader(key, value));
    if (!response.body || incoming.method === "HEAD") {
      outgoing.end();
      return;
    }
    Readable.fromWeb(response.body).pipe(outgoing);
  } catch (error) {
    console.error("Request failed", error);
    if (!outgoing.headersSent) outgoing.writeHead(500, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    outgoing.end(JSON.stringify({ error: "The service could not complete this request." }));
  }
});

function toWebRequest(incoming) {
  const forwardedProtocol = String(incoming.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const protocol = forwardedProtocol || (incoming.socket.encrypted ? "https" : "http");
  const host = incoming.headers.host || "localhost";
  const init = { method: incoming.method, headers: incoming.headers };
  if (!['GET', 'HEAD'].includes(incoming.method || 'GET')) {
    init.body = Readable.toWeb(incoming);
    init.duplex = "half";
  }
  return new Request(`${protocol}://${host}${incoming.url || "/"}`, init);
}

const port = Number(process.env.PORT || 3000);
server.listen(port, "0.0.0.0", () => console.log(`MR GRAPHAR Tracker listening on port ${port}`));

const taskContext = { waitUntil: (promise) => promise.catch(console.error) };
const attendanceTimer = setInterval(() => worker.scheduled?.({}, env, taskContext), 30 * 1000);
attendanceTimer.unref();
worker.scheduled?.({}, env, taskContext);
const cleanupTimer = setInterval(() => worker.cleanup?.({}, env, taskContext), 6 * 60 * 60 * 1000);
cleanupTimer.unref();
