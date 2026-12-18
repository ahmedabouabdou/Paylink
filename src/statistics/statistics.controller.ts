import {
  BadRequestException,
  Controller,
  Get,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { isISO8601 } from 'class-validator';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BillerAdminGuard } from '../biller/guards/biller-admin.guard';
import { StatisticsService } from './statistics.service';

@ApiTags('Admin reports')
@ApiBearerAuth('JWT-auth')
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@ApiForbiddenResponse({ description: 'Admin access required' })
@Controller('admin')
@UseGuards(JwtAuthGuard, BillerAdminGuard)
export class StatisticsController {
  constructor(private readonly statisticsService: StatisticsService) {}

  @Get('statistics/daily')
  @ApiOperation({ summary: 'Daily payments, fees, commissions and failures' })
  @ApiQuery({ name: 'date', required: false, example: '2026-12-18' })
  @ApiOkResponse({ description: 'Totals of one business day' })
  @ApiBadRequestResponse({ description: 'Invalid date' })
  daily(@Query('date') date?: string) {
    if (
      date !== undefined &&
      !(/^\d{4}-\d{2}-\d{2}$/.test(date) && isISO8601(date, { strict: true }))
    ) {
      throw new BadRequestException('date must be a valid YYYY-MM-DD date');
    }

    return this.statisticsService.daily(date);
  }

  @Get('audit-log')
  @ApiOperation({ summary: 'Latest audit records: who, when and why' })
  @ApiQuery({ name: 'entityId', required: false })
  @ApiOkResponse({ description: 'The 100 most recent records' })
  auditLog(
    @Query('entityId', new ParseUUIDPipe({ optional: true }))
    entityId?: string,
  ) {
    return this.statisticsService.auditLog(entityId);
  }
}
