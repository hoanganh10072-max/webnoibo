export type ServiceMoney = {
  price: string;
  discount: string;
  cost: string;
  revenue: string;
  collected: string;
  refunds: string;
  extra_cost: string;
  commission: string;
};
export function totals(s: ServiceMoney) {
  const receivable = BigInt(s.price) - BigInt(s.discount),
    revenue = BigInt(s.revenue),
    collected = BigInt(s.collected),
    refunded = BigInt(s.refunds),
    cost = BigInt(s.cost),
    expense = BigInt(s.extra_cost),
    commission = BigInt(s.commission);
  return {
    receivable: receivable.toString(),
    revenue: revenue.toString(),
    collected: collected.toString(),
    refunds: refunded.toString(),
    net_collected: (collected - refunded).toString(),
    debt: (receivable - collected + refunded).toString(),
    cost: cost.toString(),
    expense: expense.toString(),
    commission: commission.toString(),
    gross_profit: (revenue - cost - expense).toString(),
    net_profit: (revenue - cost - expense - commission).toString(),
  };
}
export function commissionAmount(
  basis: bigint,
  rateBps: number,
  fixed?: bigint,
) {
  if (fixed !== undefined) return fixed;
  return ((basis > 0n ? basis : 0n) * BigInt(rateBps) + 5000n) / 10000n;
}
export function sum(values: (string | number)[]) {
  return values.reduce<bigint>((s, v) => s + BigInt(v), 0n).toString();
}
