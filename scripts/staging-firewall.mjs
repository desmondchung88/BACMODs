// Run with npm to use the same CLI invocation on Windows and Linux.
// Never publish a shared draft from this script.
import { execFileSync } from "node:child_process";

const target = ["--scope", "bacmod-s", "--project", "bacmods-staging"];
const changes = [
  ["rules", "add", "BACMODS authentication attempts",
    "--condition", JSON.stringify({ type: "path", op: "pre", value: "/auth/attempt" }),
    "--condition", JSON.stringify({ type: "method", op: "eq", value: "POST" }),
    "--action", "rate_limit", "--rate-limit-window", "60", "--rate-limit-requests", "60",
    "--rate-limit-keys", "ip", "--rate-limit-algo", "fixed_window", "--rate-limit-action", "rate_limit"],
  ["managed-rulesets", "update", "bot-protection", "--action", "challenge"],
].map(change => ["firewall", ...change, ...target, "--yes"]);

const args = process.argv.slice(2);
if (!args.length) {
  console.log(JSON.stringify(changes, null, 2));
} else if (args.length === 1 && args[0] === "--stage" && process.env.npm_execpath) {
  for (const change of changes) {
    execFileSync(process.execPath, [process.env.npm_execpath, "exec", "--yes", "--package=vercel@69.1.0",
      "--", "vercel", ...change], { stdio: "inherit" });
  }
  console.log("Review the staging draft in Vercel before publishing.");
} else {
  throw new Error("Use npm run firewall:staging to preview or append -- --stage to create a draft.");
}
