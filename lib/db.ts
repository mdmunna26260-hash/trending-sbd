const globalAny: any = global;

let _prisma: any = (globalAny as any).__prisma;
if (!_prisma) {
  try {
    // Attempt real PrismaClient (needs `prisma generate` + binary engine).
    // In the Arena sandbox binaries.prisma.sh is blocked, so this throws and we
    // fall back to the mock DB which renders the storefront with seed data.
    const { PrismaClient } = require("@prisma/client");
    _prisma = new PrismaClient({
      log: process.env.NODE_ENV === "production" ? ["error"] : ["warn", "error"],
    });
    // test that it actually initialized (the placeholder throws on new)
    if (!_prisma.setting) throw new Error("Prisma client not initialized");
  } catch (e: any) {
    console.warn("[db] PrismaClient not available — using mock DB for preview:", e?.message);
    const { mockDb } = require("./db.mock");
    _prisma = mockDb;
  }
  if (process.env.NODE_ENV !== "production") (globalAny as any).__prisma = _prisma;
}
export const db: any = _prisma;
