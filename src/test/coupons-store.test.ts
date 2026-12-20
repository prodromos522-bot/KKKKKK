import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../lib/supabase.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("../lib/error-log.store", () => ({ logShopError: vi.fn() }));

import { resolveCoupon, incrementCouponUsage } from "../lib/coupons.store";
import { getSupabaseAdmin } from "../lib/supabase.server";

interface CouponRowOverrides {
  code?: string;
  type?: "percent" | "fixed";
  value?: number;
  min_spend?: number;
  expires_at?: string | null;
  max_uses?: number | null;
  used_count?: number;
  active?: boolean;
}

function makeSupabase(row: CouponRowOverrides | null, selectError: unknown = null) {
  const builder = {
    select: vi.fn(() => builder),
    ilike: vi.fn(() => builder),
    maybeSingle: vi.fn(() =>
      Promise.resolve({
        data: row
          ? {
              code: "SAVE10",
              type: "percent",
              value: 10,
              min_spend: 0,
              expires_at: null,
              max_uses: null,
              used_count: 0,
              active: true,
              ...row,
            }
          : null,
        error: selectError,
      }),
    ),
    rpc: vi.fn(() => Promise.resolve({ error: null as { message: string } | null })),
  };
  const from = vi.fn(() => builder);
  return { from, rpc: builder.rpc };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveCoupon", () => {
  it("υπολογίζει σωστά ποσοστιαία έκπτωση πάνω στο subtotal", async () => {
    const sb = makeSupabase({ type: "percent", value: 10 });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    const result = await resolveCoupon("save10", 50);
    expect(result.discount).toBe(5);
    expect(result.code).toBe("SAVE10");
  });

  it("υπολογίζει σταθερή έκπτωση ανεξάρτητα από το subtotal", async () => {
    const sb = makeSupabase({ type: "fixed", value: 7.5 });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    const result = await resolveCoupon("fixed7", 100);
    expect(result.discount).toBe(7.5);
  });

  it("απορρίπτει άγνωστο κωδικό", async () => {
    const sb = makeSupabase(null);
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("NOPE", 50)).rejects.toMatchObject({ status: 400 });
  });

  it("απορρίπτει ανενεργό κωδικό", async () => {
    const sb = makeSupabase({ active: false });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 50)).rejects.toMatchObject({ status: 400 });
  });

  it("απορρίπτει ληγμένο κωδικό", async () => {
    const sb = makeSupabase({ expires_at: new Date(Date.now() - 1000).toISOString() });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 50)).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("λήξει"),
    });
  });

  it("δέχεται κωδικό που δεν έχει λήξει ακόμα", async () => {
    const sb = makeSupabase({ expires_at: new Date(Date.now() + 60_000).toISOString() });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 50)).resolves.toMatchObject({ discount: 5 });
  });

  it("απορρίπτει κωδικό που έχει εξαντλήσει τον μέγιστο αριθμό χρήσεων", async () => {
    const sb = makeSupabase({ max_uses: 5, used_count: 5 });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 50)).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("εξαντλήσει"),
    });
  });

  it("δέχεται κωδικό όσο δεν έχει φτάσει το μέγιστο αριθμό χρήσεων", async () => {
    const sb = makeSupabase({ max_uses: 5, used_count: 4 });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 50)).resolves.toMatchObject({ discount: 5 });
  });

  it("απορρίπτει αν το subtotal είναι κάτω από το ελάχιστο όριο αγοράς", async () => {
    const sb = makeSupabase({ min_spend: 100 });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 50)).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("100.00"),
    });
  });

  it("δέχεται αν το subtotal φτάνει ακριβώς το ελάχιστο όριο αγοράς", async () => {
    const sb = makeSupabase({ min_spend: 100 });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 100)).resolves.toMatchObject({ discount: 10 });
  });

  it("απορρίπτει κενό κωδικό χωρίς να φτάσει καν στη Supabase", async () => {
    await expect(resolveCoupon("   ", 50)).rejects.toMatchObject({ status: 400 });
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
  });

  it("σφάλμα Supabase στο select μετατρέπεται σε 500", async () => {
    const sb = makeSupabase(null, { message: "db down" });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(resolveCoupon("SAVE10", 50)).rejects.toMatchObject({ status: 500 });
  });
});

describe("incrementCouponUsage", () => {
  it("καλεί το RPC increment_coupon_usage με τον κωδικό", async () => {
    const sb = makeSupabase({});
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await incrementCouponUsage("SAVE10");
    expect(sb.rpc).toHaveBeenCalledWith("increment_coupon_usage", { p_code: "SAVE10" });
  });

  it("δεν πετάει exception αν το RPC αποτύχει (best-effort)", async () => {
    const sb = makeSupabase({});
    sb.rpc.mockResolvedValue({ error: { message: "rpc failed" } });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(incrementCouponUsage("SAVE10")).resolves.toBeUndefined();
  });

  it("δεν πετάει exception αν η Supabase δεν είναι ρυθμισμένη", async () => {
    vi.mocked(getSupabaseAdmin).mockImplementation(() => {
      throw new Error("not configured");
    });

    await expect(incrementCouponUsage("SAVE10")).resolves.toBeUndefined();
  });
});
