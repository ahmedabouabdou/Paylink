# Phase 2 requirements tracking

## State on 18 December 2026

Work is on the branch `feature/phase-2-final`. Nothing has been merged into `main`.

| Deliverable | State | Evidence |
|---|---|---|
| D1 Working system, OpenAPI | Done | `scripts/demo.mjs`, 47 endpoints |
| D2 TDD, coverage, hard cases | Done | [tdd-evidence.md](tdd-evidence.md) |
| D3 Five patterns | **Team** | [patterns.md](patterns.md). The original prompts of patterns 1 to 3 are missing. |
| D4 ADRs, quality analysis, broker | Done | [adr/](adr/), [architecture-quality.md](architecture-quality.md) |
| D5 ElectroCo v2 | Done | [change-request-electroco-v2.md](change-request-electroco-v2.md) |
| D6 Pipeline | Done on GitHub | `ci.yml` |
| D6 Deploy on `main` | **Team** | Script tested. The runner must be installed: [deployment.md](deployment.md) |
| D7 Deployment comparison | Done | [deployment-comparison.md](deployment-comparison.md) |
| D8 Final report | **Team** | [final-report.md](final-report.md). Two `TEAM` notes are open, then upload the PDF. |
| D9 Demo video | **Team** | `PAUSE=1 node scripts/demo.mjs` leads through it |
| D10 README, prompt log | **Team** | Check the AI's verdicts and add your own entries: [prompt-log.md](prompt-log.md) |

FR-1 to FR-28 and the six non-functional requirements are implemented and verified, by the method in the last column of the
tables below. NetCo has no adapter, which the brief allows.

**To continue this work:** read this file, then run the commands in the README. Text marked `TEAM` in `docs/` needs a person.

---

# Baseline analysis, before the work

Baseline analysed: `main` at `59026f8` (18 December 2026). The submitted ZIP is identical to that commit, and every other
remote branch is already merged into it. Baseline checks: lint clean, build clean, 136 unit tests passing.

Status: **Done** = present and verified, **Partial** = present but incomplete or wrong, **Missing** = not present.
"Current status" is the state at the baseline. The last column says how the finished work is verified.

## Deliverables (brief, section 4)

| Requirement | Current Status | Existing Implementation | Missing Work | Verification |
|---|---|---|---|---|
| D1 Working system, 6 modules, 3 mock billers | Partial | Modules and three HTTP mocks | Seeded catalogue, staff accounts, fee income, consumers for events | Integration suite, `scripts/demo.mjs` |
| D1 API in OpenAPI, at least 20 endpoints | Done | Swagger at `/api/docs`, 25 endpoints | Document the callback endpoint | Integration test counts operations |
| D2 TDD evidence for 3 features | Partial | Re-query, callback, concurrency commits | Red, green, refactor for new features | `docs/tdd-evidence.md` |
| D2 Coverage above 70% in the pipeline | Partial | Coverage uploaded, no threshold | Enforced threshold, integration coverage | `npm run test:cov` |
| D2 One automated test per hard case | Partial | Unit tests with a mocked database | Tests against a real database and billers | `test/hard-cases.int-spec.ts` |
| D3 Five patterns with notes | Partial | Adapter, Factory, Strategy, Chain of Responsibility in code | State, Observer, Command, all notes | `docs/patterns.md` |
| D4 At least 3 ADRs and quality analysis | Missing | `.gitkeep` only | All | `docs/adr/` |
| D4 Event-driven Notifications and Reconciliation | Partial | Outbox table and publisher, no consumer | Worker process, consumers, dead letters | Integration suite, compose |
| D5 ElectroCo v2 and file list | Partial | v2 adapter with signing and piasters | Report of changed files | `docs/change-request-electroco-v2.md` |
| D6 Pipeline, local deploy, health check, rollback | Partial | Lint, build, test, image, smoke | Integration tests, deploy job, rollback | `ci.yml`, `scripts/deploy.mjs` |
| D7 Deployment comparison | Missing | None | All | `docs/deployment-comparison.md` |
| D8 Final report | Missing | None | All | `docs/final-report.md` |
| D9 Demo video | Missing | None | Must be recorded by the team | `scripts/demo.mjs` drives it |
| D10 Prompt log: 5 new entries, 5 rejected or fixed | Missing | Phase 1 entries only | New entries | `docs/prompt-log.md` |
| D10 README, two commands | Partial | Two commands, but the app refuses the placeholder JWT secret | Working two commands | Run from a clean clone |

## Functional requirements

| Requirement | Current Status | Existing Implementation | Missing Work | Verification |
|---|---|---|---|---|
| FR-1 Register, basic level | Done | `auth` | None | Integration |
| FR-2 Upgrade to verified | Partial | `auth.verifyCustomer` | Response and audit use the wrong row shape | Integration |
| FR-3 Balance and history | Done | `wallet` | None | Integration |
| FR-4 Top up by card or agent cash | Partial | Card simulation | Agent cash | Integration |
| FR-5 Ledger for every change | Partial | Immutable ledger | Fee income is never credited | Integration |
| FR-6 Admin manages billers | Partial | `biller` | Update responses have the wrong shape | Integration |
| FR-7 List billers and fields | Done | `biller` | Seeded data | Integration |
| FR-8 Inquiry | Partial | `bill-inquiry` | Biller outage returns HTTP 500 | Integration |
| FR-9 Pay a bill | Partial | `payment` | Input fields are not validated on payment | Integration |
| FR-10 Idempotency | Done | `idempotency_records` | Real database test | Hard case 1 |
| FR-11 Life cycle | Partial | Transition table | State pattern | Unit, integration |
| FR-12 Hold and release | Partial | `wallet` | Submission claim never blocks a second submitter | Integration |
| FR-13 Unknown and re-query | Partial | `unknown-requery` | Claim bug, lost callbacks and crashed jobs never recover | Unit, integration |
| FR-14 Callbacks, duplicates ignored | Partial | `topupnet-callback` | Endpoint accepts forged callbacks | Hard case 6 |
| FR-15 Three billers | Done | `integration` | NetCo is optional and stays out | Integration |
| FR-16 Fees and promotion | Partial | `fees`, promotion check | No way to create a promotion, rules not seeded | Integration |
| FR-17 Agent pays, commission | Partial | Commission credit | No way to create an agent, rate is hard coded | Integration |
| FR-18 Limits | Done | `fraud` | None | Integration |
| FR-19 Velocity block | Done | `fraud` | None | Integration |
| FR-20 Support search | Done | `payment` | None | Integration |
| FR-21 Block and unblock | Partial | `accounts` | Response shape | Integration |
| FR-22 SMS and push | Partial | Rows written in the payment transaction | Consume events, readable reference in text | Hard cases 3 and 5 |
| FR-23 Notification retry | Partial | Retry loop | Provider that can fail | Hard case 5 |
| FR-24 Edit fees and limits | Done | `configuration` | Commission, promotion | Integration |
| FR-25 Audit log | Partial | Ledger and admin audit | Automatic velocity block is not audited | Integration query |
| FR-26 Reconciliation report | Partial | `reconciliation` | No authentication, no way to read reports, Unknown never settled, Failed payments cannot be matched | Hard case 7 |
| FR-27 Refund request | Missing | Table only | All | Integration |
| FR-28 Daily totals | Missing | None | All | Integration |

## Non-functional requirements

| Requirement | Current Status | Existing Implementation | Missing Work | Verification |
|---|---|---|---|---|
| Correctness | Partial | Locks | Evidence | Hard cases 1 and 4 |
| Performance, 100 payments/s for 1 minute | Missing | None | Load test; outbox publishes 1 event per 5 s | `scripts/load-test.mjs` |
| Resilience | Partial | Separate adapters | Evidence | Integration |
| Modifiability | Partial | Adapters | DTO and database constraint list the providers | Hard case 8 |
| Auditability | Partial | Audit rows | Evidence | Integration query |
| Testability | Partial | Unit coverage | Threshold | Pipeline |

## Bugs found during analysis

1. `UPDATE ... RETURNING` through TypeORM returns `[rows, count]`. The claim checks in `biller-submission.service.ts` and
   `unknown-requery.service.ts` read `.length`, which is always 2, so a lost claim is never noticed and a payment can be
   submitted twice. Unit mocks return plain arrays and hide it.
2. Reconciliation endpoints have no authentication.
3. Anyone can post a TopUpNet callback and complete a payment.
4. A TopUpNet payment whose callback never arrives stays in SentToBiller for ever, as does any payment whose process died.
5. A fast callback can be overwritten: the job goes back from COMPLETED to PENDING.
6. The outbox publishes a single event every 5 seconds and nothing consumes it.
7. Fee income is never credited.
8. The documented two-command start fails because the placeholder JWT secret is rejected.
9. Settlement day boundaries use UTC although the business day is Cairo.
