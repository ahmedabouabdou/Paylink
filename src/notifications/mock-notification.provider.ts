import {
  NotificationChannel,
  NotificationProvider,
} from './notification-provider.interface';

export class MockNotificationProvider implements NotificationProvider {
  async send(
    channel: NotificationChannel,
    recipient: string,
    message: string,
  ): Promise<void> {
    console.log('-----------------------------------');
    console.log('MOCK NOTIFICATION SENT');
    console.log('Channel:', channel);
    console.log('Recipient:', recipient);
    console.log('Message:', message);
    console.log('-----------------------------------');
  }
}