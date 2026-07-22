const { execFileSync } = require("node:child_process");
const path = require("node:path");

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  const entitlementsPath = path.join(__dirname, "..", "build", "entitlements.mac.plist");

  // Keep a stable signed bundle identity even when a Developer ID certificate
  // is not available. macOS then remembers Screen Recording permission for
  // com.mrgraphar.workmonitor across normal reinstalls and updates.
  execFileSync("/usr/bin/codesign", [
    "--force",
    "--deep",
    "--sign",
    "-",
    "--entitlements",
    entitlementsPath,
    appPath,
  ], { stdio: "inherit" });
};
