import { NestFactory } from '@nestjs/core';

import { rabbitConsumer } from './outbox/events';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  const app = await NestFactory.create(WorkerModule);
  app.enableShutdownHooks();
  app.connectMicroservice(rabbitConsumer());
  await app.startAllMicroservices();
  // Only the health check is served here.
  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
}

bootstrap();
