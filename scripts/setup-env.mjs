// Creates .env from .env.example with random secrets. Never overwrites .env.
//   node scripts/setup-env.mjs
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) {
  console.log(".env already exists. Nothing was changed.");
  process.exit(0);
}

const content = readFileSync(".env.example", "utf8").replace(
  /^(\w+)=replace_.*$/gm,
  (_, name) => `${name}=${randomBytes(32).toString("hex")}`,
);

writeFileSync(".env", content, { mode: 0o600 });
console.log("Created .env with random secrets. ADMIN_PASSWORD is in that file.");
