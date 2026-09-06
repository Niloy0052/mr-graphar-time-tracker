const $ = (id) => document.getElementById(id);
let state;
document.documentElement.dataset.platform = window.mrGraphar.platform;
const legacyAccountCodes = {
  E01: "003",
  E02: "006",
  E03: "005",
  E04: "004",
  E05: "008T",
  E06: "011T",
  E07: "012T",
  E08: "013T",
  E09: "014T",
  E10: "015T",
};
const employeeNameAccounts = {
  NILOY: "003",
  TONMOY: "004",
  TANMOY: "004",
  ORNOB: "005",
  SHIPTO: "006",
  NONDO: "008T",
  SRABONTI: "011T",
  SANJIDA: "012T",
  ROUDRA: "013T",
  MUNNA: "014T",
  SHUVO: "015T",
  "CEO BHAI": "015T",
};

window.mrGraphar.onState(render);
window.mrGraphar.getState().then(render);

$("account").addEventListener("blur", () => { $("account").value = normalizeAccountCode($("account").value); });
$("account").addEventListener("input", () => {
  const value = $("account").value.trim().toUpperCase();
  if (legacyAccountCodes[value]) $("account").value = legacyAccountCodes[value];
});

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setBusy(true); $("loginError").textContent = "";
  const account = normalizeAccountCode($("account").value);
  $("account").value = account;
  try { render(await window.mrGraphar.login({ account, password: $("password").value, consent: $("consent").checked })); $("password").value = ""; }
  catch (error) { $("loginError").textContent = error.message; }
  finally { setBusy(false); }
});
$("logout").addEventListener("click", async () => {
  setBusy(true); $("serverError").textContent = "";
  try { render(await window.mrGraphar.logout()); }
  catch (error) { $("serverError").textContent = error.message; }
  finally { setBusy(false); }
});
$("openWeb").addEventListener("click", () => window.mrGraphar.openWeb());
$("reloadWeb").addEventListener("click", () => window.mrGraphar.reloadWeb());
$("openPermission").addEventListener("click", () => window.mrGraphar.openPermission());
$("openInputPermission").addEventListener("click", () => window.mrGraphar.openInputPermission());
$("trackerWeb").addEventListener("did-start-loading", () => { $("webLoading").hidden = false; });
$("trackerWeb").addEventListener("did-stop-loading", () => { $("webLoading").hidden = true; });
$("trackerWeb").addEventListener("did-fail-load", () => { $("webLoading").textContent = "The workspace could not load. Check the internet connection and press Reload."; $("webLoading").hidden = false; });

function render(next) {
  state = next;
  $("loginView").hidden = state.authenticated;
  $("loginMain").hidden = state.authenticated;
  $("workspaceView").hidden = !state.authenticated;
  if (!state.authenticated) return;
  $("memberName").textContent = state.member?.name || "Employee";
  $("memberId").textContent = state.member?.accountCode || state.member?.id || "";
  $("statusText").textContent = state.status;
  $("statusDot").className = state.active ? "status-dot active" : "status-dot";
  $("permissionWarning").hidden = state.permission === "granted";
  $("inputPermissionWarning").hidden = state.inputPermission === "granted";
  $("serverError").textContent = state.error || "";
}
function setBusy(busy) { document.body.classList.toggle("busy", busy); document.querySelectorAll("button").forEach((button) => button.disabled = busy); }
function normalizeAccountCode(value) {
  const cleaned = String(value || "").trim().toUpperCase().replace(/\s+/g, "");
  return legacyAccountCodes[cleaned] || employeeNameAccounts[cleaned] || cleaned;
}
