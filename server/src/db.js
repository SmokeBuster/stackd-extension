const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');

// Vercel's Neon integration does not always name the variable DATABASE_URL.
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_PRISMA_URL
  || process.env.DATABASE_URL_UNPOOLED;

// One client per process. Serverless instances reuse it between requests.
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString, max: 3, connectionTimeoutMillis: 10000 }),
});

module.exports = prisma;
