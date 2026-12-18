import {
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  BillerAdapter,
} from '../interfaces/biller-adapter.interface';

import {
  BILLER_ADAPTERS,
} from '../interfaces/biller-adapter.constants';

@Injectable()
export class BillerAdapterFactory {
  constructor(
    @Inject(BILLER_ADAPTERS)
    private readonly adapters: BillerAdapter[],
  ) {}

  supports(providerCode: string): boolean {
    const normalizedCode = providerCode.trim().toUpperCase();

    return this.adapters.some(
      (item) => item.providerCode.toUpperCase() === normalizedCode,
    );
  }

  getAdapter(providerCode: string): BillerAdapter {
    const normalizedCode = providerCode.trim().toUpperCase();

    const adapter = this.adapters.find(
      (item) =>
        item.providerCode.toUpperCase() === normalizedCode,
    );

    if (!adapter) {
      throw new NotFoundException(
        `No adapter registered for provider: ${normalizedCode}`,
      );
    }

    return adapter;
  }
}