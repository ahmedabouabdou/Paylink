
import { Module } from '@nestjs/common';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationService } from './reconciliation.service';
import { ReconciliationWorker } from './reconciliation.worker';

@Module({
  controllers: [ReconciliationController],
  providers: [
    ReconciliationService,
    ReconciliationWorker,
  ],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
