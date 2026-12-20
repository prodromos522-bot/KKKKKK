import { describe, it, expect, vi, beforeEach } from "vitest";

const mockGetRequestIP = vi.fn();
vi.mock("@tanstack/react-start/server", () => ({ getRequestIP: () => mockGetRequestIP() }));

import { enforceRateLimit } from "../lib/rate-limit.server";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("enforceRateLimit", () => {
  it("επιτρέπει αιτήματα κάτω από το όριο", () => {
    mockGetRequestIP.mockReturnValue("1.1.1.1");
    for (let i = 0; i < 5; i++) {
      expect(() =>
        enforceRateLimit("test/under-limit", { max: 5, windowMs: 60_000 }),
      ).not.toThrow();
    }
  });

  it("μπλοκάρει μόλις ξεπεραστεί το όριο μέσα στο παράθυρο", () => {
    mockGetRequestIP.mockReturnValue("2.2.2.2");
    for (let i = 0; i < 3; i++) {
      enforceRateLimit("test/over-limit", { max: 3, windowMs: 60_000 });
    }
    expect(() => enforceRateLimit("test/over-limit", { max: 3, windowMs: 60_000 })).toThrow();
    try {
      enforceRateLimit("test/over-limit", { max: 3, windowMs: 60_000 });
    } catch (err) {
      expect(err).toMatchObject({ status: 429 });
    }
  });

  it("διαφορετικά IPs έχουν ανεξάρτητα όρια", () => {
    mockGetRequestIP.mockReturnValue("3.3.3.3");
    enforceRateLimit("test/per-ip", { max: 1, windowMs: 60_000 });
    expect(() => enforceRateLimit("test/per-ip", { max: 1, windowMs: 60_000 })).toThrow();

    mockGetRequestIP.mockReturnValue("4.4.4.4");
    expect(() => enforceRateLimit("test/per-ip", { max: 1, windowMs: 60_000 })).not.toThrow();
  });

  it("διαφορετικές ενέργειες (action) για το ίδιο IP έχουν ανεξάρτητα όρια", () => {
    mockGetRequestIP.mockReturnValue("5.5.5.5");
    enforceRateLimit("test/action-a", { max: 1, windowMs: 60_000 });
    expect(() => enforceRateLimit("test/action-a", { max: 1, windowMs: 60_000 })).toThrow();
    expect(() => enforceRateLimit("test/action-b", { max: 1, windowMs: 60_000 })).not.toThrow();
  });

  it("το παράθυρο επαναφέρεται μετά τη λήξη του (fake timers)", () => {
    vi.useFakeTimers();
    mockGetRequestIP.mockReturnValue("6.6.6.6");
    enforceRateLimit("test/reset", { max: 1, windowMs: 1_000 });
    expect(() => enforceRateLimit("test/reset", { max: 1, windowMs: 1_000 })).toThrow();

    vi.advanceTimersByTime(1_001);
    expect(() => enforceRateLimit("test/reset", { max: 1, windowMs: 1_000 })).not.toThrow();
    vi.useRealTimers();
  });

  it("fail-open όταν δεν υπάρχει αναγνωρίσιμο IP", () => {
    mockGetRequestIP.mockReturnValue(undefined);
    for (let i = 0; i < 50; i++) {
      expect(() => enforceRateLimit("test/no-ip", { max: 1, windowMs: 60_000 })).not.toThrow();
    }
  });

  it("fail-open όταν getRequestIP πετάει exception (π.χ. εκτός request context)", () => {
    mockGetRequestIP.mockImplementation(() => {
      throw new Error("no active request");
    });
    expect(() => enforceRateLimit("test/throws", { max: 1, windowMs: 60_000 })).not.toThrow();
  });
});
