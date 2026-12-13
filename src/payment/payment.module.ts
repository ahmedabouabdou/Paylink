import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { WalletModule } from '../wallet/wallet.module';

import { PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';
import { FeeCalculatorService } from './fee-calculator.service';
import { PaymentStatusService } from './payment-status.service';
import { IntegrationModule } from '../integration/integration.module';


@Module({
  imports: [
    AuthModule,
    WalletModule,
    IntegrationModule,
  ],
  controllers: [
    PaymentController,
  ],
  providers: [
    PaymentService,
    FeeCalculatorService,
    PaymentStatusService,
  ],
  exports: [
    FeeCalculatorService,
    PaymentStatusService,
  ],
})
export class PaymentModule { }
