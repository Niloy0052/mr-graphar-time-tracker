const $ = (id) => document.getElementById(id);
let state;

window.mrGraphar.onState(render);
window.mrGraphar.getState().then(render);

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setBusy(true); $("loginError").textContent = "";
  try { render(await window.mrGraphar.login({ account: $("account").value.trim().toUpperCase(), password: $("password").value, consent: $("consent").checked })); $("password").value = ""; }
  catch (error) { $("loginError").textContent = error.message; }
  finally { setBusy(false); }
});
$("logout").addEventListener("click", async () => render(await window.mrGraphar.logout()));
$("monitorToggle").addEventListener("change", async (event) => render(await window.mrGraphar.toggle(event.target.checked)));
$("openWeb").addEventListener("click", () => window.mrGraphar.openWeb());
$("reloadWeb").addEventListener("click", () => window.mrGraphar.reloadWeb());
$("openPermission").addEventListener("click", () => window.mrGraphar.openPermission());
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
  $("memberId").textContent = state.member?.id || "";
  $("statusText").textContent = state.status;
  $("statusDot").className = state.active && state.monitoringEnabled ? "status-dot active" : "status-dot";
  $("monitorToggle").checked = state.monitoringEnabled;
  $("permissionWarning").hidden = state.permission === "granted";
  $("serverError").textContent = state.error || "";
}
function setBusy(busy) { document.body.classList.toggle("busy", busy); document.querySelectorAll("button").forEach((button) => button.disabled = busy); }
