import { Module } from '@nestjs/common';

import { BILLER_ADAPTERS } from './interfaces/biller-adapter.constants';
import { MockBillerAdapter } from './adapters/mock-biller.adapter';
import { BillerAdapterFactory } from './services/biller-adapter.factory';

@Module({
  providers: [
    MockBillerAdapter,

    {
      provide: BILLER_ADAPTERS,
      useFactory: (mockAdapter: MockBillerAdapter) => [
        mockAdapter,
      ],
      inject: [MockBillerAdapter],
    },

    BillerAdapterFactory,
  ],
  exports: [
    BillerAdapterFactory,
  ],
})
export class IntegrationModule {}