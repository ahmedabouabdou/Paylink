# PayLink

Bill-payment and wallet backend: customers and agents pay electricity, water and mobile bills from a wallet.
Year Work Project, Phase 2.

## Run it

You need Docker and Node.js 20 or newer.

```bash
node scripts/setup-env.mjs
docker compose up --build --wait
```

The first command creates `.env` with random secrets. The second starts the API, the worker, PostgreSQL, RabbitMQ and the
mock billers, and returns when all of them are healthy.

| | |
|---|---|
| Web page | <http://localhost:3000> |
| API documentation | <http://localhost:3000/api/docs> |
| Health | <http://localhost:3000/health> |
| First administrator | `ADMIN_PHONE` and `ADMIN_PASSWORD` in `.env` |
| RabbitMQ | <http://localhost:15672> |

If a port is in use, set another in `.env`: `APP_PORT`, `DB_PORT`, `RABBITMQ_PORT`, `RABBITMQ_UI_PORT`, `ELECTROCO_PORT`,
`AQUACO_PORT`, `TOPUPNET_PORT` or `GATEWAY_PORT`.

**If you ran an older version**, its database was made with the password in your old `.env`. Keep that file and add the new
variables from `.env.example`, or delete the old data with `docker compose down -v`.

## See it work

```bash
node scripts/demo.mjs           # every main flow, with checks. PAUSE=1 waits between the steps
node scripts/hard-case-4.mjs    # two payments at once, with balance for one
node scripts/load-test.mjs      # 100 payments per second for one minute
```

Make a biller misbehave:

```bash
curl -X POST localhost:4001/__control -d '{"delayMs":12000}'         # ElectroCo is too slow
curl -X POST localhost:4002/__control -d '{"failCode":"01"}'         # AquaCo refuses
curl -X POST localhost:4003/__control -d '{"duplicateCallbacks":1}'  # TopUpNet calls back twice
curl -X POST localhost:4004/__control -d '{"down":true}'             # the SMS provider is down
```

## Develop and test

```bash
npm ci
npm run lint
npm run build
npm test                    # unit tests, nothing else needed
npm run test:env:up         # PostgreSQL and RabbitMQ for the tests, on their own ports
npm run test:integration
npm run test:cov            # all tests, at least 70% lines in every domain module
npm run test:env:down
```

## Where things are

| Folder | Contents |
|---|---|
| `src/accounts`, `src/auth` | Registration, login, staff, verification, blocking |
| `public` | Web page for customers, agents, support and administrators. Plain files, no build step |
| `src/wallet` | Ledger, holds, top-ups, refunds |
| `src/biller` | Billers, services, input fields |
| `src/configuration` | Fee rules, limits, promotions |
| `src/payment` | Payment life cycle, with `fees`, `fraud` and `state` |
| `src/integration` | One adapter per biller |
| `src/refunds`, `src/statistics` | Refund requests, daily totals, audit log |
| `src/outbox` | Events to RabbitMQ |
| `src/notifications`, `src/reconciliation` | Run in the worker, started by events |
| `mock-billers` | ElectroCo, AquaCo, TopUpNet and an SMS gateway |
| `test` | Integration tests with a real database, broker and mocks |

## Documents

- Final report: [PDF](docs/final-report.pdf), [source](docs/final-report.md)
- [Demo video](docs/demo-video.mp4), 6 minutes
- [Architecture decisions](docs/adr/) and [quality analysis](docs/architecture-quality.md)
- [Design patterns](docs/patterns.md)
- [TDD evidence, hard cases, coverage](docs/tdd-evidence.md)
- [ElectroCo v2 change request](docs/change-request-electroco-v2.md)
- [Pipeline, deployment and rollback](docs/deployment.md) and [deployment comparison](docs/deployment-comparison.md)
- [Prompt log](docs/prompt-log.md), [requirements](docs/requirements.md) ([PDF](docs/requirements.pdf)), [tracking](docs/phase-2-tracking.md)
