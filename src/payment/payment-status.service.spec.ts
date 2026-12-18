
import { ConflictException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DataSource, EntityManager } from "typeorm";

import { PaymentStatusService } from "./payment-status.service";
import { WalletService } from "../wallet/wallet.service";

describe("PaymentStatusService", () => {
  let service: PaymentStatusService;
  let manager: { query: jest.Mock };
  let dataSource: { transaction: jest.Mock };

  let walletService: {
    captureHeldFunds: jest.Mock;
    releaseHeldFunds: jest.Mock;
    creditAgentCommission: jest.Mock;
  };

  const payment = {
    id: "payment-123",
    wallet_id: "wallet-123",
    total_amount: "100.00",
    fee_amount: "2.50",
    agent_account_id: null as string | null,
    status: "SentToBiller",
  };

  let currentPayment: typeof payment | undefined;

  const customer = {
    account_id: "customer-123",
    phone: "01000000000",
  };

  beforeEach(async () => {
    currentPayment = { ...payment };

    manager = {
      query: jest.fn().mockImplementation(async (sql: string) => {
        if (
          sql.includes("INNER JOIN accounts") &&
          sql.includes("notifications") === false
        ) {
          return [customer];
        }

        if (sql.includes("FROM payments") && sql.includes("FOR UPDATE")) {
          return currentPayment ? [currentPayment] : [];
        }

        return undefined;
      }),
    };

    dataSource = {
      transaction: jest.fn(
        async (callback: (manager: EntityManager) => Promise<unknown>) =>
          callback(manager as unknown as EntityManager),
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
        { provide: DataSource, useValue: dataSource },
        { provide: WalletService, useValue: walletService },
      ],
    }).compile();

    service = moduleRef.get(PaymentStatusService);
  });

  it("throws when the payment does not exist", async () => {
    currentPayment = undefined;

    await expect(
      service.completePayment("missing-payment"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("keeps funds held when payment becomes Unknown", async () => {
    const result = await service.markUnknown(payment.id, "Biller timed out");

    expect(result.status).toBe("Unknown");
    expect(walletService.captureHeldFunds).not.toHaveBeenCalled();
    expect(walletService.releaseHeldFunds).not.toHaveBeenCalled();
  });

  it("captures held funds when the biller confirms payment", async () => {
    const result = await service.completePayment(payment.id, "BILLER-REF-123");

    expect(result.status).toBe("Completed");

    expect(walletService.captureHeldFunds).toHaveBeenCalledWith(
      expect.anything(),
      payment.wallet_id,
      payment.id,
      payment.total_amount,
    );

    expect(walletService.creditAgentCommission).not.toHaveBeenCalled();
  });

  it("queues SMS and PUSH notifications after successful payment", async () => {
    await service.completePayment(payment.id);

    const notificationQueries = manager.query.mock.calls.filter(
      ([sql]) =>
        typeof sql === "string" && sql.includes("INSERT INTO notifications"),
    );

    expect(notificationQueries).toHaveLength(2);

    expect(notificationQueries[0][1]).toEqual([
      customer.account_id,
      payment.id,
      "SMS",
      customer.phone,
      "PAYMENT_COMPLETED",
      expect.stringContaining("completed successfully"),
    ]);

    expect(notificationQueries[1][1]).toEqual([
      customer.account_id,
      payment.id,
      "PUSH",
      customer.account_id,
      "PAYMENT_COMPLETED",
      expect.stringContaining("completed successfully"),
    ]);
  });

  it("creates a PAYMENT_COMPLETED outbox event after successful payment", async () => {
    await service.completePayment(payment.id);

    const outboxQueries = manager.query.mock.calls.filter(
      ([sql]) =>
        typeof sql === "string" && sql.includes("INSERT INTO outbox_events"),
    );

    expect(outboxQueries).toHaveLength(1);

    expect(outboxQueries[0][1]).toEqual([
      "PAYMENT_COMPLETED",
      "PAYMENT",
      payment.id,
      JSON.stringify({
        paymentId: payment.id,
        previousStatus: "SentToBiller",
        status: "Completed",
        reason: "Biller confirmed payment",
      }),
    ]);
  });

  it("does not create a PAYMENT_COMPLETED outbox event when payment becomes Unknown", async () => {
    await service.markUnknown(payment.id, "Biller timed out");

    const outboxQueries = manager.query.mock.calls.filter(
      ([sql]) =>
        typeof sql === "string" && sql.includes("INSERT INTO outbox_events"),
    );

    expect(outboxQueries).toHaveLength(0);
  });

  it("credits 40% commission to the agent after successful payment", async () => {
    currentPayment = {
      ...payment,
      agent_account_id: "agent-123",
    };

    const result = await service.completePayment(payment.id, "BILLER-REF-123");

    expect(result.status).toBe("Completed");
    expect(walletService.captureHeldFunds).toHaveBeenCalledTimes(1);

    expect(walletService.creditAgentCommission).toHaveBeenCalledWith(
      expect.anything(),
      "agent-123",
      payment.id,
      "1.00",
    );
  });

  it("does not credit commission for a customer payment", async () => {
    await service.completePayment(payment.id);

    expect(walletService.creditAgentCommission).not.toHaveBeenCalled();
  });

  it("releases held funds when a failed payment is refunded", async () => {
    currentPayment = {
      ...payment,
      status: "Failed",
    };

    const result = await service.refundFailedPayment(payment.id);

    expect(result.status).toBe("Refunded");

    expect(walletService.releaseHeldFunds).toHaveBeenCalledWith(
      expect.anything(),
      payment.wallet_id,
      payment.id,
      payment.total_amount,
      "Failed payment funds released",
    );
  });

  it("queues SMS and PUSH notifications when a payment fails", async () => {
    const result = await service.failPayment(
      payment.id,
      "Biller rejected payment",
    );

    expect(result.status).toBe("Refunded");
    expect(walletService.releaseHeldFunds).toHaveBeenCalledTimes(1);

    const notificationQueries = manager.query.mock.calls.filter(
      ([sql]) =>
        typeof sql === "string" && sql.includes("INSERT INTO notifications"),
    );

    expect(notificationQueries).toHaveLength(2);

    expect(notificationQueries[0][1]).toEqual([
      customer.account_id,
      payment.id,
      "SMS",
      customer.phone,
      "PAYMENT_FAILED",
      expect.stringContaining("Biller rejected payment"),
    ]);

    expect(notificationQueries[1][1]).toEqual([
      customer.account_id,
      payment.id,
      "PUSH",
      customer.account_id,
      "PAYMENT_FAILED",
      expect.stringContaining("Biller rejected payment"),
    ]);
  });

  it("does not create duplicate charges for repeated completion", async () => {
    currentPayment = {
      ...payment,
      status: "Completed",
    };

    const result = await service.completePayment(payment.id);

    expect(result.status).toBe("Completed");
    expect(result.message).toBe("Payment already has this status");
    expect(walletService.captureHeldFunds).not.toHaveBeenCalled();
    expect(walletService.creditAgentCommission).not.toHaveBeenCalled();
    expect(manager.query).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid status transition", async () => {
    currentPayment = {
      ...payment,
      status: "Initiated",
    };

    await expect(service.completePayment(payment.id)).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(walletService.captureHeldFunds).not.toHaveBeenCalled();
  });
});
