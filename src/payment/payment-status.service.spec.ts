
import {
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';

import { PaymentStatusService } from './payment-status.service';
import { WalletService } from '../wallet/wallet.service';

describe('PaymentStatusService', () => {
  let service: PaymentStatusService;
  let manager: { query: jest.Mock };
  let dataSource: { transaction: jest.Mock };

  let walletService: {
    captureHeldFunds: jest.Mock;
    releaseHeldFunds: jest.Mock;
    creditAgentCommission: jest.Mock;
  };

  const payment = {
    id: 'payment-123',
    wallet_id: 'wallet-123',
    total_amount: '100.00',
    fee_amount: '2.50',
    agent_account_id: null as string | null,
    status: 'SentToBiller',
  };

  beforeEach(async () => {
    manager = {
      query: jest.fn(),
    };

    dataSource = {
      transaction: jest.fn(
        async (
          callback: (manager: EntityManager) => Promise<unknown>,
        ) => callback(manager as unknown as EntityManager),
      ),
    };

    walletService = {
      captureHeldFunds: jest.fn().mockResolvedValue(undefined),
      releaseHeldFunds: jest.fn().mockResolvedValue(undefined),
      creditAgentCommission: jest.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        PaymentStatusService,
        {
          provide: DataSource,
          useValue: dataSource,
        },
        {
          provide: WalletService,
          useValue: walletService,
        },
      ],
    }).compile();

    service = moduleRef.get(PaymentStatusService);
  });

  it('throws when the payment does not exist', async () => {
    manager.query.mockResolvedValueOnce([]);

    await expect(
      service.completePayment('missing-payment'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('keeps funds held when payment becomes Unknown', async () => {
    manager.query
      .mockResolvedValueOnce([payment])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const result = await service.markUnknown(
      payment.id,
      'Biller timed out',
    );

    expect(result.status).toBe('Unknown');

    expect(walletService.captureHeldFunds)
      .not.toHaveBeenCalled();

    expect(walletService.releaseHeldFunds)
      .not.toHaveBeenCalled();
  });

  it('captures held funds when the biller confirms payment', async () => {
    manager.query
      .mockResolvedValueOnce([payment])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const result = await service.completePayment(
      payment.id,
      'BILLER-REF-123',
    );

    expect(result.status).toBe('Completed');

    expect(walletService.captureHeldFunds)
      .toHaveBeenCalledWith(
        expect.anything(),
        payment.wallet_id,
        payment.id,
        payment.total_amount,
      );

    expect(walletService.creditAgentCommission)
      .not.toHaveBeenCalled();
  });

  it('credits 40% commission to the agent after successful payment', async () => {
    const agentPayment = {
      ...payment,
      agent_account_id: 'agent-123',
    };

    manager.query
      .mockResolvedValueOnce([agentPayment])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const result = await service.completePayment(
      payment.id,
      'BILLER-REF-123',
    );

    expect(result.status).toBe('Completed');

    expect(walletService.captureHeldFunds)
      .toHaveBeenCalledTimes(1);

    expect(walletService.creditAgentCommission)
      .toHaveBeenCalledWith(
        expect.anything(),
        'agent-123',
        payment.id,
        '1.00',
      );
  });

  it('does not credit commission for a customer payment', async () => {
    manager.query
      .mockResolvedValueOnce([payment])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    await service.completePayment(payment.id);

    expect(walletService.creditAgentCommission)
      .not.toHaveBeenCalled();
  });

  it('releases held funds when a failed payment is refunded', async () => {
    manager.query
      .mockResolvedValueOnce([
        { ...payment, status: 'Failed' },
      ])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const result = await service.refundFailedPayment(
      payment.id,
    );

    expect(result.status).toBe('Refunded');

    expect(walletService.releaseHeldFunds)
      .toHaveBeenCalledWith(
        expect.anything(),
        payment.wallet_id,
        payment.id,
        payment.total_amount,
        'Failed payment funds released',
      );
  });

  it('does not create duplicate charges for repeated completion', async () => {
    manager.query.mockResolvedValueOnce([
      { ...payment, status: 'Completed' },
    ]);

    const result = await service.completePayment(payment.id);

    expect(result.status).toBe('Completed');
    expect(result.message).toBe(
      'Payment already has this status',
    );

    expect(walletService.captureHeldFunds)
      .not.toHaveBeenCalled();

    expect(walletService.creditAgentCommission)
      .not.toHaveBeenCalled();

    expect(manager.query).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid status transition', async () => {
    manager.query.mockResolvedValueOnce([
      { ...payment, status: 'Initiated' },
    ]);

    await expect(
      service.completePayment(payment.id),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(walletService.captureHeldFunds)
      .not.toHaveBeenCalled();
  });
});
