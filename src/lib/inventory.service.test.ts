import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertStock,
  checkStock,
  decrementStock,
  getAvailable,
  getReserved,
  getStock,
  releaseStock,
  releaseCartStock,
  reserveCartStock,
  reserveStock,
} from "./inventory.service";
import { ShopError } from "./errors";

/** Μικρή βοηθητική για να οριστεί το απόθεμα ενός προϊόντος για τα tests. */
function setStock(id: string, qty: number) {
  // Χρησιμοποιούμε reserve/release μέσω του δημόσιου API μόνο όπου γίνεται·
  // εδώ χρειαζόμαστε άμεσο έλεγχο, οπότε απευθυνόμαστε στο STOCK μέσω
  // decrement/reserve με επαρκή αρχική "άφθονη" τιμή και μετά τη μειώνουμε.
  // Απλούστερο: απευθείας εγγραφή μέσω του μη δημοσίου map — το κάνουμε με
  // παραγώγηση: ορίζουμε το απόθεμα κάνοντας decrement από 9999.
  const current = getStock(id);
  const target = qty;
  if (target < current) {
    // Μία κλήση με όλη τη διαφορά — το decrementStock δέχεται任意 ποσότητα.
    decrementStock([{ id, qty: current - target }]);
    if (getStock(id) !== target) {
      throw new Error(`setStock failed for ${id}: ${getStock(id)} !== ${target}`);
    }
  }
}

/** Καθαρίζει ό,τι κρατήματα έμειναν από προηγούμενο test. */
function releaseAll(ids: string[]) {
  for (const id of ids) {
    let guard = 0;
    while (getReserved(id) > 0 && guard++ < 100) {
      releaseStock(id, 1000);
    }
  }
}

describe("inventory.service", () => {
  const TEST_IDS = ["test-item-a", "test-item-b"];

  afterEach(() => {
    releaseAll(TEST_IDS);
    vi.useRealTimers();
  });

  describe("reserve / release", () => {
    it("κρατάει απόθεμα και μειώνει το διαθέσιμο", () => {
      setStock("test-item-a", 5);
      expect(getAvailable("test-item-a")).toBe(5);
      reserveStock("test-item-a", 2);
      expect(getReserved("test-item-a")).toBe(2);
      expect(getAvailable("test-item-a")).toBe(3);
    });

    it("releaseStock ελευθερώνει τα κρατήματα", () => {
      setStock("test-item-a", 5);
      reserveStock("test-item-a", 3);
      expect(getReserved("test-item-a")).toBe(3);
      releaseStock("test-item-a", 2);
      expect(getReserved("test-item-a")).toBe(1);
      releaseStock("test-item-a", 1);
      expect(getReserved("test-item-a")).toBe(0);
    });

    it("releaseStock χωρίς κράτημα δεν πετάει", () => {
      expect(() => releaseStock("test-item-a", 1)).not.toThrow();
      expect(getReserved("test-item-a")).toBe(0);
    });

    it("reserve σε άφθονο προϊόν (>=9000) δεν χρειάζεται κράτημα", () => {
      expect(getStock("plenty-item")).toBeGreaterThanOrEqual(9000);
      expect(reserveStock("plenty-item", 10)).toBe(true);
      expect(getAvailable("plenty-item")).toBe(9999);
    });
  });

  describe("over-reservation errors", () => {
    it("reserveStock πετάει όταν η ποσότητα ξεπερνά το διαθέσιμο", () => {
      setStock("test-item-b", 2);
      expect(() => reserveStock("test-item-b", 3)).toThrow(ShopError);
    });

    it("reserveStock πετάει όταν αθροιστικά ξεπερνά το διαθέσιμο", () => {
      setStock("test-item-b", 2);
      reserveStock("test-item-b", 1);
      expect(() => reserveStock("test-item-b", 2)).toThrow(ShopError);
      expect(getReserved("test-item-b")).toBe(1); // δεν άλλαξε
    });

    it("assertStock πετάει ShopError όταν λείπει απόθεμα", () => {
      setStock("test-item-b", 1);
      reserveStock("test-item-b", 1);
      expect(() =>
        assertStock([{ id: "test-item-b", qty: 1 }]),
      ).toThrow(ShopError);
    });

    it("assertStock περνά όταν το απόθεμα επαρκεί", () => {
      setStock("test-item-b", 5);
      expect(() => assertStock([{ id: "test-item-b", qty: 3 }])).not.toThrow();
    });

    it("assertStock επαναφέρει διαθέσιμο μετά releaseCartStock", () => {
      setStock("test-item-b", 3);
      reserveCartStock([{ id: "test-item-b", qty: 2 }]);
      expect(() =>
        reserveCartStock([{ id: "test-item-b", qty: 2 }]),
      ).toThrow(ShopError);
      releaseCartStock([{ id: "test-item-b", qty: 2 }]);
      expect(() => reserveCartStock([{ id: "test-item-b", qty: 2 }])).not.toThrow();
      releaseCartStock([{ id: "test-item-b", qty: 2 }]);
    });
  });

  describe("expired-reservation cleanup", () => {
    it("κρατήματα λήξης ελευθερώνονται αυτόματα", async () => {
      vi.useFakeTimers();
      const t0 = Date.now();
      vi.setSystemTime(t0);
      setStock("test-item-a", 1);
      reserveStock("test-item-a", 1);
      expect(getAvailable("test-item-a")).toBe(0);
      // 10 λεπτά μετά (TTL) λήγχει
      vi.setSystemTime(t0 + 10 * 60 * 1000 + 1);
      expect(getReserved("test-item-a")).toBe(0); // getReserved τρέχει cleanupExpired
      expect(getAvailable("test-item-a")).toBe(1);
    });

    it("μετά τη λήξη μπορεί να γίνει νέο κράτημα", () => {
      vi.useFakeTimers();
      const t0 = Date.now();
      vi.setSystemTime(t0);
      setStock("test-item-a", 1);
      reserveStock("test-item-a", 1);
      vi.setSystemTime(t0 + 10 * 60 * 1000 + 1);
      // Η λήξη έκανε το απόθεμα διαθέσιμο ξανά — νέο reserve πρέπει να πετύχει.
      expect(() => reserveStock("test-item-a", 1)).not.toThrow();
    });
  });

  describe("decrementStock", () => {
    it("μειώνει το απόθεμα και απελευθερώνει κρατήματα", () => {
      setStock("test-item-a", 5);
      reserveStock("test-item-a", 2);
      decrementStock([{ id: "test-item-a", qty: 2 }]);
      expect(getStock("test-item-a")).toBe(3);
      expect(getReserved("test-item-a")).toBe(0);
    });

    it("δεν μειώνει κάτω από το 0", () => {
      setStock("test-item-a", 2);
      decrementStock([{ id: "test-item-a", qty: 10 }]);
      expect(getStock("test-item-a")).toBe(0);
    });

    it("αγνοεί άφθονα προϊόντα (>=9000)", () => {
      const before = getStock("plenty-item");
      decrementStock([{ id: "plenty-item", qty: 5 }]);
      expect(getStock("plenty-item")).toBe(before);
    });
  });

  describe("checkStock", () => {
    it("αθροίζει ποσότητες ανά προϊόν", () => {
      setStock("test-item-b", 10);
      const checks = checkStock([
        { id: "test-item-b", qty: 1 },
        { id: "test-item-b", qty: 2 },
      ]);
      expect(checks).toHaveLength(1);
      expect(checks[0].requested).toBe(3);
      expect(checks[0].inStock).toBe(true);
    });

    it("inStock=false όταν το ζητούμενο υπερβαίνει το διαθέσιμο", () => {
      setStock("test-item-b", 1);
      reserveStock("test-item-b", 1);
      const checks = checkStock([{ id: "test-item-b", qty: 1 }]);
      expect(checks[0].inStock).toBe(false);
      releaseStock("test-item-b", 1);
    });
  });
});
