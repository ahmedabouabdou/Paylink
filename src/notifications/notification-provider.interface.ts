export type NotificationChannel = 'SMS' | 'EMAIL' | 'PUSH';

export interface NotificationProvider {
  send(
    channel: NotificationChannel,
    recipient: string,
    message: string,
  ): Promise<void>;
}