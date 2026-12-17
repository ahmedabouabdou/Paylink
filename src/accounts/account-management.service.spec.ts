
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { DataSource, EntityManager } from 'typeorm';
import { AccountManagementService } from './account-management.service';

describe('AccountManagementService', () => {
  let service: AccountManagementService;
  let managerQuery: jest.Mock;

  const targetId = '1b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99';
  const actorId = '2b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99';

  const customer = {
    id: targetId,
    full_name: 'Test Customer',
    phone: '01000000000',
    role: 'CUSTOMER',
    status: 'ACTIVE' as const,
    blocked_until: null,
  };

  beforeEach(() => {
    managerQuery = jest.fn();

    const manager = {
      query: managerQuery,
    } as unknown as EntityManager;

    const mockDataSource = {
      transaction: jest.fn(
        async (
          callback: (manager: EntityManager) => Promise<unknown>,
        ) => callback(manager),
      ),
    } as unknown as DataSource;

    service = new AccountManagementService(mockDataSource);
  });

  it('should block an active customer and write an audit record', async () => {
    const blockedCustomer = {
      ...customer,
      status: 'BLOCKED' as const,
    };

    managerQuery
      .mockResolvedValueOnce([customer])
      .mockResolvedValueOnce([blockedCustomer])
      .mockResolvedValueOnce([]);

    const result = await service.blockAccount(
      targetId,
      actorId,
      'Suspicious account activity',
    );

    expect(result.message).toBe('Account blocked successfully');
    expect(result.account.status).toBe('BLOCKED');
    expect(managerQuery).toHaveBeenCalledTimes(3);
    expect(managerQuery.mock.calls[2][0]).toContain('audit_log');
  });

  it('should unblock a blocked customer and write an audit record', async () => {
    const blockedCustomer = {
      ...customer,
      status: 'BLOCKED' as const,
    };

    managerQuery
      .mockResolvedValueOnce([blockedCustomer])
      .mockResolvedValueOnce([customer])
      .mockResolvedValueOnce([]);

    const result = await service.unblockAccount(
      targetId,
      actorId,
      'Support review completed',
    );

    expect(result.message).toBe('Account unblocked successfully');
    expect(result.account.status).toBe('ACTIVE');
    expect(managerQuery).toHaveBeenCalledTimes(3);
  });

  it('should reject an account that does not exist', async () => {
    managerQuery.mockResolvedValueOnce([]);

    await expect(
      service.blockAccount(targetId, actorId, 'Suspicious activity'),
    ).rejects.toThrow(NotFoundException);
  });

  it('should not allow support accounts to be blocked', async () => {
    managerQuery.mockResolvedValueOnce([
      {
        ...customer,
        role: 'SUPPORT',
      },
    ]);

    await expect(
      service.blockAccount(targetId, actorId, 'Suspicious activity'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should not allow an operator to block their own account', async () => {
    managerQuery.mockResolvedValueOnce([customer]);

    await expect(
      service.blockAccount(targetId, targetId, 'Suspicious activity'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('should reject a reason shorter than five characters', async () => {
    await expect(
      service.blockAccount(targetId, actorId, 'Bad'),
    ).rejects.toThrow(BadRequestException);

    expect(managerQuery).not.toHaveBeenCalled();
  });
});
