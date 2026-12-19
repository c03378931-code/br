import { PrismaClient } from '@prisma/client';
import { config } from '../config.js';

const globalForPrisma = globalThis as unknown as { __bbPrisma?: PrismaClient };

export const prisma =
  globalForPrisma.__bbPrisma ??
  new PrismaClient({
    log: config.isProd ? ['error'] : ['error', 'warn'],
  });

if (!config.isProd) globalForPrisma.__bbPrisma = prisma;

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
export type Db = PrismaClient | Tx;
