import { Logger } from '@nestjs/common';
import { ClientRMQ, ServerRMQ } from '@nestjs/microservices';

type Channel = {
  on(event: 'error', listener: (error: Error) => void): unknown;
};
type Connection = { createChannel(options: unknown): Channel };

/**
 * When the broker goes away while a channel is being set up, the channel emits
 * "error". NestJS does not listen to it, and Node.js stops a process on an
 * unhandled "error" event. The channel is set up again at the next connection,
 * so logging is enough.
 */
function guardChannels<T>(client: T, logger: Logger): T {
  const connection = client as Connection;
  const createChannel = connection.createChannel.bind(connection);

  connection.createChannel = (options) => {
    const channel = createChannel(options);
    channel.on('error', (error) =>
      logger.warn(`RabbitMQ channel was not set up: ${error.message}`),
    );
    return channel;
  };

  return client;
}

export class RabbitPublisher extends ClientRMQ {
  override createClient() {
    return guardChannels(super.createClient(), new Logger(RabbitPublisher.name));
  }
}

export class RabbitConsumer extends ServerRMQ {
  override createClient<T = unknown>(): T {
    return guardChannels(
      super.createClient<T>(),
      new Logger(RabbitConsumer.name),
    );
  }
}
