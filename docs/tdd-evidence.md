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

`npm run test:cov` runs 204 unit and 44 integration tests and fails below 70% lines in any domain module. Result on
18 December: **88.8% lines** in total.

| Module | Lines | Module | Lines |
|---|---|---|---|
| Fees | 97% | Payment | 90% |
| Notifications | 94% | Configuration | 90% |
| Refunds | 93% | Accounts | 89% |
| Biller Catalog | 92% | Wallet | 84% |
| Biller Integration | 92% | Reconciliation | 79% |

Branch coverage is 65%, so many error branches are not tested.

Our first combined report said 82.7%, because a wrong path left the unit tests out. Biller Integration then stood at 70.2%, just
above the limit. We corrected the path and kept the limit.

On GitHub the pipeline also failed now and then with every test green. We repeated it on Linux until it failed: RabbitMQ had
closed while a channel was being set up, and nobody listened to that error. It could have stopped the real API too. The fix is
in `src/outbox/rabbit.ts`, its test is `test/messaging.int-spec.ts`, and 18 of 18 repeated runs then passed.
