import { cp, mkdir, rm } from "node:fs/promises";

await rm("public", { recursive: true, force: true });
await mkdir("public/assets", { recursive: true });
await Promise.all([
  cp("index.html", "public/index.html"),
  cp("styles.css", "public/styles.css"),
  cp("app.js", "public/app.js"),
  cp("lucide.min.js", "public/lucide.min.js"),
  cp("assets/mr-graphar-logo.png", "public/assets/mr-graphar-logo.png"),
  cp("assets/office-worker.png", "public/assets/office-worker.png"),
  cp("assets/poppins-400.ttf", "public/assets/poppins-400.ttf"),
  cp("assets/poppins-500.ttf", "public/assets/poppins-500.ttf"),
  cp("assets/poppins-600.ttf", "public/assets/poppins-600.ttf"),
  cp("assets/poppins-700.ttf", "public/assets/poppins-700.ttf"),
  cp("assets/poppins-800.ttf", "public/assets/poppins-800.ttf"),
]);
console.log("Production assets prepared in public/");
