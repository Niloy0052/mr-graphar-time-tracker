import { applyAttendanceAutomationResponse, applyDueAttendanceAutomation, getAttendanceAutomationPrompt, isActivelyWorking, sanitizeAutomation } from "./attendance-automation.js";
import { handleLeadRequests } from "./lead-generation.js";
import { handleEmailStudio, handleEmailCallback } from "./email-studio.js";

const COOKIE_NAME = "mr_graphar_session";
// Keep the office web dashboard signed in on trusted devices. The previous
// 12-hour session made the admin appear to be "randomly" logged out whenever
// the next workday started.
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const DESKTOP_SESSION_SECONDS = 60 * 60 * 24 * 30;
const PASSWORD_ITERATIONS = 100000;
const CHECK_IN_CUTOFF = "09:20";
const EMPLOYEES = ["Niloy", "Shipto", "Ornob", "Tonmoy", "Nondo", "Srabonti", "Sanjida", "Roudra", "Munna", "CEO"];
const FORCED_WORKING_DAYS = new Set(["2026-10-16"]);
const EMPLOYEE_ACCOUNT_CODES = {
  E01: "003",
  E02: "006",
  E03: "005",
  E04: "004",
  E05: "008T",
  E06: "011T",
  E07: "012T",
  E08: "013T",
  E09: "",
  E10: "001",
};
const EMPLOYEE_LOGIN_ALIASES = {
  NILOY: "E01",
  SHIPTO: "E02",
  ORNOB: "E03",
  TONMOY: "E04",
  TANMOY: "E04",
  NONDO: "E05",
  SRABONTI: "E06",
  SANJIDA: "E07",
  ROUDRA: "E08",
  MUNNA: "E09",
  SHUVO: "E10",
  CEO: "E10",
};
const COLORS = ["#0080ff", "#32cd32", "#006fdc", "#22b82a", "#3499ff", "#189b21", "#0064c8", "#51d751", "#228dde", "#26ad2c"];
const encoder = new TextEncoder();
const DESKTOP_ACTIVE_WINDOW_MS = 2 * 60 * 1000;
const DESKTOP_AUTO_PAUSE_MS = 5 * 60 * 1000;
const SITE_MAINTENANCE = false;
const TRACKING_RESET_MARKER = "tracking_reset_2026_07_26_fresh_start_v1";
const EXPENSES_RESET_MARKER = "expenses_reset_2026_07_26_fresh_start_v1";
const HALF_DAY_PUNCH_RECOVERY_MARKER = "half_day_punch_recovery_2026_10_01_v1";
let seedReady = false;
let featureTablesReady = false;
let expensesResetReady = false;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (SITE_MAINTENANCE) {
        await ensureSeeded(env);
        await ensureFeatureTables(env);
        await runOneTimeTrackingReset(env);
        if (url.pathname.startsWith("/api/")) return json({ error: "MR GRAPHAR Office is under maintenance today. Time tracking is paused." }, 503);
        return maintenanceResponse();
      }
      if (url.pathname === '/api/admin/email-studio/oauth/callback') return await handleEmailCallback(request, env);
      let assetPath=url.pathname;
      try { assetPath=decodeURIComponent(assetPath); } catch { return new Response('Bad request',{status:400}); }
      if (assetPath === '/email-studio' || assetPath.startsWith('/email-studio/')) {
        const auth = await authenticate(request, env);
        if (!auth || auth.role !== 'admin') return new Response('Office administrator login required.', {status:auth?403:401,headers:{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'}});
        if (assetPath === '/email-studio') return Response.redirect(url.origin+'/email-studio/',302);
        const asset=await env.ASSETS.fetch(request),headers=new Headers(asset.headers);
        headers.set('Cache-Control','private, no-store');headers.set('X-Content-Type-Options','nosniff');headers.set('X-Frame-Options','SAMEORIGIN');headers.set('Referrer-Policy','same-origin');
        headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-src 'self' about:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
        return new Response(asset.body,{status:asset.status,headers});
      }
      if (url.pathname.startsWith("/api/")) return await handleApi(request, env, url);
      const response = await env.ASSETS.fetch(request);
      return withSecurityHeaders(response, url);
    } catch (error) {
      console.error("Unhandled request error", error);
      return json({ error: error instanceof HttpError ? error.message : "The secure service could not complete this request." }, error instanceof HttpError ? error.status : 500);
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runAttendanceAutomation(env));
  },
  async cleanup(_event, env, ctx) {
    ctx.waitUntil(cleanupStoredData(env));
  },
};

async function handleApi(request, env, url) {
  await ensureSeeded(env);

  if (url.pathname === "/api/bootstrap" && request.method === "GET") {
    return json({ state: await loadState(env, null, true) });
  }
  if (url.pathname === "/api/session" && request.method === "GET") {
    const auth = await authenticate(request, env);
    if (!auth) return json({ session: null });
    await ensureFeatureTables(env);
    await runOneTimeExpensesReset(env);
    await recoverHalfDayPunchesFromHistory(env, auth.userId);
    if (auth.role === "admin") await closeStaleAdminPauses(env, automationNow());
    return json({ session: sessionView(auth), state: await loadState(env, auth) });
  }

  await ensureFeatureTables(env);
  await runOneTimeExpensesReset(env);
  if (!["GET", "HEAD"].includes(request.method)) assertSameOrigin(request);

  if (url.pathname === "/api/login" && request.method === "POST") return login(request, env);
  if (url.pathname === "/api/desktop/login" && request.method === "POST") return desktopLogin(request, env);
  if (url.pathname === "/api/logout" && request.method === "POST") return logout(request, env);

  const auth = await authenticate(request, env);
  if (!auth) return json({ error: "Please log in again." }, 401, { "Set-Cookie": clearCookie() });

  if (url.pathname === "/api/admin/visibility" && ["GET", "POST"].includes(request.method))
    return manageVisibility(request, env, auth);

  if(url.pathname==='/api/admin/email-studio'||url.pathname.startsWith('/api/admin/email-studio/')) {
    requireAdmin(auth);
    return handleEmailStudio(request,env,auth);
  }

  if (url.pathname === "/api/admin/lead-requests" || url.pathname.startsWith("/api/admin/lead-requests/")) {
    requireAdmin(auth);
    return handleLeadRequests(request, env, auth);
  }
  if (url.pathname === "/api/state" && request.method === "PUT") return saveState(request, env, auth);
  if (url.pathname === "/api/employee/entry" && request.method === "PUT") return saveEmployeeEntry(request, env, auth);
  if (url.pathname === "/api/employee/report-screenshots" && request.method === "POST") return uploadReportScreenshots(request, env, auth);
  const reportScreenshotMatch = url.pathname.match(/^\/api\/report-screenshots\/(\d+)$/);
  if (reportScreenshotMatch && request.method === "GET") return reportScreenshotImage(env, auth, Number(reportScreenshotMatch[1]));
  if (reportScreenshotMatch && request.method === "DELETE") return deleteReportScreenshot(env, auth, Number(reportScreenshotMatch[1]));
  if (url.pathname === "/api/automation" && request.method === "GET") return getAutomationStatus(env, auth);
  if (url.pathname === "/api/automation/respond" && request.method === "POST") return respondToAutomation(request, env, auth);
  if (url.pathname === "/api/desktop/status" && request.method === "GET") return desktopStatus(env, auth);
  if (url.pathname === "/api/desktop/captures" && request.method === "POST") return uploadDesktopCapture(request, env, auth);
  if (url.pathname === "/api/desktop/input-activity" && request.method === "POST") return saveInputActivity(request, env, auth);
  if (url.pathname === "/api/desktop/logout" && request.method === "POST") return desktopLogout(request, env, auth);
  if (url.pathname === "/api/admin/captures" && request.method === "GET") return listVerifications(env, auth, url);
  if (url.pathname === "/api/admin/input-activity" && request.method === "GET") return listInputActivity(env, auth, url);
  const captureImageMatch = url.pathname.match(/^\/api\/admin\/captures\/(\d+)\/image$/);
  if (captureImageMatch && request.method === "GET") return verificationImage(env, auth, Number(captureImageMatch[1]));
  const captureMatch = url.pathname.match(/^\/api\/admin\/captures\/(\d+)$/);
  if (captureMatch && request.method === "DELETE") return deleteVerification(env, auth, Number(captureMatch[1]));
  if (url.pathname === "/api/workflow" && request.method === "GET") return json(await loadWorkflow(env, auth));
  if (url.pathname === "/api/admin/office-notice" && request.method === "PUT") {
    requireAdmin(auth);
    const body = await readJson(request);
    const notice = cleanString(body.notice, 500);
    await env.DB.prepare(`INSERT INTO app_meta (meta_key, meta_value, updated_at) VALUES ('office_notice', ?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)`).bind(notice, new Date().toISOString()).run();
    return json({ ok: true });
  }
  if (url.pathname === "/api/requests" && request.method === "POST") return createWorkflowRequest(request, env, auth);
  if (url.pathname === "/api/admin/entry-history" && request.method === "GET") return listEntryHistory(env, auth, url);
  if (url.pathname === "/api/admin/entries" && request.method === "POST") return saveAdminEntry(request, env, auth);
  if (url.pathname === "/api/admin/leave" && request.method === "POST") return saveAdminLeave(request, env, auth);
  const leaveMatch = url.pathname.match(/^\/api\/admin\/leave\/(E\d{2})\/(\d{4}-\d{2}-\d{2})$/);
  if (leaveMatch && request.method === "DELETE") return deleteAdminLeave(env, auth, leaveMatch[1], leaveMatch[2]);
  if (url.pathname === "/api/admin/schedule" && request.method === "POST") return createScheduleItem(request, env, auth);
  const scheduleMatch = url.pathname.match(/^\/api\/admin\/schedule\/(\d+)$/);
  if (scheduleMatch && request.method === "DELETE") return deleteScheduleItem(env, auth, Number(scheduleMatch[1]));
  if (url.pathname === "/api/account/password" && request.method === "PATCH") return changeOwnPassword(request, env, auth);
  if (url.pathname === "/api/account/photo" && request.method === "PATCH") return changeOwnPhoto(request, env, auth);
  if (url.pathname === "/api/account/birthday" && request.method === "PATCH") return changeOwnBirthday(request, env, auth);
  if (url.pathname === "/api/work-notes" && request.method === "GET") return listWorkNotes(env, auth);
  if (url.pathname === "/api/work-notes" && request.method === "POST") return createWorkNote(request, env, auth);
  const workNoteMatch = url.pathname.match(/^\/api\/work-notes\/(\d+)$/);
  if (workNoteMatch && request.method === "PATCH") return updateWorkNote(request, env, auth, Number(workNoteMatch[1]));
  if (workNoteMatch && request.method === "DELETE") return deleteWorkNote(env, auth, Number(workNoteMatch[1]));
  if (url.pathname === "/api/complaints" && request.method === "GET") return listComplaints(env, auth, url);
  if (url.pathname === "/api/complaints" && request.method === "POST") return createComplaint(request, env, auth);
  const complaintAttachmentMatch = url.pathname.match(/^\/api\/complaints\/(\d+)\/attachment$/);
  if (complaintAttachmentMatch && request.method === "GET") return complaintAttachment(env, auth, Number(complaintAttachmentMatch[1]));
  const complaintDeleteMatch = url.pathname.match(/^\/api\/complaints\/(\d+)$/);
  if (complaintDeleteMatch && request.method === "DELETE") return deleteComplaint(env, auth, Number(complaintDeleteMatch[1]));
  const complaintMatch = url.pathname.match(/^\/api\/admin\/complaints\/(\d+)$/);
  if (complaintMatch && request.method === "PATCH") return updateComplaint(request, env, auth, Number(complaintMatch[1]));
  if (url.pathname === "/api/office/expenses" && request.method === "GET") return listExpenses(env, auth, url);
  if (url.pathname === "/api/office/expenses" && request.method === "POST") return createExpense(request, env, auth);
  if (url.pathname === "/api/office/budget" && request.method === "PUT") return saveExpenseBudget(request, env, auth);
  const expenseMatch = url.pathname.match(/^\/api\/office\/expenses\/(\d+)$/);
  if (expenseMatch && request.method === "PATCH") return updateExpense(request, env, auth, Number(expenseMatch[1]));
  if (expenseMatch && request.method === "DELETE") return deleteExpense(env, auth, Number(expenseMatch[1]));
  if (url.pathname === "/api/subscriptions" && request.method === "GET") return listSubscriptions(env, auth);
  if (url.pathname === "/api/subscriptions" && request.method === "POST") return createSubscription(request, env, auth);
  const subscriptionMatch = url.pathname.match(/^\/api\/subscriptions\/(\d+)$/);
  if (subscriptionMatch && request.method === "PATCH") return updateSubscription(request, env, auth, Number(subscriptionMatch[1]));
  if (subscriptionMatch && request.method === "DELETE") return deleteSubscription(env, auth, Number(subscriptionMatch[1]));
  if (url.pathname === "/api/admin/password" && request.method === "PATCH") return changeAdminPassword(request, env, auth);
  const reviewMatch = url.pathname.match(/^\/api\/admin\/requests\/(\d+)$/);
  if (reviewMatch && request.method === "PATCH") return reviewWorkflowRequest(request, env, auth, Number(reviewMatch[1]));
  const memberMatch = url.pathname.match(/^\/api\/admin\/members\/(E\d{2})$/);
  if (memberMatch && request.method === "PATCH") return updateMember(request, env, auth, memberMatch[1]);
  return json({ error: "Not found." }, 404);
}

async function listEntryHistory(env, auth, url) {
  const { hiddenOfficeIds } = await officeVisibility(env);
  requireAdmin(auth);
  const employeeId = cleanString(url.searchParams.get("employee"), 10);
  const date = cleanString(url.searchParams.get("date"), 10);
  if (!/^E\d{2}$/.test(employeeId) || !validDate(date)) throw new HttpError(400, "A valid employee and date are required.");
  if (hiddenOfficeIds.has(employeeId)) return json({ records: [] });
  const result = await env.DB.prepare("SELECT id, action, before_json, after_json, reason, changed_by, created_at FROM change_history WHERE employee_id = ? AND entry_date = ? ORDER BY id DESC LIMIT 100").bind(employeeId, date).all();
  const parseSnapshot = (value) => {
    try { return JSON.parse(value || "{}"); } catch { return {}; }
  };
  return json({
    employeeId,
    date,
    records: (result.results || []).map((row) => ({
      id: Number(row.id),
      action: row.action,
      before: parseSnapshot(row.before_json),
      after: parseSnapshot(row.after_json),
      reason: row.reason,
      changedBy: row.changed_by,
      createdAt: row.created_at,
    })),
  });
}

async function ensureSeeded(env) {
  if (seedReady) return;
  const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first();
  if (Number(row?.count || 0) > 0) {
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET display_name = 'Tonmoy', updated_at = ? WHERE employee_id = 'E04' AND display_name = 'Tanmoy'").bind(now),
      env.DB.prepare(`INSERT IGNORE INTO users (account_id, employee_id, display_name, role, color, created_at, updated_at) VALUES ('E09', 'E09', 'Munna', 'employee', ?, ?, ?)`)
        .bind(COLORS[8], now, now),
      env.DB.prepare(`INSERT IGNORE INTO users (account_id, employee_id, display_name, role, color, created_at, updated_at) VALUES ('E10', 'E10', 'CEO', 'employee', ?, ?, ?)`)
        .bind(COLORS[9], now, now),
      env.DB.prepare("UPDATE users SET display_name = 'CEO', updated_at = ? WHERE employee_id = 'E10' AND display_name = 'CEO Bhai'").bind(now),
    ]);
    seedReady = true;
    return;
  }
  if (!env.BOOTSTRAP_ADMIN_PASSWORD || env.BOOTSTRAP_ADMIN_PASSWORD.length < 12) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD is missing or too short");
  }
  const now = new Date().toISOString();
  const adminPassword = await createPassword(env.BOOTSTRAP_ADMIN_PASSWORD);
  const queries = [env.DB.prepare(`INSERT INTO users
    (account_id, employee_id, display_name, role, color, password_hash, password_salt, password_iterations, created_at, updated_at)
    VALUES (?, NULL, ?, 'admin', ?, ?, ?, ?, ?, ?)`)
    .bind("admin", "Office Admin", "#0080ff", adminPassword.hash, adminPassword.salt, PASSWORD_ITERATIONS, now, now)];
  EMPLOYEES.forEach((name, index) => {
    const employeeId = `E${String(index + 1).padStart(2, "0")}`;
    queries.push(env.DB.prepare(`INSERT INTO users
      (account_id, employee_id, display_name, role, color, created_at, updated_at)
      VALUES (?, ?, ?, 'employee', ?, ?, ?)`)
      .bind(employeeId, employeeId, name, COLORS[index], now, now));
  });
  await env.DB.batch(queries);
  seedReady = true;
}

async function ensureFeatureTables(env) {
  if (featureTablesReady) return;
  const migrations = [
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS app_meta (
      meta_key VARCHAR(80) NOT NULL PRIMARY KEY,
      meta_value MEDIUMTEXT NULL,
      updated_at VARCHAR(40) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS desktop_presence (
      employee_id VARCHAR(10) NOT NULL PRIMARY KEY,
      last_seen_at VARCHAR(40) NOT NULL,
      updated_at VARCHAR(40) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS desktop_input_activity (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      sample_id VARCHAR(40) NOT NULL,
      employee_id VARCHAR(10) NOT NULL,
      device_id VARCHAR(100) NOT NULL,
      keyboard_count INT UNSIGNED NOT NULL DEFAULT 0,
      mouse_click_count INT UNSIGNED NOT NULL DEFAULT 0,
      recorded_at VARCHAR(40) NOT NULL,
      recorded_date DATE NOT NULL,
      created_at VARCHAR(40) NOT NULL,
      UNIQUE KEY uq_desktop_input_sample (sample_id),
      INDEX idx_desktop_input_date_employee (recorded_date, employee_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS employee_work_notes (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      employee_id VARCHAR(10) NOT NULL,
      note_date DATE NOT NULL,
      deadline_date DATE NULL,
      note_text VARCHAR(1000) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'To Do',
      progress_percent TINYINT UNSIGNED NOT NULL DEFAULT 0,
      created_at VARCHAR(40) NOT NULL,
      updated_at VARCHAR(40) NOT NULL,
      INDEX idx_employee_work_notes_owner_date (employee_id, note_date),
      INDEX idx_employee_work_notes_owner_status (employee_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS report_screenshots (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      employee_id VARCHAR(10) NOT NULL,
      report_date DATE NOT NULL,
      object_key VARCHAR(500) NOT NULL,
      file_name VARCHAR(180) NOT NULL,
      content_type VARCHAR(100) NOT NULL,
      size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
      created_at VARCHAR(40) NOT NULL,
      INDEX idx_report_screenshots_owner_date (employee_id, report_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS office_expenses (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      expense_kind VARCHAR(30) NOT NULL DEFAULT 'daily',
      expense_date DATE NOT NULL,
      product_name VARCHAR(120) NOT NULL,
      quantity VARCHAR(40) NOT NULL DEFAULT '',
      amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      payment_method VARCHAR(40) NOT NULL DEFAULT '',
      seller_name VARCHAR(120) NOT NULL DEFAULT '',
      validity VARCHAR(60) NOT NULL DEFAULT '',
      expiry_date DATE NULL,
      warranty_note VARCHAR(180) NOT NULL DEFAULT '',
      note VARCHAR(240) NOT NULL DEFAULT '',
      created_by BIGINT UNSIGNED NOT NULL,
      created_at VARCHAR(40) NOT NULL,
      updated_at VARCHAR(40) NOT NULL,
      INDEX idx_office_expenses_date (expense_date),
      INDEX idx_office_expenses_kind (expense_kind)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS office_expense_budgets (
      month_key CHAR(7) NOT NULL PRIMARY KEY,
      daily_budget DECIMAL(12,2) NOT NULL DEFAULT 0,
      subscription_budget DECIMAL(12,2) NOT NULL DEFAULT 0,
      updated_by BIGINT UNSIGNED NOT NULL,
      updated_at VARCHAR(40) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS office_expense_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      action_type VARCHAR(20) NOT NULL,
      record_type VARCHAR(20) NOT NULL,
      record_id BIGINT UNSIGNED NULL,
      expense_kind VARCHAR(30) NOT NULL DEFAULT '',
      record_date VARCHAR(10) NOT NULL DEFAULT '',
      record_name VARCHAR(120) NOT NULL DEFAULT '',
      before_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      after_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      details_json MEDIUMTEXT NULL,
      actor_user_id BIGINT UNSIGNED NOT NULL,
      actor_name VARCHAR(80) NOT NULL DEFAULT '',
      created_at VARCHAR(40) NOT NULL,
      INDEX idx_office_expense_history_created (created_at),
      INDEX idx_office_expense_history_record (record_type, record_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS shared_subscriptions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      service_name VARCHAR(80) NOT NULL,
      brand VARCHAR(40) NOT NULL DEFAULT 'Other',
      purchase_date DATE NULL,
      login_name VARCHAR(160) NOT NULL,
      secret_cipher TEXT NULL,
      expiry_date DATE NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Active',
      usage_note VARCHAR(240) NOT NULL DEFAULT '',
      access_everyone TINYINT(1) NOT NULL DEFAULT 1,
      access_members_json TEXT NOT NULL,
      created_by BIGINT UNSIGNED NOT NULL,
      created_at VARCHAR(40) NOT NULL,
      updated_at VARCHAR(40) NOT NULL,
      INDEX idx_shared_subscriptions_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`),
  ];
  for (const migration of migrations) await runOptionalMigration(migration);
  await runOptionalMigration(env.DB.prepare(`INSERT INTO office_expense_history
    (action_type, record_type, record_id, expense_kind, record_date, record_name, before_amount, after_amount, details_json, actor_user_id, actor_name, created_at)
    SELECT 'Added', 'expense', e.id, e.expense_kind, e.expense_date, e.product_name, 0, e.amount, '{"source":"existing-record"}',
      e.created_by, COALESCE(u.display_name, 'Administrator'), e.created_at
    FROM office_expenses e LEFT JOIN users u ON u.id = e.created_by
    WHERE NOT EXISTS (SELECT 1 FROM office_expense_history h WHERE h.record_type = 'expense' AND h.record_id = e.id AND h.action_type = 'Added')`));
  await runOptionalMigration(env.DB.prepare(`INSERT INTO office_expense_history
    (action_type, record_type, record_id, expense_kind, record_date, record_name, before_amount, after_amount, details_json, actor_user_id, actor_name, created_at)
    SELECT 'Added', 'budget', NULL, 'fund', b.month_key, 'Monthly Office Fund', 0, (b.daily_budget + b.subscription_budget), '{"source":"existing-record"}',
      b.updated_by, COALESCE(u.display_name, 'Administrator'), b.updated_at
    FROM office_expense_budgets b LEFT JOIN users u ON u.id = b.updated_by
    WHERE NOT EXISTS (SELECT 1 FROM office_expense_history h WHERE h.record_type = 'budget' AND h.record_date = b.month_key)`));
  await runOptionalMigration(env.DB.prepare("ALTER TABLE shared_subscriptions ADD COLUMN logo_data MEDIUMTEXT NULL AFTER brand"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE shared_subscriptions ADD COLUMN purchase_date DATE NULL AFTER logo_data"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE shared_subscriptions ADD COLUMN attachment_data MEDIUMTEXT NULL AFTER logo_data"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE shared_subscriptions ADD COLUMN attachment_name VARCHAR(180) NOT NULL DEFAULT '' AFTER attachment_data"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE shared_subscriptions ADD COLUMN attachment_type VARCHAR(100) NOT NULL DEFAULT '' AFTER attachment_name"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE shared_subscriptions MODIFY usage_note TEXT NOT NULL"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE users ADD COLUMN avatar_data MEDIUMTEXT NULL AFTER color"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE users ADD COLUMN birth_date DATE NULL AFTER avatar_data"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE users ADD COLUMN join_date DATE NULL AFTER birth_date"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE employee_work_notes ADD COLUMN deadline_date DATE NULL AFTER note_date"), true);
  await runOptionalMigration(env.DB.prepare("ALTER TABLE employee_work_notes ADD COLUMN progress_percent TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER status"), true);
  await runOptionalMigration(env.DB.prepare("UPDATE settings SET office_start = '09:00', updated_at = ? WHERE id = 1 AND office_start = '10:00'").bind(new Date().toISOString()));
  await runOptionalMigration(env.DB.prepare("UPDATE settings SET office_end = '19:00', updated_at = ? WHERE id = 1 AND office_end = '20:00'").bind(new Date().toISOString()));
  featureTablesReady = true;
}

async function runOneTimeTrackingReset(env) {
  const marker = await env.DB.prepare("SELECT meta_value FROM app_meta WHERE meta_key = ?").bind(TRACKING_RESET_MARKER).first();
  if (marker) return;
  const captures = await env.DB.prepare("SELECT object_key FROM work_verifications WHERE object_key IS NOT NULL").all();
  if (env.WORK_CAPTURES) {
    for (const item of captures.results) {
      if (item.object_key) await env.WORK_CAPTURES.delete(item.object_key);
    }
  }
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM desktop_presence"),
    env.DB.prepare("DELETE FROM activity_events"),
    env.DB.prepare("DELETE FROM work_verifications"),
    env.DB.prepare("DELETE FROM workflow_requests"),
    env.DB.prepare("DELETE FROM change_history"),
    env.DB.prepare("DELETE FROM audit_events"),
    env.DB.prepare("DELETE FROM sessions"),
    env.DB.prepare("DELETE FROM entries"),
    env.DB.prepare("DELETE FROM holidays"),
    env.DB.prepare(`INSERT INTO app_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)`).bind(TRACKING_RESET_MARKER, JSON.stringify({ resetAt: now, preserved: ["users", "office_expenses", "office_expense_budgets", "shared_subscriptions", "settings"] }), now),
  ]);
}

async function runOneTimeExpensesReset(env) {
  if (expensesResetReady) return;
  const marker = await env.DB.prepare("SELECT meta_value FROM app_meta WHERE meta_key = ?").bind(EXPENSES_RESET_MARKER).first();
  if (marker) {
    expensesResetReady = true;
    return;
  }
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM office_expenses"),
    env.DB.prepare(`INSERT INTO app_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)`).bind(EXPENSES_RESET_MARKER, JSON.stringify({ resetAt: now, preserved: ["office_expense_budgets", "shared_subscriptions"] }), now),
  ]);
  expensesResetReady = true;
}

async function recoverHalfDayPunchesFromHistory(env, userId) {
  const marker = await env.DB.prepare("SELECT meta_value FROM app_meta WHERE meta_key = ?").bind(HALF_DAY_PUNCH_RECOVERY_MARKER).first();
  if (marker) return;

  const [entryRows, historyRows] = await Promise.all([
    env.DB.prepare("SELECT date, member_id, data_json FROM entries ORDER BY date, member_id").all(),
    env.DB.prepare("SELECT employee_id, entry_date, before_json, after_json FROM change_history ORDER BY id DESC LIMIT 10000").all(),
  ]);
  const historyByEntry = new Map();
  for (const row of historyRows.results || []) {
    const key = `${row.entry_date}_${row.employee_id}`;
    if (!historyByEntry.has(key)) historyByEntry.set(key, []);
    historyByEntry.get(key).push(row.before_json, row.after_json);
  }

  const statements = [];
  const repaired = [];
  const unresolved = [];
  const now = new Date().toISOString();
  for (const row of entryRows.results || []) {
    let entry;
    try { entry = JSON.parse(row.data_json || "{}"); } catch { continue; }
    if (entry.attendance !== "Leave" || entry.leaveDuration !== "half" || (entry.morningIn && entry.finalOut)) continue;
    const key = `${row.date}_${row.member_id}`;
    let recovered = null;
    for (const snapshotJson of historyByEntry.get(key) || []) {
      try {
        const snapshot = JSON.parse(snapshotJson || "{}");
        if (snapshot.morningIn && snapshot.finalOut) { recovered = snapshot; break; }
      } catch { /* Ignore malformed historical snapshots. */ }
    }
    if (!recovered) { unresolved.push(key); continue; }
    const before = { ...entry };
    entry = {
      ...entry,
      morningIn: recovered.morningIn,
      lunchOut: recovered.lunchOut || "",
      afternoonIn: recovered.afternoonIn || "",
      finalOut: recovered.finalOut,
      breaks: Array.isArray(recovered.breaks) ? recovered.breaks : [],
      personalBreaks: Array.isArray(recovered.personalBreaks) ? recovered.personalBreaks : [],
      offlineBreaks: Array.isArray(recovered.offlineBreaks) ? recovered.offlineBreaks : [],
      updatedAt: now,
    };
    statements.push(env.DB.prepare("UPDATE entries SET data_json = ?, updated_at = ? WHERE date = ? AND member_id = ?").bind(JSON.stringify(entry), now, row.date, row.member_id));
    statements.push(historyStatement(env, row.member_id, row.date, "Recovered Half-Day Work Time", before, entry, "Recovered exact punches from attendance history", userId, now));
    repaired.push(key);
  }
  statements.push(env.DB.prepare(`INSERT INTO app_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)`).bind(HALF_DAY_PUNCH_RECOVERY_MARKER, JSON.stringify({ repaired, unresolved }), now));
  await env.DB.batch(statements);
}

async function runOptionalMigration(statement, ignoreDuplicateColumn = false) {
  try {
    await statement.run();
  } catch (error) {
    const message = String(error?.message || error);
    if (ignoreDuplicateColumn && /duplicate column/i.test(message)) return;
    console.warn("Optional feature migration skipped", message);
  }
}

// Existing offices retain their previous visibility until an admin overrides it.
const initiallyHidden = new Set(["E01", "E05", "E07", "E08", "E09"]);
async function officeVisibility(env) {
  const hiddenOfficeIds = new Set(initiallyHidden);
  const rows = await env.DB.prepare("SELECT meta_key, meta_value FROM app_meta WHERE meta_key LIKE 'visibility:%'").all();
  for (const row of rows.results) {
    const id = row.meta_key.slice("visibility:".length);
    if (row.meta_value === "hidden") hiddenOfficeIds.add(id);
    if (row.meta_value === "visible") hiddenOfficeIds.delete(id);
  }
  return { hiddenOfficeIds, officeRowVisible: row => !hiddenOfficeIds.has(row.employee_id) };
}

async function manageVisibility(request, env, auth) {
  requireAdmin(auth);
  const users = await env.DB.prepare("SELECT employee_id, display_name FROM users WHERE role = 'employee' AND active = 1 ORDER BY employee_id").all();
  if (request.method === "POST") {
    const { id, hidden } = await readJson(request);
    if (typeof hidden !== "boolean" || !users.results.some(row => row.employee_id === id))
      throw new HttpError(400, "Select a valid employee and visibility.");
    await env.DB.prepare("INSERT INTO app_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value), updated_at = VALUES(updated_at)")
      .bind("visibility:" + id, hidden ? "hidden" : "visible", new Date().toISOString()).run();
  }
  const { hiddenOfficeIds } = await officeVisibility(env);
  return json({ employees: users.results.map(row => ({
    id: row.employee_id, name: displayNameFor(row.employee_id, row.display_name),
    code: accountCodeFor(row.employee_id), hidden: hiddenOfficeIds.has(row.employee_id)
  })) });
}

async function loadState(env, auth, publicOnly = false) {
  if (publicOnly) await ensureFeatureTables(env);
  const { hiddenOfficeIds, officeRowVisible } = await officeVisibility(env);
  const users = await env.DB.prepare(publicOnly
    ? "SELECT employee_id, display_name, color, avatar_data FROM users WHERE role = 'employee' AND active = 1 ORDER BY employee_id"
    : "SELECT employee_id, display_name, color, avatar_data, birth_date, join_date FROM users WHERE role = 'employee' AND active = 1 ORDER BY employee_id").all();
  users.results = users.results.filter(officeRowVisible);
  const settings = await env.DB.prepare("SELECT normal_hours, office_start, office_end, weekly_off_days FROM settings WHERE id = 1").first();
  const members = users.results
    .filter((user) => !auth || auth.role === "admin" || user.employee_id === auth.employeeId || publicOnly)
    .map((user) => ({ id: user.employee_id, accountCode: accountCodeFor(user.employee_id), name: displayNameFor(user.employee_id, user.display_name), color: user.color, photo: publicOnly ? "" : user.avatar_data || "", birthDate: publicOnly ? "" : user.birth_date || "", joinDate: publicOnly ? "" : user.join_date || "" }));
  let entries = {};
  let appPresence = {};
  if (!publicOnly && auth) {
    const result = auth.role === "admin"
      ? await env.DB.prepare("SELECT data_json FROM entries ORDER BY date, member_id").all()
      : await env.DB.prepare("SELECT data_json FROM entries WHERE member_id = ? ORDER BY date").bind(auth.employeeId).all();
    for (const row of result.results) {
      const entry = JSON.parse(row.data_json);
      if (hiddenOfficeIds.has(entry.memberId)) continue;
      entries[`${entry.date}_${entry.memberId}`] = entry;
    }
    {
      const screenshotRows = auth.role === "admin"
        ? await env.DB.prepare("SELECT id, employee_id, report_date, file_name, content_type, size_bytes, created_at FROM report_screenshots ORDER BY report_date DESC, id DESC LIMIT 2000").all()
        : await env.DB.prepare("SELECT id, employee_id, report_date, file_name, content_type, size_bytes, created_at FROM report_screenshots WHERE employee_id = ? ORDER BY report_date DESC, id DESC LIMIT 500").bind(auth.employeeId).all();
      for (const item of screenshotRows.results) {
        const key = `${item.report_date}_${item.employee_id}`;
        if (!entries[key]) continue;
        if (!Array.isArray(entries[key].reportScreenshots)) entries[key].reportScreenshots = [];
        entries[key].reportScreenshots.push({ id: Number(item.id), name: item.file_name, type: item.content_type, size: Number(item.size_bytes || 0), createdAt: item.created_at });
      }
    }
    if (auth.role === "admin") {
      const presenceRows = await env.DB.prepare("SELECT employee_id, last_seen_at FROM desktop_presence").all();
      const now = Date.now();
      for (const row of presenceRows.results.filter(officeRowVisible)) {
        const lastSeen = new Date(row.last_seen_at).getTime();
        appPresence[row.employee_id] = Number.isFinite(lastSeen) && now - lastSeen <= DESKTOP_ACTIVE_WINDOW_MS;
      }
    }
  }
  return {
    members,
    teamBirthdays: !publicOnly && auth ? users.results.filter((user) => /^\d{4}-\d{2}-\d{2}$/.test(user.birth_date || "")).map((user) => ({ name: displayNameFor(user.employee_id, user.display_name), monthDay: user.birth_date.slice(5) })) : [],
    entries,
    normalHours: Number(settings?.normal_hours || 8),
    officeStart: settings?.office_start || "09:00",
    officeEnd: settings?.office_end || "19:00",
    weeklyOffDays: String(settings?.weekly_off_days || "5").split(",").filter(Boolean),
    appPresence,
  };
}

async function login(request, env) {
  const body = await readJson(request);
  const rawAccount = cleanString(body.account, 40);
  const account = ["office admin", "admin", "ad"].includes(rawAccount.toLowerCase()) ? "admin" : rawAccount;
  const password = String(body.password || "");
  if (!account || !password) return json({ error: "Select an account and enter the password." }, 400);
  const user = await env.DB.prepare("SELECT * FROM users WHERE account_id = ? AND role = 'admin' AND active = 1").bind(account).first();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const bootstrapMatches = Boolean(user && env.BOOTSTRAP_ADMIN_PASSWORD && password === env.BOOTSTRAP_ADMIN_PASSWORD);
  const valid = bootstrapMatches || (Boolean(user?.password_hash) && await verifyPassword(password, user.password_salt, user.password_hash, user.password_iterations));
  if (!valid) {
    if (user?.locked_until && Number(user.locked_until) > nowSeconds) return json({ error: "Too many attempts. Enter the correct password or wait 15 minutes before trying again." }, 429);
    if (user) {
      const attempts = Number(user.failed_attempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? nowSeconds + 900 : null;
      await env.DB.prepare("UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?").bind(attempts >= 5 ? 0 : attempts, lockedUntil, user.id).run();
    }
    return json({ error: "The admin account or password is incorrect." }, 401);
  }
  const token = randomToken(32);
  const tokenHash = await sha256(token);
  const expiresAt = nowSeconds + SESSION_SECONDS;
  const now = new Date().toISOString();
  const bootstrapPassword = bootstrapMatches ? await createPassword(password) : null;
  await env.DB.batch([
    bootstrapPassword
      ? env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?").bind(bootstrapPassword.hash, bootstrapPassword.salt, PASSWORD_ITERATIONS, now, user.id)
      : env.DB.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowSeconds),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)").bind(tokenHash, user.id, expiresAt, now, now),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'login', ?, ?)").bind(user.id, user.account_id, now),
  ]);
  const auth = userAuth(user);
  await recoverHalfDayPunchesFromHistory(env, auth.userId);
  return json({ session: sessionView(auth), state: await loadState(env, auth) }, 200, { "Set-Cookie": sessionCookie(token) });
}

async function desktopLogin(request, env) {
  const body = await readJson(request);
  const account = cleanString(body.account, 20);
  const password = String(body.password || "");
  const deviceName = cleanString(body.deviceName, 100);
  const platform = cleanString(body.platform, 30);
  if (!body.consent) return json({ error: "Monitoring consent must be accepted on this device." }, 400);
  if (!account || !password || !deviceName) return json({ error: "Account, password, and device name are required." }, 400);
  const loginAccount = employeeIdForLogin(account) || account;
  const user = await env.DB.prepare("SELECT * FROM users WHERE account_id = ? AND role = 'employee' AND active = 1").bind(loginAccount).first();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const valid = Boolean(user?.password_hash) && await verifyPassword(password, user.password_salt, user.password_hash, user.password_iterations);
  if (!valid) {
    if (user?.locked_until && Number(user.locked_until) > nowSeconds) return json({ error: "Too many incorrect attempts. Please wait a few minutes or enter the correct password." }, 429);
    if (user) {
      const attempts = Number(user.failed_attempts || 0) + 1;
      await env.DB.prepare("UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?").bind(attempts >= 5 ? 0 : attempts, attempts >= 5 ? nowSeconds + 900 : null, user.id).run();
    }
    return json({ error: "The employee account or password is incorrect." }, 401);
  }
  const token = randomToken(32);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowSeconds),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)").bind(await sha256(token), user.id, nowSeconds + DESKTOP_SESSION_SECONDS, now, now),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'desktop_login', ?, ?)").bind(user.id, `${deviceName}:${platform}`, now),
  ]);
  return json({ token, member: { id: user.employee_id, accountCode: accountCodeFor(user.employee_id), name: displayNameFor(user.employee_id, user.display_name) }, intervalMinutes: captureInterval(env) });
}

async function logout(request, env) {
  const token = getCookie(request, COOKIE_NAME);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie() });
}

async function desktopLogout(request, env, auth) {
  const token = bearerToken(request);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  if (auth.employeeId) await env.DB.prepare("DELETE FROM desktop_presence WHERE employee_id = ?").bind(auth.employeeId).run();
  await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'desktop_logout', ?, ?)").bind(auth.userId, auth.employeeId, new Date().toISOString()).run();
  return json({ ok: true });
}

async function saveState(request, env, auth) {
  const incoming = await readJson(request);
  const incomingEntries = incoming.entries && typeof incoming.entries === "object" ? incoming.entries : {};
  const now = new Date().toISOString();
  // Admin pages can remain open for hours. Never let a stale full-state save
  // overwrite or remove newer attendance records; admin entry changes use the
  // dedicated /api/admin/entries endpoint instead.
  const allowedEntries = auth.role === "admin" ? [] : Object.values(incomingEntries).filter((entry) => validEntry(entry) && entry.memberId === auth.employeeId);
  const statements = [];
  const dhakaNow = dhakaDateTime();
  let existingTodayEntry = null;
  if (auth.role === "employee") {
    const existingToday = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(dhakaNow.date, auth.employeeId).first();
    if (existingToday?.data_json) existingTodayEntry = JSON.parse(existingToday.data_json);
  }
  if (auth.role === "admin") {
    const deleteEntryMatch = cleanString(incoming.deleteEntryKey, 40).match(/^(\d{4}-\d{2}-\d{2})_(E\d{2})$/);
    if (deleteEntryMatch) {
      const previousRow = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(deleteEntryMatch[1], deleteEntryMatch[2]).first();
      if (previousRow?.data_json) {
        statements.push(env.DB.prepare("INSERT INTO change_history (employee_id, entry_date, action, before_json, after_json, reason, changed_by, created_at) VALUES (?, ?, 'Deleted Entry', ?, '{}', ?, ?, ?)").bind(deleteEntryMatch[2], deleteEntryMatch[1], previousRow.data_json, cleanString(incoming.deleteReason, 180) || "Admin deleted entry", auth.userId, now));
        statements.push(env.DB.prepare("DELETE FROM entries WHERE date = ? AND member_id = ?").bind(deleteEntryMatch[1], deleteEntryMatch[2]));
      }
    }
    const normalHours = Math.min(24, Math.max(1, Number(incoming.normalHours) || 8));
    const officeStart = validTime(incoming.officeStart) ? incoming.officeStart : "09:00";
    const officeEnd = validTime(incoming.officeEnd) ? incoming.officeEnd : "19:00";
    statements.push(env.DB.prepare("UPDATE settings SET normal_hours = ?, office_start = ?, office_end = ?, updated_at = ? WHERE id = 1").bind(normalHours, officeStart, officeEnd, now));
  }
  for (const rawEntry of allowedEntries) {
    if (auth.role === "employee" && rawEntry.date !== dhakaNow.date) continue;
    const entry = sanitizeEntry(rawEntry);
    if (auth.role === "employee" && existingTodayEntry) {
      entry.automation = sanitizeAutomation(existingTodayEntry.automation);
      if (existingTodayEntry.automation?.autoLunchAt && !entry.lunchOut) entry.lunchOut = existingTodayEntry.lunchOut;
      if (existingTodayEntry.automation?.autoCheckoutAt && !entry.finalOut) entry.finalOut = existingTodayEntry.finalOut;
    }
    if (auth.role === "employee" && entry.date === dhakaNow.date && entry.morningIn && !existingTodayEntry?.morningIn) {
      const officeDay = await resolveOfficeDay(env, dhakaNow.date);
      if (officeDay.closed) throw new HttpError(403, `${officeDay.name}. Time tracking is closed today.`);
      entry.morningIn = dhakaNow.time;
    }
    statements.push(env.DB.prepare(`INSERT INTO entries (date, member_id, data_json, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(date, member_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
      .bind(entry.date, entry.memberId, JSON.stringify(entry), now));
  }
  statements.push(env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'save_state', ?, ?)").bind(auth.userId, auth.role, now));
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function saveEmployeeEntry(request, env, auth) {
  if (auth.role !== "employee" || !auth.employeeId) throw new HttpError(403, "Employee access is required.");
  const body = await readJson(request);
  const rawEntry = body.entry && typeof body.entry === "object" ? body.entry : body;
  if (!validEntry(rawEntry) || rawEntry.memberId !== auth.employeeId) return json({ error: "Entry is not valid." }, 400);
  const dhakaNow = dhakaDateTime();
  if (rawEntry.date !== dhakaNow.date) return json({ error: "Only today's attendance can be updated." }, 400);
  const entry = sanitizeEntry(rawEntry);
  const previousRow = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(entry.date, entry.memberId).first();
  const previous = previousRow?.data_json ? JSON.parse(previousRow.data_json) : {};
  const personalRecords = (record) => [...(record.personalBreaks || []), ...(record.breaks || []).filter((item) => item.reason !== "Lunch Break")];
  const incomingPersonal = personalRecords(entry);
  const remainingPersonal = [...incomingPersonal];
  for (const saved of personalRecords(previous)) {
    const index = remainingPersonal.findIndex((item) => item.start === saved.start && item.reason === saved.reason && (!saved.end || item.end === saved.end));
    if (index < 0) throw new HttpError(409, "Personal Out cannot be removed or undone. Please contact the administrator for a correction.");
    remainingPersonal.splice(index, 1);
  }
  if (entry.morningIn && !previous.morningIn) {
    const officeDay = await resolveOfficeDay(env, dhakaNow.date);
    const morningHalfLeave = previous.attendance === "Leave" && previous.leaveDuration === "half" && previous.leaveSession === "morning";
    if (officeDay.closed && !morningHalfLeave) throw new HttpError(403, `${officeDay.name}. Time tracking is closed today.`);
    entry.morningIn = dhakaNow.time;
    if (morningHalfLeave) {
      entry.attendance = "Leave";
      entry.leaveType = previous.leaveType;
      entry.leaveDuration = "half";
      entry.leaveSession = "morning";
      entry.leaveReason = previous.leaveReason;
      entry.lunchOut = dhakaNow.time;
      entry.afternoonIn = dhakaNow.time;
    }
  }
  entry.automation = sanitizeAutomation(previous.automation);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO entries (date, member_id, data_json, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(date, member_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
      .bind(entry.date, entry.memberId, JSON.stringify(entry), now),
    historyStatement(env, entry.memberId, entry.date, cleanString(body.action, 80) || "Employee Time Action", previous, entry, cleanString(body.reason, 180) || "Employee updated today's attendance", auth.userId, now),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'employee_entry', ?, ?)").bind(auth.userId, `${entry.memberId}:${entry.date}`, now),
  ]);
  return json({ ok: true, entry });
}

async function saveAdminEntry(request, env, auth) {
  requireAdmin(auth);
  const body = await readJson(request);
  const rawEntry = body.entry && typeof body.entry === "object" ? body.entry : body;
  if (!validEntry(rawEntry)) return json({ error: "Entry is not valid." }, 400);
  const entry = sanitizeEntry(rawEntry);
  const personal = [...(entry.personalBreaks || []), ...(entry.breaks || []).filter((item) => item.reason !== "Lunch Break")].sort((a, b) => a.start.localeCompare(b.start));
  if (personal.some((item, index) => !item.start || (item.end && item.end <= item.start) || (index > 0 && (!personal[index - 1].end || item.start < personal[index - 1].end)))) {
    throw new HttpError(400, "Personal Out times must not overlap; Back must be after Out.");
  }
  const originalKey = cleanString(body.originalKey, 40);
  const originalMatch = originalKey.match(/^(\d{4}-\d{2}-\d{2})_(E\d{2})$/);
  const now = new Date().toISOString();
  const previousRow = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(entry.date, entry.memberId).first();
  const previous = previousRow?.data_json ? JSON.parse(previousRow.data_json) : {};
  const reason = cleanString(rawEntry.changeReason, 180) || (Object.keys(previous).length ? "Admin updated entry" : "Admin created entry");
  const statements = [];
  if (JSON.stringify(previous) !== JSON.stringify(entry)) {
    statements.push(historyStatement(env, entry.memberId, entry.date, Object.keys(previous).length ? "Updated Entry" : "Created Entry", previous, entry, reason, auth.userId, now));
  }
  if (originalMatch && (originalMatch[1] !== entry.date || originalMatch[2] !== entry.memberId)) {
    statements.push(env.DB.prepare("DELETE FROM entries WHERE date = ? AND member_id = ?").bind(originalMatch[1], originalMatch[2]));
  }
  statements.push(env.DB.prepare(`INSERT INTO entries (date, member_id, data_json, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(date, member_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
    .bind(entry.date, entry.memberId, JSON.stringify(entry), now));
  statements.push(env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'save_entry', ?, ?)").bind(auth.userId, `${entry.memberId}:${entry.date}`, now));
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function loadWorkflow(env, auth) {
  const { officeRowVisible } = await officeVisibility(env);
  const requestRows = auth.role === "admin"
    ? await env.DB.prepare(`SELECT r.*, u.display_name AS employee_name FROM workflow_requests r
        LEFT JOIN users u ON u.employee_id = r.employee_id WHERE r.kind <> 'complaint' ORDER BY r.created_at DESC LIMIT 300`).all()
    : await env.DB.prepare(`SELECT r.*, u.display_name AS employee_name FROM workflow_requests r
        LEFT JOIN users u ON u.employee_id = r.employee_id WHERE r.employee_id = ? AND r.kind <> 'complaint' ORDER BY r.created_at DESC LIMIT 100`).bind(auth.employeeId).all();
  const scheduleRows = await env.DB.prepare(`SELECT id, date, name, day_type, start_time, end_time, check_in_cutoff
    FROM holidays ORDER BY date DESC LIMIT 500`).all();
  const settings = await env.DB.prepare("SELECT weekly_off_days FROM settings WHERE id = 1").first();
  const notice = await env.DB.prepare("SELECT meta_value, updated_at FROM app_meta WHERE meta_key = 'office_notice'").first();
  const deletedLeaveRows = auth.role === "admin"
    ? await env.DB.prepare(`SELECT employee_id, entry_date, before_json, changed_by, created_at
        FROM change_history WHERE action = 'Admin Removed Leave' ORDER BY id DESC LIMIT 500`).all()
    : { results: [] };
  const deletedLeaves = (deletedLeaveRows.results || []).filter(officeRowVisible).map((row) => {
    let before = {};
    try { before = JSON.parse(row.before_json || "{}"); } catch {}
    return {
      employeeId: row.employee_id,
      date: row.entry_date,
      leaveType: cleanString(before.leaveType, 60) || "Leave",
      leaveDuration: cleanString(before.leaveDuration, 20) === "half" ? "half" : "full",
      leaveSession: cleanString(before.leaveSession, 20),
      leaveReason: cleanString(before.leaveReason, 300),
      removedBy: row.changed_by,
      removedAt: row.created_at,
    };
  });
  return { requests: requestRows.results.filter(officeRowVisible), holidays: scheduleRows.results, deletedLeaves, officeNotice: notice?.meta_value || "", officeNoticeUpdatedAt: notice?.updated_at || "", weeklyOffDays: String(settings?.weekly_off_days || "5").split(",").filter(Boolean) };
}

async function desktopStatus(env, auth) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  await runAttendanceAutomation(env);
  const seenAt = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO desktop_presence (employee_id, last_seen_at, updated_at) VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE last_seen_at = VALUES(last_seen_at), updated_at = VALUES(updated_at)`).bind(auth.employeeId, seenAt, seenAt).run();
  const now = dhakaDateTime();
  const closedOfflineEntry = await closeDesktopOfflineBreak(env, auth.employeeId, { ...now, iso: seenAt });
  const stored = closedOfflineEntry ? null : await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(now.date, auth.employeeId).first();
  const entry = closedOfflineEntry || (stored?.data_json ? JSON.parse(stored.data_json) : null);
  return json({
    active: entryIsActivelyWorking(entry),
    status: desktopTrackingStatus(entry),
    member: { id: auth.employeeId, name: auth.name },
    intervalMinutes: captureInterval(env),
    requiresLunchBeforeShutdown: false,
    shutdownWarning: "",
    serverTime: new Date().toISOString(),
  });
}

async function uploadDesktopCapture(request, env, auth) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  if (!env.WORK_CAPTURES) throw new HttpError(503, "Private screenshot storage is not connected.");
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 4_000_000) throw new HttpError(413, "The screenshot is too large.");
  let form;
  try { form = await request.formData(); } catch { throw new HttpError(400, "Invalid screenshot upload."); }
  const file = form.get("capture");
  const deviceId = cleanString(form.get("deviceId"), 100);
  const screenName = cleanString(form.get("screenName"), 100) || "Screen";
  const recordedAt = new Date(String(form.get("recordedAt") || ""));
  if (!(file instanceof File) || file.type !== "image/jpeg") throw new HttpError(400, "The desktop app must upload a JPEG screenshot.");
  if (!deviceId || file.size < 10_000 || file.size > 3_500_000) throw new HttpError(400, "Screenshot or device information is invalid.");
  if (Number.isNaN(recordedAt.getTime()) || Math.abs(Date.now() - recordedAt.getTime()) > 10 * 60 * 1000) throw new HttpError(400, "Screenshot time is invalid.");
  const dhaka = dhakaDateTime(recordedAt);
  const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(dhaka.date, auth.employeeId).first();
  const entry = stored?.data_json ? JSON.parse(stored.data_json) : null;
  if (!entryIsActivelyWorking(entry)) throw new HttpError(409, "Tracking is paused. Screenshot was not stored.");
  const latest = await env.DB.prepare("SELECT requested_at FROM work_verifications WHERE employee_id = ? AND device_id = ? AND status = 'completed' ORDER BY id DESC LIMIT 1").bind(auth.employeeId, deviceId).first();
  if (latest?.requested_at && recordedAt.getTime() - new Date(latest.requested_at).getTime() < 2 * 60 * 1000) throw new HttpError(429, "Please wait before sending another screenshot.");
  const now = new Date().toISOString();
  const objectKey = `desktop/${dhaka.date}/${auth.employeeId}/${Date.now()}-${randomToken(12)}.jpg`;
  await env.WORK_CAPTURES.put(objectKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  try {
    const result = await env.DB.prepare(`INSERT INTO work_verifications
      (employee_id, device_id, status, requested_at, due_at, resolved_at, object_key, app_name, content_type, size_bytes, recorded_date, created_at)
      VALUES (?, ?, 'completed', ?, ?, ?, ?, ?, 'image/jpeg', ?, ?, ?)`).bind(auth.employeeId, deviceId, recordedAt.toISOString(), recordedAt.toISOString(), now, objectKey, screenName, file.size, dhaka.date, now).run();
    await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'desktop_capture', ?, ?)").bind(auth.userId, `${auth.employeeId}:${result.meta.last_row_id}`, now).run();
    return json({ ok: true, captureId: Number(result.meta.last_row_id), recordedAt: recordedAt.toISOString() });
  } catch (error) {
    await env.WORK_CAPTURES.delete(objectKey).catch(() => {});
    throw error;
  }
}

async function uploadReportScreenshots(request, env, auth) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  if (!env.WORK_CAPTURES) throw new HttpError(503, "Private screenshot storage is not connected.");
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 9_000_000) throw new HttpError(413, "Report screenshots are too large.");
  let form;
  try { form = await request.formData(); } catch { throw new HttpError(400, "Invalid report screenshot upload."); }
  const reportDate = String(form.get("date") || "");
  if (!validDate(reportDate) || reportDate !== dhakaDateTime().date) throw new HttpError(400, "Screenshots can only be added to today's report.");
  const reportRow = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(reportDate, auth.employeeId).first();
  const reportEntry = reportRow?.data_json ? JSON.parse(reportRow.data_json) : null;
  if (!reportEntry?.morningIn) throw new HttpError(409, "Check in before adding report screenshots.");
  const files = form.getAll("screenshots");
  if (!files.length || files.length > 4) throw new HttpError(400, "Choose between 1 and 4 screenshots.");
  const existing = await env.DB.prepare("SELECT COUNT(*) AS count FROM report_screenshots WHERE employee_id = ? AND report_date = ?").bind(auth.employeeId, reportDate).first();
  if (Number(existing?.count || 0) + files.length > 4) throw new HttpError(400, "A daily report can contain up to 4 screenshots. Delete an existing screenshot first.");
  const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
  for (const file of files) {
    if (!(file instanceof File) || !allowedTypes.has(file.type) || file.size < 1 || file.size > 2_000_000) throw new HttpError(400, "Each screenshot must be a PNG, JPG or WebP file no larger than 2 MB.");
  }
  const created = [];
  const now = new Date().toISOString();
  try {
    for (const file of files) {
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const objectKey = `reports/${reportDate}/${auth.employeeId}/${Date.now()}-${randomToken(12)}.${extension}`;
      await env.WORK_CAPTURES.put(objectKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type }, customMetadata: { employeeId: auth.employeeId, reportDate } });
      const createdItem = { id: 0, objectKey };
      created.push(createdItem);
      const result = await env.DB.prepare(`INSERT INTO report_screenshots
        (employee_id, report_date, object_key, file_name, content_type, size_bytes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(auth.employeeId, reportDate, objectKey, cleanString(file.name, 180) || `report-${reportDate}.${extension}`, file.type, file.size, now).run();
      createdItem.id = Number(result.meta.last_row_id);
    }
  } catch (error) {
    await Promise.all(created.map((item) => env.WORK_CAPTURES.delete(item.objectKey).catch(() => {})));
    const createdIds = created.map((item) => item.id).filter(Boolean);
    if (createdIds.length) await env.DB.prepare(`DELETE FROM report_screenshots WHERE id IN (${createdIds.map(() => "?").join(",")})`).bind(...createdIds).run().catch(() => {});
    throw error;
  }
  await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'report_screenshots', ?, ?)").bind(auth.userId, `${auth.employeeId}:${reportDate}:${created.length}`, now).run();
  return json({ ok: true, count: created.length });
}

async function reportScreenshotImage(env, auth, screenshotId) {
  const { officeRowVisible } = await officeVisibility(env);
  if (!env.WORK_CAPTURES) throw new HttpError(503, "Private screenshot storage is not connected.");
  if (!Number.isInteger(screenshotId) || screenshotId <= 0) throw new HttpError(400, "Invalid report screenshot.");
  const row = await env.DB.prepare("SELECT employee_id, object_key, file_name, content_type FROM report_screenshots WHERE id = ?").bind(screenshotId).first();
  if (!row?.object_key || !officeRowVisible(row)) return json({ error: "Report screenshot was not found." }, 404);
  if (auth.role !== "admin" && row.employee_id !== auth.employeeId) throw new HttpError(403, "You cannot open this report screenshot.");
  const object = await env.WORK_CAPTURES.get(row.object_key);
  if (!object) return json({ error: "Report screenshot file is unavailable." }, 404);
  await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'view_report_screenshot', ?, ?)").bind(auth.userId, String(screenshotId), new Date().toISOString()).run();
  const safeName = String(row.file_name || `report-screenshot-${screenshotId}`).replace(/[\r\n"\\]/g, "-");
  return new Response(object.body, { headers: securityHeaders({ "Content-Type": row.content_type || object.httpMetadata?.contentType || "image/jpeg", "Cache-Control": "private, no-store", "Content-Disposition": `inline; filename="${safeName}"` }) });
}

async function deleteReportScreenshot(env, auth, screenshotId) {
  if (!env.WORK_CAPTURES) throw new HttpError(503, "Private screenshot storage is not connected.");
  if (!Number.isInteger(screenshotId) || screenshotId <= 0) throw new HttpError(400, "Invalid report screenshot.");
  const row = await env.DB.prepare("SELECT employee_id, object_key FROM report_screenshots WHERE id = ?").bind(screenshotId).first();
  if (!row) throw new HttpError(404, "Report screenshot was not found.");
  if (auth.role !== "admin" && row.employee_id !== auth.employeeId) throw new HttpError(403, "You cannot delete this report screenshot.");
  await env.DB.prepare("DELETE FROM report_screenshots WHERE id = ?").bind(screenshotId).run();
  if (row.object_key) await env.WORK_CAPTURES.delete(row.object_key).catch(() => {});
  await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'delete_report_screenshot', ?, ?)").bind(auth.userId, String(screenshotId), new Date().toISOString()).run();
  return json({ ok: true });
}

async function saveInputActivity(request, env, auth) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  const body = await readJson(request);
  const sampleId = cleanString(body.sampleId, 40);
  const deviceId = cleanString(body.deviceId, 100);
  const keyboardCount = Math.floor(Number(body.keyboardCount) || 0);
  const mouseClickCount = Math.floor(Number(body.mouseClickCount) || 0);
  const recordedAt = new Date(String(body.recordedAt || ""));
  if (!sampleId || !deviceId || keyboardCount < 0 || keyboardCount > 20_000 || mouseClickCount < 0 || mouseClickCount > 20_000) {
    throw new HttpError(400, "Input activity totals are invalid.");
  }
  if (!keyboardCount && !mouseClickCount) return json({ ok: true, saved: false });
  if (Number.isNaN(recordedAt.getTime()) || Math.abs(Date.now() - recordedAt.getTime()) > 10 * 60 * 1000) throw new HttpError(400, "Input activity time is invalid.");
  const dhaka = dhakaDateTime(recordedAt);
  const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(dhaka.date, auth.employeeId).first();
  const entry = stored?.data_json ? JSON.parse(stored.data_json) : null;
  if (!entryIsActivelyWorking(entry)) return json({ ok: true, saved: false, reason: "Tracking paused" });
  const duplicate = await env.DB.prepare("SELECT id FROM desktop_input_activity WHERE sample_id = ? LIMIT 1").bind(sampleId).first();
  if (duplicate) return json({ ok: true, saved: false, reason: "Sample already stored" });
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO desktop_input_activity
    (sample_id, employee_id, device_id, keyboard_count, mouse_click_count, recorded_at, recorded_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(sampleId, auth.employeeId, deviceId, keyboardCount, mouseClickCount, recordedAt.toISOString(), dhaka.date, now).run();
  return json({ ok: true, saved: true });
}

async function listInputActivity(env, auth, url) {
  const { officeRowVisible } = await officeVisibility(env);
  requireAdmin(auth);
  const requestedMonth = String(url.searchParams.get("month") || "");
  const month = /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : dhakaDateTime().date.slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonthDate = new Date(Date.UTC(year, monthNumber, 1));
  const nextMonth = `${nextMonthDate.getUTCFullYear()}-${String(nextMonthDate.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const monthStart = `${month}-01`;
  const employeeId = /^E\d{2}$/.test(url.searchParams.get("employee") || "") ? url.searchParams.get("employee") : "";
  const employeeClause = employeeId ? "AND a.employee_id = ?" : "";
  const values = employeeId ? [monthStart, nextMonth, employeeId] : [monthStart, nextMonth];
  const rows = await env.DB.prepare(`SELECT a.employee_id, u.display_name AS employee_name,
    SUM(a.keyboard_count) AS keyboard_count, SUM(a.mouse_click_count) AS mouse_click_count,
    COUNT(DISTINCT a.recorded_date) AS active_days, MAX(a.recorded_at) AS last_recorded_at
    FROM desktop_input_activity a LEFT JOIN users u
      ON u.employee_id COLLATE utf8mb4_unicode_ci = a.employee_id COLLATE utf8mb4_unicode_ci
    WHERE a.recorded_date >= ? AND a.recorded_date < ? ${employeeClause}
    GROUP BY a.employee_id, u.display_name ORDER BY (SUM(a.keyboard_count) + SUM(a.mouse_click_count)) DESC`).bind(...values).all();
  const daily = await env.DB.prepare(`SELECT a.employee_id, a.recorded_date,
    SUM(a.keyboard_count) AS keyboard_count, SUM(a.mouse_click_count) AS mouse_click_count
    FROM desktop_input_activity a
    WHERE a.recorded_date >= ? AND a.recorded_date < ? ${employeeClause}
    GROUP BY a.employee_id, a.recorded_date ORDER BY a.recorded_date`).bind(...values).all();
  return json({ month, records: rows.results.filter(officeRowVisible), daily: daily.results.filter(officeRowVisible) });
}

function desktopTrackingStatus(entry) {
  if (!entry?.morningIn) return "Not Checked In";
  if (entry.finalOut) return "Checked Out";
  if (entry.lunchOut && !entry.afternoonIn) return "Lunch Break";
  if ((entry.offlineBreaks || []).some((item) => item?.start && !item?.end)) return "App Offline";
  const breaks = [...(entry.breaks || []), ...(entry.personalBreaks || [])];
  if (breaks.some((item) => item?.start && !item?.end)) return "Personal Out";
  return entryIsActivelyWorking(entry) ? "Monitoring Active" : "Tracking Paused";
}

function captureInterval(env) { return Math.min(60, Math.max(5, Number(env.CAPTURE_INTERVAL_MINUTES || 20))); }

async function saveActivity(request, env, auth) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  const body = await readJson(request);
  const deviceId = cleanString(body.deviceId, 100);
  const appName = cleanString(body.appName, 80);
  const category = cleanString(body.category, 40);
  const site = cleanString(body.site, 80);
  const allowedCategories = ["Work App", "Development", "Design Work", "Browser", "Communication", "Video", "Social Media", "System", "Other"];
  if (!deviceId || !appName || !allowedCategories.includes(category)) return json({ error: "Activity data is invalid." }, 400);
  const recorded = new Date(body.recordedAt);
  if (Number.isNaN(recorded.getTime()) || Math.abs(Date.now() - recorded.getTime()) > 10 * 60 * 1000) return json({ error: "Activity time is invalid." }, 400);
  const dhaka = dhakaDateTime(recorded);
  const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(dhaka.date, auth.employeeId).first();
  const entry = stored?.data_json ? JSON.parse(stored.data_json) : null;
  if (!entryIsActivelyWorking(entry)) return json({ ok: true, saved: false, reason: "Tracking paused" });
  const duplicate = await env.DB.prepare("SELECT id FROM activity_events WHERE employee_id = ? AND device_id = ? AND recorded_at > datetime(?, '-45 seconds') LIMIT 1").bind(auth.employeeId, deviceId, recorded.toISOString()).first();
  if (duplicate) return json({ ok: true, saved: false, reason: "Heartbeat already recorded" });
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO activity_events
    (employee_id, device_id, app_name, category, site, recorded_at, recorded_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(auth.employeeId, deviceId, appName, category, site, recorded.toISOString(), dhaka.date, now).run();
  return json({ ok: true, saved: true });
}

async function listActivity(env, auth, url) {
  const { officeRowVisible } = await officeVisibility(env);
  requireAdmin(auth);
  const date = validDate(url.searchParams.get("date")) ? url.searchParams.get("date") : dhakaDateTime().date;
  const employeeId = /^E\d{2}$/.test(url.searchParams.get("employee") || "") ? url.searchParams.get("employee") : "";
  const employeeClause = employeeId ? "AND a.employee_id = ?" : "";
  const values = employeeId ? [date, employeeId] : [date];
  const events = await env.DB.prepare(`SELECT a.id, a.employee_id, u.display_name AS employee_name, a.app_name, a.category, a.site, a.recorded_at, a.device_id
    FROM activity_events a LEFT JOIN users u ON u.employee_id = a.employee_id
    WHERE a.recorded_date = ? ${employeeClause} ORDER BY a.recorded_at DESC LIMIT 300`).bind(...values).all();
  const summary = await env.DB.prepare(`SELECT a.employee_id, u.display_name AS employee_name, a.category, COUNT(*) AS minutes
    FROM activity_events a LEFT JOIN users u ON u.employee_id = a.employee_id
    WHERE a.recorded_date = ? ${employeeClause} GROUP BY a.employee_id, a.category ORDER BY a.employee_id, minutes DESC`).bind(...values).all();
  const devices = await env.DB.prepare(`SELECT a.employee_id, u.display_name AS employee_name, MAX(a.recorded_at) AS last_seen
    FROM activity_events a LEFT JOIN users u ON u.employee_id = a.employee_id
    WHERE a.recorded_date = ? ${employeeClause} GROUP BY a.employee_id ORDER BY a.employee_id`).bind(...values).all();
  return json({ date, events: events.results.filter(officeRowVisible), summary: summary.results.filter(officeRowVisible), devices: devices.results.filter(officeRowVisible) });
}

async function cleanupStoredData(env) {
  await env.DB.prepare("DELETE FROM activity_events WHERE datetime(recorded_at) < datetime('now', '-180 days')").run();
  const old = await env.DB.prepare("SELECT object_key FROM work_verifications WHERE datetime(requested_at) < datetime('now', '-7 days') AND object_key IS NOT NULL LIMIT 1000").all();
  if (env.WORK_CAPTURES && old.results.length) await Promise.all(old.results.map((row) => env.WORK_CAPTURES.delete(row.object_key)));
  await env.DB.prepare("DELETE FROM work_verifications WHERE datetime(requested_at) < datetime('now', '-7 days')").run();
}

async function runAttendanceAutomation(env) {
  const now = automationNow();
  try {
    await closeStaleAdminPauses(env, now);
  } catch (error) {
    console.error("Admin pause cleanup skipped", error);
  }
  try {
    await applyDesktopOfflinePauses(env, now);
  } catch (error) {
    console.error("Desktop offline pause skipped", error);
  }
}

async function closeStaleAdminPauses(env, now) {
  const rows = await env.DB.prepare(`SELECT date, member_id, data_json FROM entries
    WHERE date <= ? AND data_json LIKE ? ORDER BY date DESC LIMIT 500`).bind(now.date, '%"reason":"Admin Pause"%').all();
  let closed = 0;
  for (const row of rows.results || []) {
    try {
      const before = JSON.parse(row.data_json);
      const sessions = Array.isArray(before.offlineBreaks) ? before.offlineBreaks.map((item) => ({ ...item })) : [];
      const active = sessions.findLast((item) => item.start && !item.end && item.reason === "Admin Pause");
      if (!active) continue;
      const schedule = await resolveOfficeDay(env, row.date);
      const officeEnd = validTime(schedule.end) ? schedule.end : "19:00";
      let closeAt = "";
      let reason = "";
      if (row.date < now.date) {
        closeAt = timeToMinutes(officeEnd) >= timeToMinutes(active.start) ? officeEnd : active.start;
        reason = `Forgotten Admin Pause closed at office end (${formatTimeLabel(closeAt)})`;
      } else {
        const autoResumeDue = validTime(active.autoResumeAt) && timeToMinutes(now.time) >= timeToMinutes(active.autoResumeAt);
        const officeEndDue = timeToMinutes(now.time) >= timeToMinutes(officeEnd);
        if (!autoResumeDue && !officeEndDue) continue;
        closeAt = autoResumeDue && timeToMinutes(active.autoResumeAt) <= timeToMinutes(officeEnd) ? active.autoResumeAt : officeEnd;
        if (timeToMinutes(closeAt) < timeToMinutes(active.start)) closeAt = active.start;
        reason = autoResumeDue ? `Admin Pause automatically resumed at ${formatTimeLabel(closeAt)}` : `Admin Pause closed at office end (${formatTimeLabel(closeAt)})`;
      }
      active.end = closeAt;
      active.autoClosed = true;
      const entry = { ...before, offlineBreaks: sessions, updatedAt: new Date().toISOString() };
      if (await persistAutomatedEntry(env, row.member_id, row.date, before, { entry, action: "Automatic Admin Pause Resume", reason })) closed += 1;
    } catch (error) {
      console.error("Admin pause cleanup skipped for employee", row.member_id, error);
    }
  }
  return closed;
}

async function applyDesktopOfflinePauses(env, now) {
  const rows = await env.DB.prepare(`SELECT e.member_id, e.data_json, p.last_seen_at
    FROM entries e LEFT JOIN desktop_presence p
      ON p.employee_id COLLATE utf8mb4_unicode_ci = e.member_id COLLATE utf8mb4_unicode_ci
    WHERE e.date = ?`).bind(now.date).all();
  for (const row of rows.results) {
    if (!row.last_seen_at) continue;
    const lastSeen = new Date(row.last_seen_at);
    if (!Number.isFinite(lastSeen.getTime()) || new Date(now.iso).getTime() - lastSeen.getTime() < DESKTOP_AUTO_PAUSE_MS) continue;
    if (dhakaDateTime(lastSeen).date !== now.date) continue;
    try {
      const before = JSON.parse(row.data_json);
      if (!isActivelyWorking(before)) continue;
      const pauseAtDate = new Date(lastSeen.getTime() + DESKTOP_AUTO_PAUSE_MS);
      const pauseAt = dhakaDateTime(pauseAtDate).time;
      const entry = { ...before, offlineBreaks: Array.isArray(before.offlineBreaks) ? [...before.offlineBreaks] : [] };
      if (entry.offlineBreaks.some((item) => item.start && !item.end)) continue;
      entry.offlineBreaks.push({ start: pauseAt, end: "", reason: "App Offline", type: "offline" });
      entry.updatedAt = new Date().toISOString();
      await persistAutomatedEntry(env, row.member_id, now.date, before, { entry, action: "Automatic App Offline Pause", reason: `Desktop app stopped sending signal after ${formatTimeLabel(pauseAt)}` });
    } catch (error) {
      console.error("Offline pause skipped for employee", row.member_id, error);
    }
  }
}

async function closeDesktopOfflineBreak(env, employeeId, now) {
  const row = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(now.date, employeeId).first();
  if (!row?.data_json) return null;
  const before = JSON.parse(row.data_json);
  const offlineBreaks = Array.isArray(before.offlineBreaks) ? [...before.offlineBreaks] : [];
  const active = offlineBreaks.findLast((item) => item.start && !item.end);
  if (!active) return before;
  active.end = now.time;
  const entry = { ...before, offlineBreaks, updatedAt: new Date().toISOString() };
  await persistAutomatedEntry(env, employeeId, now.date, before, { entry, action: "App Online Again", reason: "Desktop app signal returned" });
  return entry;
}

async function getAutomationStatus(env, auth) {
  return json({ prompt: null });
}

async function respondToAutomation(request, env, auth) {
  return json({ ok: true, state: await loadState(env, auth) });
}

async function persistAutomatedEntry(env, employeeId, date, before, result, userId = null) {
  const updated = { ...sanitizeEntry(result.entry), updatedAt: new Date().toISOString() };
  const now = new Date().toISOString();
  const write = await env.DB.prepare("UPDATE entries SET data_json = ?, updated_at = ? WHERE date = ? AND member_id = ? AND data_json = ?")
    .bind(JSON.stringify(updated), now, date, employeeId, JSON.stringify(before)).run();
  if (!Number(write.meta?.changes || 0)) return false;
  await env.DB.batch([
    historyStatement(env, employeeId, date, result.action, before, updated, result.reason, userId, now),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'attendance_automation', ?, ?)").bind(userId, `${employeeId}:${result.action}`, now),
  ]);
  return true;
}

function automationNow(date = new Date()) {
  const value = dhakaDateTime(date);
  return { ...value, iso: date.toISOString() };
}

function dhakaIso(date, time) { return new Date(`${date}T${time}:00+06:00`).toISOString(); }

function verificationIntervalSeconds() {
  const bytes = crypto.getRandomValues(new Uint8Array(1));
  return 15 * 60 + (bytes[0] % 301);
}

async function expireEmployeeVerification(env, employeeId) {
  const overdue = await env.DB.prepare("SELECT id FROM work_verifications WHERE employee_id = ? AND status = 'pending' AND datetime(due_at) < datetime('now')").bind(employeeId).all();
  if (!overdue.results.length) return;
  const now = new Date().toISOString();
  const next = new Date(Date.now() + verificationIntervalSeconds() * 1000).toISOString();
  await env.DB.batch(overdue.results.map((row) => env.DB.prepare("UPDATE work_verifications SET status = 'missed', resolved_at = ?, next_prompt_at = ?, reason = 'No response within 60 seconds' WHERE id = ?").bind(now, next, row.id)));
}

async function pollVerification(request, env, auth) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  const body = await readJson(request);
  const deviceId = cleanString(body.deviceId, 100);
  if (!deviceId) return json({ error: "Device identity is required." }, 400);
  await expireEmployeeVerification(env, auth.employeeId);
  const dhaka = dhakaDateTime();
  const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(dhaka.date, auth.employeeId).first();
  const entry = stored?.data_json ? JSON.parse(stored.data_json) : null;
  if (!entryIsActivelyWorking(entry)) return json({ active: false, prompt: null });
  const pending = await env.DB.prepare("SELECT id, requested_at, due_at, status FROM work_verifications WHERE employee_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1").bind(auth.employeeId).first();
  if (pending) return json({ active: true, prompt: pending });
  const latest = await env.DB.prepare("SELECT id, requested_at, resolved_at, next_prompt_at FROM work_verifications WHERE employee_id = ? ORDER BY id DESC LIMIT 1").bind(auth.employeeId).first();
  let ready = false;
  let waitSeconds = 0;
  if (latest?.next_prompt_at) {
    waitSeconds = Math.max(0, Math.ceil((new Date(latest.next_prompt_at).getTime() - Date.now()) / 1000));
    ready = waitSeconds <= 0;
  } else if (latest) {
    waitSeconds = Math.max(0, 15 * 60 - Math.floor((Date.now() - new Date(latest.requested_at).getTime()) / 1000));
    ready = waitSeconds <= 0;
  } else {
    const nowMinutes = timeToMinutes(dhaka.time);
    const inMinutes = validTime(entry.morningIn) ? timeToMinutes(entry.morningIn) : nowMinutes;
    waitSeconds = Math.max(0, (15 - Math.max(0, nowMinutes - inMinutes)) * 60);
    ready = waitSeconds <= 0;
  }
  if (!ready) return json({ active: true, prompt: null, waitSeconds });
  const now = new Date();
  const due = new Date(now.getTime() + 60 * 1000);
  const result = await env.DB.prepare(`INSERT INTO work_verifications
    (employee_id, device_id, status, requested_at, due_at, recorded_date, created_at)
    VALUES (?, ?, 'pending', ?, ?, ?, ?)`).bind(auth.employeeId, deviceId, now.toISOString(), due.toISOString(), dhaka.date, now.toISOString()).run();
  return json({ active: true, prompt: { id: Number(result.meta.last_row_id), requested_at: now.toISOString(), due_at: due.toISOString(), status: "pending" } });
}

async function resolveVerification(request, env, auth, verificationId) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  const body = await readJson(request);
  const status = cleanString(body.status, 20);
  if (!["missed", "secure"].includes(status)) return json({ error: "Invalid verification status." }, 400);
  const row = await env.DB.prepare("SELECT id, status, due_at FROM work_verifications WHERE id = ? AND employee_id = ?").bind(verificationId, auth.employeeId).first();
  if (!row) return json({ error: "Verification request was not found." }, 404);
  if (row.status !== "pending") return json({ ok: true, status: row.status });
  const now = new Date().toISOString();
  const next = new Date(Date.now() + verificationIntervalSeconds() * 1000).toISOString();
  const reason = status === "secure" ? cleanString(body.reason, 180) || "Secure screen was open" : "Verification was not completed";
  await env.DB.prepare("UPDATE work_verifications SET status = ?, resolved_at = ?, next_prompt_at = ?, reason = ? WHERE id = ? AND employee_id = ?").bind(status, now, next, reason, verificationId, auth.employeeId).run();
  return json({ ok: true, status });
}

async function uploadVerification(request, env, auth, verificationId) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  if (!env.WORK_CAPTURES) throw new HttpError(503, "Work capture storage is not connected.");
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 6_000_000) throw new HttpError(413, "The selected capture is too large.");
  const row = await env.DB.prepare("SELECT id, status, due_at, recorded_date FROM work_verifications WHERE id = ? AND employee_id = ?").bind(verificationId, auth.employeeId).first();
  if (!row) return json({ error: "Verification request was not found." }, 404);
  if (row.status !== "pending") return json({ error: "This verification request is already closed." }, 409);
  if (Date.now() > new Date(row.due_at).getTime() + 15_000) {
    await expireEmployeeVerification(env, auth.employeeId);
    return json({ error: "The verification time expired." }, 410);
  }
  let form;
  try { form = await request.formData(); } catch { throw new HttpError(400, "Invalid capture upload."); }
  const file = form.get("capture");
  const appName = cleanString(form.get("appName"), 100);
  if (!(file instanceof File)) return json({ error: "Choose a work-window capture." }, 400);
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return json({ error: "Only PNG, JPEG, or WebP captures are allowed." }, 400);
  if (file.size < 1000 || file.size > 5_000_000) return json({ error: "Capture size must be between 1 KB and 5 MB." }, 400);
  const objectKey = `verification/${row.recorded_date}/${auth.employeeId}/${verificationId}-${randomToken(12)}.webp`;
  await env.WORK_CAPTURES.put(objectKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type }, customMetadata: { employeeId: auth.employeeId, verificationId: String(verificationId) } });
  const now = new Date().toISOString();
  const next = new Date(Date.now() + verificationIntervalSeconds() * 1000).toISOString();
  await env.DB.prepare(`UPDATE work_verifications SET status = 'completed', resolved_at = ?, next_prompt_at = ?, object_key = ?, app_name = ?, content_type = ?, size_bytes = ?
    WHERE id = ? AND employee_id = ?`).bind(now, next, objectKey, appName, file.type, file.size, verificationId, auth.employeeId).run();
  return json({ ok: true, status: "completed" });
}

async function listVerifications(env, auth, url) {
  const { officeRowVisible } = await officeVisibility(env);
  requireAdmin(auth);
  const date = validDate(url.searchParams.get("date")) ? url.searchParams.get("date") : dhakaDateTime().date;
  const employeeId = /^E\d{2}$/.test(url.searchParams.get("employee") || "") ? url.searchParams.get("employee") : "";
  const status = ["completed", "missed", "secure", "pending"].includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "";
  await env.DB.prepare("UPDATE work_verifications SET status = 'missed', resolved_at = datetime('now'), reason = 'No response within 60 seconds' WHERE status = 'pending' AND datetime(due_at) < datetime('now')").run();
  const conditions = ["v.recorded_date = ?"];
  const values = [date];
  if (employeeId) { conditions.push("v.employee_id = ?"); values.push(employeeId); }
  if (status) { conditions.push("v.status = ?"); values.push(status); }
  const rows = await env.DB.prepare(`SELECT v.id, v.employee_id, u.display_name AS employee_name, v.status, v.requested_at, v.due_at,
    v.resolved_at, v.app_name, v.reason, v.size_bytes, CASE WHEN v.object_key IS NULL THEN 0 ELSE 1 END AS has_image
    FROM work_verifications v LEFT JOIN users u ON u.employee_id = v.employee_id
    WHERE ${conditions.join(" AND ")} ORDER BY v.requested_at DESC LIMIT 300`).bind(...values).all();
  rows.results = rows.results.filter(officeRowVisible);
  const counts = { completed: 0, missed: 0, secure: 0, pending: 0 };
  rows.results.forEach((item) => { if (Object.hasOwn(counts, item.status)) counts[item.status] += 1; });
  return json({ date, counts, records: rows.results });
}

async function verificationImage(env, auth, verificationId) {
  const { officeRowVisible } = await officeVisibility(env);
  requireAdmin(auth);
  if (!env.WORK_CAPTURES) throw new HttpError(503, "Work capture storage is not connected.");
  const row = await env.DB.prepare("SELECT employee_id, object_key, content_type FROM work_verifications WHERE id = ? AND status = 'completed'").bind(verificationId).first();
  if (!row?.object_key || !officeRowVisible(row)) return json({ error: "Capture not found." }, 404);
  const object = await env.WORK_CAPTURES.get(row.object_key);
  if (!object) return json({ error: "Capture file has expired." }, 404);
  await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'view_work_capture', ?, ?)").bind(auth.userId, String(verificationId), new Date().toISOString()).run();
  return new Response(object.body, { headers: securityHeaders({ "Content-Type": row.content_type || object.httpMetadata?.contentType || "image/webp", "Cache-Control": "private, no-store", "Content-Disposition": `inline; filename=work-verification-${verificationId}.webp` }) });
}

async function deleteVerification(env, auth, verificationId) {
  requireAdmin(auth);
  if (!Number.isInteger(verificationId) || verificationId <= 0) throw new HttpError(400, "Invalid screenshot record.");
  const row = await env.DB.prepare("SELECT object_key FROM work_verifications WHERE id = ?").bind(verificationId).first();
  if (!row) return json({ error: "Screenshot record was not found." }, 404);
  if (row.object_key && env.WORK_CAPTURES) await env.WORK_CAPTURES.delete(row.object_key);
  await env.DB.prepare("DELETE FROM work_verifications WHERE id = ?").bind(verificationId).run();
  await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'delete_work_capture', ?, ?)").bind(auth.userId, String(verificationId), new Date().toISOString()).run();
  return json({ ok: true });
}

function entryIsActivelyWorking(entry) {
  if (!entry || entry.attendance !== "Present" || !entry.morningIn || entry.finalOut) return false;
  const breaks = [...(Array.isArray(entry.breaks) ? entry.breaks : []), ...(Array.isArray(entry.personalBreaks) ? entry.personalBreaks : []), ...(Array.isArray(entry.offlineBreaks) ? entry.offlineBreaks : [])];
  if (breaks.some((item) => item?.start && !item?.end)) return false;
  if (entry.lunchOut && !entry.afternoonIn) return false;
  return true;
}

async function createScheduleItem(request, env, auth) {
  requireAdmin(auth);
  const body = await readJson(request);
  const kind = cleanString(body.kind, 20);
  const dateFrom = validDate(body.dateFrom) ? body.dateFrom : "";
  const dateTo = validDate(body.dateTo) ? body.dateTo : dateFrom;
  const name = cleanString(body.name, 100);
  if (!dateFrom || !dateTo || !name) return json({ error: "Enter the schedule dates and a name." }, 400);
  const dates = datesBetween(dateFrom, dateTo, kind === "holiday" ? 120 : 1);
  if (!dates.length) return json({ error: kind === "holiday" ? "Holiday dates are invalid or exceed 120 days." : "Choose one valid special-hours date." }, 400);
  let dayType = "holiday";
  let startTime = "";
  let endTime = "";
  let checkInCutoff = "";
  if (kind === "special") {
    dayType = "working_day";
    startTime = validTime(body.startTime) ? body.startTime : "";
    endTime = validTime(body.endTime) ? body.endTime : "";
    checkInCutoff = validTime(body.checkInCutoff) ? body.checkInCutoff : "";
    if (!startTime || !endTime || !checkInCutoff) return json({ error: "Enter opening, check-in cutoff, and closing times." }, 400);
    if (timeToMinutes(checkInCutoff) < timeToMinutes(startTime) || timeToMinutes(endTime) <= timeToMinutes(startTime)) return json({ error: "Special office times are not in a valid order." }, 400);
  } else if (kind !== "holiday") return json({ error: "Invalid schedule type." }, 400);
  const now = new Date().toISOString();
  const statements = dates.map((date) => env.DB.prepare(`INSERT INTO holidays
    (date, name, day_type, start_time, end_time, check_in_cutoff, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET name = excluded.name, day_type = excluded.day_type,
      start_time = excluded.start_time, end_time = excluded.end_time, check_in_cutoff = excluded.check_in_cutoff,
      created_by = excluded.created_by, created_at = excluded.created_at`)
    .bind(date, name, dayType, startTime, endTime, checkInCutoff, auth.userId, now));
  statements.push(env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'save_schedule', ?, ?)").bind(auth.userId, `${dateFrom}:${dateTo}:${dayType}`, now));
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function deleteScheduleItem(env, auth, itemId) {
  requireAdmin(auth);
  const item = await env.DB.prepare("SELECT date, name FROM holidays WHERE id = ?").bind(itemId).first();
  if (!item) return json({ error: "Schedule item not found." }, 404);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM holidays WHERE id = ?").bind(itemId),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'delete_schedule', ?, ?)").bind(auth.userId, `${item.date}:${item.name}`, now),
  ]);
  return json({ ok: true });
}

async function resolveOfficeDay(env, date) {
  const special = await env.DB.prepare("SELECT date, name, day_type, start_time, end_time, check_in_cutoff FROM holidays WHERE date = ?").bind(date).first();
  const settings = await env.DB.prepare("SELECT office_start, office_end, weekly_off_days FROM settings WHERE id = 1").first();
  if (special?.day_type === "holiday") return { closed: true, name: special.name || "Office Holiday" };
  const start = special?.day_type === "working_day" && validTime(special.start_time) ? special.start_time : settings?.office_start || "09:00";
  const end = special?.day_type === "working_day" && validTime(special.end_time) ? special.end_time : settings?.office_end || "19:00";
  const checkInCutoff = special?.day_type === "working_day" && validTime(special.check_in_cutoff) ? special.check_in_cutoff : CHECK_IN_CUTOFF;
  if (special?.day_type === "working_day") return { closed: false, name: special.name || "Special Office Hours", start, end, checkInCutoff };
  if (FORCED_WORKING_DAYS.has(date)) return { closed: false, name: "Regular Office Day", start, end, checkInCutoff };
  const weekday = String(new Date(`${date}T00:00:00Z`).getUTCDay());
  const weeklyOffDays = String(settings?.weekly_off_days || "5").split(",").filter(Boolean);
  if (weeklyOffDays.includes(weekday)) return { closed: true, name: "Friday Weekly Holiday" };
  return { closed: false, name: "Regular Office Day", start, end, checkInCutoff };
}

async function createWorkflowRequest(request, env, auth) {
  if (!auth.employeeId) throw new HttpError(403, "Employee access is required.");
  const body = await readJson(request);
  const kind = cleanString(body.kind, 30);
  if (kind === "late_checkin") return json({ error: "Late check-in requests are no longer available. Contact the administrator for a manual entry." }, 400);
  if (!["correction", "leave"].includes(kind)) return json({ error: "Invalid request type." }, 400);
  const today = dhakaDateTime().date;
  let dateFrom = validDate(body.dateFrom) ? body.dateFrom : today;
  let dateTo = validDate(body.dateTo) ? body.dateTo : dateFrom;
  const reason = cleanString(body.reason, 500);
  if (!reason) return json({ error: "Please add a reason." }, 400);
  let requestType = "";
  let requestedTime = "";
  let leaveType = "";
  if (kind === "correction") {
    requestType = cleanString(body.requestType, 30);
    if (!["morningIn", "lunchOut", "afternoonIn", "finalOut"].includes(requestType)) return json({ error: "Select the time that needs correction." }, 400);
    requestedTime = validTime(body.requestedTime) ? body.requestedTime : "";
    if (!requestedTime) return json({ error: "Enter the correct time." }, 400);
  }
  if (kind === "leave") {
    leaveType = cleanString(body.leaveType, 60) || "Casual Leave";
    requestType = cleanString(body.requestType, 20) === "half" ? "half" : "full";
    requestedTime = requestType === "half" && cleanString(body.requestedTime, 20) === "afternoon" ? "afternoon" : requestType === "half" ? "morning" : "";
    const dates = datesBetween(dateFrom, dateTo, 31);
    if (!dates.length) return json({ error: "Leave dates are invalid or exceed 31 days." }, 400);
  }
  const duplicate = await env.DB.prepare("SELECT id FROM workflow_requests WHERE employee_id = ? AND kind = ? AND date_from = ? AND status = 'Pending'").bind(auth.employeeId, kind, dateFrom).first();
  if (duplicate) return json({ error: "A pending request already exists for this date." }, 409);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO workflow_requests (employee_id, kind, date_from, date_to, request_type, requested_time, leave_type, reason, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`).bind(auth.employeeId, kind, dateFrom, dateTo, requestType, requestedTime, leaveType, reason, now),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'create_request', ?, ?)").bind(auth.userId, `${kind}:${dateFrom}`, now),
  ]);
  return json({ ok: true });
}

async function saveAdminLeave(request, env, auth) {
  requireAdmin(auth);
  const body = await readJson(request);
  const memberId = cleanString(body.memberId, 10);
  if (!/^E\d{2}$/.test(memberId)) return json({ error: "Choose a valid employee." }, 400);
  const dateFrom = validDate(body.dateFrom) ? body.dateFrom : "";
  const dateTo = validDate(body.dateTo) ? body.dateTo : dateFrom;
  const dates = datesBetween(dateFrom, dateTo, 120);
  if (!dates.length) return json({ error: "Leave dates are invalid or exceed 120 days." }, 400);
  const employee = await env.DB.prepare("SELECT id FROM users WHERE employee_id = ? AND role = 'employee'").bind(memberId).first();
  if (!employee) return json({ error: "Employee account was not found." }, 404);
  const leaveType = cleanString(body.leaveType, 60) || "Casual Leave";
  const leaveDuration = cleanString(body.leaveDuration, 20) === "half" ? "half" : "full";
  const leaveSession = leaveDuration === "half" && cleanString(body.leaveSession, 20) === "afternoon" ? "afternoon" : leaveDuration === "half" ? "morning" : "";
  const leaveReason = cleanString(body.leaveReason, 300);
  const now = new Date().toISOString();
  const dhakaNow = dhakaDateTime();
  const statements = [];
  for (const date of dates) {
    const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(date, memberId).first();
    const before = stored?.data_json ? JSON.parse(stored.data_json) : blankEntry(date, memberId);
    const after = applyLeaveToEntry(before, {
      leaveType, leaveDuration, leaveSession, leaveReason, now,
      fallbackEnd: date === dhakaNow.date ? dhakaNow.time : "",
    });
    statements.push(env.DB.prepare(`INSERT INTO entries (date, member_id, data_json, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(date, member_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
      .bind(date, memberId, JSON.stringify(after), now));
    statements.push(historyStatement(env, memberId, date, "Admin Saved Leave", before, after, leaveReason || leaveType, auth.userId, now));
  }
  statements.push(env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'save_leave', ?, ?)").bind(auth.userId, `${memberId}:${dateFrom}:${dateTo}`, now));
  await env.DB.batch(statements);
  return json({ ok: true, saved: dates.length });
}

function applyLeaveToEntry(before, { leaveType, leaveDuration, leaveSession, leaveReason, now, fallbackEnd = "" }) {
  if (leaveDuration !== "half") {
    return {
      ...before,
      attendance: "Leave",
      leaveType,
      leaveDuration: "full",
      leaveSession: "",
      leaveReason,
      morningIn: "",
      lunchOut: "",
      afternoonIn: "",
      finalOut: "",
      breaks: [],
      personalBreaks: [],
      updatedAt: now,
    };
  }

  // A half-day leave is an attendance label for only one session. Any punches,
  // reports and break history already saved for the worked session must survive.
  // This also protects historical corrections made after the employee checks out.
  const after = {
    ...before,
    attendance: "Leave",
    leaveType,
    leaveDuration: "half",
    leaveSession,
    leaveReason,
    updatedAt: now,
  };
  if (leaveSession === "afternoon" && after.morningIn && !after.finalOut) {
    after.finalOut = after.lunchOut || fallbackEnd;
  }
  return after;
}

async function deleteAdminLeave(env, auth, memberId, date) {
  requireAdmin(auth);
  const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(date, memberId).first();
  if (!stored?.data_json) return json({ ok: true });
  const before = JSON.parse(stored.data_json);
  const after = {
    ...before,
    attendance: "Pending",
    leaveType: "",
    leaveDuration: "",
    leaveSession: "",
    leaveReason: "",
    updatedAt: new Date().toISOString(),
  };
  const now = after.updatedAt;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO entries (date, member_id, data_json, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(date, member_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`)
      .bind(date, memberId, JSON.stringify(after), now),
    historyStatement(env, memberId, date, "Admin Removed Leave", before, after, "Leave removed", auth.userId, now),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'delete_leave', ?, ?)").bind(auth.userId, `${memberId}:${date}`, now),
  ]);
  return json({ ok: true });
}

async function reviewWorkflowRequest(request, env, auth, requestId) {
  requireAdmin(auth);
  const body = await readJson(request);
  const status = cleanString(body.status, 20);
  if (!["Approved", "Rejected"].includes(status)) return json({ error: "Choose Approve or Reject." }, 400);
  const item = await env.DB.prepare("SELECT * FROM workflow_requests WHERE id = ?").bind(requestId).first();
  if (!item) return json({ error: "Request not found." }, 404);
  if (item.status !== "Pending") return json({ error: "This request was already reviewed." }, 409);
  const now = new Date().toISOString();
  const statements = [];
  let appliedTime = "";
  let appliedType = "";
  if (status === "Approved") {
    if (item.kind === "correction" || item.kind === "late_checkin") {
      appliedType = ["morningIn", "lunchOut", "afternoonIn", "finalOut"].includes(item.request_type) ? item.request_type : "morningIn";
      appliedTime = validTime(item.requested_time) ? item.requested_time : "";
      if (!appliedTime) throw new HttpError(400, "The requested attendance time is invalid. Ask the employee to submit the request again.");
      const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(item.date_from, item.employee_id).first();
      const before = stored?.data_json ? JSON.parse(stored.data_json) : blankEntry(item.date_from, item.employee_id);
      const after = { ...before, [appliedType]: appliedTime, attendance: "Present", updatedAt: now };
      statements.push(env.DB.prepare(`INSERT INTO entries (date, member_id, data_json, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(date, member_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`).bind(item.date_from, item.employee_id, JSON.stringify(after), now));
      statements.push(historyStatement(env, item.employee_id, item.date_from, item.kind === "late_checkin" ? "Approved Late Check-In" : "Approved Correction", before, after, item.reason, auth.userId, now));
    } else if (item.kind === "leave") {
      for (const date of datesBetween(item.date_from, item.date_to, 31)) {
        const stored = await env.DB.prepare("SELECT data_json FROM entries WHERE date = ? AND member_id = ?").bind(date, item.employee_id).first();
        const before = stored?.data_json ? JSON.parse(stored.data_json) : blankEntry(date, item.employee_id);
        const halfSession = item.request_type === "half" && item.requested_time === "afternoon" ? "afternoon" : item.request_type === "half" ? "morning" : "";
        const after = applyLeaveToEntry(before, {
          leaveType: item.leave_type,
          leaveDuration: item.request_type === "half" ? "half" : "full",
          leaveSession: halfSession,
          leaveReason: item.reason,
          now,
          fallbackEnd: date === dhakaDateTime().date ? dhakaDateTime().time : "",
        });
        statements.push(env.DB.prepare(`INSERT INTO entries (date, member_id, data_json, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(date, member_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`).bind(date, item.employee_id, JSON.stringify(after), now));
        statements.push(historyStatement(env, item.employee_id, date, "Approved Leave", before, after, item.reason, auth.userId, now));
      }
    }
  }
  statements.push(env.DB.prepare("UPDATE workflow_requests SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?").bind(status, auth.userId, now, requestId));
  statements.push(env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'review_request', ?, ?)").bind(auth.userId, `${requestId}:${status}`, now));
  await env.DB.batch(statements);
  return json({ ok: true, appliedTime, appliedType });
}

function expensePayload(body) {
  const kind = body.kind === "subscription" ? "subscription" : "daily";
  const date = cleanString(body.date, 10);
  const name = cleanString(body.name, 120);
  const amount = Math.max(0, Math.min(100_000_000, Number(body.amount) || 0));
  if (!validDate(date) || !name) throw new HttpError(400, "Date and product name are required.");
  return {
    kind, date, name, amount,
    quantity: cleanString(body.quantity, 40),
    payment: cleanString(body.payment, 40),
    seller: cleanString(body.seller, 120),
    validity: cleanString(body.validity, 60),
    expiry: validDate(body.expiry) ? body.expiry : null,
    warranty: cleanString(body.warranty, 180),
    note: cleanString(body.note, 240),
  };
}

function requireEmployee(auth) {
  if (auth.role !== "employee" || !auth.employeeId) throw new HttpError(403, "Employee access is required.");
}

function workNotePayload(body, partial = false) {
  const allowedStatuses = ["To Do", "In Progress", "Completed"];
  const payload = {};
  if (!partial || Object.prototype.hasOwnProperty.call(body, "note")) {
    payload.note = cleanString(body.note, 1000);
    if (!payload.note) throw new HttpError(400, "Please write a work note.");
  }
  if (!partial || Object.prototype.hasOwnProperty.call(body, "date")) {
    payload.date = validDate(body.date) ? body.date : dhakaDateTime().date;
  }
  if (!partial || Object.prototype.hasOwnProperty.call(body, "status")) {
    payload.status = allowedStatuses.includes(body.status) ? body.status : "To Do";
  }
  if (!partial || Object.prototype.hasOwnProperty.call(body, "deadline")) {
    payload.deadline = validDate(body.deadline) ? body.deadline : null;
  }
  if (!partial || Object.prototype.hasOwnProperty.call(body, "progress")) {
    payload.progress = Math.max(0, Math.min(100, Math.round(Number(body.progress) || 0)));
  }
  if (payload.status === "Completed") payload.progress = 100;
  if (payload.status === "To Do" && !partial) payload.progress = 0;
  return payload;
}

async function listWorkNotes(env, auth) {
  requireEmployee(auth);
  const rows = await env.DB.prepare(`SELECT id, note_date, deadline_date, note_text, status, progress_percent, created_at, updated_at
    FROM employee_work_notes WHERE employee_id = ?
    ORDER BY CASE status WHEN 'In Progress' THEN 1 WHEN 'To Do' THEN 2 ELSE 3 END, note_date DESC, id DESC
    LIMIT 500`).bind(auth.employeeId).all();
  return json({ records: rows.results || [] });
}

async function createWorkNote(request, env, auth) {
  requireEmployee(auth);
  const item = workNotePayload(await readJson(request));
  const now = new Date().toISOString();
  const result = await env.DB.prepare(`INSERT INTO employee_work_notes
    (employee_id, note_date, deadline_date, note_text, status, progress_percent, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(auth.employeeId, item.date, item.deadline, item.note, item.status, item.progress, now, now).run();
  return json({ ok: true, id: Number(result.meta.last_row_id) });
}

async function updateWorkNote(request, env, auth, noteId) {
  requireEmployee(auth);
  const existing = await env.DB.prepare("SELECT id, note_date, deadline_date, note_text, status, progress_percent FROM employee_work_notes WHERE id = ? AND employee_id = ?")
    .bind(noteId, auth.employeeId).first();
  if (!existing) throw new HttpError(404, "Work note was not found.");
  const changes = workNotePayload(await readJson(request), true);
  const note = changes.note ?? existing.note_text;
  const date = changes.date ?? existing.note_date;
  const status = changes.status ?? existing.status;
  const deadline = Object.prototype.hasOwnProperty.call(changes, "deadline") ? changes.deadline : existing.deadline_date;
  let progress = changes.progress ?? Number(existing.progress_percent || 0);
  if (status === "Completed") progress = 100;
  if (status === "To Do") progress = 0;
  if (status === "In Progress") progress = Math.min(95, progress);
  await env.DB.prepare("UPDATE employee_work_notes SET note_date = ?, deadline_date = ?, note_text = ?, status = ?, progress_percent = ?, updated_at = ? WHERE id = ? AND employee_id = ?")
    .bind(date, deadline, note, status, progress, new Date().toISOString(), noteId, auth.employeeId).run();
  return json({ ok: true });
}

async function deleteWorkNote(env, auth, noteId) {
  requireEmployee(auth);
  const result = await env.DB.prepare("DELETE FROM employee_work_notes WHERE id = ? AND employee_id = ?").bind(noteId, auth.employeeId).run();
  if (!Number(result.meta.changes || 0)) throw new HttpError(404, "Work note was not found.");
  return json({ ok: true });
}

const COMPLAINT_CATEGORIES = ["App / Website", "Attendance", "Salary / Expense", "Office", "Subscription", "Other"];
const COMPLAINT_STATUSES = ["Submitted", "Reviewing", "In Progress", "Solved", "Archived"];

async function listComplaints(env, auth, url) {
  const { officeRowVisible } = await officeVisibility(env);
  const status = COMPLAINT_STATUSES.includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "";
  const category = COMPLAINT_CATEGORIES.includes(url.searchParams.get("category")) ? url.searchParams.get("category") : "";
  let statement = env.DB.prepare(`SELECT r.*, u.display_name AS employee_name FROM workflow_requests r
    LEFT JOIN users u ON u.employee_id = r.employee_id
    WHERE r.kind = 'complaint'${auth.role === "admin" ? "" : " AND r.employee_id = ?"} ORDER BY r.created_at DESC LIMIT 500`);
  if (auth.role !== "admin") { requireEmployee(auth); statement = statement.bind(auth.employeeId); }
  const rows = await statement.all();
  const rank = { Submitted: 1, Reviewing: 2, "In Progress": 3, Solved: 4, Archived: 5 };
  const records = (rows.results || []).filter(officeRowVisible).map((row) => {
    let item = {};
    try { item = JSON.parse(row.reason || "{}"); } catch {}
    return {
      id: Number(row.id), employeeId: row.employee_id, employeeName: auth.role === "admin" && item.anonymous ? "Anonymous Employee" : (row.employee_name || row.employee_id),
      title: item.title || "Complaint", category: item.category || row.request_type || "Other", priority: item.priority || row.leave_type || "Normal", details: item.details || "", anonymous: Boolean(item.anonymous),
      attachmentName: item.attachmentName || "", attachmentType: item.attachmentType || "", hasAttachment: Boolean(item.attachmentKey), status: item.status || "Submitted",
      adminReply: item.adminReply || "", createdAt: row.created_at, updatedAt: row.reviewed_at || row.created_at, adminUpdatedAt: item.adminUpdatedAt || "",
    };
  }).filter((item) => (!status || item.status === status) && (!category || item.category === category))
    .sort((a, b) => (rank[a.status] || 6) - (rank[b.status] || 6) || (a.priority === "Urgent" ? -1 : 1) || b.createdAt.localeCompare(a.createdAt));
  return json({ records });
}

async function createComplaint(request, env, auth) {
  requireEmployee(auth);
  const form = await request.formData();
  const details = cleanString(form.get("details"), 2000);
  const categoryValue = cleanString(form.get("category"), 40);
  const priorityValue = cleanString(form.get("priority"), 20);
  const category = COMPLAINT_CATEGORIES.includes(categoryValue) ? categoryValue : "Other";
  const priority = priorityValue === "Urgent" ? "Urgent" : "Normal";
  const title = cleanString(details.split(/[.!?\n]/)[0], 120) || `${category} complaint`;
  const anonymous = String(form.get("anonymous")) === "true";
  if (!details) throw new HttpError(400, "Describe the problem.");
  const file = form.get("attachment");
  let attachmentKey = "";
  let attachmentName = "";
  let attachmentType = "";
  if (file instanceof File && file.size) {
    if (!env.WORK_CAPTURES) throw new HttpError(503, "Private attachment storage is not connected.");
    const allowed = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "text/plain", "application/pdf"]);
    if (!allowed.has(file.type)) throw new HttpError(400, "Attach a PNG, JPG, WebP, GIF, PDF or text file.");
    if (file.size > 2_000_000) throw new HttpError(400, "Complaint attachment must be 2 MB or smaller.");
    const extension = ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "text/plain": "txt", "application/pdf": "pdf" })[file.type] || "file";
    attachmentKey = `complaints/${auth.employeeId}/${Date.now()}-${randomToken(12)}.${extension}`;
    attachmentName = cleanString(file.name, 180) || `complaint-attachment.${extension}`;
    attachmentType = file.type;
    await env.WORK_CAPTURES.put(attachmentKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type }, customMetadata: { employeeId: auth.employeeId, kind: "complaint" } });
  }
  const now = new Date().toISOString();
  const payload = JSON.stringify({ title, category, priority, details, anonymous, attachmentKey, attachmentName, attachmentType, status: "Submitted", adminReply: "", adminUpdatedAt: "" });
  try {
    const today = dhakaDateTime().date;
    const result = await env.DB.prepare(`INSERT INTO workflow_requests
      (employee_id, kind, date_from, date_to, request_type, requested_time, leave_type, reason, status, created_at)
      VALUES (?, 'complaint', ?, ?, ?, '', ?, ?, 'Submitted', ?)`)
      .bind(auth.employeeId, today, today, category, priority, payload, now).run();
    await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'submit_complaint', ?, ?)").bind(auth.userId, String(result.meta.last_row_id), now).run();
    return json({ ok: true, id: Number(result.meta.last_row_id) });
  } catch (error) {
    if (attachmentKey) await env.WORK_CAPTURES.delete(attachmentKey).catch(() => {});
    throw error;
  }
}

async function updateComplaint(request, env, auth, complaintId) {
  requireAdmin(auth);
  const body = await readJson(request);
  const status = COMPLAINT_STATUSES.includes(body.status) ? body.status : "Reviewing";
  const reply = cleanString(body.reply, 2000);
  if (status === "Solved" && !reply) throw new HttpError(400, "Add a resolution reply before marking the complaint as solved.");
  const existing = await env.DB.prepare("SELECT id, reason FROM workflow_requests WHERE id = ? AND kind = 'complaint'").bind(complaintId).first();
  if (!existing) throw new HttpError(404, "Complaint was not found.");
  const now = new Date().toISOString();
  let payload = {};
  try { payload = JSON.parse(existing.reason || "{}"); } catch {}
  payload = { ...payload, status, adminReply: reply, adminUpdatedAt: now };
  await env.DB.prepare("UPDATE workflow_requests SET reason = ?, status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND kind = 'complaint'")
    .bind(JSON.stringify(payload), status, auth.userId, now, complaintId).run();
  await env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'review_complaint', ?, ?)").bind(auth.userId, `${complaintId}:${status}`, now).run();
  return json({ ok: true });
}

async function complaintAttachment(env, auth, complaintId) {
  const { officeRowVisible } = await officeVisibility(env);
  const row = await env.DB.prepare("SELECT employee_id, reason FROM workflow_requests WHERE id = ? AND kind = 'complaint'").bind(complaintId).first();
  let payload = {};
  try { payload = JSON.parse(row?.reason || "{}"); } catch {}
  if (!payload.attachmentKey || !officeRowVisible(row)) throw new HttpError(404, "Complaint attachment was not found.");
  if (auth.role !== "admin" && row.employee_id !== auth.employeeId) throw new HttpError(403, "You cannot open this complaint attachment.");
  if (!env.WORK_CAPTURES) throw new HttpError(503, "Private attachment storage is not connected.");
  const object = await env.WORK_CAPTURES.get(payload.attachmentKey);
  if (!object) throw new HttpError(404, "Complaint attachment file is unavailable.");
  const safeName = String(payload.attachmentName || `complaint-${complaintId}`).replace(/[\r\n"\\]/g, "-");
  return new Response(object.body, { headers: securityHeaders({ "Content-Type": payload.attachmentType || object.httpMetadata?.contentType || "application/octet-stream", "Cache-Control": "private, no-store", "Content-Disposition": `inline; filename="${safeName}"` }) });
}

async function deleteComplaint(env, auth, complaintId) {
  const row = await env.DB.prepare("SELECT employee_id, reason FROM workflow_requests WHERE id = ? AND kind = 'complaint'").bind(complaintId).first();
  if (!row) throw new HttpError(404, "Complaint was not found.");
  if (auth.role !== "admin") {
    requireEmployee(auth);
    if (row.employee_id !== auth.employeeId) throw new HttpError(403, "You can only delete your own complaints.");
  }
  let payload = {};
  try { payload = JSON.parse(row.reason || "{}"); } catch {}
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM workflow_requests WHERE id = ? AND kind = 'complaint'").bind(complaintId),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'delete_complaint', ?, ?)").bind(auth.userId, `${complaintId}:${row.employee_id}`, now),
  ]);
  if (payload.attachmentKey && env.WORK_CAPTURES) await env.WORK_CAPTURES.delete(payload.attachmentKey).catch(() => {});
  return json({ ok: true });
}

async function listExpenses(env, auth, url) {
  requireAdmin(auth);
  const month = /^\d{4}-\d{2}$/.test(url.searchParams.get("month") || "") ? url.searchParams.get("month") : "";
  const kind = ["daily", "subscription"].includes(url.searchParams.get("kind")) ? url.searchParams.get("kind") : "";
  const conditions = [];
  const values = [];
  if (month) { conditions.push("expense_date >= ? AND expense_date < DATE_ADD(?, INTERVAL 1 MONTH)"); values.push(`${month}-01`, `${month}-01`); }
  if (kind) { conditions.push("expense_kind = ?"); values.push(kind); }
  const rows = await env.DB.prepare(`SELECT id, expense_kind, expense_date, product_name, quantity, amount, payment_method, seller_name,
    validity, expiry_date, warranty_note, note, created_at, updated_at FROM office_expenses
    ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""} ORDER BY expense_date DESC, id DESC LIMIT 2000`).bind(...values).all();
  const budgets = await env.DB.prepare("SELECT month_key, daily_budget, subscription_budget, updated_at FROM office_expense_budgets ORDER BY month_key DESC LIMIT 120").all();
  const history = await env.DB.prepare(`SELECT id, action_type, record_type, record_id, expense_kind, record_date, record_name,
    before_amount, after_amount, details_json, actor_name, created_at
    FROM office_expense_history ORDER BY id DESC LIMIT 500`).all();
  return json({ records: rows.results, budgets: budgets.results, history: history.results || [] });
}

function expenseHistoryStatement(env, auth, action, recordType, recordId, kind, date, name, beforeAmount, afterAmount, details, now) {
  return env.DB.prepare(`INSERT INTO office_expense_history
    (action_type, record_type, record_id, expense_kind, record_date, record_name, before_amount, after_amount, details_json, actor_user_id, actor_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(action, recordType, recordId || null, kind || "", date || "", name || "", Number(beforeAmount || 0), Number(afterAmount || 0), JSON.stringify(details || {}), auth.userId, cleanString(auth.name || "Administrator", 80), now);
}

async function saveExpenseBudget(request, env, auth) {
  requireAdmin(auth);
  const body = await readJson(request);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(body.month || "")) ? String(body.month) : "";
  const dailyBudget = Math.max(0, Math.min(100_000_000, Number(body.dailyBudget) || 0));
  const subscriptionBudget = Math.max(0, Math.min(100_000_000, Number(body.subscriptionBudget) || 0));
  if (!month) throw new HttpError(400, "A valid budget month is required.");
  const now = new Date().toISOString();
  const previous = await env.DB.prepare("SELECT daily_budget, subscription_budget FROM office_expense_budgets WHERE month_key = ?").bind(month).first();
  const beforeAmount = Number(previous?.daily_budget || 0) + Number(previous?.subscription_budget || 0);
  await env.DB.batch([env.DB.prepare(`INSERT INTO office_expense_budgets (month_key, daily_budget, subscription_budget, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE daily_budget = VALUES(daily_budget), subscription_budget = VALUES(subscription_budget), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`)
    .bind(month, dailyBudget, subscriptionBudget, auth.userId, now),
    expenseHistoryStatement(env, auth, previous ? "Updated" : "Added", "budget", null, "fund", month, "Monthly Office Fund", beforeAmount, dailyBudget + subscriptionBudget, { month }, now)]);
  return json({ ok: true });
}

async function createExpense(request, env, auth) {
  requireAdmin(auth);
  const item = expensePayload(await readJson(request));
  const now = new Date().toISOString();
  const result = await env.DB.prepare(`INSERT INTO office_expenses
    (expense_kind, expense_date, product_name, quantity, amount, payment_method, seller_name, validity, expiry_date, warranty_note, note, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(item.kind, item.date, item.name, item.quantity, item.amount, item.payment, item.seller, item.validity, item.expiry, item.warranty, item.note, auth.userId, now, now).run();
  await expenseHistoryStatement(env, auth, "Added", "expense", Number(result.meta.last_row_id), item.kind, item.date, item.name, 0, item.amount, item, now).run();
  return json({ ok: true, id: Number(result.meta.last_row_id) });
}

async function updateExpense(request, env, auth, expenseId) {
  requireAdmin(auth);
  const item = expensePayload(await readJson(request));
  const previous = await env.DB.prepare("SELECT * FROM office_expenses WHERE id = ?").bind(expenseId).first();
  if (!previous) throw new HttpError(404, "Expense record was not found.");
  const now = new Date().toISOString();
  const result = await env.DB.prepare(`UPDATE office_expenses SET expense_kind = ?, expense_date = ?, product_name = ?, quantity = ?, amount = ?, payment_method = ?, seller_name = ?, validity = ?, expiry_date = ?, warranty_note = ?, note = ?, updated_at = ? WHERE id = ?`).bind(item.kind, item.date, item.name, item.quantity, item.amount, item.payment, item.seller, item.validity, item.expiry, item.warranty, item.note, now, expenseId).run();
  if (!result.meta.changes) throw new HttpError(404, "Expense record was not found.");
  await expenseHistoryStatement(env, auth, "Updated", "expense", expenseId, item.kind, item.date, item.name, Number(previous.amount || 0), item.amount, { before: previous, after: item }, now).run();
  return json({ ok: true });
}

async function deleteExpense(env, auth, expenseId) {
  requireAdmin(auth);
  const previous = await env.DB.prepare("SELECT * FROM office_expenses WHERE id = ?").bind(expenseId).first();
  if (!previous) throw new HttpError(404, "Expense record was not found.");
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM office_expenses WHERE id = ?").bind(expenseId),
    expenseHistoryStatement(env, auth, "Deleted", "expense", expenseId, previous.expense_kind, previous.expense_date, previous.product_name, Number(previous.amount || 0), 0, { before: previous }, now),
  ]);
  return json({ ok: true });
}

function subscriptionPayload(body) {
  const name = cleanString(body.name, 80);
  const login = cleanString(body.login, 160);
  const status = ["Active", "Expiring", "Expired"].includes(body.status) ? body.status : "Active";
  if (!name) throw new HttpError(400, "Service name is required.");
  const members = Array.isArray(body.members) ? [...new Set(body.members.filter((id) => /^E\d{2}$/.test(id)))].slice(0, 20) : [];
  const logo = String(body.logo || "").trim();
  if (logo && (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(logo) || logo.length > 500_000)) throw new HttpError(400, "The service logo is not valid or is too large.");
  const allowedAttachment = /^data:(?:image\/(?:png|jpeg|webp|gif)|text\/(?:plain|markdown|csv)|application\/(?:json|octet-stream));base64,[a-z0-9+/=]+$/i;
  const rawAttachments = Array.isArray(body.attachments) ? body.attachments : (body.attachmentData ? [{ data: body.attachmentData, name: body.attachmentName, type: body.attachmentType }] : []);
  if (rawAttachments.length > 6) throw new HttpError(400, "A subscription can contain up to 6 files.");
  const attachments = rawAttachments.map((file) => ({ data: String(file?.data || "").trim(), name: cleanString(file?.name, 180), type: cleanString(file?.type, 100) }));
  for (const file of attachments) {
    const genericTextFile = /^data:application\/octet-stream;base64,/i.test(file.data) && /\.(?:txt|md|csv|json)$/i.test(file.name);
    if (!file.name || file.data.length > 2_800_000 || !allowedAttachment.test(file.data) || (/^data:application\/octet-stream/i.test(file.data) && !genericTextFile)) throw new HttpError(400, "Each attachment must be a valid image or text file no larger than 2 MB.");
  }
  const attachmentData = attachments.length ? JSON.stringify(attachments) : "";
  if (attachmentData.length > 13_500_000) throw new HttpError(400, "All attachments together must be 10 MB or smaller.");
  const secret = String(body.secret || "").slice(0, 240);
  const note = cleanString(body.note, 1000);
  if (!login && !secret && !attachments.length && !note) throw new HttpError(400, "Add a direct link, login, password/instruction, or attachment.");
  return { name, login, status, members, logo, attachments, attachmentData, attachmentName: "", attachmentType: "", purchaseDate: validDate(body.purchaseDate) ? body.purchaseDate : null, expiry: validDate(body.expiry) ? body.expiry : null, note, everyone: Boolean(body.everyone), secret };
}

async function listSubscriptions(env, auth) {
  const rows = await env.DB.prepare(`SELECT id, service_name, logo_data, attachment_data, attachment_name, attachment_type, purchase_date, login_name, secret_cipher, expiry_date, status, usage_note, access_everyone, access_members_json, updated_at
    FROM shared_subscriptions ORDER BY status = 'Expired', COALESCE(purchase_date, '1000-01-01') DESC, id DESC`).all();
  const records = [];
  for (const row of rows.results) {
    let members = [];
    try { members = JSON.parse(row.access_members_json || "[]"); } catch { members = []; }
    const allowed = auth.role === "admin" || Number(row.access_everyone) === 1 || members.includes(auth.employeeId);
    if (!allowed) continue;
    let attachments = [];
    try { attachments = JSON.parse(row.attachment_data || "[]"); } catch { if (row.attachment_data) attachments = [{ data: row.attachment_data, name: row.attachment_name || "Attached file", type: row.attachment_type || "" }]; }
    records.push({
      id: Number(row.id), name: row.service_name, logo: row.logo_data || "", attachments, purchaseDate: row.purchase_date || "", login: row.login_name,
      secret: row.secret_cipher ? await decryptOfficeSecret(row.secret_cipher, env) : "",
      expiry: row.expiry_date || "", status: row.status, note: row.usage_note || "",
      everyone: Number(row.access_everyone) === 1, members, updatedAt: row.updated_at,
    });
  }
  return json({ records });
}

async function createSubscription(request, env, auth) {
  requireAdmin(auth);
  const item = subscriptionPayload(await readJson(request, 15_000_000));
  const now = new Date().toISOString();
  const result = await env.DB.prepare(`INSERT INTO shared_subscriptions
    (service_name, brand, logo_data, attachment_data, attachment_name, attachment_type, purchase_date, login_name, secret_cipher, expiry_date, status, usage_note, access_everyone, access_members_json, created_by, created_at, updated_at)
    VALUES (?, 'Other', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(item.name, item.logo || null, item.attachmentData || null, item.attachmentName, item.attachmentType, item.purchaseDate, item.login, await encryptOfficeSecret(item.secret, env), item.expiry, item.status, item.note, item.everyone ? 1 : 0, JSON.stringify(item.members), auth.userId, now, now).run();
  return json({ ok: true, id: Number(result.meta.last_row_id) });
}

async function updateSubscription(request, env, auth, subscriptionId) {
  requireAdmin(auth);
  const item = subscriptionPayload(await readJson(request, 15_000_000));
  const current = await env.DB.prepare("SELECT secret_cipher FROM shared_subscriptions WHERE id = ?").bind(subscriptionId).first();
  if (!current) throw new HttpError(404, "Subscription was not found.");
  const cipher = item.secret ? await encryptOfficeSecret(item.secret, env) : current.secret_cipher;
  await env.DB.prepare(`UPDATE shared_subscriptions SET service_name = ?, logo_data = ?, attachment_data = ?, attachment_name = ?, attachment_type = ?, purchase_date = ?, login_name = ?, secret_cipher = ?, expiry_date = ?, status = ?, usage_note = ?, access_everyone = ?, access_members_json = ?, updated_at = ? WHERE id = ?`).bind(item.name, item.logo || null, item.attachmentData || null, item.attachmentName, item.attachmentType, item.purchaseDate, item.login, cipher, item.expiry, item.status, item.note, item.everyone ? 1 : 0, JSON.stringify(item.members), new Date().toISOString(), subscriptionId).run();
  return json({ ok: true });
}

async function deleteSubscription(env, auth, subscriptionId) {
  requireAdmin(auth);
  await env.DB.prepare("DELETE FROM shared_subscriptions WHERE id = ?").bind(subscriptionId).run();
  return json({ ok: true });
}

async function officeSecretKey(env) {
  const material = String(env.CREDENTIALS_ENCRYPTION_KEY || env.BOOTSTRAP_ADMIN_PASSWORD || "");
  if (material.length < 12) throw new HttpError(503, "Secure credential encryption is not configured.");
  return crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", encoder.encode(material)), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptOfficeSecret(value, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await officeSecretKey(env), encoder.encode(value));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}`;
}

async function decryptOfficeSecret(value, env) {
  try {
    const [iv, cipher] = String(value).split(".");
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, await officeSecretKey(env), fromBase64(cipher));
    return new TextDecoder().decode(decrypted);
  } catch { return ""; }
}

async function updateMember(request, env, auth, memberId) {
  requireAdmin(auth);
  const body = await readJson(request);
  const user = await env.DB.prepare("SELECT id FROM users WHERE employee_id = ? AND role = 'employee'").bind(memberId).first();
  if (!user) return json({ error: "Employee not found." }, 404);
  const statements = [];
  const now = new Date().toISOString();
  if (body.name !== undefined) {
    const name = cleanString(body.name, 60);
    if (!name) return json({ error: "Employee name cannot be empty." }, 400);
    statements.push(env.DB.prepare("UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?").bind(name, now, user.id));
  }
  if (body.password !== undefined) {
    const password = String(body.password);
    if (password.length < 8 || password.length > 128) return json({ error: "Employee password must be 8–128 characters." }, 400);
    const created = await createPassword(password);
    statements.push(env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?").bind(created.hash, created.salt, PASSWORD_ITERATIONS, now, user.id));
    statements.push(env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id));
  }
  if (body.photo !== undefined) {
    const photo = cleanProfilePhoto(body.photo);
    statements.push(env.DB.prepare("UPDATE users SET avatar_data = ?, updated_at = ? WHERE id = ?").bind(photo || null, now, user.id));
  }
  if (body.birthDate !== undefined) {
    const birthDate = String(body.birthDate || "");
    if (birthDate && !validDate(birthDate)) return json({ error: "Enter a valid birth date." }, 400);
    if (birthDate && birthDate > dhakaDateTime().date) return json({ error: "Birth date cannot be in the future." }, 400);
    statements.push(env.DB.prepare("UPDATE users SET birth_date = ?, updated_at = ? WHERE id = ?").bind(birthDate || null, now, user.id));
  }
  if (body.joinDate !== undefined) {
    const joinDate = String(body.joinDate || "");
    if (joinDate && !validDate(joinDate)) return json({ error: "Enter a valid joining date." }, 400);
    if (joinDate && joinDate > dhakaDateTime().date) return json({ error: "Joining date cannot be in the future." }, 400);
    statements.push(env.DB.prepare("UPDATE users SET join_date = ?, updated_at = ? WHERE id = ?").bind(joinDate || null, now, user.id));
  }
  if (!statements.length) return json({ error: "No changes supplied." }, 400);
  statements.push(env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'update_member', ?, ?)").bind(auth.userId, memberId, now));
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function changeAdminPassword(request, env, auth) {
  requireAdmin(auth);
  const body = await readJson(request);
  const password = String(body.password || "");
  if (password.length < 8 || password.length > 128) return json({ error: "Admin password must be 8–128 characters." }, 400);
  const created = await createPassword(password);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?").bind(created.hash, created.salt, PASSWORD_ITERATIONS, now, auth.userId),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'change_admin_password', 'admin', ?)").bind(auth.userId, now),
  ]);
  return json({ ok: true });
}

async function changeOwnPassword(request, env, auth) {
  const body = await readJson(request);
  const currentPassword = String(body.currentPassword || "");
  const newPassword = String(body.newPassword || "");
  if (!currentPassword) return json({ error: "Enter your current password." }, 400);
  if (newPassword.length < 8 || newPassword.length > 128) return json({ error: "New password must be 8–128 characters." }, 400);
  if (newPassword === currentPassword) return json({ error: "Choose a different new password." }, 400);
  const user = await env.DB.prepare("SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ? AND active = 1").bind(auth.userId).first();
  const valid = Boolean(user?.password_hash) && await verifyPassword(currentPassword, user.password_salt, user.password_hash, user.password_iterations);
  if (!valid) return json({ error: "Current password is incorrect." }, 403);
  const created = await createPassword(newPassword);
  const token = getCookie(request, COOKIE_NAME);
  const currentTokenHash = token ? await sha256(token) : "";
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?").bind(created.hash, created.salt, PASSWORD_ITERATIONS, now, auth.userId),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").bind(auth.userId, currentTokenHash),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'change_own_password', ?, ?)").bind(auth.userId, auth.employeeId || "admin", now),
  ]);
  return json({ ok: true });
}

async function changeOwnPhoto(request, env, auth) {
  if (!auth.employeeId) return json({ error: "Only employee accounts can update profile photos." }, 403);
  const body = await readJson(request);
  const photo = cleanProfilePhoto(body.photo);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET avatar_data = ?, updated_at = ? WHERE id = ?").bind(photo || null, now, auth.userId),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'change_own_photo', ?, ?)").bind(auth.userId, auth.employeeId, now),
  ]);
  return json({ ok: true });
}

async function changeOwnBirthday(request, env, auth) {
  if (!auth.employeeId) return json({ error: "Only employee accounts can update a birth date." }, 403);
  const body = await readJson(request);
  const birthDate = String(body.birthDate || "");
  if (!validDate(birthDate)) return json({ error: "Enter a valid birth date." }, 400);
  if (birthDate > dhakaDateTime().date) return json({ error: "Birth date cannot be in the future." }, 400);
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET birth_date = ?, updated_at = ? WHERE id = ? AND employee_id = ?").bind(birthDate, now, auth.userId, auth.employeeId),
    env.DB.prepare("INSERT INTO audit_events (user_id, action, target, created_at) VALUES (?, 'change_own_birthday', ?, ?)").bind(auth.userId, auth.employeeId, now),
  ]);
  return json({ ok: true, birthDate });
}

async function authenticate(request, env) {
  const desktopToken = bearerToken(request);
  const token = desktopToken || getCookie(request, COOKIE_NAME);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  const user = await env.DB.prepare(`SELECT u.*, s.expires_at AS session_expires_at FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).bind(tokenHash, now).first();
  if (!user) return null;
  // Desktop app sessions slide forward while the app keeps checking in, so an
  // employee who uses the app every day is never signed out mid-shift by a
  // fixed 30-day expiry. Renew at most once a day to keep writes light.
  if (desktopToken && user.role === "employee" && Number(user.session_expires_at) - now < DESKTOP_SESSION_SECONDS - 86400) {
    try {
      await env.DB.prepare("UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE token_hash = ?").bind(now + DESKTOP_SESSION_SECONDS, new Date().toISOString(), tokenHash).run();
    } catch (error) {
      console.error("Desktop session renewal skipped", error);
    }
  }
  return userAuth(user);
}

function bearerToken(request) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+([A-Za-z0-9_-]{20,})$/i);
  return match?.[1] || "";
}

function userAuth(user) { return { userId: user.id, role: user.role, employeeId: user.employee_id || null, name: user.display_name }; }
function sessionView(auth) { return { role: auth.role, memberId: auth.employeeId, name: auth.name }; }
function accountCodeFor(employeeId) { return employeeId === "E09" ? "" : EMPLOYEE_ACCOUNT_CODES[employeeId] || employeeId || ""; }
function employeeIdForAccountCode(code) {
  const normalized = String(code || "").trim().toUpperCase();
  return Object.entries(EMPLOYEE_ACCOUNT_CODES).find(([, accountCode]) => accountCode === normalized)?.[0] || "";
}
function employeeIdForLogin(value) {
  const normalized = String(value || "").trim().toUpperCase().replace(/\s+/g, "");
  return employeeIdForAccountCode(normalized) || EMPLOYEE_LOGIN_ALIASES[normalized] || (/^E\d{2}$/.test(normalized) ? normalized : "");
}
function displayNameFor(employeeId, name) { return employeeId === "E04" && /^Tanmoy$/i.test(name || "") ? "Tonmoy" : name; }
function requireAdmin(auth) { if (auth.role !== "admin") throw new HttpError(403, "Administrator access is required."); }

function validEntry(entry) { return entry && /^\d{4}-\d{2}-\d{2}$/.test(entry.date || "") && /^E\d{2}$/.test(entry.memberId || ""); }
function validDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value || ""); }
function validTime(value) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(value || ""); }
function timeToMinutes(value = "") { const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute; }
function formatTimeLabel(value = "") {
  if (!validTime(value)) return value;
  const [hour, minute] = value.split(":").map(Number);
  return `${String(hour % 12 || 12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}
function dhakaDateTime(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
function datesBetween(from, to, limit = 31) {
  if (!validDate(from) || !validDate(to)) return [];
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const dates = [];
  for (let date = new Date(start); date <= end && dates.length < limit; date.setUTCDate(date.getUTCDate() + 1)) dates.push(date.toISOString().slice(0, 10));
  if (dates.at(-1) !== to) return [];
  return dates;
}
function blankEntry(date, memberId) {
  return { date, memberId, morningIn: "", lunchOut: "", afternoonIn: "", finalOut: "", attendance: "Pending", work: "", workStatus: "In Progress", notes: "", leaveType: "", leaveDuration: "", leaveSession: "", leaveReason: "", breaks: [], personalBreaks: [], offlineBreaks: [], lateLunchAttemptAt: "", lateLunchAttemptedAt: "" };
}
function historyStatement(env, employeeId, date, action, before, after, reason, userId, now) {
  return env.DB.prepare("INSERT INTO change_history (employee_id, entry_date, action, before_json, after_json, reason, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(employeeId, date, action, JSON.stringify(before || {}), JSON.stringify(after || {}), cleanString(reason, 300) || action, userId, now);
}
function sanitizeEntry(entry, includeUndo = true) {
  const undo = entry?.lastUndo;
  const safe = { ...entry, date: entry.date, memberId: entry.memberId };
  const timeFields = ["morningIn", "lunchOut", "afternoonIn", "finalOut"];
  timeFields.forEach((key) => safe[key] = validTime(safe[key]) ? safe[key] : "");
  ["work", "notes", "leaveReason", "leaveType", "leaveDuration", "leaveSession", "workStatus", "attendance", "reportSubmittedAt", "updatedAt"].forEach((key) => safe[key] = cleanString(safe[key], key === "work" ? 5000 : 300));
  safe.lateLunchAttemptAt = validTime(safe.lateLunchAttemptAt) ? safe.lateLunchAttemptAt : "";
  safe.lateLunchAttemptedAt = cleanString(safe.lateLunchAttemptedAt, 50);
  safe.breaks = sanitizeBreaks(safe.breaks);
  safe.personalBreaks = sanitizeBreaks(safe.personalBreaks);
  safe.offlineBreaks = sanitizeBreaks(safe.offlineBreaks);
  safe.automation = sanitizeAutomation(safe.automation);
  delete safe.pin;
  delete safe.adminPassword;
  delete safe.changeReason;
  delete safe.reportScreenshots;
  delete safe.lastUndo;
  if (includeUndo && undo?.before && validEntry(undo.before) && undo.before.date === safe.date && undo.before.memberId === safe.memberId) {
    safe.lastUndo = {
      label: cleanString(undo.label, 80),
      at: cleanString(undo.at, 50),
      before: sanitizeEntry(undo.before, false),
    };
  }
  return safe;
}
function sanitizeBreaks(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).map((item) => ({ start: validTime(item?.start) ? item.start : "", end: validTime(item?.end) ? item.end : "", reason: cleanString(item?.reason, 80), note: cleanString(item?.note, 120), autoResumeAt: validTime(item?.autoResumeAt) ? item.autoResumeAt : "", autoClosed: Boolean(item?.autoClosed), type: item?.type === "lunch" ? "lunch" : item?.type === "offline" ? "offline" : "personal" })).filter((item) => item.start);
}
function cleanString(value, max = 200) { return String(value || "").trim().slice(0, max); }
function cleanProfilePhoto(value) {
  const photo = String(value || "").trim();
  if (!photo) return "";
  if (photo.length > 1_200_000) throw new HttpError(400, "Profile photo is too large.");
  if (!/^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(photo)) throw new HttpError(400, "Profile photo must be PNG, JPG, or WebP.");
  return photo;
}

async function readJson(request, maxBytes = 1_000_000) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > maxBytes) throw new HttpError(413, "Request is too large.");
  try { return await request.json(); } catch { throw new HttpError(400, "Invalid request data."); }
}
function assertSameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, "Request origin was rejected.");
}

async function createPassword(password) {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = toBase64(saltBytes);
  return { salt, hash: await derivePassword(password, saltBytes, PASSWORD_ITERATIONS) };
}
async function verifyPassword(password, salt, expected, iterations) {
  const derived = await derivePassword(password, fromBase64(salt), Number(iterations || PASSWORD_ITERATIONS));
  return timingSafeEqual(derived, expected);
}
async function derivePassword(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, key, 256);
  return toBase64(new Uint8Array(bits));
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return toHex(new Uint8Array(digest));
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}
function randomToken(size) { return toBase64(crypto.getRandomValues(new Uint8Array(size))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""); }
function toBase64(bytes) { let text = ""; bytes.forEach((byte) => text += String.fromCharCode(byte)); return btoa(text); }
function fromBase64(value) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }
function toHex(bytes) { return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join(""); }

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : "";
}
function sessionCookie(token) { return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`; }
function clearCookie() { return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`; }

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function maintenanceResponse() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MR GRAPHAR Maintenance</title><style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#eef7ff,#eafaf2);font-family:Inter,Arial,sans-serif;color:#10263a}
    .card{width:min(560px,calc(100vw - 32px));padding:38px;border:1px solid #cfe1ef;border-radius:28px;background:#fff;box-shadow:0 24px 70px rgba(20,60,95,.14);text-align:center}
    .logo{width:82px;height:82px;margin:0 auto 18px;border-radius:22px;display:grid;place-items:center;background:#eef7ff;color:#087cff;font-size:34px;font-weight:800}
    h1{margin:0 0 10px;font-size:32px;letter-spacing:-.03em}p{margin:0;color:#587083;line-height:1.65}.pill{display:inline-flex;margin-top:24px;padding:10px 16px;border-radius:999px;background:#fff5dc;color:#9a6200;font-weight:800;font-size:13px}
    .note{margin-top:18px;font-size:13px;color:#6d8292}
  </style></head><body><main class="card"><div class="logo">MR</div><h1>Under maintenance</h1><p>MR GRAPHAR Office is being refreshed today. Time tracking, screenshots, attendance updates, and reports are paused for now.</p><div class="pill">No time will be tracked today</div><p class="note">Subscription Access data is safe and has not been removed.</p></main></body></html>`;
  return new Response(html, { status: 503, headers: securityHeaders({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }) });
}
function json(payload, status = 200, extraHeaders = {}) {
  if (payload instanceof Error) return json({ error: payload.message }, payload.status || 500);
  return new Response(JSON.stringify(payload), { status, headers: securityHeaders({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders }) });
}
function securityHeaders(extra = {}) {
  return {
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), display-capture=(self)",
    ...extra,
  };
}
// Static files may be cached by the browser and CDN. The HTML page is never cached,
// so a deploy is picked up on the next load; CSS/JS carry a ?v= version that must be
// bumped in index.html whenever they change.
function staticCacheControl(response, url) {
  const type = response.headers.get("Content-Type") || "";
  if (response.status !== 200 || !url || type.startsWith("text/html")) return "";
  if (url.searchParams.has("v")) return "public, max-age=31536000, immutable";
  if (url.pathname.startsWith("/assets/")) return "public, max-age=604800";
  return "public, max-age=3600";
}
function withSecurityHeaders(response, url) {
  const headers = new Headers(response.headers);
  Object.entries(securityHeaders()).forEach(([key, value]) => headers.set(key, value));
  const cacheControl = staticCacheControl(response, url);
  if (cacheControl) {
    headers.set("Cache-Control", cacheControl);
  } else {
    headers.set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
    headers.set("Pragma", "no-cache");
    headers.set("Expires", "0");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
