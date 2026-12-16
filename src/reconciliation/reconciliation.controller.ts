
import {
  Body,
  Controller,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import { CreateSettlementDto } from './dto/create-settlement.dto';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('Reconciliation')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(
    private readonly reconciliationService: ReconciliationService,
  ) {}

  // Import a settlement file.
  @Post('settlements')
  @ApiOperation({ summary: 'Import a settlement file' })
  @ApiCreatedResponse({
    description: 'Settlement file imported successfully',
  })
  async importSettlement(
    @Body() dto: CreateSettlementDto,
  ) {
    return this.reconciliationService.importSettlement(dto);
  }

  // Manually process one received settlement file.
  @Post('settlements/:id/process')
  @ApiOperation({ summary: 'Process one settlement file manually' })
  @ApiParam({ name: 'id', description: 'Settlement file ID' })
  @ApiCreatedResponse({
    description: 'Settlement file processing started or completed',
  })
  async processSettlement(
    @Param('id') id: string,
  ) {
    return this.reconciliationService.processSettlementFile(id);
  }

  // Manually process all received settlement files.
  @Post('process')
  @ApiOperation({ summary: 'Process all received settlement files' })
  @ApiCreatedResponse({
    description: 'Received settlement files processed',
  })
  async processAllReceivedSettlements() {
    return this.reconciliationService.processReceivedSettlements();
  }
}
