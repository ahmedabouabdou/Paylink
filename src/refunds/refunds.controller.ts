import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { AccountActionDto } from '../accounts/account-action.dto';
import { AccountSupportGuard } from '../accounts/account-support.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateRefundRequestDto } from './create-refund-request.dto';
import { RefundsService } from './refunds.service';

type AuthenticatedRequest = { user: { sub: string; role: string } };

enum RefundStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

@ApiTags('Refunds')
@ApiBearerAuth('JWT-auth')
@ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
@Controller('refund-requests')
@UseGuards(JwtAuthGuard)
export class RefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Post()
  @ApiOperation({ summary: 'Request a refund of my completed payment' })
  @ApiCreatedResponse({ description: 'Refund requested' })
  @ApiNotFoundResponse({ description: 'Payment not found' })
  @ApiConflictResponse({
    description: 'Payment not completed, or a refund was already requested',
  })
  request(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CreateRefundRequestDto,
  ) {
    if (request.user.role !== 'CUSTOMER') {
      throw new ForbiddenException('Only customers can request refunds');
    }

    return this.refundsService.request(
      request.user.sub,
      dto.paymentId,
      dto.reason,
    );
  }

  @Get()
  @UseGuards(AccountSupportGuard)
  @ApiOperation({ summary: 'List refund requests (Support/Admin)' })
  @ApiQuery({ name: 'status', required: false, enum: RefundStatus })
  @ApiOkResponse({ description: 'Refund requests, newest first' })
  @ApiForbiddenResponse({ description: 'Support or admin access required' })
  list(
    @Query('status', new ParseEnumPipe(RefundStatus, { optional: true }))
    status?: RefundStatus,
  ) {
    return this.refundsService.list(status);
  }

  @Patch(':id/approve')
  @UseGuards(AccountSupportGuard)
  @ApiOperation({ summary: 'Approve a refund and return the money' })
  @ApiOkResponse({ description: 'Refund approved' })
  @ApiForbiddenResponse({ description: 'Support or admin access required' })
  @ApiConflictResponse({ description: 'The request is not pending' })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: AccountActionDto,
  ) {
    return this.refundsService.decide(
      id,
      request.user.sub,
      'APPROVED',
      dto.reason,
    );
  }

  @Patch(':id/reject')
  @UseGuards(AccountSupportGuard)
  @ApiOperation({ summary: 'Reject a refund request' })
  @ApiOkResponse({ description: 'Refund rejected' })
  @ApiForbiddenResponse({ description: 'Support or admin access required' })
  @ApiConflictResponse({ description: 'The request is not pending' })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: AccountActionDto,
  ) {
    return this.refundsService.decide(
      id,
      request.user.sub,
      'REJECTED',
      dto.reason,
    );
  }
}
