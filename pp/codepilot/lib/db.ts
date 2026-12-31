import { PrismaClient } from "@prisma/client";

// ASSUMPTION: the SQLite file lives at prisma/dev.db unless DATABASE_URL says otherwise.
// Passing the url explicitly keeps the client working even when Prisma's own .env loader is skipped.
const DATABASE_URL = process.env.DATABASE_URL ?? "file:./dev.db";

const globalRef = globalThis as unknown as { prisma?: PrismaClient };

export const db = (globalRef.prisma ??= new PrismaClient({ datasources: { db: { url: DATABASE_URL } } }));

if (process.env.NODE_ENV !== "production") globalRef.prisma = db;
