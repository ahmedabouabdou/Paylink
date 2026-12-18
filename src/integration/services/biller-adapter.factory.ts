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
    return this.find(providerCode) !== undefined;
  }

  getAdapter(providerCode: string): BillerAdapter {
    const adapter = this.find(providerCode);

    if (!adapter) {
      throw new NotFoundException(
        `No adapter registered for provider: ${providerCode.trim().toUpperCase()}`,
      );
    }

    return adapter;
  }

  private find(providerCode: string): BillerAdapter | undefined {
    const normalizedCode = providerCode.trim().toUpperCase();

    return this.adapters.find(
      (item) => item.providerCode.toUpperCase() === normalizedCode,
    );
  }
}
