
import {
  BadRequestException,
} from '@nestjs/common';

import { DataSource, EntityManager } from 'typeorm';
import { ConfigurationService } from './configuration.service';

describe('ConfigurationService', () => {
  let service: ConfigurationService;
  let mockQuery: jest.Mock;

  const actorId = '2b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99';
  const serviceId = '3b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99';

  const settings = [
    { setting_key: 'payment.min_amount', setting_value: '5.00' },
    { setting_key: 'payment.max_amount', setting_value: '10000.00' },
    { setting_key: 'daily_limit.basic', setting_value: '5000.00' },
    { setting_key: 'daily_limit.verified', setting_value: '30000.00' },
    { setting_key: 'velocity.max_payments', setting_value: '5' },
    { setting_key: 'velocity.window_seconds', setting_value: '60' },
    { setting_key: 'velocity.block_minutes', setting_value: '10' },
    { setting_key: 'commission.rate_percent', setting_value: '40' },
  ];

  beforeEach(() => {
    mockQuery = jest.fn();

    const manager = {
      query: mockQuery,
    } as unknown as EntityManager;

    const mockDataSource = {
      transaction: jest.fn(
        async (
          callback: (manager: EntityManager) => Promise<unknown>,
        ) => callback(manager),
      ),
    } as unknown as DataSource;

    service = new ConfigurationService(mockDataSource);
  });

  it('should update payment settings and write an audit record', async () => {
    mockQuery
      .mockResolvedValueOnce(settings)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const result = await service.updatePaymentSettings(
      {
        minPaymentAmount: '6.00',
        reason: 'Management approved new minimum',
      },
      actorId,
    );

    expect(result.message).toBe(
      'Payment settings updated successfully',
    );

    expect(result.settings['payment.min_amount']).toBe('6.00');

    expect(mockQuery).toHaveBeenCalledTimes(3);

    expect(mockQuery.mock.calls[1][0]).toContain(
      'UPDATE config_settings',
    );

    expect(mockQuery.mock.calls[2][0]).toContain(
      'INSERT INTO audit_log',
    );
  });

  it('should reject a maximum payment amount below the minimum', async () => {
    mockQuery.mockResolvedValueOnce(settings);

    await expect(
      service.updatePaymentSettings(
        {
          maxPaymentAmount: '4.00',
          reason: 'Management approved new maximum',
        },
        actorId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('should reject an empty payment settings update', async () => {
    await expect(
      service.updatePaymentSettings(
        {
          reason: 'Management requested an update',
        },
        actorId,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('should update a fixed fee rule and write an audit record', async () => {
    mockQuery
      .mockResolvedValueOnce([{ id: serviceId }])
      .mockResolvedValueOnce([
        {
          service_id: serviceId,
          strategy: 'FIXED',
          fixed_amount: '3.00',
        },
      ])
      .mockResolvedValueOnce([]);

    const result = await service.updateFeeRule(
      serviceId,
      actorId,
      {
        strategy: 'FIXED',
        fixedAmount: '3.00',
        reason: 'Management approved new fee',
      },
    );

    expect(result.message).toBe('Fee rule updated successfully');
    expect(result.feeRule.strategy).toBe('FIXED');

    expect(mockQuery).toHaveBeenCalledTimes(3);

    expect(mockQuery.mock.calls[1][0]).toContain(
      'ON CONFLICT (service_id)',
    );

    expect(mockQuery.mock.calls[2][0]).toContain(
      'INSERT INTO audit_log',
    );
  });

  it('should reject fixed fee updates without fixedAmount', async () => {
    await expect(
      service.updateFeeRule(
        serviceId,
        actorId,
        {
          strategy: 'FIXED',
          reason: 'Management approved new fee',
        },
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('should reject a fee rule for a nonexistent service', async () => {
    mockQuery.mockResolvedValueOnce([]);

    await expect(
      service.updateFeeRule(
        serviceId,
        actorId,
        {
          strategy: 'FIXED',
          fixedAmount: '3.00',
          reason: 'Management approved new fee',
        },
      ),
    ).rejects.toThrow('Service not found');
  });
});

