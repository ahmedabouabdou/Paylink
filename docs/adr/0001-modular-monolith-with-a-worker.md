# ADR 1: Modular monolith with one separate worker

Status: accepted, December 2026

## Context

Three people build and operate PayLink. A payment changes several things that must agree: payment status, wallet ledger,
fee income, commission and audit record. Notifications and reconciliation are different: they may finish later, and they
must never stop a payment.

## Options

| | A. One process | B. Modular monolith and a worker | C. One service per module |
|---|---|---|---|
| Money consistency | One database transaction | One database transaction | Sagas and compensation between services |
| Failure isolation | A crash in notifications stops payments | Notifications and reconciliation fail alone | Every module fails alone |
| Scaling | Everything together | API and worker separately | Each module |
| Operation | 1 process | 2 processes, 1 image | At least 6 deployments and their contracts |
| Cost of a change across modules | Low | Low | High: versions, deployment order |

## Decision

Option B. Accounts and Wallet, Biller Catalog, Payment, Integration, and Fees stay in the API process, as NestJS modules
in their own folders. Notifications and Reconciliation run in a second process (`src/worker.main.ts`) from the same image.

Holding money and changing a payment in one transaction is what makes "no double charge, no negative balance" simple to
prove. Option C would replace that transaction with a saga, for a scale that the project does not have.

## Consequences

- Good: hard case 5 holds by design. The worker can stop, and payments still complete.
- Good: the worker has no JWT secret, no biller secrets and no public port.
- Bad: both processes share one database, so a schema change affects both. They are released together.
- Bad: nothing but review stops a module from importing another module's internals.
- Revisit this when one module needs its own release schedule or its own team.
