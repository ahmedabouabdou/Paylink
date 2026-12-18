import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import {
  ClientProxy,
  ClientProxyFactory,
  Transport,
} from "@nestjs/microservices";
import { DataSource } from "typeorm";
import { firstValueFrom } from "rxjs";
import { Interval } from "@nestjs/schedule";
interface OutboxEvent {
  id: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts: number;
}

@Injectable()
export class OutboxPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxPublisher.name);
  private readonly client: ClientProxy;
  private isProcessing = false;

  constructor(private readonly dataSource: DataSource) {
    this.client = ClientProxyFactory.create({
      transport: Transport.RMQ,
      options: {
        urls: [
          process.env.RABBITMQ_URL ?? "amqp://paylink:change_me@localhost:5672",
        ],
        queue: "paylink_events",
        queueOptions: {
          durable: true,
        },
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.client.connect();
    this.logger.log("Outbox publisher connected to RabbitMQ");
  }

  onModuleDestroy(): void {
    this.client.close();
  }
  @Interval(5000)
  async publishPendingEvents(): Promise<void> {
    if (this.isProcessing) return;

    this.isProcessing = true;

    try {
      await this.dataSource.transaction(async (manager) => {
        const events: OutboxEvent[] = await manager.query(`
          SELECT id, event_type, payload, attempts
          FROM outbox_events
          WHERE status = 'PENDING'
            AND next_attempt_at <= NOW()
          ORDER BY created_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        `);

        const event = events[0];
        if (!event) return;

        try {
          await firstValueFrom(
            this.client.emit(event.event_type, event.payload),
          );

          await manager.query(
            `
            UPDATE outbox_events
            SET status = 'PUBLISHED',
                published_at = NOW(),
                last_error = NULL
            WHERE id = $1
            `,
            [event.id],
          );

          this.logger.log(`Published outbox event ${event.id}`);
        } catch (error) {
          const attempts = Number(event.attempts) + 1;
          const status = attempts >= 10 ? "FAILED" : "PENDING";
          const delayMs = Math.min(1000 * 2 ** attempts, 300000);
          const errorMessage =
            error instanceof Error ? error.message : String(error);

          await manager.query(
            `
            UPDATE outbox_events
            SET status = $2,
                attempts = $3,
                next_attempt_at = NOW() + ($4 * INTERVAL '1 millisecond'),
                last_error = $5
            WHERE id = $1
            `,
            [event.id, status, attempts, delayMs, errorMessage],
          );

          this.logger.error(
            `Failed to publish event ${event.id}. Attempt ${attempts}/10`,
            errorMessage,
          );
        }
      });
    } catch (error) {
      this.logger.error(
        "Outbox polling failed",
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.isProcessing = false;
    }
  }
}
