import { Module } from '@nestjs/common';

import { ReconciliationEventsController } from './reconciliation.events.controller';
import { RECONCILIATION_PROVIDERS } from './reconciliation.providers';
import { ReconciliationWorker } from './reconciliation.worker';

/** Worker side: processes files on arrival, with a nightly sweep. */
@Module({
  controllers: [ReconciliationEventsController],
  providers: [...RECONCILIATION_PROVIDERS, ReconciliationWorker],
})
export class ReconciliationWorkerModule {}
