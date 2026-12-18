import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PaymentStatusService } from '../payment/payment-status.service';
import { WalletService } from '../wallet/wallet.service';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationEventsController } from './reconciliation.events.controller';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationWorker } from './reconciliation.worker';

// PaymentStatusService is the only way to change a payment. It is stateless,
// so both processes can hold an instance without loading the payment API.
const providers = [ReconciliationService, PaymentStatusService, WalletService];

/** API side: upload settlement files and review the reports. */
@Module({
  imports: [AuthModule],
  controllers: [ReconciliationController],
  providers,
})
export class ReconciliationModule {}

/** Worker side: processes files on arrival, with a nightly sweep. */
@Module({
  controllers: [ReconciliationEventsController],
  providers: [...providers, ReconciliationWorker],
})
export class ReconciliationWorkerModule {}
