import cluster from 'node:cluster';

import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  configureApp(app);
  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}

/**
 * One JavaScript thread handles about 60 payments per second, so the API can
 * run as several processes that share the port. They keep no state in memory,
 * and every background job claims its rows in the database.
 */
function startProcesses(count: number) {
  let stopping = false;

  // The first process runs the migrations and creates the administrator. The
  // others start after it, so none of that happens twice.
  cluster.fork().once('listening', () => {
    for (let started = 1; started < count; started++) cluster.fork();
  });

  // A process that dies stops the container, and Docker restarts all of them.
  cluster.on('exit', () => {
    if (!stopping) {
      process.exitCode = 1;
      stop();
    }
  });

  const stop = () => {
    stopping = true;
    for (const worker of Object.values(cluster.workers ?? {})) {
      worker?.process.kill('SIGTERM');
    }
  };

  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

const processes = Number(process.env.WEB_CONCURRENCY ?? 1);

if (cluster.isPrimary && processes > 1) {
  startProcesses(processes);
} else {
  bootstrap();
}
