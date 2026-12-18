import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { ScheduleModule } from "@nestjs/schedule";

import { HealthModule } from "./health/health.module";
import { AuthModule } from "./auth/auth.module";
import { WalletModule } from "./wallet/wallet.module";
import { PaymentModule } from "./payment/payment.module";
import { BillerModule } from "./biller/biller.module";
import { IntegrationModule } from "./integration/integration.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { ReconciliationModule } from "./reconciliation/reconciliation.module";
import { AccountsModule } from "./accounts/accounts.module";
import { ConfigurationModule } from "./configuration/configuration.module";
import { OutboxModule } from "./outbox/outbox.module";

import { CreatePayLinkDatabase1797000000000 } from "./database/migrations/1797000000000-CreatePayLinkDatabase";
import { AddAccountCredentials1797000001000 } from "./database/migrations/1797000001000-AddAccountCredentials";
import { CreateBillerIntegrations1797000002000 } from "./database/migrations/1797000002000-CreateBillerIntegrations";
import { CreateBillerSubmissionJobs1797000003000 } from "./database/migrations/1797000003000-CreateBillerSubmissionJobs";
import { AddRequeryColumns1797000004000 } from "./database/migrations/1797000004000-AddRequeryColumns";
import { AddFraudSettings1797000005000 } from "./database/migrations/1797000005000-AddFraudSettings";
import { CreateOutboxEvents1797000006000 } from "./database/migrations/1797000006000-CreateOutboxEvents";

declare const process: {
  env: Record<string, string | undefined>;
};

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: "postgres",
      url:
        process.env.DATABASE_URL ||
        "postgresql://paylink:change_me@localhost:5432/paylink",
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
      ],
      migrationsRun: true,
      retryAttempts: 10,
      retryDelay: 3000,
    }),

    HealthModule,
    AuthModule,
    WalletModule,
    PaymentModule,
    BillerModule,
    IntegrationModule,
    NotificationsModule,
    ReconciliationModule,
    AccountsModule,
    ConfigurationModule,
    ScheduleModule.forRoot(),
    OutboxModule,
  ],
})
export class AppModule {}
