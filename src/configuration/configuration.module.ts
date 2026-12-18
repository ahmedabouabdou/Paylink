
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { BillerAdminGuard } from '../biller/guards/biller-admin.guard';

import { ConfigurationController } from './configuration.controller';
import { ConfigurationService } from './configuration.service';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule,
  ],
  controllers: [
    ConfigurationController,
  ],
  providers: [
    ConfigurationService,
    BillerAdminGuard,
  ],
  exports: [
    ConfigurationService,
  ],
})
export class ConfigurationModule {}
