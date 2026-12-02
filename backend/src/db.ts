import { PrismaClient } from '@prisma/client';
import { createClient } from 'redis';

export const prisma = new PrismaClient();
export const redis = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true,
  socket: { connectTimeout: 5000, reconnectStrategy: attempts => attempts >= 3 ? new Error('Redis unavailable') : Math.min(500 * (attempts + 1), 1500) } });
redis.on('error', () => console.error('Redis unavailable; requests requiring Redis will fail closed.'));

