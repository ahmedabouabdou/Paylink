import { ConflictException } from '@nestjs/common';

import { paymentState, PaymentState, PaymentStatus } from './payment-state';

type PaymentEvent = Exclude<keyof PaymentState, 'status'>;

const EVENTS: PaymentEvent[] = [
  'hold',
  'reject',
  'send',
  'complete',
  'fail',
  'timeOut',
  'refund',
];

// The whole table of section 2.5. Any pair that is not listed must be refused.
const ALLOWED: Record<
  PaymentStatus,
  Partial<Record<PaymentEvent, PaymentStatus>>
> = {
  Initiated: { hold: 'FundsHeld', reject: 'Rejected' },
  FundsHeld: { send: 'SentToBiller' },
  SentToBiller: { complete: 'Completed', fail: 'Failed', timeOut: 'Unknown' },
  Unknown: { complete: 'Completed', fail: 'Failed' },
  Failed: { refund: 'Refunded' },
  Completed: {},
  Rejected: {},
  Refunded: {},
};

describe('payment life cycle (FR-11)', () => {
  const cases = Object.entries(ALLOWED).flatMap(([status, transitions]) =>
    EVENTS.map((event) => ({ status, event, target: transitions[event] })),
  );

  it.each(cases)('$status + $event -> $target', ({ status, event, target }) => {
    const apply = () => paymentState(status)[event]();

    if (target) {
      expect(apply()).toBe(target);
    } else {
      expect(apply).toThrow(ConflictException);
    }
  });

  it('refuses a status that does not exist', () => {
    expect(() => paymentState('Lost')).toThrow(ConflictException);
  });
});
