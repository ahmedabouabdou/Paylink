# TDD evidence

On 18 December we checked out each "red" commit marked * and ran its tests again. The results below are from those runs.

| Feature | Failing test first | Code | Cleanup |
|---|---|---|---|
| Fee income for PayLink | `aa6ae7f`* 1 test fails | `4f48db6` | `5bb7aa0` one method appends ledger entries and audit records |
| Reconciliation settles Unknown payments, hard case 7 | `6ca43f3`* 6 of 6 fail | `e72c4d7` | `40d8a96` splits API and worker modules |
| Agent cash, commission split, promotions, refunds, daily totals | `0ffac31`* 8 of 18 fail | `f53f27c` | `06deecc` one idempotent helper for every top-up |
| TopUpNet callback | `31094b3` | `e20e30b` | none |
| Re-query of Unknown payments | `c3dad49` | `e3864d4` | none worth naming |

In `0ffac31`, seven of the eight failures are the new features. The eighth is the history order of a payment, a bug that
the test found by chance and that `598684b` fixes.

```bash
git show --stat aa6ae7f     # only the test
git show --stat 4f48db6     # only the code
```

## One test per hard case

| # | Situation | Test |
|---|---|---|
| 1 | The same payment is sent twice | `test/hard-cases.int-spec.ts` |
| 2 | ElectroCo takes 12 seconds | `test/hard-cases.int-spec.ts` |
| 3 | AquaCo refuses | `test/hard-cases.int-spec.ts` |
| 4 | Two payments, balance for one | `test/hard-cases.int-spec.ts` |
| 5 | SMS provider is down | `test/hard-cases.int-spec.ts` |
| 6 | TopUpNet calls back twice | `test/hard-cases.int-spec.ts` |
| 7 | Settled payment that PayLink has as Failed | `test/reconciliation.int-spec.ts` |
| 8 | A new biller | `test/hard-cases.int-spec.ts` |

They run against real PostgreSQL, real RabbitMQ and the mock billers over HTTP. The earlier unit tests replaced the database
with a mock, and that hid a serious bug: a lost claim was never noticed, so a payment could reach the biller twice (`e61d74f`).

## Coverage

`npm run test:cov` runs 204 unit and 41 integration tests and fails below 70% lines in any domain module. Result on
18 December: **82.7% lines** in total.

| Module | Lines | Module | Lines |
|---|---|---|---|
| Refunds | 93% | Payment | 81% |
| Notifications | 92% | Wallet | 77% |
| Biller Catalog | 91% | Reconciliation | 76% |
| Fees | 89% | Accounts | 75% |
| Configuration | 85% | Integration adapters | 68% |

Integration as a whole passes the 70% limit, which counts the folder with its factory and interfaces. Branch coverage is 51%,
so many error branches are not tested.
