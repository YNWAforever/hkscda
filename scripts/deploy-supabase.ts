// The linked push includes the pg-delta export. A second linked login can
// invalidate its temporary password while the exporter is still connecting.
const cli = [process.execPath, "x", "supabase@2.110.0"];
const args = process.argv.slice(2);
if (args.length && (args[0] !== "--after" || args.length < 2)) {
  throw new Error("Usage: bun run deploy:db [--after <catalog refresh command> ...]");
}

const deployment = args.length ? args.slice(1) : [...cli, "db", "push", "--linked"];
const first = Bun.spawn(deployment, {
  stdin: "inherit",
  stdout: "inherit",
  stderr: "pipe",
});
let diagnostics = "";
for await (const chunk of first.stderr) {
  process.stderr.write(chunk);
  diagnostics += Buffer.from(chunk).toString();
}
const exitCode = await first.exited;
if (exitCode !== 0 || /failed to cache migrations catalog/i.test(diagnostics)) {
  throw new Error("Deployment or catalog refresh failed. Verification stopped.");
}

console.log("Deployment and catalog step finished. Starting the full dry run.");
const check = Bun.spawnSync([...cli, "db", "push", "--linked", "--include-all", "--dry-run", "--agent=yes"], {
  stdout: "pipe",
  stderr: "inherit",
});
const output = check.stdout.toString().trim();
console.log(output);
if (check.exitCode !== 0) throw new Error("Supabase deployment dry run failed.");
const plan = JSON.parse(output);
if (plan.dryRun !== true || plan.upToDate !== true ||
    ![plan.migrations, plan.seeds, plan.roles].every((entries) => Array.isArray(entries) && entries.length === 0)) {
  throw new Error("The full deployment dry run did not report an empty plan.");
}
