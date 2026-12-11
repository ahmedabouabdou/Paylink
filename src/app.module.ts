
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { WalletModule } from './wallet/wallet.module';

declare const process: {
  env: Record<string, string | undefined>;
};

import { CreatePayLinkDatabase1797000000000 }
  from './database/migrations/1797000000000-CreatePayLinkDatabase';

import { AddAccountCredentials1797000001000 }
  from './database/migrations/1797000001000-AddAccountCredentials';
@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',

      url:
        process.env.DATABASE_URL ||
        'postgresql://paylink:change_me@localhost:5432/paylink',

      autoLoadEntities: true,
      synchronize: false,

      migrations: [
        CreatePayLinkDatabase1797000000000,
        AddAccountCredentials1797000001000,
      ],

      migrationsRun: true,
      retryAttempts: 10,
      retryDelay: 3000,

    }),

    HealthModule,
    AuthModule,
    WalletModule,
  ],
})
export class AppModule { }
