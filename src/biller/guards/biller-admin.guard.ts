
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
    role: string;
  };
}

@Injectable()
export class BillerAdminGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();

    const userId = request.user?.sub;

    if (!userId) {
      throw new UnauthorizedException('Login required');
    }

    const accounts = await this.dataSource.query(
      `SELECT id, role, status
       FROM accounts
       WHERE id = $1`,
      [userId],
    );

    const account = accounts[0];

    if (!account || account.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }

    if (account.role !== 'ADMIN') {
      throw new ForbiddenException('Admin access required');
    }

    return true;
  }
}
