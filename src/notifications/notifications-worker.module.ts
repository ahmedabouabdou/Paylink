import { Module } from '@nestjs/common';

import { NotificationsEventsController } from './notifications.events.controller';
import { NotificationsService } from './notifications.service';
import { NotificationsWorker } from './notifications.worker';

/**
 * Worker side: consumes payment events and delivers messages. It has its own
 * file because AuthModule needs the JWT secret, which the worker never gets.
 */
@Module({
  controllers: [NotificationsEventsController],
  providers: [NotificationsService, NotificationsWorker],
})
export class NotificationsWorkerModule {}
