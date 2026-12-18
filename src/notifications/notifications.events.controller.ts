import { Controller, Logger } from '@nestjs/common';
import { Ctx, EventPattern, Payload, RmqContext } from '@nestjs/microservices';
import { DataSource } from 'typeorm';

import { consume, DomainEvent, EventPayloads } from '../outbox/events';
import { NotificationsService } from './notifications.service';
import { NotificationEvent } from './templates';

/** Observes payment events. Payment Processing does not know it exists. */
@Controller()
export class NotificationsEventsController {
  private readonly logger = new Logger(NotificationsEventsController.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly notificationsService: NotificationsService,
  ) {}

  @EventPattern('PAYMENT_COMPLETED')
  onPaymentCompleted(
    @Payload() event: DomainEvent<EventPayloads['PAYMENT_COMPLETED']>,
    @Ctx() context: RmqContext,
  ) {
    return this.notify('PAYMENT_COMPLETED', event, context);
  }

  @EventPattern('PAYMENT_FAILED')
  onPaymentFailed(
    @Payload() event: DomainEvent<EventPayloads['PAYMENT_FAILED']>,
    @Ctx() context: RmqContext,
  ) {
    return this.notify('PAYMENT_FAILED', event, context);
  }

  @EventPattern('REFUND_APPROVED')
  onRefundApproved(
    @Payload() event: DomainEvent<EventPayloads['REFUND_APPROVED']>,
    @Ctx() context: RmqContext,
  ) {
    return this.notify('REFUND_APPROVED', event, context);
  }

  private notify<K extends NotificationEvent>(
    type: K,
    event: DomainEvent<EventPayloads[K]>,
    context: RmqContext,
  ) {
    return consume(context, this.dataSource, event, this.logger, () =>
      this.notificationsService.notifyPaymentEvent(type, event),
    );
  }
}
