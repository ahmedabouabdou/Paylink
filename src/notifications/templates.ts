import { EventPayloads } from '../outbox/events';
import { NotificationChannel } from './notification-provider.interface';

export type NotificationEvent = Exclude<
  keyof EventPayloads,
  'SETTLEMENT_RECEIVED'
>;

type Templates = {
  [K in NotificationEvent]: (event: EventPayloads[K]) => string;
};

/** One message per event. Both channels carry the same text. */
export const TEMPLATES: Templates = {
  PAYMENT_COMPLETED: ({ reference, totalAmount }) =>
    `Your PayLink payment ${reference} of ${totalAmount} EGP has been completed successfully.`,
  PAYMENT_FAILED: ({ reference, totalAmount, reason }) =>
    `Your PayLink payment ${reference} has failed. Reason: ${reason}. ${totalAmount} EGP was returned to your wallet.`,
  REFUND_APPROVED: ({ reference, totalAmount }) =>
    `Your refund for PayLink payment ${reference} was approved. ${totalAmount} EGP was returned to your wallet.`,
};

export const PAYMENT_CHANNELS: NotificationChannel[] = ['SMS', 'PUSH'];
