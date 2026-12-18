import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { ReconciliationController } from './reconciliation.controller';
import { RECONCILIATION_PROVIDERS } from './reconciliation.providers';

/** API side: upload settlement files and review the reports. */
@Module({
  imports: [AuthModule],
  controllers: [ReconciliationController],
  providers: RECONCILIATION_PROVIDERS,
})
export class ReconciliationModule {}
