import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { WalletModule } from '../wallet/wallet.module';
import { RefundsController } from './refunds.controller';
import { RefundsService } from './refunds.service';

@Module({
  imports: [AuthModule, WalletModule],
  controllers: [RefundsController],
  providers: [RefundsService],
})
export class RefundsModule {}
