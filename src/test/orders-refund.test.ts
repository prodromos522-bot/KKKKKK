import { describe, it, expect, vi, beforeEach } from "vitest";

// Ίδιο μοτίβο με save-order-server.test.ts: mock το createServerFn ώστε να
// τρέχει τον input validator και μετά το πραγματικό handler, χωρίς να
// χρειάζεται το compile-time transform/Start context του TanStack Start.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (input: unknown) => unknown = (input) => input;
    const api = {
      inputValidator(fn: (input: unknown) => unknown) {
        validate = fn;
        return api;
      },
      handler(fn: (ctx: { data: unknown }) => unknown) {
        const callable = async (opts?: { data?: unknown }) => {
          const data = validate(opts?.data);
          return fn({ data });
        };
        return callable;
      },
    };
    return api;
  },
}));
vi.mock("../lib/supabase.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("../lib/payment.service", () => ({
  paymentService: { capturePayment: vi.fn(), refundPayment: vi.fn() },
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
vi.mock("../lib/error-log.store", () => ({ logShopError: vi.fn() }));
// requireAdminPassword: ο admin κωδικός επαληθεύεται αλλού (δικά του tests
// υπάρχουν έμμεσα μέσω των admin-gated server functions) — εδώ θέλουμε μόνο
// να περάσει, ώστε να δοκιμάσουμε τη λογική της επιστροφής χρημάτων.
vi.mock("../lib/errors", async () => {
  const actual = await vi.importActual<typeof import("../lib/errors")>("../lib/errors");
  return { ...actual, requireAdminPassword: vi.fn() };
});

import { updateOrderStatus } from "../lib/orders.functions";
import { getSupabaseAdmin } from "../lib/supabase.server";
import { paymentService } from "../lib/payment.service";
import { sendNotification } from "../lib/notification.service";

/** Ψευδο-supabase: .from("orders").select().eq().single() + .update().eq() */
function makeSupabase(currentOrder: Record<string, unknown>) {
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    single: vi.fn(() => Promise.resolve({ data: currentOrder, error: null })),
    update: vi.fn(() => builder),
  };
  // Το .update(...).eq(...) πρέπει να λήξει σε Promise{error: null} — το
  // builder.eq επιστρέφει πάντα το ίδιο builder object, οπότε κάνουμε το
  // builder "thenable" ώστε `await supabase.from().update().eq()` να δουλέψει.
  const thenable = Object.assign(builder, {
    then(resolve: (v: { error: null }) => void) {
      resolve({ error: null });
    },
  });
  const from = vi.fn(() => thenable);
  return { from, builder: thenable };
}

async function callUpdateOrderStatus(input: unknown) {
  const fn = updateOrderStatus as unknown as (args: { data: unknown }) => Promise<unknown>;
  return fn({ data: input });
}

const BASE_INPUT = {
  password: "irrelevant-mocked",
  number: "SV12345678",
  status: "refunded",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("updateOrderStatus — επιστροφή χρημάτων (refund)", () => {
  it("online πληρωμή (paypal) με capture id: επιτυχής refund ενημερώνει το status και ειδοποιεί τον πελάτη", async () => {
    const sb = makeSupabase({
      status: "paid",
      payment: "paypal",
      paypal_capture_id: "cap-1",
      total: "25.00",
      email: "client@example.com",
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(paymentService.refundPayment).mockResolvedValue({ ok: true });

    const result = (await callUpdateOrderStatus(BASE_INPUT)) as { ok: boolean };

    expect(paymentService.refundPayment).toHaveBeenCalledWith("paypal", "cap-1", 25);
    expect(sb.builder.update).toHaveBeenCalledWith(expect.objectContaining({ status: "refunded" }));
    expect(sendNotification).toHaveBeenCalledWith(
      "refund-confirmation",
      "client@example.com",
      expect.objectContaining({ orderNumber: "SV12345678", amount: 25 }),
    );
    expect(result.ok).toBe(true);
  });

  it("αποτυχημένο refund στο PayPal: η κατάσταση ΔΕΝ αλλάζει και δεν στέλνεται email", async () => {
    const sb = makeSupabase({
      status: "paid",
      payment: "paypal",
      paypal_capture_id: "cap-2",
      total: "25.00",
      email: "client@example.com",
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);
    vi.mocked(paymentService.refundPayment).mockResolvedValue({
      ok: false,
      error: "insufficient funds",
    });

    await expect(callUpdateOrderStatus(BASE_INPUT)).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("ΔΕΝ άλλαξε"),
    });

    expect(sb.builder.update).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("τραπεζική κατάθεση (offline): δεν καλεί refundPayment, ενημερώνει κατευθείαν το status", async () => {
    const sb = makeSupabase({
      status: "paid",
      payment: "bank",
      paypal_capture_id: null,
      total: "25.00",
      email: "client@example.com",
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await callUpdateOrderStatus(BASE_INPUT);

    expect(paymentService.refundPayment).not.toHaveBeenCalled();
    expect(sb.builder.update).toHaveBeenCalledWith(expect.objectContaining({ status: "refunded" }));
    expect(sendNotification).toHaveBeenCalled();
  });

  it("online πληρωμή χωρίς capture id (ποτέ δεν ολοκληρώθηκε capture): δεν καλεί το PayPal, ενημερώνει κατευθείαν", async () => {
    const sb = makeSupabase({
      status: "paid",
      payment: "paypal",
      paypal_capture_id: null,
      total: "25.00",
      email: "client@example.com",
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await callUpdateOrderStatus(BASE_INPUT);
    expect(paymentService.refundPayment).not.toHaveBeenCalled();
    expect(sb.builder.update).toHaveBeenCalledWith(expect.objectContaining({ status: "refunded" }));
  });

  it("μη έγκυρη μετάβαση κατάστασης απορρίπτεται πριν φτάσει καν στο refund", async () => {
    const sb = makeSupabase({
      status: "cancelled",
      payment: "paypal",
      paypal_capture_id: "cap-3",
      total: "25.00",
      email: "client@example.com",
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await expect(callUpdateOrderStatus(BASE_INPUT)).rejects.toMatchObject({ status: 409 });
    expect(paymentService.refundPayment).not.toHaveBeenCalled();
  });

  it("ίδια κατάσταση με πριν δεν ξαναδοκιμάζει refund (δεν είναι νέα μετάβαση)", async () => {
    const sb = makeSupabase({
      status: "refunded",
      payment: "paypal",
      paypal_capture_id: "cap-4",
      total: "25.00",
      email: "client@example.com",
    });
    vi.mocked(getSupabaseAdmin).mockReturnValue(sb as never);

    await callUpdateOrderStatus(BASE_INPUT);
    expect(paymentService.refundPayment).not.toHaveBeenCalled();
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
