import { describe, it, expect } from "vitest";
import { subtotalOf, computeTotals, formatPrice, type Line } from "./pricing";
import { FREE_SHIPPING_THRESHOLD } from "./shipping";

describe("pricing.subtotalOf", () => {
  it("returns 0 for an empty cart", () => {
    expect(subtotalOf([])).toBe(0);
  });

  it("calculates subtotal for a single item", () => {
    const lines: Line[] = [{ price: 10, qty: 2 }];
    expect(subtotalOf(lines)).toBe(20);
  });

  it("calculates subtotal for multiple items", () => {
    const lines: Line[] = [
      { price: 10, qty: 2 },
      { price: 5.5, qty: 3 },
    ];
    expect(subtotalOf(lines)).toBe(36.5);
  });

  it("rounds to 2 decimal places", () => {
    const lines: Line[] = [{ price: 10.005, qty: 1 }];
    expect(subtotalOf(lines)).toBe(10.01);
  });

  it("handles zero quantity", () => {
    const lines: Line[] = [{ price: 100, qty: 0 }];
    expect(subtotalOf(lines)).toBe(0);
  });

  it("handles zero price", () => {
    const lines: Line[] = [{ price: 0, qty: 5 }];
    expect(subtotalOf(lines)).toBe(0);
  });
});

describe("pricing.computeTotals", () => {
  const baseLines: Line[] = [{ price: 50, qty: 1 }];

  it("returns standard shipping cost below free shipping threshold", () => {
    const totals = computeTotals(baseLines, "card", "standard");
    expect(totals.subtotal).toBe(50);
    expect(totals.shipping).toBe(3.9);
    expect(totals.total).toBe(53.9);
    expect(totals.remainingForFree).toBe(15.01); // 65 - 50 + 0.01
  });

  it("returns express shipping cost below threshold", () => {
    const totals = computeTotals(baseLines, "card", "express");
    expect(totals.shipping).toBe(7.9);
    expect(totals.total).toBe(57.9);
  });

  it("returns free shipping when above threshold", () => {
    const lines: Line[] = [{ price: 70, qty: 1 }];
    const totals = computeTotals(lines, "card", "standard");
    expect(totals.subtotal).toBe(70);
    expect(totals.shipping).toBe(0);
    expect(totals.total).toBe(70);
    expect(totals.remainingForFree).toBe(0);
  });

  it("charges shipping exactly at threshold (65 € is not free)", () => {
    const lines: Line[] = [{ price: 65, qty: 1 }];
    const totals = computeTotals(lines, "card", "standard");
    expect(totals.shipping).toBe(3.9);
    expect(totals.total).toBe(68.9);
  });

  it("uses default payment and shipping method", () => {
    const totals = computeTotals(baseLines);
    expect(totals.shipping).toBe(3.9);
    expect(totals.total).toBe(53.9);
  });

  it("handles empty cart", () => {
    const totals = computeTotals([], "card", "standard");
    expect(totals.subtotal).toBe(0);
    expect(totals.shipping).toBe(0);
    expect(totals.total).toBe(0);
    expect(totals.remainingForFree).toBe(FREE_SHIPPING_THRESHOLD + 0.01);
  });

  it("calculates remainingForFree correctly for small subtotal", () => {
    const lines: Line[] = [{ price: 10, qty: 1 }];
    const totals = computeTotals(lines, "card", "standard");
    expect(totals.remainingForFree).toBe(55.01); // 65 - 10 + 0.01
  });

  it("rounds total to 2 decimal places", () => {
    const lines: Line[] = [{ price: 10.005, qty: 1 }];
    const totals = computeTotals(lines, "card", "standard");
    expect(totals.total).toBe(13.91); // 10.01 + 3.9
  });

  it("supports all payment methods without affecting totals", () => {
    const methods = ["card", "paypal", "applepay", "googlepay", "klarna", "iris", "bank"];
    for (const method of methods) {
      const totals = computeTotals(baseLines, method, "standard");
      expect(totals.total).toBe(53.9);
    }
  });

  it("applies a discount to the subtotal, not to shipping", () => {
    const totals = computeTotals(baseLines, "card", "standard", 10);
    expect(totals.discount).toBe(10);
    expect(totals.shipping).toBe(3.9);
    expect(totals.total).toBe(43.9); // 50 - 10 + 3.9
  });

  it("clamps a discount larger than the subtotal (never a negative total)", () => {
    const totals = computeTotals(baseLines, "card", "standard", 999);
    expect(totals.discount).toBe(50);
    expect(totals.total).toBe(3.9); // 0 + shipping, never negative
  });

  it("rejects a negative discount (never increases the total)", () => {
    const totals = computeTotals(baseLines, "card", "standard", -10);
    expect(totals.discount).toBe(0);
    expect(totals.total).toBe(53.9);
  });

  it("does not let a discount cancel an already-earned free shipping", () => {
    const lines: Line[] = [{ price: 70, qty: 1 }];
    const totals = computeTotals(lines, "card", "standard", 20);
    expect(totals.shipping).toBe(0);
    expect(totals.total).toBe(50); // 70 - 20 + 0
  });
});

describe("pricing.formatPrice", () => {
  it("formats with 2 decimal places and euro symbol", () => {
    expect(formatPrice(10)).toBe("10,00 €");
  });

  it("formats large numbers with thousand separator", () => {
    expect(formatPrice(1234.5)).toBe("1.234,50 €");
  });

  it("formats zero", () => {
    expect(formatPrice(0)).toBe("0,00 €");
  });

  it("formats small decimals", () => {
    expect(formatPrice(0.5)).toBe("0,50 €");
  });
});
