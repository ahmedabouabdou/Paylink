import { rabbitOptions } from '../src/outbox/events';
import { RabbitConsumer, RabbitPublisher } from '../src/outbox/rabbit';

// The exact error when RabbitMQ stops while a channel is being set up. Without
// a listener, Node.js ends the whole process.
const channelEnded = new Error('Channel ended, no reply will be forthcoming');

type Channel = { emit(event: string, error: Error): boolean };
type Connection = {
  createChannel(options: object): Channel;
  close(): Promise<void>;
};

describe('RabbitMQ connection lost during channel setup', () => {
  it.each([
    ['publisher', () => new RabbitPublisher(rabbitOptions())],
    ['consumer', () => new RabbitConsumer(rabbitOptions())],
  ])('does not stop the %s process', async (_, create) => {
    const connection = create().createClient() as unknown as Connection;
    const channel = connection.createChannel({ json: false });

    try {
      expect(() => channel.emit('error', channelEnded)).not.toThrow();
    } finally {
      await connection.close();
    }
  });
});
