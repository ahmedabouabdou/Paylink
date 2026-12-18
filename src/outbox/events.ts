import { Logger } from '@nestjs/common';
import {
  CustomStrategy,
  RmqContext,
  RmqOptions,
} from '@nestjs/microservices';
import { DataSource, EntityManager } from 'typeorm';

import { RabbitConsumer } from './rabbit';

/** Every message carries the outbox row id, for tracing and replay. */
export type DomainEvent<T> = T & { eventId: string };

export type PaymentOutcomeEvent = {
  paymentId: string;
  reference: string;
  customerAccountId: string;
  totalAmount: string;
  previousStatus: string;
  status: string;
  reason: string;
};

export type RefundApprovedEvent = {
  paymentId: string;
  reference: string;
  customerAccountId: string;
  totalAmount: string;
};

export type SettlementReceivedEvent = { settlementFileId: string };

export type EventPayloads = {
  PAYMENT_COMPLETED: PaymentOutcomeEvent;
  PAYMENT_FAILED: PaymentOutcomeEvent;
  REFUND_APPROVED: RefundApprovedEvent;
  SETTLEMENT_RECEIVED: SettlementReceivedEvent;
};

export function rabbitOptions(): RmqOptions['options'] & object {
  return {
    urls: [
      process.env.RABBITMQ_URL ?? 'amqp://paylink:change_me@localhost:5672',
    ],
    queue: process.env.EVENTS_QUEUE ?? 'paylink_events',
    queueOptions: { durable: true },
    persistent: true,
  };
}

export function rabbitConsumer(): CustomStrategy {
  return {
    strategy: new RabbitConsumer({
      ...rabbitOptions(),
      noAck: false,
      prefetchCount: 10,
    }),
  };
}

/**
 * Stores an event in the caller's transaction, so that it exists exactly when
 * the business change does. The publisher sends it to RabbitMQ afterwards.
 */
export async function recordEvent<K extends keyof EventPayloads>(
  manager: EntityManager,
  eventType: K,
  aggregateType: string,
  aggregateId: string,
  payload: EventPayloads[K],
): Promise<void> {
  await manager.query(
    `
    INSERT INTO outbox_events (
      event_type, aggregate_type, aggregate_id, payload
    )
    VALUES ($1, $2, $3, $4::jsonb)
    `,
    [eventType, aggregateType, aggregateId, JSON.stringify(payload)],
  );
}

/**
 * Runs an observer and acknowledges the message. A failed message is
 * redelivered once. After the second failure its outbox row becomes FAILED,
 * where an operator can inspect it and set it back to PENDING to replay it.
 */
export async function consume(
  context: RmqContext,
  dataSource: DataSource,
  event: DomainEvent<object>,
  logger: Logger,
  work: () => Promise<unknown>,
): Promise<void> {
  const channel = context.getChannelRef();
  const message = context.getMessage();

  try {
    await work();
    channel.ack(message);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    logger.error(
      `${context.getPattern()} event ${event.eventId} failed: ${reason}`,
    );

    if (!message.fields.redelivered) {
      channel.nack(message, false, true);
      return;
    }

    await dataSource.query(
      `UPDATE outbox_events SET status = 'FAILED', last_error = $2 WHERE id = $1`,
      [event.eventId, reason],
    );
    channel.ack(message);
  }
}
