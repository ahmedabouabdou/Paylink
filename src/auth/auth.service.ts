import {
  Injectable,
  ConflictException,
  UnauthorizedException,
   NotFoundException,
} from "@nestjs/common";

import { returningRows } from '../database/returning-rows';
import { DataSource } from "typeorm";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcrypt";

import { RegisterDto } from "./dto/register.dto";
import { LoginDto } from "./dto/login.dto";

@Injectable()
export class AuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
  ) {}

  // CUSTOMER REGISTRATION
  async register(dto: RegisterDto) {
    const passwordHash = await bcrypt.hash(dto.password, 12);

    try {
      const account = await this.dataSource.transaction(async (manager) => {
        const rows = await manager.query(
          `
                        INSERT INTO accounts (
                            full_name,
                            phone,
                            email,
                            password_hash,
                            role,
                            verification_level
                        )
                        VALUES ($1, $2, $3, $4, 'CUSTOMER', 'BASIC')
                        RETURNING
                            id,
                            full_name,
                            phone,
                            email,
                            role,
                            verification_level,
                            status,
                            created_at
                        `,
          [
            dto.fullName.trim(),
            dto.phone.trim(),
            dto.email?.trim().toLowerCase() || null,
            passwordHash,
          ],
        );

        const newAccount = rows[0];

        await manager.query(
          `
                        INSERT INTO wallets (account_id, currency)
                        VALUES ($1, 'EGP')
                        `,
          [newAccount.id],
        );

        return newAccount;
      });

      const accessToken = await this.jwtService.signAsync({
        sub: account.id,
        role: account.role,
      });

      return {
        message: "Customer registered successfully",
        account,
        wallet: {
          currency: "EGP",
        },
        accessToken,
      };
    } catch (error: unknown) {
      const dbError = error as {
        code?: string;
        constraint?: string;
      };

      if (dbError.code === "23505") {
        if (dbError.constraint === "accounts_phone_key") {
          throw new ConflictException(
            "This phone number is already registered",
          );
        }

        if (dbError.constraint === "accounts_email_key") {
          throw new ConflictException(
            "This email address is already registered",
          );
        }

        console.error(
          "Unexpected registration constraint:",
          dbError.constraint,
        );

        throw new ConflictException(
          "A duplicate database value already exists",
        );
      }

      throw error;
    }
  }

  // ADMIN: UPGRADE A CUSTOMER TO VERIFIED

async verifyCustomer(
  customerId: string,
  actorAccountId: string,
) {
  return this.dataSource.transaction(async (manager) => {
    const existingRows = await manager.query(
      `
      SELECT
        id,
        full_name,
        phone,
        email,
        role,
        verification_level,
        status,
        created_at
      FROM accounts
      WHERE id = $1 AND role = 'CUSTOMER'
      FOR UPDATE
      `,
      [customerId],
    );

    if (existingRows.length === 0) {
      throw new NotFoundException('Customer not found');
    }

    const existingCustomer = existingRows[0];

    if (existingCustomer.verification_level === 'VERIFIED') {
      return {
        message: 'Customer is already verified',
        account: existingCustomer,
      };
    }

    const updatedRows = returningRows<{ [key: string]: unknown }>(await manager.query(
      `
      UPDATE accounts
      SET verification_level = 'VERIFIED'
      WHERE id = $1 AND role = 'CUSTOMER'
      RETURNING
        id,
        full_name,
        phone,
        email,
        role,
        verification_level,
        status,
        created_at
      `,
      [customerId],
    ));

    const customer = updatedRows[0];

    await manager.query(
      `
      INSERT INTO audit_log (
        actor_account_id,
        action,
        entity_type,
        entity_id,
        reason,
        metadata
      )
      VALUES (
        $1,
        'CUSTOMER_VERIFIED',
        'ACCOUNT',
        $2,
        'Customer verification level upgraded by administrator',
        $3::jsonb
      )
      `,
      [
        actorAccountId,
        customerId,
        JSON.stringify({
          previousVerificationLevel:
            existingCustomer.verification_level,
          newVerificationLevel: 'VERIFIED',
        }),
      ],
    );

    return {
      message: 'Customer upgraded to verified successfully',
      account: customer,
    };
  });
}


  // CUSTOMER LOGIN
  async login(dto: LoginDto) {
    const rows = await this.dataSource.query(
      `
            SELECT
                id,
                full_name,
                phone,
                role,
                password_hash,
                verification_level,
                status,
                blocked_until
            FROM accounts
            WHERE phone = $1
            LIMIT 1
            `,
      [dto.phone.trim()],
    );

    const account = rows[0];

    if (!account) {
      throw new UnauthorizedException("Invalid phone number or password");
    }

    const passwordMatches = await bcrypt.compare(
      dto.password,
      account.password_hash,
    );

    if (!passwordMatches) {
      throw new UnauthorizedException("Invalid phone number or password");
    }

    if (account.status === "BLOCKED") {
      const blockedUntil = account.blocked_until
        ? new Date(account.blocked_until).getTime()
        : null;

      if (blockedUntil === null || blockedUntil > Date.now()) {
        throw new UnauthorizedException("Account is blocked");
      }

      await this.dataSource.query(
        `
                UPDATE accounts
                SET status = 'ACTIVE',
                    blocked_until = NULL
                WHERE id = $1
                `,
        [account.id],
      );

      account.status = "ACTIVE";
    }

    if (account.status !== "ACTIVE") {
      throw new UnauthorizedException("Account is not active");
    }

    const accessToken = await this.jwtService.signAsync({
      sub: account.id,
      role: account.role,
    });

    delete account.password_hash;
    delete account.blocked_until;

    return {
      message: "Login successful",
      account,
      accessToken,
    };
  }
}
