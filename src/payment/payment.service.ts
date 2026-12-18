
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
import { InputFieldRow, validateCustomerInput } from './customer-input';
import { FeeCalculatorService } from './fee-calculator.service';
import { WalletService } from '../wallet/wallet.service';
import { BillerSubmissionService } from './biller-submission.service';
import { BillerPaymentRequest } from '../integration/interfaces/biller-adapter.interface';
import { FraudChain } from './fraud/fraud-chain';
import { centsToMoney, moneyToCents } from './fees/money';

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

@Injectable()
export class PaymentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly feeCalculator: FeeCalculatorService,
    private readonly walletService: WalletService,
    private readonly billerSubmissionService: BillerSubmissionService,
  ) { }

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
      FOR NO KEY UPDATE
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
      if (account.status === 'BLOCKED' && account.block_expired) {
        await manager.query(
          `UPDATE accounts SET status = 'ACTIVE', blocked_until = NULL WHERE id = $1`,
          [account.id],
        );
        account.status = 'ACTIVE';
      }
    }

    // BlockedAccountRule rejects the payment if either account is still blocked.
    if (accounts.some((account) => account.status === 'BLOCKED')) {
      customerAccount.status = 'BLOCKED';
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
      VALUES
        ($1, NULL, 'Initiated', 'Payment request created'),
        ($1, 'Initiated', 'Rejected', $2)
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
    const paymentId = existingResponse.paymentId;

    if (typeof paymentId !== 'string') {
      throw new ConflictException(
        'The saved payment response is incomplete',
      );
    }

    // Always check the actual payment status in the database.
    const paymentRows: Array<{ status: string }> =
      await this.dataSource.query(
        `
      SELECT status
      FROM payments
      WHERE id = $1
      `,
        [paymentId],
      );

    if (paymentRows.length === 0) {
      throw new NotFoundException('Payment was not found');
    }

    const currentStatus = paymentRows[0].status;

    // Never resubmit a payment that has already left FundsHeld.
    if (currentStatus !== 'FundsHeld') {
      return {
        ...existingResponse,
        status: currentStatus,
      };
    }

    const paymentReference = existingResponse.reference;
    const amount = existingResponse.billAmount;

    if (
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

        const inputFields: InputFieldRow[] = await manager.query(
          `SELECT name, pattern, required FROM input_fields WHERE service_id = $1`,
          [dto.serviceId],
        );
        validateCustomerInput(dto.customerInput, inputFields);

        const billAmount = centsToMoney(moneyToCents(dto.billAmount));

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

        const rejection = await new FraudChain().run({
          accountBlocked: customerAccount.status === 'BLOCKED',
          manager,
          customerAccountId,
          verificationLevel: customerAccount.verification_level,
          billAmount,
          totalAmount,
          serviceMin: service.min_amount,
          serviceMax: service.max_amount,
        });

        if (rejection) {
          return this.saveRejectedPayment(
            manager, requester.accountId, customerAccountId, idempotencyKey,
            wallet, dto, billAmount, feeAmount, totalAmount,
            rejection.reason, agentAccountId, rejection.details,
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

        const held = await this.walletService.holdFunds(
          manager,
          wallet.id,
          paymentId,
          totalAmount,
          requester.accountId,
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

  // Customers and agents follow the payments they own or made.
  async listOwnPayments(accountId: string, paymentId?: string) {
    const rows = await this.dataSource.query(
      `
      SELECT
        p.id AS "paymentId",
        p.reference,
        b.name AS biller,
        s.name AS service,
        p.bill_amount::text AS "billAmount",
        p.fee_amount::text AS "feeAmount",
        p.total_amount::text AS "totalAmount",
        p.status,
        p.failure_reason AS "reason",
        p.created_at AS "createdAt",
        p.completed_at AS "completedAt"
      FROM payments p
      INNER JOIN billers b ON b.id = p.biller_id
      INNER JOIN biller_services s ON s.id = p.service_id
      WHERE (p.customer_account_id = $1 OR p.agent_account_id = $1)
        AND ($2::uuid IS NULL OR p.id = $2)
      ORDER BY p.created_at DESC
      LIMIT 50
      `,
      [accountId, paymentId ?? null],
    );

    if (paymentId && rows.length === 0) {
      throw new NotFoundException('Payment not found');
    }

    return paymentId ? rows[0] : rows;
  }

  // SUPPORT: Search payment by reference with complete history.
  async findPaymentByReference(reference: string) {
    const normalizedReference = reference?.trim();

    if (!normalizedReference || normalizedReference.length > 50) {
      throw new BadRequestException(
        'A valid payment reference is required',
      );
    }

    const paymentRows: Array<{
      id: string;
      reference: string;
      customer_account_id: string;
      customer_name: string;
      customer_phone: string;
      wallet_id: string;
      biller_code: string;
      biller_name: string;
      service_name: string;
      agent_account_id: string | null;
      agent_name: string | null;
      customer_input: Record<string, unknown>;
      biller_reference: string | null;
      bill_amount: string;
      fee_amount: string;
      total_amount: string;
      status: string;
      failure_reason: string | null;
      biller_response: Record<string, unknown> | null;
      created_at: Date | string;
      updated_at: Date | string;
      completed_at: Date | string | null;
    }> = await this.dataSource.query(
      `
      SELECT
        p.id,
        p.reference,
        p.customer_account_id,
        customer.full_name AS customer_name,
        customer.phone AS customer_phone,
        p.wallet_id,
        b.code AS biller_code,
        b.name AS biller_name,
        s.name AS service_name,
        p.agent_account_id,
        agent.full_name AS agent_name,
        p.customer_input,
        p.biller_reference,
        p.bill_amount::text AS bill_amount,
        p.fee_amount::text AS fee_amount,
        p.total_amount::text AS total_amount,
        p.status,
        p.failure_reason,
        p.biller_response,
        p.created_at,
        p.updated_at,
        p.completed_at
      FROM payments p
      INNER JOIN accounts customer
        ON customer.id = p.customer_account_id
      LEFT JOIN accounts agent
        ON agent.id = p.agent_account_id
      INNER JOIN billers b
        ON b.id = p.biller_id
      INNER JOIN biller_services s
        ON s.id = p.service_id
      WHERE p.reference = $1
      LIMIT 1
      `,
      [normalizedReference],
    );

    if (paymentRows.length === 0) {
      throw new NotFoundException('Payment not found');
    }

    const payment = paymentRows[0];

    const [history, ledgerEntries] = await Promise.all([
      this.dataSource.query(
        `
        SELECT
          id,
          from_status,
          to_status,
          reason,
          created_at
        FROM payment_status_history
        WHERE payment_id = $1
        ORDER BY created_at ASC, id ASC
        `,
        [payment.id],
      ),

      this.dataSource.query(
        `
        SELECT
          id,
          entry_type,
          bucket,
          amount::text AS amount,
          reason,
          created_at
        FROM ledger_entries
        WHERE payment_id = $1
        ORDER BY created_at ASC, id ASC
        `,
        [payment.id],
      ),
    ]);

    return {
      payment: {
        id: payment.id,
        reference: payment.reference,
        customer: {
          accountId: payment.customer_account_id,
          fullName: payment.customer_name,
          phone: payment.customer_phone,
        },
        walletId: payment.wallet_id,
        biller: {
          code: payment.biller_code,
          name: payment.biller_name,
        },
        service: payment.service_name,
        agent: payment.agent_account_id
          ? {
            accountId: payment.agent_account_id,
            fullName: payment.agent_name,
          }
          : null,
        customerInput: payment.customer_input,
        billerReference: payment.biller_reference,
        amounts: {
          bill: payment.bill_amount,
          fee: payment.fee_amount,
          total: payment.total_amount,
        },
        status: payment.status,
        failureReason: payment.failure_reason,
        billerResponse: payment.biller_response,
        createdAt: payment.created_at,
        updatedAt: payment.updated_at,
        completedAt: payment.completed_at,
      },

      statusHistory: history.map((entry: {
        id: string;
        from_status: string | null;
        to_status: string;
        reason: string | null;
        created_at: Date | string;
      }) => ({
        id: entry.id,
        fromStatus: entry.from_status,
        toStatus: entry.to_status,
        reason: entry.reason,
        createdAt: entry.created_at,
      })),

      ledgerEntries: ledgerEntries.map((entry: {
        id: string;
        entry_type: string;
        bucket: string;
        amount: string;
        reason: string;
        created_at: Date | string;
      }) => ({
        id: entry.id,
        type: entry.entry_type,
        bucket: entry.bucket,
        amount: entry.amount,
        reason: entry.reason,
        createdAt: entry.created_at,
      })),
    };
  }

}
