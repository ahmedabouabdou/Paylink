
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { PaymentService } from './payment.service';
import { FeeCalculatorService } from './fee-calculator.service';
import { WalletService } from '../wallet/wallet.service';
import { BillerSubmissionService } from './biller-submission.service';

describe('PaymentService - findPaymentByReference', () => {
  let service: PaymentService;
  let mockQuery: jest.Mock;

  beforeEach(() => {
    mockQuery = jest.fn();

    service = new PaymentService(
      { query: mockQuery } as unknown as DataSource,
      {} as FeeCalculatorService,
      {} as WalletService,
      {} as BillerSubmissionService,
    );
  });

  it('should return payment details, status history and ledger entries', async () => {
    mockQuery
      .mockResolvedValueOnce([
        {
          id: 'payment-1',
          reference: 'PAY-2026-001',
          customer_account_id: 'customer-1',
          customer_name: 'Test Customer',
          customer_phone: '01000000000',
          wallet_id: 'wallet-1',
          biller_code: 'ELECTROCO',
          biller_name: 'ElectroCo',
          service_name: 'Electricity',
          agent_account_id: null,
          agent_name: null,
          customer_input: {},
          biller_reference: 'BILL-001',
          bill_amount: '350.00',
          fee_amount: '2.50',
          total_amount: '352.50',
          status: 'Completed',
          failure_reason: null,
          biller_response: {},
          created_at: new Date(),
          updated_at: new Date(),
          completed_at: new Date(),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'history-1',
          from_status: 'Initiated',
          to_status: 'FundsHeld',
          reason: 'Wallet funds held',
          created_at: new Date(),
        },
        {
          id: 'history-2',
          from_status: 'SentToBiller',
          to_status: 'Completed',
          reason: 'Biller confirmed payment',
          created_at: new Date(),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 'ledger-1',
          entry_type: 'CAPTURE',
          bucket: 'HELD',
          amount: '-352.50',
          reason: 'Payment captured',
          created_at: new Date(),
        },
      ]);

    const result = await service.findPaymentByReference('PAY-2026-001');

    expect(result.payment.reference).toBe('PAY-2026-001');
    expect(result.payment.status).toBe('Completed');
    expect(result.statusHistory).toHaveLength(2);
    expect(result.ledgerEntries).toHaveLength(1);
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  it('should throw NotFoundException when payment does not exist', async () => {
    mockQuery.mockResolvedValueOnce([]);

    await expect(
      service.findPaymentByReference('PAY-UNKNOWN'),
    ).rejects.toThrow(NotFoundException);

    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('should reject an empty payment reference', async () => {
    await expect(
      service.findPaymentByReference(' '),
    ).rejects.toThrow(BadRequestException);

    expect(mockQuery).not.toHaveBeenCalled();
  });
});
