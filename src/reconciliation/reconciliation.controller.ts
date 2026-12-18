
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { AccountActionDto } from '../accounts/account-action.dto';
import { AccountSupportGuard } from '../accounts/account-support.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateSettlementDto } from './dto/create-settlement.dto';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('Reconciliation')
@ApiBearerAuth('JWT-auth')
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@ApiForbiddenResponse({ description: 'Support or admin access required' })
@UseGuards(JwtAuthGuard, AccountSupportGuard)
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
    @Param('id', ParseUUIDPipe) id: string,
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

  @Get('reports')
  @ApiOperation({ summary: 'List the latest reconciliation reports' })
  @ApiQuery({ name: 'settlementFileId', required: false })
  @ApiOkResponse({ description: 'Reports, newest first' })
  listReports(
    @Query('settlementFileId', new ParseUUIDPipe({ optional: true }))
    settlementFileId?: string,
  ) {
    return this.reconciliationService.listReports(settlementFileId);
  }

  @Get('reports/:id')
  @ApiOperation({ summary: 'Get a report with its differences' })
  @ApiOkResponse({ description: 'Report and differences' })
  @ApiNotFoundResponse({ description: 'Report not found' })
  getReport(@Param('id', ParseUUIDPipe) id: string) {
    return this.reconciliationService.getReport(id);
  }

  @Patch('differences/:id/review')
  @ApiOperation({ summary: 'Mark a difference as reviewed' })
  @ApiOkResponse({ description: 'Difference reviewed' })
  @ApiNotFoundResponse({ description: 'Open difference not found' })
  reviewDifference(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AccountActionDto,
    @Req() request: { user: { sub: string } },
  ) {
    return this.reconciliationService.reviewDifference(
      id,
      request.user.sub,
      dto.reason,
    );
  }
}
