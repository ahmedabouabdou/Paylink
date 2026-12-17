export function moneyToCents(amount: string): bigint {
    const [whole, fraction = ''] = amount.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function centsToMoney(cents: bigint): string {
    const fraction = (cents % 100n).toString().padStart(2, '0');
    return `${cents / 100n}.${fraction}`;
}