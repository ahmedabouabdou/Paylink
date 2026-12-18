# Pipeline, deployment and rollback

## Pipeline (`.github/workflows/ci.yml`)

| Job | When | Steps |
|---|---|---|
| `build-lint-test` | Every push and pull request | Install, lint, build, start PostgreSQL and RabbitMQ, all tests, coverage in the run summary and as a file. Fails below 70% lines in a domain module. |
| `docker` | After the tests | Build both images, start the full stack, run `demo.mjs` and `hard-case-4.mjs` |
| `deploy` | Push to `main`, when switched on | Deploy on the team laptop, check health, roll back on failure |

## Switch on the local deployment, once

1. On GitHub: Settings, Actions, Runners, New self-hosted runner. Follow the steps on the laptop and add the label `paylink`.
   The laptop needs Docker and Node.js 20 or newer.
2. Create a folder outside the repository, for example `C:\paylink`. Run `node scripts/setup-env.mjs` in a clone and move the
   new `.env` to that folder.
3. Settings, Secrets and variables, Actions, Variables:

| Variable | Example |
|---|---|
| `PAYLINK_ENV_FILE` | `C:\paylink\.env` |
| `PAYLINK_STATE` | `C:\paylink\deploy.json` |
| `LOCAL_DEPLOY_ENABLED` | `true` |

The repository is public, so in Settings, Actions, General, require approval for workflows from outside contributors. The
deploy job itself runs only for a push to `main`.

## Deploy by hand

```bash
node scripts/deploy.mjs $(git rev-parse HEAD)
```

It builds images with this version as their tag, starts them, and waits for every health check, for at most 3 minutes.

## Rollback

- **Automatic.** If a health check fails, the script prints the logs, starts the previous version again, and ends with an
  error, so the pipeline is red.
- **By hand.** `node scripts/deploy.mjs --rollback` returns to the previous version.

Tested on 18 December: a version that cannot start was refused and the previous version returned. Then the manual rollback
was run, and `demo.mjs` passed on the result.

**The database does not roll back.** Old code runs on the new schema, so a migration may add tables, columns and indexes, but
must not remove or rename what the previous version uses. Remove those one release later.
