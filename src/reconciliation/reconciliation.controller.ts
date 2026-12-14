
import {
  Body,
  Controller,
  Param,
  Post,
} from '@nestjs/common';

import { CreateSettlementDto } from './dto/create-settlement.dto';
import { ReconciliationService } from './reconciliation.service';

@Controller('reconciliation')
export class ReconciliationController {
  constructor(
    private readonly reconciliationService: ReconciliationService,
  ) {}

  // Import a settlement file.
  @Post('settlements')
  async importSettlement(
    @Body() dto: CreateSettlementDto,
  ) {
    return this.reconciliationService.importSettlement(dto);
  }

  // Manually process one received settlement file.
  @Post('settlements/:id/process')
  async processSettlement(
    @Param('id') id: string,
  ) {
    return this.reconciliationService.processSettlementFile(id);
  }

  // Manually process all received settlement files.
  @Post('process')
  async processAllReceivedSettlements() {
    return this.reconciliationService.processReceivedSettlements();
  }
}
