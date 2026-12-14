import { Module } from '@nestjs/common';

import { NotificationsService } from './notifications.service';
import { NotificationsWorker } from './notifications.worker';

@Module({
  providers: [
    NotificationsService,
    NotificationsWorker,
  ],
  exports: [
    NotificationsService,
  ],
})
export class NotificationsModule {}