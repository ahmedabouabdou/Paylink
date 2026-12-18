import { ExecutionContext, UnauthorizedException } from '@nestjs/common';

import { TopUpNetCallbackGuard } from './topupnet-callback.guard';

describe('TopUpNetCallbackGuard', () => {
  const guard = new TopUpNetCallbackGuard();
  const original = process.env.TOPUPNET_CALLBACK_SECRET;
  const context = (token?: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ headers: { 'x-topupnet-token': token } }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    process.env.TOPUPNET_CALLBACK_SECRET = 'shared-secret';
  });

  afterAll(() => {
    if (original === undefined) delete process.env.TOPUPNET_CALLBACK_SECRET;
    else process.env.TOPUPNET_CALLBACK_SECRET = original;
  });

  it('accepts the shared secret', () => {
    expect(guard.canActivate(context('shared-secret'))).toBe(true);
  });

  it.each([undefined, '', 'forged'])('refuses the token %p', (token) => {
    expect(() => guard.canActivate(context(token))).toThrow(
      UnauthorizedException,
    );
  });

  it('refuses everything when no secret is configured', () => {
    delete process.env.TOPUPNET_CALLBACK_SECRET;
    expect(() => guard.canActivate(context(''))).toThrow(
      UnauthorizedException,
    );
  });
});
