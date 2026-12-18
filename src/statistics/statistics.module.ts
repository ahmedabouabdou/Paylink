import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { BillerAdminGuard } from '../biller/guards/biller-admin.guard';
import { StatisticsController } from './statistics.controller';
import { StatisticsService } from './statistics.service';

@Module({
  imports: [AuthModule],
  controllers: [StatisticsController],
  providers: [StatisticsService, BillerAdminGuard],
})
export class StatisticsModule {}
