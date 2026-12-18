import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  ClientProxy,
  ClientProxyFactory,
  Transport,
} from '@nestjs/microservices';
import { Interval } from '@nestjs/schedule';
import { firstValueFrom, timeout } from 'rxjs';
import { DataSource } from 'typeorm';

import { rabbitOptions } from './events';

interface OutboxEvent {
  id: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts: number;
}

const BATCH_SIZE = 200;
const MAX_ATTEMPTS = 10;

@Injectable()
export class OutboxPublisher implements OnModuleDestroy {
  private readonly logger = new Logger(OutboxPublisher.name);
  // Connects on first use, so a broker outage never stops the API.
  private readonly client: ClientProxy = ClientProxyFactory.create({
    transport: Transport.RMQ,
    options: rabbitOptions(),
  });
  private isProcessing = false;

  constructor(private readonly dataSource: DataSource) {}

  async onModuleDestroy(): Promise<void> {
    await this.client.close();
  }

  @Interval(500)
  async publishPendingEvents(): Promise<void> {
    if (this.isProcessing) return;

    this.isProcessing = true;

    try {
      while ((await this.publishBatch()) === BATCH_SIZE);
    } catch (error) {
      this.logger.error(
        'Outbox polling failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.isProcessing = false;
    }
  }

  private async publishBatch(): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const events: OutboxEvent[] = await manager.query(
        `
        SELECT id, event_type, payload, attempts
        FROM outbox_events
        WHERE status = 'PENDING'
          AND next_attempt_at <= NOW()
        ORDER BY created_at ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
        `,
        [BATCH_SIZE],
      );

      const results = await Promise.allSettled(
        events.map((event) =>
          firstValueFrom(
            this.client
              .emit(event.event_type, { ...event.payload, eventId: event.id })
              .pipe(timeout(5000)),
            { defaultValue: undefined },
          ),
        ),
      );

      const published = events.filter(
        (_, index) => results[index].status === 'fulfilled',
      );

      if (published.length > 0) {
        await manager.query(
          `
          UPDATE outbox_events
          SET status = 'PUBLISHED', published_at = NOW(), last_error = NULL
          WHERE id = ANY($1::uuid[])
          `,
          [published.map((event) => event.id)],
        );
      }

      for (const [index, result] of results.entries()) {
        if (result.status === 'rejected') {
          await this.scheduleRetry(manager, events[index], result.reason);
        }
      }

      return events.length;
    });
  }

  private async scheduleRetry(
    manager: { query(sql: string, parameters: unknown[]): Promise<unknown> },
    event: OutboxEvent,
    error: unknown,
  ): Promise<void> {
    const attempts = Number(event.attempts) + 1;
    const message = error instanceof Error ? error.message : String(error);

    await manager.query(
      `
      UPDATE outbox_events
      SET status = $2,
          attempts = $3,
          next_attempt_at = NOW() + ($4 * INTERVAL '1 millisecond'),
          last_error = $5
      WHERE id = $1
      `,
      [
        event.id,
        attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING',
        attempts,
        Math.min(1000 * 2 ** attempts, 300_000),
        message,
      ],
    );

    this.logger.error(
      `Failed to publish event ${event.id}. Attempt ${attempts}/${MAX_ATTEMPTS}`,
      message,
    );
  }
}
