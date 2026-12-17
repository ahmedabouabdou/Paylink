
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';

import { DataSource } from 'typeorm';

interface AuthenticatedRequest {
  user?: {
    sub: string;
  };
}

@Injectable()
export class AccountSupportGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    const actorId = request.user?.sub;

    if (!actorId) {
      throw new UnauthorizedException('Login required');
    }

    const rows = await this.dataSource.query(
      `
      SELECT id, role, status
      FROM accounts
      WHERE id = $1
      `,
      [actorId],
    );

    const actor = rows[0];

    if (!actor || actor.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }

    if (!['SUPPORT', 'ADMIN'].includes(actor.role)) {
      throw new ForbiddenException(
        'Support or admin access required',
      );
    }

    return true;
  }
}
