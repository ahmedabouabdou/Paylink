import { TypeOrmModuleOptions } from '@nestjs/typeorm';

import { CreatePayLinkDatabase1797000000000 } from './migrations/1797000000000-CreatePayLinkDatabase';
import { AddAccountCredentials1797000001000 } from './migrations/1797000001000-AddAccountCredentials';
import { CreateBillerIntegrations1797000002000 } from './migrations/1797000002000-CreateBillerIntegrations';
import { CreateBillerSubmissionJobs1797000003000 } from './migrations/1797000003000-CreateBillerSubmissionJobs';
import { AddRequeryColumns1797000004000 } from './migrations/1797000004000-AddRequeryColumns';
import { AddFraudSettings1797000005000 } from './migrations/1797000005000-AddFraudSettings';
import { CreateOutboxEvents1797000006000 } from './migrations/1797000006000-CreateOutboxEvents';
import { CompletePhaseTwo1797000007000 } from './migrations/1797000007000-CompletePhaseTwo';

/** Only the API runs migrations. The worker starts after the API is healthy. */
export function databaseOptions(runMigrations: boolean): TypeOrmModuleOptions {
  return {
    type: 'postgres',
    url:
      process.env.DATABASE_URL ||
      'postgresql://paylink:change_me@localhost:5432/paylink',
    autoLoadEntities: true,
    synchronize: false,
    migrations: [
      CreatePayLinkDatabase1797000000000,
      AddAccountCredentials1797000001000,
      CreateBillerIntegrations1797000002000,
      CreateBillerSubmissionJobs1797000003000,
      AddRequeryColumns1797000004000,
      AddFraudSettings1797000005000,
      CreateOutboxEvents1797000006000,
      CompletePhaseTwo1797000007000,
    ],
    migrationsRun: runMigrations,
    retryAttempts: 10,
    retryDelay: 3000,
    poolSize: Number(process.env.DATABASE_POOL_SIZE ?? 20),
  };
}
