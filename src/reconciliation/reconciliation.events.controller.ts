import { Controller, Logger } from '@nestjs/common';
import { Ctx, EventPattern, Payload, RmqContext } from '@nestjs/microservices';
import { DataSource } from 'typeorm';

import {
  consume,
  DomainEvent,
  SettlementReceivedEvent,
} from '../outbox/events';
import { ReconciliationService } from './reconciliation.service';

@Controller()
export class ReconciliationEventsController {
  private readonly logger = new Logger(ReconciliationEventsController.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly reconciliationService: ReconciliationService,
  ) {}

  @EventPattern('SETTLEMENT_RECEIVED')
  onSettlementReceived(
    @Payload() event: DomainEvent<SettlementReceivedEvent>,
    @Ctx() context: RmqContext,
  ) {
    return consume(context, this.dataSource, event, this.logger, () =>
      this.reconciliationService.processSettlementFile(event.settlementFileId),
    );
  }
}
