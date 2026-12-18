# Change request: ElectroCo API v2

## What changed at ElectroCo

| | v1 | v2 |
|---|---|---|
| Amounts | Decimal text in EGP, `"125.50"` | Integer piasters, `12550` |
| Paths | `/inquiry`, `/payments` | `/v2/inquiries`, `/v2/payments` |
| Fields | `paymentReference`, `status: SUCCESS` | `clientReference`, `paymentStatus: PAID` |
| Security | None | HMAC-SHA256 over method, path, timestamp and body, valid for 5 minutes |

## Files that changed for it

The change is in commit `d71df55` (17 December).

| File | Why |
|---|---|
| `src/integration/adapters/electroco-mock.adapter.ts` | Signs requests, converts EGP to piasters and back, maps the new fields |
| `src/integration/adapters/electroco-mock.adapter.spec.ts` | Tests for the above |
| `mock-billers/server.js` | The mock speaks v2 and refuses bad signatures |
| `docker-compose.yml`, `.env.example` | The new secret `ELECTROCO_API_SECRET` |

**One production source file changed.**

## Files that did not change

`git show --stat d71df55 -- src/integration` lists only the adapter and its test. The interface
(`biller-adapter.interface.ts`), the factory, the module, and the AquaCo and TopUpNet adapters are not in the commit.

Payment, Wallet, Fees and Notifications contain nothing about v2:

```bash
git grep -nE "piasters|x-electroco|/v2/" -- src ':!src/integration'    # no result
```

**An honest limit of this evidence.** The same commit also contains unrelated work on accounts, configuration, payment
search and wallet, 39 files in all. It should have been its own commit. We separated the files by reading the diff: the
changes to `src/payment/biller-submission.service.ts` and `unknown-requery.service.ts` in that commit handle lost jobs and
re-query dates for every biller, and contain nothing about ElectroCo.

## Why it stayed small

The Adapter pattern. Every other module uses `BillerAdapter`, with amounts as decimal text and four possible results. The
unit, the field names and the signature exist only behind that interface.
