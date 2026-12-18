# ADR 3: One database, one owner per table, balances only from the ledger

Status: accepted, December 2026

## Context

ADR 1 keeps one transaction for money. We still need to know which module may change which data, or the modules become one.

## Options

| | A. Shared tables, no rule | B. One database, one writer per table | C. One database per module |
|---|---|---|---|
| Transaction across payment and wallet | Yes | Yes | No |
| Who can break a balance | Any module | Only Wallet | Only Wallet |
| Reports over several modules | Simple SQL | Simple SQL | Needs copies or an API |
| Enforced by | Nothing | Review | Network |

## Decision

Option B.

| Owner | Tables |
|---|---|
| Accounts, Auth | `accounts` |
| Wallet | `wallets`, `ledger_entries` |
| Biller Catalog | `billers`, `biller_services`, `input_fields`, `biller_integrations` |
| Configuration | `fee_rules`, `promotions`, `config_settings` |
| Payment | `payments`, `payment_status_history`, `biller_submission_jobs`, `biller_callbacks`, `idempotency_records` |
| Refunds | `refund_requests` |
| Notifications | `notifications` |
| Reconciliation | `settlement_files`, `settlement_lines`, `reconciliation_*` |
| Shared, append only | `audit_log`, `outbox_events` |

Other modules may read a table. To change it they call the owner. Reconciliation, for example, settles an Unknown payment
through `PaymentStatusService`, so the life cycle rules apply there too.

There is no balance column. A balance is the sum of `ledger_entries`, and a database trigger refuses to update or delete
an entry (FR-5).

## Consequences and known exceptions

- Payment updates `accounts` when the velocity rule blocks a customer and when that block expires, because both must be in
  the payment's transaction.
- Creating an account also inserts its wallet row.
- Reconciliation closes the row in `biller_submission_jobs` after it settles a payment.
- These writes break the rule. Each is one statement, and we accepted them instead of adding an interface per statement.
- `idempotency_records` is used by Payment and by Wallet, each for its own requests.
- Summing the ledger costs more as a wallet gets older. If it becomes slow, add a checked snapshot per wallet.
