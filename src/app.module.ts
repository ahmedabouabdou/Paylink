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
import { RefundsModule } from "./refunds/refunds.module";
import { StatisticsModule } from "./statistics/statistics.module";
import { OutboxModule } from "./outbox/outbox.module";

import { databaseOptions } from "./database/database.options";

@Module({
  imports: [
    TypeOrmModule.forRoot(databaseOptions(true)),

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
    RefundsModule,
    StatisticsModule,
  ],
})
export class AppModule {}
