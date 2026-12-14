import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { MockNotificationProvider } from './mock-notification.provider';
import { NotificationChannel } from './notification-provider.interface';

interface NotificationRecord {
  id: string;
  account_id: string;
  payment_id: string | null;
  channel: NotificationChannel;
  recipient: string;
  template_key: string;
  message: string;
  status: string;
  attempts: number;
  max_attempts: number;
}

interface CreateNotificationInput {
  accountId: string;
  paymentId?: string | null;
  channel: NotificationChannel;
  recipient: string;
  templateKey: string;
  message: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly provider = new MockNotificationProvider();

  constructor(private readonly dataSource: DataSource) {}

  async createNotification(
    input: CreateNotificationInput,
  ): Promise<NotificationRecord> {
    const result = await this.dataSource.query(
      `
      INSERT INTO notifications (
        account_id,
        payment_id,
        channel,
        recipient,
        template_key,
        message,
        status,
        attempts,
        max_attempts
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', 0, 3)
      RETURNING *;
      `,
      [
        input.accountId,
        input.paymentId ?? null,
        input.channel,
        input.recipient,
        input.templateKey,
        input.message,
      ],
    );

    return result[0] as NotificationRecord;
  }

  async processDueNotifications(): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const notifications = (await manager.query(
        `
        SELECT *
        FROM notifications
        WHERE status IN ('PENDING', 'FAILED')
          AND attempts < max_attempts
          AND (
            next_retry_at IS NULL
            OR next_retry_at <= NOW()
          )
        ORDER BY created_at ASC
        LIMIT 50
        FOR UPDATE SKIP LOCKED;
        `,
      )) as NotificationRecord[];

      for (const notification of notifications) {
        try {
          await this.provider.send(
            notification.channel,
            notification.recipient,
            notification.message,
          );

          await manager.query(
            `
            UPDATE notifications
            SET status = 'SENT',
                attempts = attempts + 1,
                sent_at = NOW(),
                next_retry_at = NULL,
                last_error = NULL
            WHERE id = $1;
            `,
            [notification.id],
          );
        } catch (error: unknown) {
          const newAttempts = notification.attempts + 1;
          const isFinalAttempt =
            newAttempts >= notification.max_attempts;

          const errorMessage =
            error instanceof Error
              ? error.message
              : 'Unknown notification delivery error';

          const retryDelayMinutes = newAttempts === 1 ? 1 : 5;

          await manager.query(
            `
            UPDATE notifications
            SET status = $2,
                attempts = $3,
                last_error = $4,
                next_retry_at = CASE
                  WHEN $2 = 'FAILED'
                  THEN NOW() + ($5 * INTERVAL '1 minute')
                  ELSE NULL
                END
            WHERE id = $1;
            `,
            [
              notification.id,
              isFinalAttempt ? 'UNDELIVERED' : 'FAILED',
              newAttempts,
              errorMessage,
              retryDelayMinutes,
            ],
          );

          this.logger.error(
            `Notification ${notification.id} failed: ${errorMessage}`,
          );
        }
      }

      return notifications.length;
    });
  }
}