
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { IntegrationModule } from '../integration/integration.module';
import { BillerController } from './biller.controller';
import { BillerService } from './biller.service';
import { BillerAdminGuard } from './guards/biller-admin.guard';

@Module({
  imports: [AuthModule, TypeOrmModule, IntegrationModule],
  controllers: [BillerController],
  providers: [BillerService, BillerAdminGuard],
  exports: [BillerService],
})
export class BillerModule {}
