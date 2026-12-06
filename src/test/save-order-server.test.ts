import { describe, it, expect, vi, beforeEach } from "vitest";

// Mocks πριν από κάθε import του module υπό δοκιμή.
vi.mock("../lib/supabase.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("../lib/payment.service", () => ({
  paymentService: { capturePayment: vi.fn() },
}));
vi.mock("../lib/notification.service", () => ({
  sendNotification: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../lib/inventory.store", () => ({
  assertStockDb: vi.fn().mockResolvedValue(undefined),
  decrementStockDb: vi.fn().mockResolvedValue(undefined),
  lowStockIdsDb: vi.fn().mockResolvedValue([]),
  LOW_STOCK_THRESHOLD: 3,
}));

import { saveOrderServer } from "../lib/orders.functions";
import { getSupabaseAdmin } from "../lib/supabase.server";
import { paymentService } from "../lib/payment.service";
import { sendNotification } from "../lib/notification.service";
import { assertStockDb, decrementStockDb, lowStockIdsDb } from "../lib/inventory.store";
import { ShopError, ERROR_CODES } from "../lib/errors";

const VALID_INPUT = {
  number: "SV12345678",
  name: "Τεστ Πελάτης",
  email: "test@example.com",
  phone: "2100000000",
  address: "Οδος 1, Αθήνα",
  payment: "paypal",
  items: [{ id: "parodontax-classic", qty: 2 }],
  paymentIntentId: "intent-123",
  shippingMethod: "standard",
};

/** Ψευδο-supabase: .from().insert() / .update().eq() με configure σφάλματα. */
function makeSupabase(opts: { insertError?: unknown; selectSingle?: { data?: unknown; error?: unknown } } = {}) {
  const chained: Record<string, unknown> = {};
  const builder = {
    insert: vi.fn(() => Promise.resolve({ error: opts.insertError ?? null })),
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    single: vi.fn(() => Promise.resolve({ data: opts.selectSingle?.data ?? null, error: opts.selectSingle?.error ?? null })),
    update: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
  };
  const from = vi.fn(() => builder);
  return { from, builder };
}

// saveOrderServer είναι createServerFn handler — το καλούμε μέσω του
// εκτελέσιμου αντικειμένου. Σε test περιβάλλον το TanStack createServerFn
// επιστρέφει καλούμενη συνάρτηση (το .handler/αποτέλεσμα κρατά τον handler).
async function callSaveOrder(input: unknown) {
  const fn = saveOrderServer as unknown as (args?: unknown) => Promise<unknown>;
  // Ορισμένες εκδόσεις θέλουν { data: input }, άλλες το input απευθείας.
  try {
    return await fn.call(null, { data: input });
  } catch (e) {
    if (e instanceof TypeError) return await (fn as unknown as (i: unknown) => Promise<unknown>)(input);
    throw e;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("saveOrderServer", () => {
  it("happy path: pending insert, capture, payment record, paid update, decrement", async () => {
    const sb = makeSupabase();
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(paymentService.capturePayment).mockResolvedValue({
      ok: true,
      transactionId: "cap-1",
      amount: 13.3,
      currency: "EUR",
    });
    vi.mocked(lowStockIdsDb).mockResolvedValue([]);

    const result = (await callSaveOrder(VALID_INPUT)) as { ok: boolean; captureId: string | null };
    expect(result.ok).toBe(true);
    expect(result.captureId).toBe("cap-1");

    // capture κλήθηκε με τη μέθοδο και το intent
    expect(paymentService.capturePayment).toHaveBeenCalledWith("paypal", "intent-123", 13.3);
    // Η παραγγελία και το payment attempt αποθηκεύονται πριν από το capture.
    expect(sb.builder.insert).toHaveBeenCalled();
    expect(decrementStockDb).toHaveBeenCalled();
    expect(sendNotification).toHaveBeenCalled();
  });

  it("capture failure: pending order remains saved, stock is not decremented", async () => {
    const sb = makeSupabase();
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(paymentService.capturePayment).mockResolvedValue({
      ok: false,
      error: "provider down",
    });

    await expect(callSaveOrder(VALID_INPUT)).rejects.toMatchObject({
      code: ERROR_CODES.PAYMENT_PROVIDER_FAILED,
      status: 402,
    });
    expect(sb.builder.insert).toHaveBeenCalledTimes(2);
    expect(decrementStockDb).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("capture throw: αποτυγχάνει με το ίδιο σφάλμα", async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(makeSupabase() as never);
    vi.mocked(paymentService.capturePayment).mockRejectedValue(new Error("network"));

    await expect(callSaveOrder(VALID_INPUT)).rejects.toThrow("network");
    expect(decrementStockDb).not.toHaveBeenCalled();
  });

  it("insert failure: πετάει ShopError ORDER_SAVE_FAILED και ΔΕΝ μειώνει απόθεμα", async () => {
    const insertError = { message: "db down" };
    const sb = makeSupabase({ insertError });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(paymentService.capturePayment).mockResolvedValue({
      ok: true,
      transactionId: "cap-2",
      amount: 13.3,
      currency: "EUR",
    });

    await expect(callSaveOrder(VALID_INPUT)).rejects.toMatchObject({
      code: ERROR_CODES.ORDER_SAVE_FAILED,
      status: 500,
    });
    // Το decrement γίνεται ΜΟΝΟ μετά επιτυχημένη πληρωμή και αποθήκευση.
    expect(decrementStockDb).not.toHaveBeenCalled();
  });

  it("εκτός-σύνδεσης πληρωμή (bank): δεν καλεί capture, status = pending", async () => {
    const sb = makeSupabase();
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(lowStockIdsDb).mockResolvedValue([]);

    const result = (await callSaveOrder({ ...VALID_INPUT, payment: "bank", paymentIntentId: undefined })) as {
      ok: boolean;
      status: string;
      captureId: string | null;
    };
    expect(result.ok).toBe(true);
    expect(result.status).toBe("pending");
    expect(result.captureId).toBeNull();
    expect(paymentService.capturePayment).not.toHaveBeenCalled();
  });

  it("λήπτης low-stock ειδοποίησης καλείται για κάθε id", async () => {
    const sb = makeSupabase();
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(paymentService.capturePayment).mockResolvedValue({ ok: true, transactionId: "cap-3", amount: 13.3, currency: "EUR" });
    vi.mocked(lowStockIdsDb).mockResolvedValue(["a", "b"]);

    await callSaveOrder(VALID_INPUT);
    const lowStockCalls = vi.mocked(sendNotification).mock.calls.filter((c) => c[0] === "low-stock");
    expect(lowStockCalls).toHaveLength(2);
    expect(lowStockCalls.map((c) => c[2]?.productId)).toEqual(["a", "b"]);
  });

  it("αποτυχία notification δεν αποτυγχαίνει την παραγγελία", async () => {
    const sb = makeSupabase();
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(paymentService.capturePayment).mockResolvedValue({ ok: true, transactionId: "cap-4", amount: 13.3, currency: "EUR" });
    vi.mocked(sendNotification).mockRejectedValue(new Error("smtp down"));

    const result = (await callSaveOrder(VALID_INPUT)) as { ok: boolean };
    expect(result.ok).toBe(true);
    expect(decrementStockDb).toHaveBeenCalled();
  });

  it("assertStockDb rejection περνάει στον χρήστη (409)", async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(makeSupabase() as never);
    vi.mocked(assertStockDb).mockRejectedValue(
      new ShopError({
        domain: "inventory",
        code: ERROR_CODES.INSUFFICIENT_STOCK,
        message: "Το απόθεμα δεν επαρκεί.",
        status: 409,
      }),
    );

    await expect(callSaveOrder(VALID_INPUT)).rejects.toMatchObject({ status: 409 });
    expect(paymentService.capturePayment).not.toHaveBeenCalled();
  });
});
