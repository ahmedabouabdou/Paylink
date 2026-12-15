
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';

import { DataSource, EntityManager } from 'typeorm';
import { createHash, randomUUID } from 'crypto';

import { CreatePaymentDto } from './dto/create-payment.dto';
import { FeeCalculatorService } from './fee-calculator.service';
import { WalletService } from '../wallet/wallet.service';
import { BillerSubmissionService } from './biller-submission.service';
import { BillerPaymentRequest } from '../integration/interfaces/biller-adapter.interface';

type PaymentRequester = {
  accountId: string;
  role: string;
};

type PaymentRequestDto = CreatePaymentDto & {
  customerAccountId?: string;
};

type WalletRow = {
  id: string;
  currency: string;
};

type ServiceRow = {
  id: string;
  min_amount: string;
  max_amount: string;
  service_active: boolean;
  biller_active: boolean;
  provider_code: string | null;
  integration_active: boolean | null;
};

type AccountRow = {
  id: string;
  role: string;
  verification_level: 'BASIC' | 'VERIFIED';
  status: 'ACTIVE' | 'BLOCKED';
  block_expired: boolean;
};

type ExistingIdempotencyRow = {
  request_hash: string;
  response_body: Record<string, unknown> | null;
};

function moneyToCents(amount: string): bigint {
  const [whole, fraction = ''] = amount.split('.');

  return (
    BigInt(whole) * 100n +
    BigInt(fraction.padEnd(2, '0'))
  );
}

function centsToMoney(cents: bigint): string {
  const whole = cents / 100n;
  const fraction = (cents % 100n)
    .toString()
    .padStart(2, '0');

  return `${whole}.${fraction}`;
}

@Injectable()
export class PaymentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly feeCalculator: FeeCalculatorService,
    private readonly walletService: WalletService,
    private readonly billerSubmissionService: BillerSubmissionService,
  ) {}

  private validatePaymentAmount(
    amount: string,
    service: ServiceRow,
  ): string {
    const amountCents = moneyToCents(amount);
    const minimumCents = moneyToCents(service.min_amount);
    const maximumCents = moneyToCents(service.max_amount);

    if (
      amountCents < 500n ||
      amountCents > 1000000n ||
      amountCents < minimumCents ||
      amountCents > maximumCents
    ) {
      throw new BadRequestException(
        'Payment amount is outside the permitted limits',
      );
    }

    return centsToMoney(amountCents);
  }

  private resolveCustomerAccount(
    requester: PaymentRequester,
    dto: PaymentRequestDto,
  ): string {
    if (requester.role === 'CUSTOMER') {
      if (dto.customerAccountId) {
        throw new BadRequestException(
          'Customers can only pay from their own account',
        );
      }

      return requester.accountId;
    }

    if (requester.role === 'AGENT') {
      if (!dto.customerAccountId) {
        throw new BadRequestException(
          'An agent must provide the customer account ID',
        );
      }

      return dto.customerAccountId;
    }

    throw new ForbiddenException(
      'Only customers and agents can create payments',
    );
  }

  private createRequestHash(
    dto: PaymentRequestDto,
    customerAccountId: string,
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
          customerAccountId,
          billerId: dto.billerId,
          serviceId: dto.serviceId,
          billAmount: normalizedAmount,
          customerInput: normalizedInput,
        }),
      )
      .digest('hex');
  }

  private async findExistingRequest(
    requesterAccountId: string,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<Record<string, unknown> | null> {
    const rows: ExistingIdempotencyRow[] =
      await this.dataSource.query(
        `
        SELECT request_hash, response_body
        FROM idempotency_records
        WHERE account_id = $1
          AND idempotency_key = $2
        `,
        [requesterAccountId, idempotencyKey],
      );

    if (rows.length === 0) {
      return null;
    }

    const existing = rows[0];

    if (existing.request_hash !== requestHash) {
      throw new ConflictException(
        'This Idempotency-Key was already used for a different payment request',
      );
    }

    if (!existing.response_body) {
      throw new ConflictException(
        'This payment request is already being processed',
      );
    }

    return existing.response_body;
  }

  private async lockAndValidateAccounts(
    manager: EntityManager,
    requester: PaymentRequester,
    customerAccountId: string,
  ): Promise<AccountRow> {
    const accountIds = [
      ...new Set([requester.accountId, customerAccountId]),
    ].sort();

    const accounts: AccountRow[] = await manager.query(
      `
      SELECT
        id,
        role,
        verification_level,
        status,
        (
          blocked_until IS NOT NULL
          AND blocked_until <= NOW()
        ) AS block_expired
      FROM accounts
      WHERE id = ANY($1::uuid[])
      ORDER BY id
      FOR UPDATE
      `,
      [accountIds],
    );

    const requesterAccount = accounts.find(
      (account) => account.id === requester.accountId,
    );

    const customerAccount = accounts.find(
      (account) => account.id === customerAccountId,
    );

    if (!requesterAccount) {
      throw new NotFoundException(
        'Requesting account was not found',
      );
    }

    if (!customerAccount) {
      throw new NotFoundException(
        'Customer account was not found',
      );
    }

    if (requesterAccount.role !== requester.role) {
      throw new ForbiddenException(
        'Account role does not match the authenticated role',
      );
    }

    if (
      requester.role === 'CUSTOMER' &&
      customerAccount.id !== requesterAccount.id
    ) {
      throw new ForbiddenException(
        'Customers can only pay from their own account',
      );
    }

    if (
      requester.role === 'AGENT' &&
      customerAccount.role !== 'CUSTOMER'
    ) {
      throw new BadRequestException(
        'The payment must belong to a customer account',
      );
    }

    for (const account of accounts) {
      if (account.status === 'BLOCKED') {
        if (!account.block_expired) {
          throw new ForbiddenException(
            'An account involved in this payment is temporarily blocked',
          );
        }

        await manager.query(
          `
          UPDATE accounts
          SET status = 'ACTIVE',
              blocked_until = NULL
          WHERE id = $1
          `,
          [account.id],
        );

        account.status = 'ACTIVE';
      }
    }

    if (
      requesterAccount.status !== 'ACTIVE' ||
      customerAccount.status !== 'ACTIVE'
    ) {
      throw new ForbiddenException(
        'An account involved in this payment is not active',
      );
    }

    return customerAccount;
  }

  private async saveRejectedPayment(
    manager: EntityManager,
    requesterAccountId: string,
    customerAccountId: string,
    idempotencyKey: string,
    wallet: WalletRow,
    dto: PaymentRequestDto,
    billAmount: string,
    feeAmount: string,
    totalAmount: string,
    reason: string,
    agentAccountId: string | null,
    extraResponse: Record<string, unknown> = {},
  ) {
    const paymentId = randomUUID();

    const reference = `PL-${randomUUID()
      .replace(/-/g, '')
      .slice(0, 16)
      .toUpperCase()}`;

    await manager.query(
      `
      INSERT INTO payments (
        id,
        reference,
        customer_account_id,
        wallet_id,
        biller_id,
        service_id,
        agent_account_id,
        customer_input,
        bill_amount,
        fee_amount,
        total_amount,
        status,
        failure_reason
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, 'Rejected', $12
      )
      `,
      [
        paymentId,
        reference,
        customerAccountId,
        wallet.id,
        dto.billerId,
        dto.serviceId,
        agentAccountId,
        JSON.stringify(dto.customerInput),
        billAmount,
        feeAmount,
        totalAmount,
        reason,
      ],
    );

    await manager.query(
      `
      INSERT INTO payment_status_history (
        payment_id,
        from_status,
        to_status,
        reason
      )
      VALUES ($1, NULL, 'Rejected', $2)
      `,
      [paymentId, reason],
    );

    const response = {
      paymentId,
      reference,
      status: 'Rejected',
      billAmount,
      feeAmount,
      totalAmount,
      reason,
      ...extraResponse,
    };

    await manager.query(
      `
      UPDATE idempotency_records
      SET payment_id = $3,
          response_body = $4
      WHERE account_id = $1
        AND idempotency_key = $2
      `,
      [
        requesterAccountId,
        idempotencyKey,
        paymentId,
        JSON.stringify(response),
      ],
    );

    return response;
  }

  /**
   * Submit a payment after the wallet-hold transaction commits, then persist
   * the final or intermediate biller result for idempotent replay.
   */
  private async submitAndSaveIdempotencyResponse(
    requesterAccountId: string,
    idempotencyKey: string,
    request: BillerPaymentRequest,
    initialResponse: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const submissionResult =
      await this.billerSubmissionService.submitPayment(request);

    const response: Record<string, unknown> = {
      ...initialResponse,
      ...submissionResult,
    };

    await this.dataSource.query(
      `
      UPDATE idempotency_records
      SET response_body = $3
      WHERE account_id = $1
        AND idempotency_key = $2
      `,
      [
        requesterAccountId,
        idempotencyKey,
        JSON.stringify(response),
      ],
    );

    return response;
  }

  /**
   * A request can be replayed after the payment transaction committed but
   * before the biller result was persisted. The submission job's atomic
   * QUEUED -> SUBMITTING update prevents a second provider submission.
   */
  private async replayExistingResponse(
    existingResponse: Record<string, unknown>,
    requesterAccountId: string,
    dto: PaymentRequestDto,
    idempotencyKey: string,
  ): Promise<Record<string, unknown>> {
    if (existingResponse.status !== 'FundsHeld') {
      return existingResponse;
    }

    const paymentId = existingResponse.paymentId;
    const paymentReference = existingResponse.reference;
    const amount = existingResponse.billAmount;

    if (
      typeof paymentId !== 'string' ||
      typeof paymentReference !== 'string' ||
      typeof amount !== 'string'
    ) {
      throw new ConflictException(
        'The saved payment response is incomplete and cannot be submitted',
      );
    }

    return this.submitAndSaveIdempotencyResponse(
      requesterAccountId,
      idempotencyKey,
      {
        paymentId,
        paymentReference,
        billerId: dto.billerId,
        serviceId: dto.serviceId,
        amount,
        customerInput: dto.customerInput,
      },
      existingResponse,
    );
  }

  async createPayment(
    requester: PaymentRequester,
    dto: PaymentRequestDto,
    idempotencyKey: string,
  ) {
    const customerAccountId = this.resolveCustomerAccount(
      requester,
      dto,
    );

    const agentAccountId =
      requester.role === 'AGENT'
        ? requester.accountId
        : null;

    const requestHash = this.createRequestHash(
      dto,
      customerAccountId,
    );

    const existingResponse = await this.findExistingRequest(
      requester.accountId,
      idempotencyKey,
      requestHash,
    );

    if (existingResponse) {
      return this.replayExistingResponse(
        existingResponse,
        requester.accountId,
        dto,
        idempotencyKey,
      );
    }

    type CreatedPaymentResponse = {
      paymentId: string;
      reference: string;
      status: string;
      billAmount: string;
      feeAmount: string;
      totalAmount: string;
      [key: string]: unknown;
    };

    let createdPayment: CreatedPaymentResponse;

    try {
      createdPayment = await this.dataSource.transaction(async (manager) => {
        // Reserve the request key for the authenticated requester.
        await manager.query(
          `
          INSERT INTO idempotency_records (
            account_id,
            idempotency_key,
            request_hash
          )
          VALUES ($1, $2, $3)
          `,
          [
            requester.accountId,
            idempotencyKey,
            requestHash,
          ],
        );

        // Validate the biller and service inside the transaction.
        // Shared locks prevent them from being deactivated or changed
        // while this payment request is being created.
        const serviceRows: ServiceRow[] = await manager.query(
          `
          SELECT
            s.id,
            s.min_amount::text,
            s.max_amount::text,
            s.active AS service_active,
            b.active AS biller_active,
            bi.provider_code,
            bi.active AS integration_active
          FROM biller_services s
          INNER JOIN billers b ON b.id = s.biller_id
          LEFT JOIN biller_integrations bi ON bi.biller_id = b.id
          WHERE s.id = $1
            AND b.id = $2
          FOR SHARE OF s, b
          `,
          [dto.serviceId, dto.billerId],
        );

        if (serviceRows.length === 0) {
          throw new NotFoundException(
            'Biller service was not found',
          );
        }

        const service = serviceRows[0];

        if (!service.service_active || !service.biller_active) {
          throw new BadRequestException(
            'Biller service is not active',
          );
        }

        if (!service.provider_code || !service.integration_active) {
          throw new ConflictException(
            'No active integration configured for this biller',
          );
        }

        const billAmount = this.validatePaymentAmount(
          dto.billAmount,
          service,
        );

        const customerAccount =
          await this.lockAndValidateAccounts(
            manager,
            requester,
            customerAccountId,
          );

        const feeAmount = await this.feeCalculator.calculateFee(
          manager,
          dto.serviceId,
          dto.billerId,
          billAmount,
        );

        const totalCents =
          moneyToCents(billAmount) +
          moneyToCents(feeAmount);

        const totalAmount = centsToMoney(totalCents);

        // Apply velocity checks to the customer account.
        const velocityRows = await manager.query(
          `
          SELECT COUNT(*)::text AS attempt_count
          FROM payments
          WHERE customer_account_id = $1
            AND created_at >= NOW() - INTERVAL '60 seconds'
          `,
          [customerAccountId],
        );

        const previousAttempts = Number(
          velocityRows[0].attempt_count,
        );

        const walletRows: WalletRow[] = await manager.query(
          `
          SELECT id, currency
          FROM wallets
          WHERE account_id = $1
          `,
          [customerAccountId],
        );

        if (walletRows.length === 0) {
          throw new NotFoundException(
            'Customer wallet was not found',
          );
        }

        const wallet = walletRows[0];

        if (previousAttempts >= 5) {
          const blockedRows = await manager.query(
            `
            UPDATE accounts
            SET status = 'BLOCKED',
                blocked_until = NOW() + INTERVAL '10 minutes'
            WHERE id = $1
            RETURNING blocked_until
            `,
            [customerAccountId],
          );

          return this.saveRejectedPayment(
            manager,
            requester.accountId,
            customerAccountId,
            idempotencyKey,
            wallet,
            dto,
            billAmount,
            feeAmount,
            totalAmount,
            'Too many payment attempts. Account temporarily blocked for 10 minutes.',
            agentAccountId,
            {
              blockedUntil: blockedRows[0].blocked_until,
            },
          );
        }

        // BASIC daily limit: 5,000 EGP.
        // VERIFIED daily limit: 30,000 EGP.
        const dailyLimitCents =
          customerAccount.verification_level === 'VERIFIED'
            ? 3000000n
            : 500000n;

        const dailyRows = await manager.query(
          `
          SELECT COALESCE(SUM(total_amount), 0)::text AS daily_total
          FROM payments
          WHERE customer_account_id = $1
            AND created_at >= (
              date_trunc(
                'day',
                NOW() AT TIME ZONE 'Africa/Cairo'
              ) AT TIME ZONE 'Africa/Cairo'
            )
            AND created_at < (
              (
                date_trunc(
                  'day',
                  NOW() AT TIME ZONE 'Africa/Cairo'
                ) + INTERVAL '1 day'
              ) AT TIME ZONE 'Africa/Cairo'
            )
            AND status IN (
              'FundsHeld',
              'SentToBiller',
              'Completed',
              'Unknown'
            )
          `,
          [customerAccountId],
        );

        const dailyUsedCents = moneyToCents(
          dailyRows[0].daily_total,
        );

        if (
          dailyUsedCents + totalCents >
          dailyLimitCents
        ) {
          return this.saveRejectedPayment(
            manager,
            requester.accountId,
            customerAccountId,
            idempotencyKey,
            wallet,
            dto,
            billAmount,
            feeAmount,
            totalAmount,
            'Daily payment limit exceeded',
            agentAccountId,
            {
              dailyLimit: centsToMoney(dailyLimitCents),
            },
          );
        }

        // Create the payment before holding funds.
        const paymentId = randomUUID();

        const reference = `PL-${randomUUID()
          .replace(/-/g, '')
          .slice(0, 16)
          .toUpperCase()}`;

        await manager.query(
          `
          INSERT INTO payments (
            id,
            reference,
            customer_account_id,
            wallet_id,
            biller_id,
            service_id,
            agent_account_id,
            customer_input,
            bill_amount,
            fee_amount,
            total_amount,
            status
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8,
            $9, $10, $11, 'Initiated'
          )
          `,
          [
            paymentId,
            reference,
            customerAccountId,
            wallet.id,
            dto.billerId,
            dto.serviceId,
            agentAccountId,
            JSON.stringify(dto.customerInput),
            billAmount,
            feeAmount,
            totalAmount,
          ],
        );

        await manager.query(
          `
          INSERT INTO payment_status_history (
            payment_id,
            from_status,
            to_status,
            reason
          )
          VALUES (
            $1, NULL, 'Initiated',
            'Payment request created'
          )
          `,
          [paymentId],
        );

        // Atomically move funds from AVAILABLE to HELD.
        const held = await this.walletService.holdFunds(
          manager,
          wallet.id,
          paymentId,
          totalAmount,
        );

        if (!held) {
          await manager.query(
            `
            UPDATE payments
            SET status = 'Rejected',
                failure_reason = 'Insufficient wallet balance',
                updated_at = NOW()
            WHERE id = $1
            `,
            [paymentId],
          );

          await manager.query(
            `
            INSERT INTO payment_status_history (
              payment_id,
              from_status,
              to_status,
              reason
            )
            VALUES (
              $1, 'Initiated', 'Rejected',
              'Insufficient wallet balance'
            )
            `,
            [paymentId],
          );

          const response = {
            paymentId,
            reference,
            status: 'Rejected',
            billAmount,
            feeAmount,
            totalAmount,
            reason: 'Insufficient wallet balance',
          };

          await manager.query(
            `
            UPDATE idempotency_records
            SET payment_id = $3,
                response_body = $4
            WHERE account_id = $1
              AND idempotency_key = $2
            `,
            [
              requester.accountId,
              idempotencyKey,
              paymentId,
              JSON.stringify(response),
            ],
          );

          return response;
        }

        await manager.query(
          `
          UPDATE payments
          SET status = 'FundsHeld',
              updated_at = NOW()
          WHERE id = $1
          `,
          [paymentId],
        );

        await manager.query(
          `
          INSERT INTO payment_status_history (
            payment_id,
            from_status,
            to_status,
            reason
          )
          VALUES (
            $1, 'Initiated', 'FundsHeld',
            'Wallet funds held'
          )
          `,
          [paymentId],
        );

        // The job is created only after funds are successfully held.
        // It is committed atomically with the payment and wallet ledger.
        await manager.query(
          `
          INSERT INTO biller_submission_jobs (
            payment_id,
            provider_code,
            status
          )
          VALUES ($1, $2, 'QUEUED')
          `,
          [paymentId, service.provider_code],
        );

        const balanceRows = await manager.query(
          `
          SELECT COALESCE(SUM(amount), 0)::text AS available
          FROM ledger_entries
          WHERE wallet_id = $1
            AND bucket = 'AVAILABLE'
          `,
          [wallet.id],
        );

        const response = {
          paymentId,
          reference,
          status: 'FundsHeld',
          billAmount,
          feeAmount,
          totalAmount,
          currency: wallet.currency,
          availableBalance: balanceRows[0].available,
          heldAmount: totalAmount,
        };

        await manager.query(
          `
          UPDATE idempotency_records
          SET payment_id = $3,
              response_body = $4
          WHERE account_id = $1
            AND idempotency_key = $2
          `,
          [
            requester.accountId,
            idempotencyKey,
            paymentId,
            JSON.stringify(response),
          ],
        );

        return response;
      });

    } catch (error: unknown) {
      const dbError = error as { code?: string };

      if (dbError.code === '23505') {
        const existingResponse = await this.findExistingRequest(
          requester.accountId,
          idempotencyKey,
          requestHash,
        );

        if (existingResponse) {
          return this.replayExistingResponse(
            existingResponse,
            requester.accountId,
            dto,
            idempotencyKey,
          );
        }
      }

      throw error;
    }

    // The database transaction has committed. Only now contact the biller.
    if (createdPayment.status !== 'FundsHeld') {
      return createdPayment;
    }

    return this.submitAndSaveIdempotencyResponse(
      requester.accountId,
      idempotencyKey,
      {
        paymentId: createdPayment.paymentId,
        paymentReference: createdPayment.reference,
        billerId: dto.billerId,
        serviceId: dto.serviceId,
        amount: createdPayment.billAmount,
        customerInput: dto.customerInput,
      },
      createdPayment,
    );
  }
}
