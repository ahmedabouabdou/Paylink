import {
  NotificationChannel,
  NotificationProvider,
} from './notification-provider.interface';

/**
 * Sends messages to the mock gateway in docker compose. Without a gateway URL
 * it writes to the console, which is enough for local development.
 */
export class MockNotificationProvider implements NotificationProvider {
  async send(
    channel: NotificationChannel,
    recipient: string,
    message: string,
  ): Promise<void> {
    const gateway = process.env.NOTIFICATION_GATEWAY_URL;

    if (!gateway) {
      console.log(`MOCK ${channel} to ${recipient}: ${message}`);
      return;
    }

    const response = await fetch(`${gateway}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, recipient, message }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      throw new Error(`${channel} provider returned HTTP ${response.status}`);
    }
  }
}
