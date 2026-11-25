import { cp, mkdir, rm } from "node:fs/promises";

await rm("public", { recursive: true, force: true });
await mkdir("public/assets", { recursive: true });
await Promise.all([
  cp("index.html", "public/index.html"),
  cp("styles.css", "public/styles.css"),
  cp("email-office.css", "public/email-office.css"),
  cp("app.js", "public/app.js"),
  cp("email-studio", "public/email-studio", { recursive: true }),
  cp("lucide.min.js", "public/lucide.min.js"),
  cp("assets/mr-graphar-logo.png", "public/assets/mr-graphar-logo.png"),
  cp("assets/office-worker.png", "public/assets/office-worker.png"),
  cp("assets/employee-checked-in.png", "public/assets/employee-checked-in.png"),
  cp("assets/employee-working-focus.png", "public/assets/employee-working-focus.png"),
  cp("assets/employee-working-idea.png", "public/assets/employee-working-idea.png"),
  cp("assets/employee-lunch-eating.png", "public/assets/employee-lunch-eating.png"),
  cp("assets/employee-lunch-rest.png", "public/assets/employee-lunch-rest.png"),
  cp("assets/employee-back-to-work.png", "public/assets/employee-back-to-work.png"),
  cp("assets/employee-checked-out.png", "public/assets/employee-checked-out.png"),
  cp("assets/employee-personal-out.png", "public/assets/employee-personal-out.png"),
  cp("assets/poppins-400.ttf", "public/assets/poppins-400.ttf"),
  cp("assets/poppins-400.woff2", "public/assets/poppins-400.woff2"),
  cp("assets/poppins-500.ttf", "public/assets/poppins-500.ttf"),
  cp("assets/poppins-500.woff2", "public/assets/poppins-500.woff2"),
  cp("assets/poppins-600.ttf", "public/assets/poppins-600.ttf"),
  cp("assets/poppins-600.woff2", "public/assets/poppins-600.woff2"),
  cp("assets/poppins-700.ttf", "public/assets/poppins-700.ttf"),
  cp("assets/poppins-700.woff2", "public/assets/poppins-700.woff2"),
  cp("assets/poppins-800.ttf", "public/assets/poppins-800.ttf"),
  cp("assets/poppins-800.woff2", "public/assets/poppins-800.woff2"),
]);
console.log("Production assets prepared in public/");
