import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * A callback moves money, so only TopUpNet may send one. It proves itself with
 * a shared secret. Without a configured secret every callback is refused.
 */
@Injectable()
export class TopUpNetCallbackGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined> }>();
    const expected = process.env.TOPUPNET_CALLBACK_SECRET;
    const received = request.headers['x-topupnet-token'];

    if (
      !expected ||
      !received ||
      !timingSafeEqual(digest(expected), digest(received))
    ) {
      throw new UnauthorizedException('Invalid callback token');
    }

    return true;
  }
}
