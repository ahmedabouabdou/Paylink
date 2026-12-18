import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';

import { databaseOptions } from './database/database.options';
import { HealthModule } from './health/health.module';
import { NotificationsWorkerModule } from './notifications/notifications-worker.module';
import { ReconciliationWorkerModule } from './reconciliation/reconciliation-worker.module';

/** Second process: everything that reacts to events. */
@Module({
  imports: [
    TypeOrmModule.forRoot(databaseOptions(false)),
    ScheduleModule.forRoot(),
    HealthModule,
    NotificationsWorkerModule,
    ReconciliationWorkerModule,
  ],
})
export class WorkerModule {}
