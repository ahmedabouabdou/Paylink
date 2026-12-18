
import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';

import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BillerAdminGuard } from '../biller/guards/biller-admin.guard';

import { ConfigurationService } from './configuration.service';
import { UpdatePaymentSettingsDto } from './dto/update-payment-settings.dto';
import { AccountActionDto } from '../accounts/account-action.dto';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import { UpdateFeeRuleDto } from './dto/update-fee-rule.dto';

interface AuthenticatedRequest {
  user: {
    sub: string;
  };
}

@ApiTags('Admin Configuration')
@ApiBearerAuth('JWT-auth')
@Controller('admin/configuration')
@UseGuards(JwtAuthGuard, BillerAdminGuard)
export class ConfigurationController {
  constructor(
    private readonly configurationService: ConfigurationService,
  ) {}

  @Patch('payment-settings')
  @ApiOperation({
    summary: 'Update payment and fraud configuration (Admin only)',
  })
  @ApiOkResponse({
    description: 'Payment settings updated successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid settings or inconsistent limits',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid JWT',
  })
  @ApiForbiddenResponse({
    description: 'Admin access required',
  })
  updatePaymentSettings(
    @Body() dto: UpdatePaymentSettingsDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.configurationService.updatePaymentSettings(
      dto,
      request.user.sub,
    );
  }

  @Patch('services/:serviceId/fee-rule')
  @ApiOperation({
    summary: 'Create or update a service fee rule (Admin only)',
  })
  @ApiParam({
    name: 'serviceId',
    description: 'Biller service UUID',
  })
  @ApiOkResponse({
    description: 'Fee rule updated successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid fee strategy or values',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid JWT',
  })
  @ApiForbiddenResponse({
    description: 'Admin access required',
  })
  @ApiNotFoundResponse({
    description: 'Biller service not found',
  })
  updateFeeRule(
    @Param('serviceId', ParseUUIDPipe) serviceId: string,
    @Body() dto: UpdateFeeRuleDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.configurationService.updateFeeRule(
      serviceId,
      request.user.sub,
      dto,
    );
  }

  @Get('payment-settings')
  @ApiOperation({ summary: 'Get payment and fraud configuration (Admin only)' })
  @ApiOkResponse({ description: 'Current settings' })
  getPaymentSettings() {
    return this.configurationService.getPaymentSettings();
  }

  @Get('promotions')
  @ApiOperation({ summary: 'List promotions (Admin only)' })
  @ApiOkResponse({ description: 'Promotions, newest first' })
  listPromotions() {
    return this.configurationService.listPromotions();
  }

  @Post('promotions')
  @ApiOperation({ summary: 'Start a zero-fee promotion (Admin only)' })
  @ApiCreatedResponse({ description: 'Promotion created' })
  @ApiBadRequestResponse({ description: 'Invalid dates' })
  @ApiNotFoundResponse({ description: 'Biller not found' })
  @ApiConflictResponse({ description: 'Another promotion overlaps' })
  createPromotion(
    @Body() dto: CreatePromotionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.configurationService.createPromotion(dto, request.user.sub);
  }

  @Patch('promotions/:id/end')
  @ApiOperation({ summary: 'End a promotion early (Admin only)' })
  @ApiOkResponse({ description: 'Promotion ended' })
  @ApiNotFoundResponse({ description: 'Active promotion not found' })
  endPromotion(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AccountActionDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.configurationService.endPromotion(
      id,
      request.user.sub,
      dto.reason,
    );
  }
}
