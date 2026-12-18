import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { MockNotificationProvider } from './mock-notification.provider';
import { EventPayloads } from '../outbox/events';
import { NotificationChannel } from './notification-provider.interface';
import { NotificationEvent, PAYMENT_CHANNELS, TEMPLATES } from './templates';

/** Seconds before each retry. Its length is the number of retries. */
function retryDelays(): number[] {
  return (process.env.NOTIFICATION_RETRY_SECONDS ?? '60,300,300')
    .split(',')
    .map(Number);
}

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
      VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', 0, $7)
      RETURNING *;
      `,
      [
        input.accountId,
        input.paymentId ?? null,
        input.channel,
        input.recipient,
        input.templateKey,
        input.message,
        retryDelays().length + 1,
      ],
    );

    return result[0] as NotificationRecord;
  }

  /** Stores one message per channel. A redelivered event adds nothing. */
  async notifyPaymentEvent<K extends NotificationEvent>(
    type: K,
    event: EventPayloads[K],
  ): Promise<void> {
    await this.dataSource.query(
      `
      INSERT INTO notifications (
        account_id, payment_id, channel, recipient,
        template_key, message, max_attempts
      )
      SELECT
        a.id, $2, channel,
        CASE WHEN channel = 'SMS' THEN a.phone ELSE a.id::text END,
        $4, $5, $6
      FROM accounts a, UNNEST($3::text[]) AS channel
      WHERE a.id = $1
      ON CONFLICT (payment_id, channel, template_key)
        WHERE payment_id IS NOT NULL
      DO NOTHING
      `,
      [
        event.customerAccountId,
        event.paymentId,
        PAYMENT_CHANNELS,
        type,
        TEMPLATES[type](event),
        retryDelays().length + 1,
      ],
    );
  }

  async listForAccount(accountId: string) {
    return this.dataSource.query(
      `
      SELECT
        id,
        payment_id AS "paymentId",
        channel,
        template_key AS "template",
        message,
        status,
        attempts,
        last_error AS "lastError",
        created_at AS "createdAt",
        sent_at AS "sentAt"
      FROM notifications
      WHERE account_id = $1
      ORDER BY created_at DESC, channel
      LIMIT 50
      `,
      [accountId],
    );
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

          const retryDelaySeconds = retryDelays()[newAttempts - 1] ?? 0;

          await manager.query(
            `
            UPDATE notifications
            SET status = $2::varchar,
                attempts = $3,
                last_error = $4,
                next_retry_at = CASE
                  WHEN $2::varchar = 'FAILED'
                  THEN NOW() + ($5 * INTERVAL '1 second')
                  ELSE NULL
                END
            WHERE id = $1;
            `,
            [
              notification.id,
              isFinalAttempt ? 'UNDELIVERED' : 'FAILED',
              newAttempts,
              errorMessage,
              retryDelaySeconds,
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