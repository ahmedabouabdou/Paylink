
import {
  Body,
  Controller,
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
}
