const cron = require('node-cron');

const VALID_CATEGORIES = ['Food', 'Shopping', 'Streaming', 'Music', 'Education', 'Productivity', 'Design', 'Other'];

async function runDailyRefresh(prisma, anthropic) {
  const now = new Date();
  const dateStr  = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const monthYear = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  const prompt =
    `It is ${dateStr}. Find the most current, active student discount codes and deals available RIGHT NOW in ${monthYear}. Include:\n` +
    `- Any ongoing seasonal sales (back to school, Black Friday, holiday sales, etc.)\n` +
    `- UniDays verified student deals\n` +
    `- StudentBeans current offers\n` +
    `- Major retailer student discounts (Nike, Apple, Dell, Microsoft, Adobe, Spotify, Amazon)\n` +
    `- Any deals expiring soon that students should know about\n` +
    `- Local outlet deals if any are running nationally\n` +
    `For each deal include: brand, exact code or how to claim, discount amount, expiry date, category, and whether it requires student verification.\n\n` +
    `Return a JSON array of 8-15 deals. Each item must have exactly these fields:\n` +
    `- "brand": company name, max 40 chars (string)\n` +
    `- "domain": website domain e.g. "spotify.com", no www prefix (string)\n` +
    `- "emoji": one relevant emoji (string)\n` +
    `- "code": exact promo code, or short label like "UNIDAYS-VERIFY" if no code (string)\n` +
    `- "description": what the deal offers, 1-2 sentences, max 200 chars (string)\n` +
    `- "category": one of: Food, Shopping, Streaming, Music, Education, Productivity, Design, Other (string)\n` +
    `- "expiresIn": e.g. "7 days", "30 days", "Ongoing" (string)\n` +
    `- "isTrending": true if time-sensitive or seasonal right now (boolean)\n` +
    `- "trendingDays": days to keep as trending, 0 if not trending (integer)\n` +
    `- "isExpired": true only if this deal has definitively ended (boolean)\n\n` +
    `Return ONLY the JSON array. No markdown, no explanation.`;

  const response = await anthropic.messages.create({
    model:      'claude-haiku-4-5-20251001',
    max_tokens: 4096,
    system: [{
      type: 'text',
      text: 'You are a student deals researcher with current knowledge. Return ONLY a valid JSON array. No markdown, no explanation.',
      cache_control: { type: 'ephemeral' },
    }],
    messages: [{ role: 'user', content: prompt }],
  });

  const raw     = response.content[0]?.text?.trim() ?? '[]';
  const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();

  let deals = [];
  try {
    deals = JSON.parse(cleaned);
    if (!Array.isArray(deals)) deals = [];
  } catch { deals = []; }

  const seedUser = await prisma.user.findUnique({ where: { googleId: 'stackd-seed' } });
  if (!seedUser) {
    console.error('[codeFetcher] Seed user not found — skipping refresh');
    return { added: 0, updated: 0, expired: 0 };
  }

  let added = 0, updated = 0, expired = 0;

  for (const deal of deals) {
    if (!deal || typeof deal.brand !== 'string' || !deal.brand.trim()) continue;

    const brand    = String(deal.brand).slice(0, 40).trim();
    const category = VALID_CATEGORIES.includes(deal.category) ? deal.category : 'Other';
    const trendingUntil = deal.isTrending && Number(deal.trendingDays) > 0
      ? new Date(now.getTime() + Number(deal.trendingDays) * 24 * 60 * 60 * 1000)
      : null;

    const existing = await prisma.referralCode.findFirst({
      where: { brand, userId: seedUser.id, isExpired: false },
    });

    if (deal.isExpired) {
      if (existing) {
        await prisma.referralCode.update({
          where: { id: existing.id },
          data:  { isExpired: true, lastVerified: now },
        });
        expired++;
      }
      continue;
    }

    if (existing) {
      await prisma.referralCode.update({
        where: { id: existing.id },
        data: {
          code:          String(deal.code || '').toUpperCase().slice(0, 30).trim() || existing.code,
          description:   String(deal.description || '').slice(0, 200).trim()       || existing.description,
          expiresIn:     String(deal.expiresIn  || '').slice(0, 30).trim()         || existing.expiresIn,
          trendingUntil,
          lastVerified:  now,
        },
      });
      updated++;
    } else {
      const domain = String(deal.domain || '').toLowerCase().replace(/^www\./, '').slice(0, 100).trim();
      await prisma.referralCode.create({
        data: {
          brand,
          domain:       domain || brand.toLowerCase().replace(/\s+/g, '') + '.com',
          emoji:        String(deal.emoji || '🏷').slice(0, 4),
          code:         String(deal.code  || '').toUpperCase().slice(0, 30).trim() || 'EDU-DEAL',
          description:  String(deal.description || '').slice(0, 200).trim(),
          category,
          expiresIn:    String(deal.expiresIn || '30 days').slice(0, 30).trim(),
          coins:        0,
          yesVotes:     3,
          source:       'AI Daily Refresh',
          trendingUntil,
          lastVerified: now,
          userId:       seedUser.id,
        },
      });
      added++;
    }
  }

  return { added, updated, expired };
}

function startDailyRefreshCron(prisma, anthropic) {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log('[codeFetcher] ANTHROPIC_API_KEY not set — daily refresh disabled');
    return;
  }

  // 0 0 * * *  — every day at midnight server time
  cron.schedule('0 0 * * *', async () => {
    console.log('[codeFetcher] Starting daily deal refresh...');
    try {
      const { added, updated, expired } = await runDailyRefresh(prisma, anthropic);
      console.log(`[codeFetcher] Daily refresh complete: ${added} new deals added, ${updated} updated, ${expired} expired`);
    } catch (err) {
      console.error('[codeFetcher] Daily refresh failed:', err.message);
    }
  });

  console.log('[codeFetcher] Daily refresh cron scheduled (0 0 * * * — midnight)');
}

module.exports = { startDailyRefreshCron, runDailyRefresh };
