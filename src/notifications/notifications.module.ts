import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsEventsController } from './notifications.events.controller';
import { NotificationsService } from './notifications.service';
import { NotificationsWorker } from './notifications.worker';

/** API side: customers read their notifications. */
@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
})
export class NotificationsModule {}

/** Worker side: consumes payment events and delivers messages. */
@Module({
  controllers: [NotificationsEventsController],
  providers: [NotificationsService, NotificationsWorker],
})
export class NotificationsWorkerModule {}
