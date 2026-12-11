
import {
  BadRequestException,
  Body,
  Controller,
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

  // Get wallet balance
  @Get('balance')
  getBalance(@Req() request: AuthenticatedRequest) {
    return this.walletService.getBalance(request.user.sub);
  }

  // Simulate adding money to the wallet
  @Post('top-up')
  topUp(
    @Req() request: AuthenticatedRequest,
    @Body() dto: TopUpDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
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
