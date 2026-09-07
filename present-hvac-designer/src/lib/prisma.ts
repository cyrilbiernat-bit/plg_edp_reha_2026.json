import { PrismaClient } from '@prisma/client';

// Évite d'instancier un nouveau client Prisma à chaque hot-reload en dev.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export const isDatabaseConfigured = () => Boolean(process.env.DATABASE_URL);
