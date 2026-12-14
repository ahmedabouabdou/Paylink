
import { DataSource } from 'typeorm';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let dataSource: DataSource;
  let manager: {
    query: jest.Mock;
  };

  beforeEach(() => {
    manager = {
      query: jest.fn(),
    };

    dataSource = {
      query: jest.fn(),
      transaction: jest.fn(async (callback: (manager: any) => Promise<any>) => {
        return callback(manager);
      }),
    } as unknown as DataSource;

    service = new NotificationsService(dataSource);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('createNotification', () => {
    it('should create a notification with PENDING status', async () => {
      const notification = {
        id: 'notification-1',
        account_id: 'account-1',
        payment_id: 'payment-1',
        channel: 'SMS',
        recipient: '01000000000',
        template_key: 'PAYMENT_SUCCESS',
        message: 'Payment completed',
        status: 'PENDING',
        attempts: 0,
        max_attempts: 3,
      };

      (dataSource.query as jest.Mock).mockResolvedValue([notification]);

      const result = await service.createNotification({
        accountId: 'account-1',
        paymentId: 'payment-1',
        channel: 'SMS',
        recipient: '01000000000',
        templateKey: 'PAYMENT_SUCCESS',
        message: 'Payment completed',
      });

      expect(result).toEqual(notification);
      expect(dataSource.query).toHaveBeenCalledTimes(1);
      expect(dataSource.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO notifications'),
        [
          'account-1',
          'payment-1',
          'SMS',
          '01000000000',
          'PAYMENT_SUCCESS',
          'Payment completed',
        ],
      );
    });
  });

  describe('processDueNotifications', () => {
    it('should send a pending notification successfully', async () => {
      const notification = {
        id: 'notification-1',
        account_id: 'account-1',
        payment_id: 'payment-1',
        channel: 'SMS',
        recipient: '01000000000',
        template_key: 'PAYMENT_SUCCESS',
        message: 'Payment completed',
        status: 'PENDING',
        attempts: 0,
        max_attempts: 3,
      };

      manager.query
        .mockResolvedValueOnce([notification])
        .mockResolvedValueOnce([]);

      const provider = (service as any).provider;

      jest.spyOn(provider, 'send').mockResolvedValue(undefined);

      const result = await service.processDueNotifications();

      expect(result).toBe(1);
      expect(provider.send).toHaveBeenCalledWith(
        'SMS',
        '01000000000',
        'Payment completed',
      );
      expect(manager.query).toHaveBeenCalledTimes(2);
    });

    it('should mark a notification as FAILED when delivery fails', async () => {
      const notification = {
        id: 'notification-2',
        account_id: 'account-1',
        payment_id: 'payment-1',
        channel: 'SMS',
        recipient: '01000000000',
        template_key: 'PAYMENT_SUCCESS',
        message: 'Payment completed',
        status: 'PENDING',
        attempts: 0,
        max_attempts: 3,
      };

      manager.query
        .mockResolvedValueOnce([notification])
        .mockResolvedValueOnce([]);

      const provider = (service as any).provider;

      jest
        .spyOn(provider, 'send')
        .mockRejectedValue(new Error('SMS provider unavailable'));

      const result = await service.processDueNotifications();

      expect(result).toBe(1);

      expect(manager.query).toHaveBeenLastCalledWith(
        expect.stringContaining('UPDATE notifications'),
        [
          'notification-2',
          'FAILED',
          1,
          'SMS provider unavailable',
          1,
        ],
      );
    });

    it('should mark a notification as UNDELIVERED after its final attempt', async () => {
      const notification = {
        id: 'notification-3',
        account_id: 'account-1',
        payment_id: 'payment-1',
        channel: 'SMS',
        recipient: '01000000000',
        template_key: 'PAYMENT_SUCCESS',
        message: 'Payment completed',
        status: 'FAILED',
        attempts: 2,
        max_attempts: 3,
      };

      manager.query
        .mockResolvedValueOnce([notification])
        .mockResolvedValueOnce([]);

      const provider = (service as any).provider;

      jest
        .spyOn(provider, 'send')
        .mockRejectedValue(new Error('SMS provider unavailable'));

      const result = await service.processDueNotifications();

      expect(result).toBe(1);

      expect(manager.query).toHaveBeenLastCalledWith(
        expect.stringContaining('UPDATE notifications'),
        [
          'notification-3',
          'UNDELIVERED',
          3,
          'SMS provider unavailable',
          5,
        ],
      );
    });

    it('should return zero when there are no due notifications', async () => {
      manager.query.mockResolvedValueOnce([]);

      const result = await service.processDueNotifications();

      expect(result).toBe(0);
      expect(manager.query).toHaveBeenCalledTimes(1);
    });
  });
});
