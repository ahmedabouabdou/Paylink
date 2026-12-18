# Design patterns

| Pattern | Folder | Solves |
|---|---|---|
| 1. Adapter, with a Factory | `src/integration` | Three billers with three protocols |
| 2. Strategy | `src/payment/fees` | Fixed, percentage and tiered fees |
| 3. Chain of Responsibility | `src/payment/fraud` | Independent checks before a payment |
| 4. State | `src/payment/state` | Only the transitions of section 2.5 are possible |
| 5. Observer | `src/outbox`, `src/notifications`, `src/reconciliation` | Reactions that a payment must not know |

**About the prompts.** Patterns 4 and 5 were made with Claude Code on 18 December, and their prompt is entry 7 of the
[prompt log](prompt-log.md). Patterns 1 to 3 were written earlier with AI, and we did not save those prompts. On 18 December we
therefore asked Claude Code for a new review of the finished code. Its prompt is entry 19, and the answers below are from that
review, not from the first version.

## 1. Adapter and Factory

**Problem.** ElectroCo uses signed JSON in piasters, AquaCo uses XML with error codes, and TopUpNet answers later. Payment
must not contain any of that.

**Before.** There was no earlier version: the adapters were the first implementation (`d44fde0`). Without them, Payment
would look like this:

```ts
if (provider === 'ELECTROCO') { /* sign, convert to piasters, POST JSON */ }
else if (provider === 'AQUACO') { /* build XML, read <Code> */ }
else { /* POST, then wait for a callback */ }
```

**Prompt and answer, 18 December** (entry 19). "For each pattern, say whether it solves a real problem here, and name the one
most valuable refactoring." Answer: the pattern is justified. The factory creates nothing, so it is really a registry, and its
two methods repeat the same search.

**Our verdict.** Accepted: one private `find()` now serves both methods. The behaviour is the same.

**Critique of the code, 18 December.**
- Risky: the list of providers was repeated in the DTO and in two database CHECK constraints. A new adapter would have
  compiled and then failed in production. Hard case 8 was not really met. Fixed in `88ac37c`.
- Good: anything that is not a clear success or refusal becomes `UNKNOWN`, so money is never released by mistake.

**Final code.** `supports()` makes the registered adapters the only list of providers.

```ts
export interface BillerAdapter {
  readonly providerCode: string;
  inquire(request: BillerInquiryRequest): Promise<BillInfo>;
  submitPayment(request: BillerPaymentRequest): Promise<BillerSubmissionResult>;
  queryStatus(request: BillerStatusRequest): Promise<BillerSubmissionResult>;
}
```

## 2. Strategy

**Problem.** The fee depends on a rule that an administrator can change.

**Before** (`9f18755^1`, `fee-calculator.service.ts`): one method that loaded the rule, checked it and calculated it.

```ts
switch (rule.strategy) {
  case 'FIXED': { if (rule.fixed_amount === null) throw ...; feeCents = ...; break; }
  case 'PERCENTAGE': { if (rule.rate === null || ...) throw ...; feeCents = ...; break; }
  case 'TIERED': { ... }
}
```

**Prompt and answer, 18 December** (entry 19). Same prompt. Answer: the pattern is justified, and no refactoring is worth it.
Separate files or injected classes would add structure without behaviour.

**Our verdict.** Accepted: nothing changed.

**Critique of the code.**
- Good: the calculation has no database access, so `fee-strategy.spec.ts` tests rounding and limits directly.
- Good: the values are `bigint` cents, never floating point.
- Unnecessary risk: `moneyToCents` was copied into four files. Three copies remain: `fees/money.ts`, the bill inquiry and
  the wallet, which validates more strictly.

**Final code.**

```ts
export class PercentageFee implements FeeStrategy {
  calculate(amountCents: bigint): bigint {
    const fee = (amountCents * this.rateUnits + 500000n) / 1000000n;
    return fee < this.minimumCents ? this.minimumCents : fee;
  }
}
```

## 3. Chain of Responsibility

**Problem.** Blocked account, single limit, daily limit and velocity are separate rules. The first that fails rejects the
payment with its own reason.

**Before** (`541d716`): all checks were inside `payment.service.ts`, between the database calls of the payment.

**Prompt and answer, 18 December** (entry 19). Same prompt. Answer: justified. The code changes the customer's status in memory
to `BLOCKED` when only the agent is blocked. It should return a separate value instead.

**Our verdict.** Right, but not applied: no test covers a blocked agent yet, and the test must come first. The same review found
that two places repeat the payment limits as fixed numbers. See section 8 of the [final report](final-report.md).

**Critique of the code.**
- Wrong: the velocity rule was in the chain twice, first and last, and the blocked account check came near the end. The team
  corrected the order in `d71df55`.
- Missing: the automatic block was not audited, which breaks FR-25. Fixed in `4a81aa9`.
- Cost: each rule reads its settings with one query per key. This is part of the CPU limit that the load test found.

**Final code.**

```ts
for (const rule of this.rules) {
  const result = await rule.evaluate(context);
  if (result) return result;
}
return null;
```

## 4. State

**Problem.** A payment is in one of eight states, and only some changes are legal. An illegal change can release or take
money twice.

**Before** (`59026f8`, `payment-status.service.ts`): a table of strings. A typing mistake compiled.

```ts
private readonly allowedTransitions: Record<string, string[]> = {
  FundsHeld: ['SentToBiller'],
  SentToBiller: ['Completed', 'Failed', 'Unknown'],
  Unknown: ['Completed', 'Failed'],
  Failed: ['Refunded'],
};
```

**Prompt.** Entry 7 of the prompt log: complete Phase 2 of the brief, keep Phase 1 behaviour, do not over-engineer.

**Answer.** One class per state. The base class refuses every event, and each state overrides what it accepts. Also proposed:
a Command pattern for submitting, re-querying and refunding.

**Critique.**
- Rejected: the Command pattern. The jobs are already rows in the database, so command objects would be a second,
  unnecessary layer.
- Missing in the old code, and kept: `Initiated` and `Rejected` were not in the table at all, because the payment is inserted
  after the checks.
- Honest doubt: for this small graph the table was shorter. The classes earn their place by the compiler checking event
  names, and by giving a rule such as "Unknown is never refunded" one place to live.

**Final code.**

```ts
/** Never refunded directly: the biller must first be known to have refused. */
class Unknown extends PaymentState {
  readonly status = 'Unknown';
  complete(): PaymentStatus { return 'Completed'; }
  fail(): PaymentStatus { return 'Failed'; }
}
```

## 5. Observer

**Problem.** Customers get messages after a payment. Payment must not know who reacts, or wait for them.

**Before** (`59026f8`, `payment-status.service.ts`): Payment looked up the customer's phone, wrote the text and inserted the
messages itself.

```ts
const message = outcome === 'COMPLETED'
  ? `Your PayLink payment ${paymentId} has been completed successfully.`
  : `Your PayLink payment ${paymentId} has failed. Reason: ${reason}`;
// then INSERT INTO notifications, once for SMS and once for push
```

An outbox table and a publisher existed, but **nothing consumed the events**.

**Prompt.** Entry 7 of the prompt log, as above.

**Answer.** Payment records `PAYMENT_COMPLETED` or `PAYMENT_FAILED`. Consumers in a separate worker observe them.

**Critique.**
- Wrong: the API and worker modules were in one file, so the worker imported the login module and did not start in Docker
  without a JWT secret. All tests passed. Only running the containers showed it. Fixed in `40d8a96`.
- Risky: a broker can deliver twice, and a first design without protection would send two messages. A unique index on
  payment, channel and template prevents it.
- Risky: without a limit, a message that always fails returns for ever. It is tried twice, then marked `FAILED`.

**Final code.**

```ts
await recordEvent(manager, 'PAYMENT_COMPLETED', 'PAYMENT', paymentId, { ... });   // Payment

@EventPattern('PAYMENT_COMPLETED')                                                // Notifications
onPaymentCompleted(@Payload() event, @Ctx() context: RmqContext) {
  return this.notify('PAYMENT_COMPLETED', event, context);
}
```
