import { FraudChain, FraudContext, FraudRule } from './fraud-chain';

describe('FraudChain', () => {
    const context = {} as FraudContext;
    const rule = (reason: string | null): FraudRule => ({
        evaluate: jest.fn().mockResolvedValue(reason ? { reason } : null),
    });

    it('passes when every rule passes', async () => {
        await expect(new FraudChain([rule(null), rule(null)]).run(context)).resolves.toBeNull();
    });

    it('stops at the first rejection', async () => {
        const last = rule(null);
        const result = await new FraudChain([rule('blocked'), last]).run(context);

        expect(result).toEqual({ reason: 'blocked' });
        expect(last.evaluate).not.toHaveBeenCalled();
    });
});