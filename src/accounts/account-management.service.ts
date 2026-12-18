
import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';

import { returningRows } from '../database/returning-rows';
import { DataSource, EntityManager } from 'typeorm';

export interface AccountRow {
  id: string;
  full_name: string;
  phone: string;
  role: string;
  status: 'ACTIVE' | 'BLOCKED';
  blocked_until: Date | string | null;
}

@Injectable()
export class AccountManagementService {
  constructor(
    private readonly dataSource: DataSource,
  ) {}

  private validateReason(reason: string): string {
    const normalized = reason?.trim();

    if (
      !normalized ||
      normalized.length < 5 ||
      normalized.length > 255
    ) {
      throw new BadRequestException(
        'Reason must contain between 5 and 255 characters',
      );
    }

    return normalized;
  }

  private validateTarget(
    account: AccountRow,
    actorId: string,
    targetId: string,
  ): void {
    if (actorId === targetId) {
      throw new ForbiddenException(
        'You cannot block or unblock your own account',
      );
    }

    if (!['CUSTOMER', 'AGENT'].includes(account.role)) {
      throw new ForbiddenException(
        'Only customer and agent accounts can be managed',
      );
    }
  }

  private async writeAudit(
    manager: EntityManager,
    actorId: string,
    action: string,
    accountId: string,
    reason: string,
    previousStatus: string,
    newStatus: string,
  ): Promise<void> {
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
        $2,
        'ACCOUNT',
        $3,
        $4,
        $5::jsonb
      )
      `,
      [
        actorId,
        action,
        accountId,
        reason,
        JSON.stringify({
          previousStatus,
          newStatus,
        }),
      ],
    );
  }

  async blockAccount(
    accountId: string,
    actorId: string,
    reason: string,
  ) {
    const normalizedReason = this.validateReason(reason);

    return this.dataSource.transaction(async (manager) => {
      const rows: AccountRow[] = await manager.query(
        `
        SELECT
          id,
          full_name,
          phone,
          role,
          status,
          blocked_until
        FROM accounts
        WHERE id = $1
        FOR UPDATE
        `,
        [accountId],
      );

      const account = rows[0];

      if (!account) {
        throw new NotFoundException('Account not found');
      }

      this.validateTarget(account, actorId, accountId);

      // An existing permanent block needs no duplicate audit entry.
      if (
        account.status === 'BLOCKED' &&
        account.blocked_until === null
      ) {
        return {
          message: 'Account is already permanently blocked',
          account,
        };
      }

      const updatedRows: AccountRow[] = returningRows(await manager.query(
        `
        UPDATE accounts
        SET status = 'BLOCKED',
            blocked_until = NULL
        WHERE id = $1
        RETURNING
          id,
          full_name,
          phone,
          role,
          status,
          blocked_until
        `,
        [accountId],
      ));

      const updatedAccount = updatedRows[0];

      if (!updatedAccount) {
        throw new NotFoundException('Account not found');
      }

      await this.writeAudit(
        manager,
        actorId,
        'ACCOUNT_BLOCKED',
        accountId,
        normalizedReason,
        account.status,
        'BLOCKED',
      );

      return {
        message: 'Account blocked successfully',
        account: updatedAccount,
      };
    });
  }

  async unblockAccount(
    accountId: string,
    actorId: string,
    reason: string,
  ) {
    const normalizedReason = this.validateReason(reason);

    return this.dataSource.transaction(async (manager) => {
      const rows: AccountRow[] = await manager.query(
        `
        SELECT
          id,
          full_name,
          phone,
          role,
          status,
          blocked_until
        FROM accounts
        WHERE id = $1
        FOR UPDATE
        `,
        [accountId],
      );

      const account = rows[0];

      if (!account) {
        throw new NotFoundException('Account not found');
      }

      this.validateTarget(account, actorId, accountId);

      if (
        account.status === 'ACTIVE' &&
        account.blocked_until === null
      ) {
        return {
          message: 'Account is already active',
          account,
        };
      }

      const updatedRows: AccountRow[] = returningRows(await manager.query(
        `
        UPDATE accounts
        SET status = 'ACTIVE',
            blocked_until = NULL
        WHERE id = $1
        RETURNING
          id,
          full_name,
          phone,
          role,
          status,
          blocked_until
        `,
        [accountId],
      ));

      const updatedAccount = updatedRows[0];

      if (!updatedAccount) {
        throw new NotFoundException('Account not found');
      }

      await this.writeAudit(
        manager,
        actorId,
        'ACCOUNT_UNBLOCKED',
        accountId,
        normalizedReason,
        account.status,
        'ACTIVE',
      );

      return {
        message: 'Account unblocked successfully',
        account: updatedAccount,
      };
    });
  }
}
