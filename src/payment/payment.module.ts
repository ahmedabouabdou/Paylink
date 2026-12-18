import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { WalletModule } from '../wallet/wallet.module';
import { CallbackController } from './callback.controller';
import { TopUpNetCallbackService } from './topupnet-callback.service';
import { BillInquiryService } from './bill-inquiry.service';
import { PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';
import { FeeCalculatorService } from './fee-calculator.service';
import { PaymentStatusService } from './payment-status.service';
import { IntegrationModule } from '../integration/integration.module';
import { BillerSubmissionService } from './biller-submission.service';
import { UnknownRequeryService } from './unknown-requery.service';
import { UnknownRequeryWorker } from './unknown-requery.worker';
import { PaymentRecoveryService } from './payment-recovery.service';
import { TopUpNetCallbackGuard } from './guards/topupnet-callback.guard';
import { PaymentSupportGuard } from './guards/payment-support.guard';

@Module({
  imports: [
    AuthModule,
    WalletModule,
    IntegrationModule,
  ],
  controllers: [
    PaymentController,
    CallbackController,
  ],
  providers: [
    PaymentService,
    FeeCalculatorService,
    PaymentStatusService,
    BillInquiryService,
    BillerSubmissionService,
    TopUpNetCallbackService,
    UnknownRequeryService,
    UnknownRequeryWorker,
    PaymentSupportGuard,
    PaymentRecoveryService,
    TopUpNetCallbackGuard,
  ],
  exports: [
    FeeCalculatorService,
    PaymentStatusService,
  ],
})
export class PaymentModule { }
