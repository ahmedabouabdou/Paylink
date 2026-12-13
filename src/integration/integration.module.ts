
import { Module } from '@nestjs/common';

import { BILLER_ADAPTERS } from './interfaces/biller-adapter.constants';

import { ElectroCoMockAdapter } from './adapters/electroco-mock.adapter';
import { AquaCoMockAdapter } from './adapters/aquaco-mock.adapter';
import { TopUpNetMockAdapter } from './adapters/topupnet-mock.adapter';

import { BillerAdapterFactory } from './services/biller-adapter.factory';

@Module({
  providers: [
    ElectroCoMockAdapter,
    AquaCoMockAdapter,
    TopUpNetMockAdapter,

    {
      provide: BILLER_ADAPTERS,
      useFactory: (
        electroCo: ElectroCoMockAdapter,
        aquaCo: AquaCoMockAdapter,
        topUpNet: TopUpNetMockAdapter,
      ) => [
        electroCo,
        aquaCo,
        topUpNet,
      ],
      inject: [
        ElectroCoMockAdapter,
        AquaCoMockAdapter,
        TopUpNetMockAdapter,
      ],
    },

    BillerAdapterFactory,
  ],
  exports: [
    BillerAdapterFactory,
  ],
})
export class IntegrationModule {}
