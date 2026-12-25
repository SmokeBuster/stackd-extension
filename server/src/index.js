require('dotenv').config();

const crypto   = require('crypto');
const express  = require('express');
const cors     = require('cors');
const passport = require('passport');
const { Strategy: GoogleStrategy } = require('passport-google-oauth20');
const jwt      = require('jsonwebtoken');
const prisma   = require('./db');
const { askJson } = require('./ai');

// Vercel provides its production domain, so API_URL only needs setting elsewhere.
const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
const API_URL = (process.env.API_URL || vercelUrl || 'http://localhost:3001').replace(/\/$/, '');
// Signs login tokens. Without JWT_SECRET, derive a key from the private database address.
const JWT_SECRET = process.env.JWT_SECRET
  || crypto.createHmac('sha256', process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || crypto.randomBytes(32))
    .update('stackd-jwt').digest('hex');

const AI_DAILY_LIMIT = 15;
const WEEK = 7 * 24 * 60 * 60 * 1000;

const CODE_CATEGORIES = ['Food', 'Shopping', 'Streaming', 'Music', 'Education', 'Productivity', 'Design', 'Other'];
const PERK_CATEGORIES = ['Software & Tools', 'Banking & Money', 'Food & Dining', 'Travel & Transport',
  'Health & Wellness', 'Career & Jobs', 'Entertainment', 'Local Deals'];

const app = express();
app.use(cors({ origin: (origin, cb) => cb(null, !origin || origin.startsWith('chrome-extension://')) }));
app.use(express.json({ limit: '20kb' }));
app.use(passport.initialize());

const clean = (value, max) => String(value ?? '').trim().slice(0, max);
const httpUrl = value => (/^https?:\/\//i.test(value || '') ? clean(value, 500) : '');
const cleanDomain = value => {
  const d = clean(value, 100).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  return /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d) ? d : '';
};

// Express 4 does not catch errors from async handlers on its own.
const route = fn => (req, res, next) => fn(req, res, next).catch(next);

function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  try {
    req.userId = jwt.verify(header.replace(/^Bearer /, ''), JWT_SECRET).userId;
    next();
  } catch {
    res.status(401).json({ error: 'Please sign in again.' });
  }
}

// Caps paid AI calls per user per day.
async function useAiCredit(userId) {
  const day = new Date().toISOString().slice(0, 10);
  const usage = await prisma.aiUsage.upsert({
    where: { userId_day: { userId, day } },
    update: { count: { increment: 1 } },
    create: { userId, day, count: 1 },
  });
  return usage.count <= AI_DAILY_LIMIT;
}
const overLimit = res => res.status(429).json({ error: 'Daily AI limit reached. Try again tomorrow.' });

// ── Google sign-in ───────────────────────────────────────────────────────────
if (process.env.GOOGLE_CLIENT_ID) {
  passport.use(new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: `${API_URL}/auth/google/callback`,
    },
    (_access, _refresh, profile, done) => {
      const data = { name: profile.displayName, avatar: profile.photos?.[0]?.value ?? null };
      prisma.user.upsert({
        where: { googleId: profile.id },
        update: data,
        create: { ...data, googleId: profile.id, email: profile.emails[0].value },
      }).then(user => done(null, user), done);
    }
  ));
}

app.use('/auth/google', (_req, res, next) => (process.env.GOOGLE_CLIENT_ID ? next()
  : res.status(503).send('Sign-in is not set up yet.')));
app.get('/auth/google', passport.authenticate('google', { scope: ['profile', 'email'], session: false }));
app.get('/auth/google/callback',
  passport.authenticate('google', { session: false, failureRedirect: '/auth/failure' }),
  (req, res) => {
    const token = jwt.sign({ userId: req.user.id }, JWT_SECRET, { expiresIn: '30d' });
    res.redirect(`/auth/success?token=${token}`);
  });
app.get('/auth/success', (_req, res) => res.send('<p style="font-family:sans-serif">Signed in to Stackd. You can close this tab.</p>'));
app.get('/auth/failure', (_req, res) => res.status(401).send('<p>Sign-in failed. Close this tab and try again.</p>'));

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="font:16px/1.6 system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 16px;color:#17181c">${body}</body></html>`;
app.get('/', (_req, res) => res.send(page('Stackd: student deals', `<h1>Stackd</h1>
<p>A free Chrome extension that shows student discounts and shared referral codes on the sites you shop.</p>
<p><a href="https://chromewebstore.google.com/detail/jcaecmbglfgljfaboiemfknjenckmdhl">Add to Chrome</a></p>
<p>Sign in with Google is used only to share codes, vote and see campus perks.</p>
<p><a href="/privacy">Privacy policy</a> · <a href="mailto:gettstackd@gmail.com">gettstackd@gmail.com</a></p>`)));
app.get('/privacy', (_req, res) => res.send(page('Stackd privacy policy', require('./privacy.json'))));
app.get('/health', route(async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: 'ok', database: 'ok' });
}));

// ── Me ───────────────────────────────────────────────────────────────────────
const ME = { id: true, name: true, email: true, avatar: true, university: true };

app.get('/api/me', requireAuth, route(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId }, select: ME });
  if (!user) return res.status(401).json({ error: 'Please sign in again.' });
  res.json(user);
}));

app.put('/api/me/university', requireAuth, route(async (req, res) => {
  const university = clean(req.body.university, 80);
  if (!university) return res.status(400).json({ error: 'Pick a school.' });
  res.json(await prisma.user.update({ where: { id: req.userId }, data: { university }, select: ME }));
}));

// ── Deals and codes ──────────────────────────────────────────────────────────
app.get('/api/codes', route(async (_req, res) => {
  res.json(await prisma.referralCode.findMany({
    where: { isExpired: false },
    orderBy: { createdAt: 'desc' },
    take: 300,
    include: { user: { select: { name: true } } },
  }));
}));

app.post('/api/codes', requireAuth, route(async (req, res) => {
  const brand = clean(req.body.brand, 40);
  const domain = cleanDomain(req.body.domain);
  const code = clean(req.body.code, 30).toUpperCase();
  const description = clean(req.body.description, 200);
  const category = CODE_CATEGORIES.includes(req.body.category) ? req.body.category : 'Other';
  if (!brand || !domain || !code || !description) {
    return res.status(400).json({ error: 'Fill in every field. Website looks like "nike.com".' });
  }
  const duplicate = await prisma.referralCode.findFirst({ where: { domain, code, isExpired: false } });
  if (duplicate) return res.status(409).json({ error: 'That code is already listed.' });
  const today = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recent = await prisma.referralCode.count({ where: { userId: req.userId, createdAt: { gt: today } } });
  if (recent >= 10) return res.status(429).json({ error: 'You can share 10 codes a day.' });
  res.status(201).json(await prisma.referralCode.create({
    data: { brand, domain, code, description, category, userId: req.userId, source: 'community' },
  }));
}));

app.delete('/api/codes/:id', requireAuth, route(async (req, res) => {
  const { count } = await prisma.referralCode.deleteMany({ where: { id: req.params.id, userId: req.userId } });
  if (!count) return res.status(404).json({ error: 'Not found.' });
  res.json({ ok: true });
}));

app.post('/api/codes/:id/vote', requireAuth, route(async (req, res) => {
  const { vote } = req.body;
  const codeId = req.params.id;
  if (!['yes', 'no'].includes(vote)) return res.status(400).json({ error: 'Invalid vote.' });
  const code = await prisma.referralCode.findUnique({ where: { id: codeId } });
  if (!code) return res.status(404).json({ error: 'That code no longer exists.' });
  try {
    await prisma.codeVote.create({ data: { codeId, userId: req.userId, vote } });
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'You already voted on this one.' });
    throw err;
  }
  const bumped = await prisma.referralCode.update({
    where: { id: codeId },
    data: vote === 'yes' ? { yesVotes: { increment: 1 } } : { noVotes: { increment: 1 } },
  });
  const successRate = bumped.yesVotes / (bumped.yesVotes + bumped.noVotes);
  // Official student offers are never removed by votes.
  const isExpired = bumped.source === 'community' && bumped.noVotes >= 3 && successRate < 0.5;
  const updated = await prisma.referralCode.update({ where: { id: codeId }, data: { successRate, isExpired } });
  res.json({ yesVotes: updated.yesVotes, noVotes: updated.noVotes, successRate, isExpired });
}));

// ── Campus perks ─────────────────────────────────────────────────────────────
app.get('/api/benefits', requireAuth, route(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId } });
  const university = user?.university || 'Generic';
  const [benefits, upvotes] = await Promise.all([
    prisma.universityBenefit.findMany({
      where: { university: { in: [university, 'Generic'] }, isActive: true },
      orderBy: [{ upvotes: 'desc' }, { createdAt: 'asc' }],
    }),
    prisma.benefitUpvote.findMany({ where: { userId: req.userId } }),
  ]);
  const mine = new Set(upvotes.map(u => u.benefitId));
  res.json({ university, benefits: benefits.map(b => ({ ...b, userUpvoted: mine.has(b.id) })) });
}));

app.post('/api/benefits/discover', requireAuth, route(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId } });
  const university = user?.university;
  if (!university || university === 'Generic') return res.status(400).json({ error: 'Set your school first.' });

  const last = await prisma.universityDiscovery.findUnique({ where: { university } });
  if (last && Date.now() - last.lastRunAt.getTime() < WEEK) return res.json({ added: 0 });
  if (!(await useAiCredit(req.userId))) return overLimit(res);

  const perks = await askJson(
    'You research student benefits. Only list perks you are confident exist. Reply with a JSON array only.',
    `List up to 10 student perks at ${university}. Fields: title, description, savings, howToClaim, category (one of ${PERK_CATEGORIES.join(', ')}), sourceUrl (official page or "").`
  );
  const data = (Array.isArray(perks) ? perks : []).filter(p => p?.title).slice(0, 10).map(p => ({
    university,
    title: clean(p.title, 80),
    description: clean(p.description, 300),
    savings: clean(p.savings, 50) || 'Varies',
    howToClaim: clean(p.howToClaim, 300),
    category: PERK_CATEGORIES.includes(p.category) ? p.category : 'Software & Tools',
    sourceUrl: httpUrl(p.sourceUrl),
    isAiDiscovered: true,
  }));
  if (!data.length) return res.status(502).json({ error: 'AI search is unavailable right now.' });
  await prisma.$transaction([
    prisma.universityBenefit.deleteMany({ where: { university, isAiDiscovered: true } }),
    prisma.universityBenefit.createMany({ data }),
    prisma.universityDiscovery.upsert({ where: { university }, update: { lastRunAt: new Date() }, create: { university } }),
  ]);
  res.json({ added: data.length });
}));

app.post('/api/benefits/community', requireAuth, route(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId } });
  if (!user?.university) return res.status(400).json({ error: 'Set your school first.' });
  const data = {
    title: clean(req.body.title, 80),
    description: clean(req.body.description, 300),
    savings: clean(req.body.savings, 50),
    howToClaim: clean(req.body.howToClaim, 300),
  };
  if (Object.values(data).some(v => !v)) return res.status(400).json({ error: 'Fill in every field.' });
  res.status(201).json(await prisma.universityBenefit.create({
    data: {
      ...data,
      university: user.university,
      category: PERK_CATEGORIES.includes(req.body.category) ? req.body.category : 'Software & Tools',
      sourceUrl: httpUrl(req.body.sourceUrl),
      communityAdded: true,
      addedByUserId: req.userId,
    },
  }));
}));

app.post('/api/benefits/:id/upvote', requireAuth, route(async (req, res) => {
  const benefitId = req.params.id;
  const benefit = await prisma.universityBenefit.findUnique({ where: { id: benefitId } });
  if (!benefit) return res.status(404).json({ error: 'That perk no longer exists.' });
  const key = { benefitId_userId: { benefitId, userId: req.userId } };
  const existing = await prisma.benefitUpvote.findUnique({ where: key });
  if (existing) await prisma.benefitUpvote.delete({ where: key });
  else await prisma.benefitUpvote.create({ data: { benefitId, userId: req.userId } });
  const upvotes = await prisma.benefitUpvote.count({ where: { benefitId } });
  await prisma.universityBenefit.update({ where: { id: benefitId }, data: { upvotes } });
  res.json({ upvotes, userUpvoted: !existing });
}));

// ── AI search: ideas to check, never invented codes, never saved ─────────────
app.post('/api/search/ai', requireAuth, route(async (req, res) => {
  const query = clean(req.body.query, 80);
  if (!query) return res.status(400).json({ error: 'Type something to search.' });
  if (!(await useAiCredit(req.userId))) return overLimit(res);
  const results = await askJson(
    'You help students find discounts. Never invent promo codes. Only list programs you are confident exist. Reply with a JSON array only.',
    `Student discount programs for: "${query}". Up to 5. Fields: brand, discount (one short sentence), domain.`,
    1000
  );
  if (!Array.isArray(results)) return res.status(502).json({ error: 'AI search is unavailable right now.' });
  res.json({
    results: results.map(r => ({ brand: clean(r?.brand, 40), discount: clean(r?.discount, 160), domain: cleanDomain(r?.domain) }))
      .filter(r => r.brand && r.domain).slice(0, 5),
  });
}));

app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: 'Something went wrong. Try again.' });
});

if (require.main === module) {
  const port = process.env.PORT || 3001;
  app.listen(port, () => console.log(`Stackd API on port ${port}`));
}

module.exports = app;
