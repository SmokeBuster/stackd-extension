const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const fs = require('fs');
const path = require('path');

// Vercel only uploads files it can see the code using. Prisma loads this one indirectly,
// so name it here or the deployed server cannot query the database.
fs.existsSync(path.join(__dirname, '../node_modules/.prisma/client/query_compiler_bg.wasm'));

// Vercel's Neon integration does not always name the variable DATABASE_URL.
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_PRISMA_URL
  || process.env.DATABASE_URL_UNPOOLED;

// One client per process. Serverless instances reuse it between requests.
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString, max: 3, connectionTimeoutMillis: 10000 }),
});

module.exports = prisma;
