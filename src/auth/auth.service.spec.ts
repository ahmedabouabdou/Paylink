
jest.mock("@nestjs/jwt", () => ({
  JwtService: jest.fn().mockImplementation(() => ({
    signAsync: jest.fn(),
  })),
}));

import { NotFoundException } from "@nestjs/common";
import type { DataSource } from "typeorm";
import { AuthService } from "./auth.service";

describe("AuthService - verifyCustomer audit", () => {
  let service: AuthService;
  let mockQuery: jest.Mock;

  const customerId = "1b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99";
  const actorId = "2b7e7ad0-8a8b-4df1-9c40-1c7c1e2c5d99";

  beforeEach(() => {
    mockQuery = jest.fn();

    const mockDataSource = {
      transaction: jest.fn(async (callback) =>
        callback({ query: mockQuery }),
      ),
    } as unknown as DataSource;

    service = new AuthService(mockDataSource, {} as never);
  });

  it("should upgrade a customer and write an audit record", async () => {
    const basicCustomer = {
      id: customerId,
      full_name: "Test Customer",
      phone: "01000000000",
      email: null,
      role: "CUSTOMER",
      verification_level: "BASIC",
      status: "ACTIVE",
      created_at: new Date(),
    };

    const verifiedCustomer = {
      ...basicCustomer,
      verification_level: "VERIFIED",
    };

    mockQuery
      .mockResolvedValueOnce([basicCustomer])
      .mockResolvedValueOnce([verifiedCustomer])
      .mockResolvedValueOnce([]);

    const result = await service.verifyCustomer(customerId, actorId);

    expect(result.account.verification_level).toBe("VERIFIED");
    expect(mockQuery).toHaveBeenCalledTimes(3);

    expect(mockQuery.mock.calls[2][0]).toContain(
      "INSERT INTO audit_log",
    );

    expect(mockQuery.mock.calls[2][1][0]).toBe(actorId);
    expect(mockQuery.mock.calls[2][1][1]).toBe(customerId);
  });

  it("should not write a duplicate audit record if already verified", async () => {
    mockQuery.mockResolvedValueOnce([
      {
        id: customerId,
        role: "CUSTOMER",
        verification_level: "VERIFIED",
      },
    ]);

    const result = await service.verifyCustomer(customerId, actorId);

    expect(result.message).toBe("Customer is already verified");
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("should reject an unknown customer", async () => {
    mockQuery.mockResolvedValueOnce([]);

    await expect(
      service.verifyCustomer(customerId, actorId),
    ).rejects.toThrow(NotFoundException);
  });
});
