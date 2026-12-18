import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';

import { NotificationsService } from './notifications.service';

@Injectable()
export class NotificationsWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationsWorker.name);

  private interval: ReturnType<typeof setInterval> | undefined;
  private isProcessing = false;

  constructor(
    private readonly notificationsService: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.interval = setInterval(() => {
      void this.processNotifications();
    }, Number(process.env.NOTIFICATION_POLL_MS ?? 2000));

    this.logger.log('Notifications worker started');
  }

  onModuleDestroy(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }

    this.logger.log('Notifications worker stopped');
  }

  private async processNotifications(): Promise<void> {
    if (this.isProcessing) {
      return;
    }

    this.isProcessing = true;

    try {
      let processed = 0;
      let batch: number;

      do {
        batch = await this.notificationsService.processDueNotifications();
        processed += batch;
      } while (batch > 0);

      if (processed > 0) {
        this.logger.log(
          `Processed ${processed} notification(s)`,
        );
      }
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unknown worker error';

      this.logger.error(
        `Notification processing failed: ${message}`,
      );
    } finally {
      this.isProcessing = false;
    }
  }
}