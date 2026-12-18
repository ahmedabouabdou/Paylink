// Deploys the stack with docker compose, checks its health, and goes back to
// the previous version when the check fails.
//   node scripts/deploy.mjs <version>       build and deploy a version
//   node scripts/deploy.mjs --rollback      return to the previous version
// PAYLINK_ENV_FILE  environment file (default .env)
// PAYLINK_STATE     file that remembers deployed versions (default .deploy.json)
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const envFile = process.env.PAYLINK_ENV_FILE ?? ".env";
const stateFile = process.env.PAYLINK_STATE ?? ".deploy.json";
const state = existsSync(stateFile)
  ? JSON.parse(readFileSync(stateFile, "utf8"))
  : { current: null, previous: null };

const compose = (version, ...args) =>
  spawnSync("docker", ["compose", "--env-file", envFile, ...args], {
    stdio: "inherit",
    env: { ...process.env, APP_VERSION: version },
  }).status === 0;

// --wait returns when every health check passes, or fails after the timeout.
const start = (version) =>
  compose(version, "up", "-d", "--no-build", "--wait", "--wait-timeout", "180");

const save = (next) => writeFileSync(stateFile, JSON.stringify(next, null, 2));

const argument = process.argv[2];
if (!argument) {
  console.error("Usage: node scripts/deploy.mjs <version> | --rollback");
  process.exit(2);
}

if (argument === "--rollback") {
  if (!state.previous) {
    console.error("There is no previous version to return to.");
    process.exit(2);
  }
  if (!start(state.previous)) process.exit(1);
  save({ current: state.previous, previous: state.current });
  console.log(`Rolled back to ${state.previous}.`);
  process.exit(0);
}

if (!compose(argument, "build")) process.exit(1);

if (start(argument)) {
  if (state.current !== argument) {
    save({ current: argument, previous: state.current });
  }
  console.log(`Version ${argument} is healthy.`);
  process.exit(0);
}

console.error(`Version ${argument} failed its health check.`);
compose(argument, "logs", "--tail", "50", "app", "worker");
if (state.current) {
  const restored = start(state.current);
  console.error(
    restored
      ? `Returned to version ${state.current}.`
      : `Version ${state.current} did not start either. Manual action needed.`,
  );
}
process.exit(1);
