import test from "node:test";
import assert from "node:assert/strict";
import { totals, commissionAmount, sum } from "../src/core/finance.js";
import { csvCell } from "../src/modules/reports/routes.js";
test("financial definitions keep cash, recognized revenue and receivable distinct", () => {
  const t = totals({
    price: "1500000",
    discount: "100000",
    cost: "500000",
    revenue: "1000000",
    collected: "800000",
    refunds: "100000",
    extra_cost: "50000",
    commission: "45000",
  });
  assert.equal(t.receivable, "1400000");
  assert.equal(t.debt, "700000");
  assert.equal(t.net_collected, "700000");
  assert.equal(t.revenue, "1000000");
  assert.equal(t.gross_profit, "450000");
  assert.equal(t.net_profit, "405000");
});
test("exact integer VND and half-up basis point rounding", () => {
  assert.equal(commissionAmount(15n, 1000), 2n);
  assert.equal(commissionAmount(14n, 1000), 1n);
  assert.equal(commissionAmount(-999n, 1000), 0n);
  assert.equal(commissionAmount(99999999999999n, 9999), 99989999999999n);
  assert.equal(commissionAmount(0n, 0, 120000n), 120000n);
  assert.equal(sum(["99999999999999", "1"]), "100000000000000");
});
test("CSV export escapes quotes and spreadsheet formula prefixes", () => {
  assert.equal(csvCell('=HYPERLINK("evil")'), '"\'=HYPERLINK(""evil"")"');
  assert.equal(csvCell("+1"), `"'+1"`);
  assert.equal(csvCell("Nguyễn, Anh"), '"Nguyễn, Anh"');
});
