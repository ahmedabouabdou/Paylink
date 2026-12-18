
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiQuery,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WalletService } from './wallet.service';
import { TopUpDto } from './dto/top-up.dto';

type AuthenticatedRequest = {
  user: {
    sub: string;
    role: string;
  };
};

@ApiTags('Wallet')
@ApiBearerAuth('JWT-auth')
@Controller('wallet')
@UseGuards(JwtAuthGuard)
export class WalletController {
  constructor(
    private readonly walletService: WalletService,
  ) {}

  private validateWalletRole(request: AuthenticatedRequest) {
    if (!['CUSTOMER', 'AGENT'].includes(request.user.role)) {
      throw new ForbiddenException(
        'Only customers and agents can access wallet operations',
      );
    }
  }

  @Get('balance')
  @ApiOperation({ summary: 'Get current wallet balance' })
  @ApiOkResponse({ description: 'Wallet balance returned successfully' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
  @ApiForbiddenResponse({ description: 'Unsupported account role' })
  getBalance(@Req() request: AuthenticatedRequest) {
    this.validateWalletRole(request);

    return this.walletService.getBalance(request.user.sub);
  }

  @Get('transactions')
  @ApiOperation({
    summary: 'Get wallet transaction history',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: 50,
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    type: Number,
    example: 0,
  })
  @ApiOkResponse({
    description: 'Wallet transaction history returned successfully',
  })
  @ApiBadRequestResponse({
    description: 'Invalid pagination parameters',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing or invalid JWT',
  })
  @ApiForbiddenResponse({
    description: 'Unsupported account role',
  })
  getTransactionHistory(
    @Req() request: AuthenticatedRequest,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    this.validateWalletRole(request);

    return this.walletService.getTransactionHistory(
      request.user.sub,
      limit,
      offset,
    );
  }


  @Post('top-up')
  @ApiOperation({ summary: 'Top up the wallet' })
  @ApiHeader({
    name: 'idempotency-key',
    required: true,
    description: 'Unique key to prevent duplicate top-up requests (maximum 150 characters)',
  })
  @ApiCreatedResponse({ description: 'Wallet topped up successfully' })
  @ApiBadRequestResponse({
    description: 'Invalid amount or missing/invalid idempotency key',
  })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
  @ApiForbiddenResponse({ description: 'Unsupported account role' })
  topUp(
    @Req() request: AuthenticatedRequest,
    @Body() dto: TopUpDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    this.validateWalletRole(request);

    if (
      !idempotencyKey ||
      !idempotencyKey.trim() ||
      idempotencyKey.trim().length > 150
    ) {
      throw new BadRequestException(
        'A valid Idempotency-Key header is required (maximum 150 characters)',
      );
    }

    return this.walletService.topUp(
      request.user.sub,
      dto.amount,
      idempotencyKey.trim(),
    );
  }

  @Post('customers/:customerAccountId/cash-top-up')
  @ApiOperation({ summary: 'Top up a customer who pays cash (Agent only)' })
  @ApiHeader({ name: 'idempotency-key', required: true })
  @ApiCreatedResponse({ description: 'Cash top-up completed' })
  @ApiBadRequestResponse({ description: 'Invalid amount or missing key' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid JWT' })
  @ApiForbiddenResponse({ description: 'Agent access required' })
  cashTopUp(
    @Req() request: AuthenticatedRequest,
    @Param('customerAccountId', ParseUUIDPipe) customerAccountId: string,
    @Body() dto: TopUpDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const key = idempotencyKey?.trim();

    if (!key || key.length > 150) {
      throw new BadRequestException(
        'A valid Idempotency-Key header is required (maximum 150 characters)',
      );
    }

    if (request.user.role !== 'AGENT') {
      throw new ForbiddenException('Only agents can accept cash');
    }

    return this.walletService.cashTopUp(
      request.user.sub,
      customerAccountId,
      dto.amount,
      key,
    );
  }
}
