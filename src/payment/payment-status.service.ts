import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";

import { DataSource, EntityManager } from "typeorm";

import { recordEvent } from "../outbox/events";
import { WalletService } from "../wallet/wallet.service";
import { centsToMoney, moneyToCents } from "./fees/money";
import { PaymentState, paymentState } from "./state/payment-state";

type PaymentRow = {
  id: string;
  reference: string;
  customer_account_id: string;
  wallet_id: string;
  total_amount: string;
  fee_amount: string;
  agent_account_id: string | null;
  status: string;
};

type PaymentEvent = Exclude<keyof PaymentState, "status">;

type LedgerAction = "NONE" | "CAPTURE" | "RELEASE";

type BillerResponse = Record<string, unknown>;

const DEFAULT_COMMISSION_PERCENT = "40";

// Rounded to the nearest piastre.
function calculateAgentCommission(feeAmount: string, percent: string): string {
  return centsToMoney(
    (moneyToCents(feeAmount) * BigInt(percent) + 50n) / 100n,
  );
}

const EVENT_RESULT: Record<PaymentEvent, string> = {
  hold: "FundsHeld",
  reject: "Rejected",
  send: "SentToBiller",
  complete: "Completed",
  fail: "Failed",
  timeOut: "Unknown",
  refund: "Refunded",
};

@Injectable()
export class PaymentStatusService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly walletService: WalletService,
  ) { }

  async markSentToBiller(paymentId: string) {
    return this.transition(
      paymentId,
      "send",
      "Payment request sent to biller",
      "NONE",
    );
  }

  async markUnknown(paymentId: string, reason: string) {
    const safeReason = reason?.trim() || "Biller response timed out";

    return this.transition(paymentId, "timeOut", safeReason, "NONE");
  }

  async completePayment(
    paymentId: string,
    billerReference?: string,
    billerResponse?: BillerResponse,
  ) {
    this.validateBillerResponse(billerResponse);

    return this.transition(
      paymentId,
      "complete",
      "Biller confirmed payment",
      "CAPTURE",
      billerReference,
      billerResponse,
    );
  }

  async failPayment(
    paymentId: string,
    reason: string,
    billerResponse?: BillerResponse,
    billerReference?: string,
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException("A failure reason is required");
    }

    this.validateBillerResponse(billerResponse);

    const safeReason = reason.trim();

    return this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(manager, paymentId);

      if (payment.status === "Refunded") {
        return {
          paymentId: payment.id,
          status: "Refunded",
          message: "Payment has already been refunded",
        };
      }

      if (payment.status !== "Failed") {
        paymentState(payment.status).fail();

        await manager.query(
          `
          UPDATE payments
          SET status = 'Failed',
          failure_reason = $2,
      biller_response = COALESCE(
        $3::jsonb,
        biller_response
      ),
      biller_reference = COALESCE($4::varchar, biller_reference),
      updated_at = NOW()
  WHERE id = $1
  `,
          [
            payment.id,
            safeReason,
            billerResponse ? JSON.stringify(billerResponse) : null,
            billerReference ?? null,
          ],
        );

        await this.recordHistory(
          manager,
          payment.id,
          payment.status,
          "Failed",
          safeReason,
        );
      }

      // Release held funds atomically with the status change.
      await this.walletService.releaseHeldFunds(
        manager,
        payment.wallet_id,
        payment.id,
        payment.total_amount,
        `Refund after confirmed biller failure: ${safeReason}`,
      );

      await manager.query(
        `
        UPDATE payments
        SET status = 'Refunded',
            updated_at = NOW()
        WHERE id = $1
        `,
        [payment.id],
      );

      await this.recordHistory(
        manager,
        payment.id,
        "Failed",
        "Refunded",
        `Held funds released: ${safeReason}`,
      );

      // Notifications and other observers react to the event.
      await this.publishOutcome(
        manager,
        "PAYMENT_FAILED",
        payment,
        "Refunded",
        safeReason,
      );

      return {
        paymentId: payment.id,
        previousStatus: payment.status,
        status: "Refunded",
        message: "Payment failed and held funds were refunded",
      };
    });
  }

  async refundFailedPayment(
    paymentId: string,
    reason = "Failed payment funds released",
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException("A refund reason is required");
    }

    return this.transition(paymentId, "refund", reason.trim(), "RELEASE");
  }

  private async publishOutcome(
    manager: EntityManager,
    eventType: "PAYMENT_COMPLETED" | "PAYMENT_FAILED",
    payment: PaymentRow,
    status: string,
    reason: string,
  ): Promise<void> {
    await recordEvent(manager, eventType, "PAYMENT", payment.id, {
      paymentId: payment.id,
      reference: payment.reference,
      customerAccountId: payment.customer_account_id,
      totalAmount: payment.total_amount,
      previousStatus: payment.status,
      status,
      reason,
    });
  }

  private validateBillerResponse(response?: BillerResponse): void {
    if (response === undefined) {
      return;
    }

    if (
      response === null ||
      typeof response !== "object" ||
      Array.isArray(response)
    ) {
      throw new BadRequestException(
        "Biller response must be a valid JSON object",
      );
    }

    try {
      JSON.stringify(response);
    } catch {
      throw new BadRequestException(
        "Biller response must contain valid JSON data",
      );
    }
  }

  private async lockPayment(
    manager: EntityManager,
    paymentId: string,
  ): Promise<PaymentRow> {
    const rows: PaymentRow[] = await manager.query(
      `
      SELECT
        id,
        reference,
        customer_account_id,
        wallet_id,
        total_amount::text,
        fee_amount::text,
        agent_account_id,
        status
      FROM payments
      WHERE id = $1
      FOR UPDATE
      `,
      [paymentId],
    );

    if (!rows || rows.length === 0) {
      throw new NotFoundException("Payment was not found");
    }

    return rows[0];
  }

  private async recordHistory(
    manager: EntityManager,
    paymentId: string,
    fromStatus: string,
    toStatus: string,
    reason: string,
  ): Promise<void> {
    await manager.query(
      `
      INSERT INTO payment_status_history (
        payment_id,
        from_status,
        to_status,
        reason
      )
      VALUES ($1, $2, $3, $4)
      `,
      [paymentId, fromStatus, toStatus, reason],
    );
  }

  private async transition(
    paymentId: string,
    event: PaymentEvent,
    reason: string,
    ledgerAction: LedgerAction,
    billerReference?: string,
    billerResponse?: BillerResponse,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const payment = await this.lockPayment(manager, paymentId);

      // Repeating an event that was already applied changes nothing.
      if (payment.status === EVENT_RESULT[event]) {
        return {
          paymentId: payment.id,
          status: payment.status,
          message: "Payment already has this status",
        };
      }

      const newStatus = paymentState(payment.status)[event]();

      if (ledgerAction === "CAPTURE") {
        await this.walletService.captureHeldFunds(
          manager,
          payment.wallet_id,
          payment.id,
          payment.total_amount,
        );

        await this.walletService.creditFeeIncome(
          manager,
          payment.id,
          payment.fee_amount,
        );

        if (payment.agent_account_id) {
          const settings: { setting_value: string }[] | undefined =
            await manager.query(
              `SELECT setting_value FROM config_settings WHERE setting_key = 'commission.rate_percent'`,
            );
          const commission = calculateAgentCommission(
            payment.fee_amount,
            settings?.[0]?.setting_value ?? DEFAULT_COMMISSION_PERCENT,
          );

          await this.walletService.creditAgentCommission(
            manager,
            payment.agent_account_id,
            payment.id,
            commission,
          );
        }
      }

      if (ledgerAction === "RELEASE") {
        await this.walletService.releaseHeldFunds(
          manager,
          payment.wallet_id,
          payment.id,
          payment.total_amount,
          reason,
        );
      }

      await manager.query(
        `
        UPDATE payments
SET status = $2::varchar,
    failure_reason = CASE
      WHEN $2::varchar = 'Failed' THEN $3
      ELSE failure_reason
    END,
    biller_reference = COALESCE($4::varchar, biller_reference),
    biller_response = COALESCE($5::jsonb, biller_response),
    completed_at = CASE
      WHEN $2::varchar = 'Completed' THEN NOW()
      ELSE completed_at
    END,
    updated_at = NOW()
WHERE id = $1
        `,
        [
          payment.id,
          newStatus,
          reason,
          billerReference || null,
          billerResponse ? JSON.stringify(billerResponse) : null,
        ],
      );

      await this.recordHistory(
        manager,
        payment.id,
        payment.status,
        newStatus,
        reason,
      );

      if (newStatus === "Completed") {
        await this.publishOutcome(
          manager,
          "PAYMENT_COMPLETED",
          payment,
          newStatus,
          reason,
        );
      }

      return {
        paymentId: payment.id,
        previousStatus: payment.status,
        status: newStatus,
        message: reason,
      };
    });
  }
}
