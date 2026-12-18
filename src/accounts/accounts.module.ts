
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';

import { AccountsController } from './accounts.controller';
import { AccountManagementService } from './account-management.service';
import { BillerAdminGuard } from '../biller/guards/biller-admin.guard';
import { StaffService } from './staff.service';
import { AccountSupportGuard } from './account-support.guard';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule,
  ],
  controllers: [
    AccountsController,
  ],
  providers: [
    AccountManagementService,
    AccountSupportGuard,
    BillerAdminGuard,
    StaffService,
  ],
})
export class AccountsModule {}
