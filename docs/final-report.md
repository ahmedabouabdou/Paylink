# PayLink: final report

Year Work Project, Phase 2. December 2026. Repository: <https://github.com/usef131/Paylink>

The appendices contain the pattern notes, architecture decisions, quality analysis, test evidence, change request and
deployment comparison.

## 1. Team

| Member | Contribution, from the commit history | Role led |
|---|---|---|
| Youssef Ahmed | Database schema, the first pipeline and Docker setup. Adapters for the three billers and their mock servers, bill inquiry, TopUpNet callback and the re-query of Unknown payments. Fee strategies, fraud chain, and the tests of adapters and fraud rules. | **Requirements and product lead** |
| Gina | Wallet with ledger and holds, payment processing with its status changes, and biller submission. First versions of notifications and reconciliation. Accounts, fee and limit settings, the ElectroCo v2 change, and the tests of these services. | **Architecture lead** |
| Ahmed Abouabdou | Biller catalog, adapter factory and the submission job tables. Login and its JWT secret, with tests. OpenAPI documentation of the API. The RabbitMQ outbox that carries events between modules, and the integration of these parts into `main`. | **Quality and DevOps lead** |

We completed Phase 2 as a team on these foundations. The three of us directed Claude Code together (section 7) for the State
pattern, the separate worker, refunds, promotions, agent cash, the integration and load tests, the deployment script and the
documentation. The session ran on Ahmed's computer, so those commits are under Ahmed's account.

## 2. Result

PayLink lets customers and agents pay bills from a wallet. It runs with three billers that speak different protocols, and
keeps its promises when they are slow, wrong or silent. A simple web page serves customers, agents, support and
administrators (`public`).

| Target in the brief | Result on 18 December |
|---|---|
| The 8 hard cases | All pass, with one automated test each |
| No double charge, no negative balance | 0 in 6,000 payments, 300 of them sent twice |
| 100 payments/s for 1 minute | Reached: 6,000 of 6,000 completed, no failed request |
| A biller outage does not stop the others | Pass, automated test |
| Every money movement audited | Pass, automated query over all ledger entries |
| Coverage of 70% on domain logic | 88.8% lines, minimum enforced per module |
| At least 20 endpoints in OpenAPI | 47 |

All requirements FR-1 to FR-28 are implemented. NetCo is optional in the brief: it is in the catalogue, switched off, and
has no adapter.

## 3. Architecture

```text
 Customer, agent, support, administrator
                |  HTTPS, JSON, JWT
     +----------v-----------------------------+      +-----------------------+
     |  API (4 processes)                     |      |  ElectroCo  JSON, HMAC |
     |  Accounts  Wallet  Biller Catalog      |<---->|  AquaCo     XML        |
     |  Payment (fees, fraud, state)          |      |  TopUpNet   callback   |
     |  Integration  Refunds  Statistics      |      +-----------------------+
     +----------+------------------+----------+
                | one transaction  | outbox publisher
     +----------v---------+   +----v-------+      +----------------------------+
     |  PostgreSQL        |   |  RabbitMQ  |----->|  Worker                    |
     |  ledger, payments, |   +------------+      |  Notifications --> SMS,push|
     |  outbox, audit     |<----------------------|  Reconciliation            |
     +--------------------+                       +----------------------------+
```

| Decision | Choice | Main reason | Price |
|---|---|---|---|
| [ADR 1](adr/0001-modular-monolith-with-a-worker.md) | Modular monolith with one worker | Money needs one transaction | Shared schema and release |
| [ADR 2](adr/0002-events-through-an-outbox.md) | Outbox, then RabbitMQ | An event is never lost | Consumers must accept duplicates |
| [ADR 3](adr/0003-data-ownership.md) | One database, one writer per table | Simple and consistent | Only review protects it |

**A payment, step by step**

1. The idempotency key is saved. A repeated key returns the first answer.
2. Accounts are locked, then wallets, always in the same order. This prevents the deadlock that the team found on 18 December.
3. Fee, then fraud rules, then the hold. All of this is one transaction.
4. The biller is called **outside** any transaction, with a limit of 10 seconds.
5. The result changes the state, the ledger and the outbox in a second transaction.
6. The worker sends the SMS and the push message.

**When the answer is missing.** The payment becomes Unknown and the money stays held. PayLink asks again after 1, 5 and 15
minutes. After that the settlement file decides. If a process stops in the middle, a recovery job continues the payment.

**Evolution.** Before, Payment wrote notifications itself, and the outbox had no consumer. Now Notifications and
Reconciliation run in their own container and react to events. With RabbitMQ or the worker stopped, a payment still
completed, and the messages followed 10 and 4 seconds after the restart.

More in the [quality analysis](architecture-quality.md).

## 4. Patterns

| Pattern | Folder | What it gave us | Our main criticism |
|---|---|---|---|
| Adapter, Factory | `src/integration` | ElectroCo v2 changed one source file | The provider list was repeated in the DTO and the database |
| Strategy | `src/payment/fees` | Fees are tested without a database | Money helpers were copied |
| Chain of Responsibility | `src/payment/fraud` | One class per rule | A rule was listed twice, and blocks were not audited |
| State | `src/payment/state` | An illegal change is refused in one place | For a small graph, a table was shorter |
| Observer | `src/outbox` and the worker | Payment does not know who reacts | The first version did not start in Docker |

Problem, code before, critique and final code: [patterns.md](patterns.md).

## 5. Tests and coverage

| Level | Tests | Uses |
|---|---|---|
| Unit | 204 | Mocks |
| Integration | 44 | PostgreSQL, RabbitMQ, and the mock billers over HTTP |
| End to end | `demo.mjs`, 16 checks | The real containers |
| Load | `load-test.mjs` | The real containers |

Line coverage is 88.8%, and between 79% and 94% per domain module. Branch coverage is only 65%: many error branches have no test.
Three features have a failing test, then code, then cleanup in the history, and we ran the old commits again to confirm that
those tests fail. See [tdd-evidence.md](tdd-evidence.md).

**What real databases taught us.** On 18 December the 136 unit tests passed, and these bugs were still there:

| Bug | Why the unit tests missed it |
|---|---|
| A payment could be sent to a biller twice | The mock returned a list, the real driver returns a list and a count |
| Hard case 7 always failed | The status text did not fit in its column |
| A failed SMS was never tried again | The SQL was wrong, and a mock accepts any SQL |
| The history of a payment came back in a random order | All steps had the same time |
| Anyone could complete a TopUpNet payment with a forged callback | No test tried it |
| The fee never reached PayLink's wallet | No test asked for it |

## 6. Pipeline and deployment

```text
push --> lint, build, all tests, coverage
     --> images, full stack, end-to-end test
     --> on main: deploy on the laptop, health check, or rollback
```

We tested the deployment with a version that was broken on purpose. It was refused, and the previous version came back.
On 18 December a merge to `main` in [a fork](https://github.com/ahmedabouabdou/Paylink/actions/runs/50374257746) ran all three jobs and
deployed to our laptop in five minutes. We used a fork because only the owner of a repository can add a runner. In the team
repository the job stays off until the owner adds one: [deployment.md](deployment.md).

Local deployment costs nothing, one virtual machine about $61 a month, and managed containers about $230. We recommend local
for the course, a virtual machine for a pilot, and managed containers for real money:
[deployment-comparison.md](deployment-comparison.md).

**Change request, ElectroCo v2.** One production source file changed, the ElectroCo adapter, with its test, the mock and one
secret. The exact list and its limits: [change-request-electroco-v2.md](change-request-electroco-v2.md).

## 7. Lessons about AI

Most of the last day of Phase 2 was written by Claude Code, and every one of those commits says so.

| [Prompt log](prompt-log.md) | Entries | Accepted | Fixed | Rejected in part |
|---|---|---|---|---|
| Phase 1 | 6 | 4 | 2 | 0 |
| Phase 2 | 13 | 3 | 8 | 2 |

We also used AI between 11 and 18 December without saving the prompts. Those are not counted.

### Where it helped
- Reading all the code against the brief found 9 defects in features that looked finished.
- It wrote tests for situations that are boring to build by hand, such as a broker outage or a late callback.

### Where it failed
- In 10 of 13 entries the first answer was wrong, incomplete or too much.
- Its code passed all its own tests and still did not start in Docker, and missed the performance target by far.
- It wrote a wrong expected balance in a test. A wrong test is worse than no test.
- Its test settings once reached a running system on the same laptop.

### What we do differently
- Run the real thing. Containers and a load test found what 248 tests did not.
- Ask for the failing test first, and run it.
- Reject layers that add no behaviour.

## 8. Limits

- The database and the laptop are single points of failure, and there is no backup.
- The load test used one laptop for everything. It does not predict a server.
- A balance is the sum of all ledger entries, which gets slower as a wallet grows.
- An administrator can change the payment limits of 5 and 10,000 EGP, but the request check and the bill inquiry repeat them as
  fixed numbers. A higher maximum therefore has no effect. With the limits of the brief, nothing is wrong.
- Card payments, SMS and push are simulated.
- Failed events are kept for an operator, but there is no screen or alert for them.
- An existing database from the old `main` was upgraded with its data in a test. Rolling back code does not roll back data.
- The local deploy job has run from a fork, not yet from the team repository, which still needs its own runner.
