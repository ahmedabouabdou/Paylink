
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WalletService } from './wallet.service';
import { TopUpDto } from './dto/top-up.dto';

type AuthenticatedRequest = {
  user: {
    sub: string;
    role: string;
  };
};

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
  getBalance(@Req() request: AuthenticatedRequest) {
    this.validateWalletRole(request);

    return this.walletService.getBalance(request.user.sub);
  }

  @Post('top-up')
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
}
