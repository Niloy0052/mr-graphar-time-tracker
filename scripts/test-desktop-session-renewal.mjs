import assert from "node:assert/strict";
import worker from "../src/worker.js";

const DAY = 86400;
function makeEnv(expiresInDays) {
  const now = Math.floor(Date.now() / 1000);
  const session = { expires_at: now + expiresInDays * DAY };
  const updates = [];
  const DB = {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...values) { args = values; return stmt; },
        async first() {
          if (/FROM sessions s JOIN users u/.test(sql)) {
            if (session.expires_at <= args[1]) return null;
            return { id: 7, role: "employee", employee_id: "E05", display_name: "Ornob", active: 1, session_expires_at: session.expires_at };
          }
          if (/COUNT\(\*\) AS count FROM users/.test(sql)) return { count: 10 };
          return null;
        },
        async all() { return { results: [] }; },
        async run() {
          if (/^UPDATE sessions SET expires_at/.test(sql)) { session.expires_at = args[0]; updates.push(args); }
          return { meta: {} };
        },
      };
      return stmt;
    },
    async batch(list) { return Promise.all(list.map((s) => s.run())); },
  };
  return { env: { DB }, session, updates, now };
}

const call = (env) => worker.fetch(new Request("https://office.example/api/desktop/status", { headers: { Authorization: `Bearer ${"a".repeat(43)}` } }), env, { waitUntil() {} });

// A desktop session with 2 days left is pushed back out to ~30 days.
{
  const t = makeEnv(2);
  const response = await call(t.env);
  assert.notEqual(response.status, 401, "a valid desktop token is accepted");
  assert.equal(t.updates.length, 1, "nearly expired desktop session is renewed");
  assert.ok(t.session.expires_at - t.now >= 29 * DAY, "renewed session lasts about 30 days again");
}
// A freshly renewed session is not rewritten on every 30-second check.
{
  const t = makeEnv(29.9);
  await call(t.env);
  assert.equal(t.updates.length, 0, "renewal happens at most once a day");
}
// An already expired session is still rejected.
{
  const t = makeEnv(-1);
  const response = await call(t.env);
  assert.equal(response.status, 401, "expired session still needs a new sign-in");
  assert.equal(t.updates.length, 0);
}
console.log("Desktop session renewal tests passed");
