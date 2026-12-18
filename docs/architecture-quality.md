# Quality analysis of the architecture

The choice is a modular monolith with one worker, connected by an outbox and RabbitMQ ([ADR 1](adr/0001-modular-monolith-with-a-worker.md),
[ADR 2](adr/0002-events-through-an-outbox.md), [ADR 3](adr/0003-data-ownership.md)).

## Performance

Target: 100 payments per second for one minute. Measured with `scripts/load-test.mjs` on 18 December 2026, on one laptop
(16 logical cores) that also ran the database, the broker, the mock billers and the test itself.

| | 1 API process | 4 API processes |
|---|---|---|
| Payments started | 6,000 at 100/s | 6,000 at 100/s |
| Failed requests | 1,126 | 0 |
| Median / 95th percentile | 22.3 s / 30.9 s | 0.13 s / 3.9 s |
| Wrong or negative balances | 0 | 0 |

- A CPU profile showed the limit: one JavaScript thread, busy with many short database calls per payment. No transaction
  is open while a biller answers. The API therefore runs as four processes on one port.
- The 95th percentile comes from AquaCo, whose mock needs 2 to 4 seconds by design.
- Trade-off: the ledger is summed for each balance. That is correct and simple, and it gets slower as a wallet grows.

## Availability

| What fails | What happens | Evidence |
|---|---|---|
| One biller | Its payments become Unknown. Other billers work. | `flows.int-spec.ts`, NFR-03 |
| SMS provider | The payment completes, the SMS is retried 3 times, then undelivered | Hard case 5 |
| RabbitMQ | Payments continue. Events wait in the outbox. | Checked by hand: payment completed, messages sent 10 s after the restart |
| Worker | Payments continue. Messages are late. | Checked by hand: payment completed, messages sent 4 s after the restart |
| API stops in the middle of a payment | The payment is found and continued within about 90 seconds | `flows.int-spec.ts` |
| TopUpNet never calls back | Unknown after 10 minutes, then re-query, then settlement | `flows.int-spec.ts` |
| PostgreSQL or the machine | Everything stops | Accepted: there is one database and one machine |

## Modifiability

| Change | Files |
|---|---|
| New biller | One adapter and its registration in `integration`, then configuration through the API. Hard case 8 pays a new biller this way. |
| ElectroCo API v2 | One adapter ([report](change-request-electroco-v2.md)) |
| New fee amount, limit, promotion | None. An administrator changes it through the API. |
| New fee type | One strategy class, its factory entry, the DTO and a database CHECK |
| New notification channel | The channel list in `notifications` and a database CHECK |
| New reaction to a payment | One consumer in the worker. Payment does not change. |

The weak points are the shared database and module boundaries that only review protects.
