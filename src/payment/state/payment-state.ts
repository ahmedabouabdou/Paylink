import { ConflictException } from '@nestjs/common';

export type PaymentStatus =
  | 'Initiated'
  | 'FundsHeld'
  | 'Rejected'
  | 'SentToBiller'
  | 'Completed'
  | 'Failed'
  | 'Unknown'
  | 'Refunded';

/**
 * State pattern for the life cycle in section 2.5 of the brief. Each class
 * overrides only the events its state accepts. Everything else is refused, so
 * a final state is a class with no overrides.
 */
export abstract class PaymentState {
  abstract readonly status: PaymentStatus;

  hold(): PaymentStatus {
    return this.refuse('FundsHeld');
  }

  reject(): PaymentStatus {
    return this.refuse('Rejected');
  }

  send(): PaymentStatus {
    return this.refuse('SentToBiller');
  }

  complete(): PaymentStatus {
    return this.refuse('Completed');
  }

  fail(): PaymentStatus {
    return this.refuse('Failed');
  }

  timeOut(): PaymentStatus {
    return this.refuse('Unknown');
  }

  refund(): PaymentStatus {
    return this.refuse('Refunded');
  }

  private refuse(target: PaymentStatus): never {
    throw new ConflictException(
      `Payment cannot move from ${this.status} to ${target}`,
    );
  }
}

class Initiated extends PaymentState {
  readonly status = 'Initiated';

  hold(): PaymentStatus {
    return 'FundsHeld';
  }

  reject(): PaymentStatus {
    return 'Rejected';
  }
}

class FundsHeld extends PaymentState {
  readonly status = 'FundsHeld';

  send(): PaymentStatus {
    return 'SentToBiller';
  }
}

class SentToBiller extends PaymentState {
  readonly status = 'SentToBiller';

  complete(): PaymentStatus {
    return 'Completed';
  }

  fail(): PaymentStatus {
    return 'Failed';
  }

  timeOut(): PaymentStatus {
    return 'Unknown';
  }
}

/** Never refunded directly: the biller must first be known to have refused. */
class Unknown extends PaymentState {
  readonly status = 'Unknown';

  complete(): PaymentStatus {
    return 'Completed';
  }

  fail(): PaymentStatus {
    return 'Failed';
  }
}

class Failed extends PaymentState {
  readonly status = 'Failed';

  refund(): PaymentStatus {
    return 'Refunded';
  }
}

class Completed extends PaymentState {
  readonly status = 'Completed';
}

class Rejected extends PaymentState {
  readonly status = 'Rejected';
}

class Refunded extends PaymentState {
  readonly status = 'Refunded';
}

const STATES: Record<PaymentStatus, PaymentState> = {
  Initiated: new Initiated(),
  FundsHeld: new FundsHeld(),
  SentToBiller: new SentToBiller(),
  Unknown: new Unknown(),
  Failed: new Failed(),
  Completed: new Completed(),
  Rejected: new Rejected(),
  Refunded: new Refunded(),
};

export function paymentState(status: string): PaymentState {
  const state = STATES[status as PaymentStatus];

  if (!state) {
    throw new ConflictException(`Unknown payment status ${status}`);
  }

  return state;
}
