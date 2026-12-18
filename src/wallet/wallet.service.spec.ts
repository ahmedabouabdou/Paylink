
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { WalletService } from './wallet.service';

describe('WalletService - getTransactionHistory', () => {
  let service: WalletService;
  let mockQuery: jest.Mock;

  const accountId = '1b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99';
  const walletId = '2b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99';

  beforeEach(() => {
    mockQuery = jest.fn();

    const mockDataSource = {
      query: mockQuery,
    } as unknown as DataSource;

    service = new WalletService(mockDataSource);
  });

  it('should return the wallet transaction history', async () => {
    mockQuery
      .mockResolvedValueOnce([
        {
          id: walletId,
          currency: 'EGP',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'transaction-1',
          payment_id: null,
          payment_reference: null,
          entry_type: 'TOPUP',
          bucket: 'AVAILABLE',
          amount: '500.00',
          reason: 'Development simulated wallet top-up',
          created_at: new Date('2026-12-17T10:00:00Z'),
        },
      ]);

    const result = await service.getTransactionHistory(accountId);

    expect(result.walletId).toBe(walletId);
    expect(result.currency).toBe('EGP');
    expect(result.pagination.limit).toBe(50);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].type).toBe('TOPUP');
    expect(result.transactions[0].amount).toBe('500.00');

    expect(mockQuery).toHaveBeenCalledTimes(2);
  });

  it('should throw NotFoundException when the wallet does not exist', async () => {
    mockQuery.mockResolvedValueOnce([]);

    await expect(
      service.getTransactionHistory(accountId),
    ).rejects.toThrow(NotFoundException);
  });

  it('should reject an invalid limit', async () => {
    await expect(
      service.getTransactionHistory(accountId, '150'),
    ).rejects.toThrow(BadRequestException);

    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('should reject an invalid offset', async () => {
    await expect(
      service.getTransactionHistory(accountId, '50', '-1'),
    ).rejects.toThrow(BadRequestException);

    expect(mockQuery).not.toHaveBeenCalled();
  });
});
