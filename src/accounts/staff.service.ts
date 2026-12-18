import {
  ConflictException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';

import { CreateStaffDto, StaffRole } from './create-staff.dto';

type StaffInput = Pick<
  CreateStaffDto,
  'fullName' | 'phone' | 'email' | 'password'
> & { role: StaffRole };

/** Agents, support employees and administrators. Customers self-register. */
@Injectable()
export class StaffService implements OnApplicationBootstrap {
  private readonly logger = new Logger(StaffService.name);

  constructor(private readonly dataSource: DataSource) {}

  /** Creates the first administrator from the environment, once. */
  async onApplicationBootstrap(): Promise<void> {
    const phone = process.env.ADMIN_PHONE;
    const password = process.env.ADMIN_PASSWORD;

    if (!phone || !password) {
      return;
    }

    const existing = await this.dataSource.query(
      `SELECT 1 FROM accounts WHERE role = 'ADMIN' OR phone = $1 LIMIT 1`,
      [phone],
    );

    if (existing.length > 0) {
      return;
    }

    await this.create(
      { fullName: 'PayLink Administrator', phone, password, role: 'ADMIN' },
      null,
    );
    this.logger.log('First administrator account created');
  }

  async create(input: StaffInput, actorId: string | null) {
    const passwordHash = await bcrypt.hash(input.password, 12);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const accounts = await manager.query(
          `
          INSERT INTO accounts (full_name, phone, email, password_hash, role)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id, full_name, phone, email, role, status, created_at
          `,
          [
            input.fullName.trim(),
            input.phone.trim(),
            input.email?.trim().toLowerCase() || null,
            passwordHash,
            input.role,
          ],
        );
        const account = accounts[0];

        // Only agents hold money: cash float and commission.
        if (input.role === 'AGENT') {
          await manager.query(`INSERT INTO wallets (account_id) VALUES ($1)`, [
            account.id,
          ]);
        }

        await manager.query(
          `
          INSERT INTO audit_log (
            actor_account_id, action, entity_type, entity_id, reason, metadata
          )
          VALUES ($1, 'STAFF_ACCOUNT_CREATED', 'ACCOUNT', $2, $3, $4::jsonb)
          `,
          [
            actorId,
            account.id,
            actorId
              ? 'Staff account created by administrator'
              : 'First administrator created at startup',
            JSON.stringify({ role: input.role }),
          ],
        );

        return account;
      });
    } catch (error: unknown) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(
          'This phone number or email address is already registered',
        );
      }

      throw error;
    }
  }
}
