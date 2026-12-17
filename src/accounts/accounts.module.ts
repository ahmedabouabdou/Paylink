
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';

import { AccountsController } from './accounts.controller';
import { AccountManagementService } from './account-management.service';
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
  ],
})
export class AccountsModule {}
