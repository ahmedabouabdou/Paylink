
import { createHash } from 'crypto';

import {
  ConflictException,
} from '@nestjs/common';

import { DataSource } from 'typeorm';

import { PaymentService } from './payment.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { FeeCalculatorService } from './fee-calculator.service';
import { WalletService } from '../wallet/wallet.service';
import { BillerSubmissionService } from './biller-submission.service';
import { centsToMoney, moneyToCents } from './fees/money';

describe('PaymentService - Duplicate Payment (Hard Case 1)', () => {
  let service: PaymentService;
  let mockQuery: jest.Mock;
  let mockHoldFunds: jest.Mock;
  let mockSubmitPayment: jest.Mock;

  const requester = {
    accountId: '550e8400-e29b-41d4-a716-446655440002',
    role: 'CUSTOMER',
  };

  const paymentDto: CreatePaymentDto = {
    billerId: '550e8400-e29b-41d4-a716-446655440000',
    serviceId: '550e8400-e29b-41d4-a716-446655440001',
    billAmount: '150.50',
    customerInput: {
      accountNumber: '1234567890',
    },
  };

  const idempotencyKey = 'duplicate-payment-test-001';

  const originalResponse = {
    paymentId: 'payment-test-001',
    reference: 'PL-TEST-001',
    status: 'Completed',
    billAmount: '150.50',
    feeAmount: '2.50',
    totalAmount: '153.00',
    message: 'Payment completed successfully',
  };

  function calculateRequestHash(
    dto: CreatePaymentDto,
  ): string {
    const normalizedAmount = centsToMoney(
      moneyToCents(dto.billAmount),
    );

    const normalizedInput = Object.fromEntries(
      Object.entries(dto.customerInput || {}).sort(
        ([keyA], [keyB]) => keyA.localeCompare(keyB),
      ),
    );

    return createHash('sha256')
      .update(
        JSON.stringify({
          customerAccountId: requester.accountId,
          billerId: dto.billerId,
          serviceId: dto.serviceId,
          billAmount: normalizedAmount,
          customerInput: normalizedInput,
        }),
      )
      .digest('hex');
  }

  beforeEach(() => {
    mockQuery = jest.fn();
    mockHoldFunds = jest.fn();
    mockSubmitPayment = jest.fn();

    const mockDataSource = {
      query: mockQuery,
    } as unknown as DataSource;

    const mockFeeCalculator = {
      calculateFee: jest.fn(),
    } as unknown as FeeCalculatorService;

    const mockWalletService = {
      holdFunds: mockHoldFunds,
    } as unknown as WalletService;

    const mockBillerSubmissionService = {
      submitPayment: mockSubmitPayment,
    } as unknown as BillerSubmissionService;

    service = new PaymentService(
      mockDataSource,
      mockFeeCalculator,
      mockWalletService,
      mockBillerSubmissionService,
    );
  });

  it('should return the original result when the same payment is requested twice', async () => {
    const savedRecord = {
      request_hash: calculateRequestHash(paymentDto),
      response_body: originalResponse,
    };

    mockQuery
  .mockResolvedValueOnce([savedRecord])
  .mockResolvedValueOnce([{ status: 'Completed' }])
  .mockResolvedValueOnce([savedRecord])
  .mockResolvedValueOnce([{ status: 'Completed' }]);

    const firstResult = await service.createPayment(
      requester,
      paymentDto,
      idempotencyKey,
    );

    const secondResult = await service.createPayment(
      requester,
      paymentDto,
      idempotencyKey,
    );

    expect(firstResult).toEqual(originalResponse);
    expect(secondResult).toEqual(firstResult);

    expect(mockQuery).toHaveBeenCalledTimes(4);

    // A completed payment must not hold funds again.
    expect(mockHoldFunds).not.toHaveBeenCalled();

    // A completed payment must not be submitted again.
    expect(mockSubmitPayment).not.toHaveBeenCalled();
  });

  it('should reject the same idempotency key with different payment details', async () => {
    const savedRecord = {
      request_hash: calculateRequestHash(paymentDto),
      response_body: originalResponse,
    };

    mockQuery.mockResolvedValueOnce([savedRecord]);

    const differentPayment: CreatePaymentDto = {
      ...paymentDto,
      billAmount: '200.00',
    };

    await expect(
      service.createPayment(
        requester,
        differentPayment,
        idempotencyKey,
      ),
    ).rejects.toThrow(ConflictException);

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockHoldFunds).not.toHaveBeenCalled();
    expect(mockSubmitPayment).not.toHaveBeenCalled();
  });

  it('should reject a duplicate request while the original request is processing', async () => {
    const processingRecord = {
      request_hash: calculateRequestHash(paymentDto),
      response_body: null,
    };

    mockQuery.mockResolvedValueOnce([processingRecord]);

    await expect(
      service.createPayment(
        requester,
        paymentDto,
        idempotencyKey,
      ),
    ).rejects.toThrow(
      'This payment request is already being processed',
    );

    expect(mockHoldFunds).not.toHaveBeenCalled();
    expect(mockSubmitPayment).not.toHaveBeenCalled();
  });
});
