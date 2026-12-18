const path = require('path');
const { spawn } = require('child_process');
const { Client } = require('pg');

// Only this function needs the test settings. The rest of the process, such as
// the unit tests of a combined run, must keep its own environment.
const original = { ...process.env };
const { adminUrl, ports } = require('./env');
const environment = { ...process.env };
for (const name of Object.keys(environment)) {
  if (!(name in original)) delete process.env[name];
}
Object.assign(process.env, original);

async function waitFor(url) {
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Not listening yet.
    }
    if (Date.now() > deadline) throw new Error(`${url} did not start`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

module.exports = async () => {
  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  await client.query(
    'DROP DATABASE IF EXISTS paylink_integration WITH (FORCE)',
  );
  await client.query('CREATE DATABASE paylink_integration');
  await client.end();

  const billers = spawn(
    process.execPath,
    [path.join(__dirname, '../mock-billers/server.js')],
    { env: environment, stdio: 'ignore' },
  );
  globalThis.__MOCK_BILLERS__ = billers;

  await Promise.all(
    [ports.electro, ports.aqua, ports.topup, ports.gateway].map((port) =>
      waitFor(`http://localhost:${port}/health`),
    ),
  );
};
