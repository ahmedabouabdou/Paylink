# ADR 2: Calls inside the API, events through an outbox and RabbitMQ to the worker

Status: accepted, December 2026

## Context

After a payment ends, other modules must react. The payment must not wait for them, and no reaction may be lost: a customer
who paid must get a message even if RabbitMQ was down at that moment.

## Options

| | A. Direct calls | B. Publish to RabbitMQ after the commit | C. Transactional outbox, then RabbitMQ |
|---|---|---|---|
| Coupling | Payment knows every consumer | Payment knows event names | Payment knows event names |
| SMS provider is down | Payment waits or fails | Not affected | Not affected |
| Process stops after the commit | Reaction lost | **Event lost** | Event stays in the table and is sent later |
| RabbitMQ is down | Not affected | Event lost | Published when it returns |
| Cost | None | A broker | A broker, a table and a publisher |

## Decision

Inside the API, modules call each other's services, because they share a transaction. Between the API and the worker we use
option C. `recordEvent()` writes the event in the same transaction as the business change. `OutboxPublisher` sends it
to RabbitMQ every 500 ms. The worker consumes it with a manual acknowledgement.

| Event | Published by | Consumed by |
|---|---|---|
| `PAYMENT_COMPLETED`, `PAYMENT_FAILED` | Payment | Notifications |
| `REFUND_APPROVED` | Refunds | Notifications |
| `SETTLEMENT_RECEIVED` | Reconciliation API | Reconciliation worker |

## Consequences

- Delivery is at least once, so every consumer must be idempotent. A unique index on (payment, channel, template) stops a
  second message, and a processed settlement file is not processed again.
- A message that fails twice is taken off the queue and its outbox row becomes `FAILED` with the error. Setting it back to
  `PENDING` replays it.
- Messages arrive up to about a second after the payment.
- One queue serves both consumers. If a third consumer needs the same event, the queue must become an exchange with one
  queue per consumer.
