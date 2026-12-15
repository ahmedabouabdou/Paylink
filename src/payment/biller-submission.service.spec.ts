
import { DataSource } from 'typeorm';
import { NotFoundException } from '@nestjs/common';

import { BillerSubmissionService } from './biller-submission.service';
import { BillerAdapterFactory } from '../integration/services/biller-adapter.factory';
import { PaymentStatusService } from './payment-status.service';

import {
  BillerAdapter,
  BillerPaymentRequest,
} from '../integration/interfaces/biller-adapter.interface';

describe('BillerSubmissionService', () => {
  let service: BillerSubmissionService;

  const queryMock = jest.fn();

  const submitPaymentMock = jest.fn();

  const getAdapterMock = jest.fn();

  const paymentStatusMock = {
    markSentToBiller: jest.fn(),
    markUnknown: jest.fn(),
    completePayment: jest.fn(),
    failPayment: jest.fn(),
  };

  const dataSourceMock = {
    query: queryMock,
  } as unknown as DataSource;

  const adapterMock: Partial<BillerAdapter> = {
    submitPayment: submitPaymentMock,
  };

  const adapterFactoryMock = {
    getAdapter: getAdapterMock,
  };

  const request: BillerPaymentRequest = {
    paymentId: 'payment-123',
    paymentReference: 'PL-TEST123',
    billerId: 'biller-123',
    serviceId: 'service-123',
    amount: '100.00',
    customerInput: {
      meterNumber: '123456789',
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();

    // Simulate an existing queued submission job.
    queryMock.mockImplementation(
      async (sql: string) => {
        if (sql.includes('SELECT provider_code')) {
          return [
            {
              provider_code: 'ELECTROCO',
              status: 'QUEUED',
            },
          ];
        }

        if (
          sql.includes('UPDATE biller_submission_jobs') &&
          sql.includes("status = 'SUBMITTING'")
        ) {
          return [{ id: 'job-123' }];
        }

        if (
          sql.includes('SELECT status') &&
          sql.includes('FROM payments')
        ) {
          return [
            {
              status: 'SentToBiller',
            },
          ];
        }

        return [];
      },
    );

    getAdapterMock.mockReturnValue(
      adapterMock as BillerAdapter,
    );

    paymentStatusMock.markSentToBiller.mockResolvedValue({
      status: 'SentToBiller',
    });

    paymentStatusMock.markUnknown.mockResolvedValue({
      status: 'Unknown',
    });

    paymentStatusMock.completePayment.mockResolvedValue({
      paymentId: 'payment-123',
      status: 'Completed',
      message: 'Biller confirmed payment',
    });

    paymentStatusMock.failPayment.mockResolvedValue({
      paymentId: 'payment-123',
      status: 'Refunded',
      message: 'Payment failed and funds were refunded',
    });

    service = new BillerSubmissionService(
      dataSourceMock,
      adapterFactoryMock as unknown as BillerAdapterFactory,
      paymentStatusMock as unknown as PaymentStatusService,
    );
  });

  it('should complete payment when the biller confirms', async () => {
    submitPaymentMock.mockResolvedValue({
      status: 'COMPLETED',
      billerReference: 'ECO-123',
      response: {
        result: 'SUCCESS',
      },
    });

    const result = await service.submitPayment(request);

    expect(result.status).toBe('Completed');

    expect(getAdapterMock).toHaveBeenCalledWith(
      'ELECTROCO',
    );

    expect(paymentStatusMock.markSentToBiller)
      .toHaveBeenCalledWith('payment-123');

    expect(submitPaymentMock)
      .toHaveBeenCalledWith(request);

    expect(paymentStatusMock.completePayment)
      .toHaveBeenCalledWith(
        'payment-123',
        'ECO-123',
        { result: 'SUCCESS' },
      );

    expect(paymentStatusMock.failPayment)
      .not.toHaveBeenCalled();
  });

  it('should keep payment pending when TopUpNet accepts the request', async () => {
    submitPaymentMock.mockResolvedValue({
      status: 'PENDING',
      billerReference: 'TOPUP-123',
      message: 'Awaiting callback',
      response: {
        result: 'ACCEPTED',
      },
    });

    const result = await service.submitPayment(request);

    expect(result.status).toBe('SentToBiller');

    expect(result.providerStatus).toBe('PENDING');

    expect(paymentStatusMock.completePayment)
      .not.toHaveBeenCalled();

    expect(paymentStatusMock.failPayment)
      .not.toHaveBeenCalled();

    expect(paymentStatusMock.markUnknown)
      .not.toHaveBeenCalled();
  });

  it('should release held funds after a confirmed biller failure', async () => {
    submitPaymentMock.mockResolvedValue({
      status: 'FAILED',
      message: 'Invalid meter number',
      response: {
        errorCode: 'INVALID_ACCOUNT',
      },
    });

    const result = await service.submitPayment(request);

    expect(result.status).toBe('Refunded');

    expect(paymentStatusMock.failPayment)
      .toHaveBeenCalledWith(
        'payment-123',
        'Invalid meter number',
        { errorCode: 'INVALID_ACCOUNT' },
      );

    expect(paymentStatusMock.completePayment)
      .not.toHaveBeenCalled();
  });

  it('should mark payment Unknown when the biller communication fails', async () => {
    submitPaymentMock.mockRejectedValue(
      new Error('Connection lost'),
    );

    const result = await service.submitPayment(request);

    expect(result.status).toBe('Unknown');

    expect(result.providerStatus).toBe('UNKNOWN');

    expect(paymentStatusMock.markUnknown)
      .toHaveBeenCalledWith(
        'payment-123',
        'Connection lost',
      );

    expect(paymentStatusMock.failPayment)
      .not.toHaveBeenCalled();

    expect(paymentStatusMock.completePayment)
      .not.toHaveBeenCalled();
  });

  it('should mark payment Unknown after the 10-second timeout', async () => {
    jest.useFakeTimers();

    try {
      submitPaymentMock.mockImplementation(
        () =>
          new Promise((resolve) => {
            setTimeout(
              () =>
                resolve({
                  status: 'COMPLETED',
                  billerReference: 'LATE-123',
                }),
              12_000,
            );
          }),
      );

      const submissionPromise =
        service.submitPayment(request);

      await jest.advanceTimersByTimeAsync(10_000);

      const result = await submissionPromise;

      expect(result.status).toBe('Unknown');

      expect(paymentStatusMock.markUnknown)
        .toHaveBeenCalledWith(
          'payment-123',
          'Biller request timed out after 10 seconds',
        );

      expect(paymentStatusMock.failPayment)
        .not.toHaveBeenCalled();

      // Allow the simulated late provider response to finish.
      await jest.advanceTimersByTimeAsync(2_000);
    } finally {
      jest.useRealTimers();
    }
  });

  it('should not send a duplicate biller request when the job is already claimed', async () => {
    queryMock.mockImplementation(
      async (sql: string) => {
        if (sql.includes('SELECT provider_code')) {
          return [
            {
              provider_code: 'ELECTROCO',
              status: 'SUBMITTING',
            },
          ];
        }

        if (
          sql.includes('UPDATE biller_submission_jobs') &&
          sql.includes("status = 'SUBMITTING'")
        ) {
          // Another request already claimed the job.
          return [];
        }

        if (
          sql.includes('SELECT status') &&
          sql.includes('FROM payments')
        ) {
          return [
            {
              status: 'SentToBiller',
            },
          ];
        }

        return [];
      },
    );

    const result = await service.submitPayment(request);

    expect(result.status).toBe('SentToBiller');

    expect(submitPaymentMock)
      .not.toHaveBeenCalled();

    expect(paymentStatusMock.markSentToBiller)
      .not.toHaveBeenCalled();
  });

  it('should throw NotFoundException if the submission job does not exist', async () => {
    queryMock.mockResolvedValueOnce([]);

    await expect(
      service.submitPayment(request),
    ).rejects.toThrow(NotFoundException);

    expect(submitPaymentMock)
      .not.toHaveBeenCalled();

    expect(paymentStatusMock.markSentToBiller)
      .not.toHaveBeenCalled();
  });
});
