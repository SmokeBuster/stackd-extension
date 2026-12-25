// Official student programs. Safe to run repeatedly: adds or updates, never deletes.
require('dotenv').config();
const prisma = require('../src/db');

const deals = [
  ['Spotify', 'spotify.com', 'Music', 'Discounted Premium for verified students.', 'https://www.spotify.com/us/student/'],
  ['Apple Music', 'music.apple.com', 'Music', 'Student plan at a lower monthly price.', 'https://www.apple.com/apple-music/'],
  ['Amazon Prime', 'amazon.com', 'Shopping', 'Prime for students and young adults: free trial, then a reduced price.', 'https://www.amazon.com/joinstudent'],
  ['YouTube Premium', 'youtube.com', 'Streaming', 'Student plan for ad-free YouTube and YouTube Music.', 'https://www.youtube.com/premium/student'],
  ['Hulu', 'hulu.com', 'Streaming', 'Reduced-price ad-supported plan for students.', 'https://www.hulu.com/student'],
  ['Notion', 'notion.so', 'Productivity', 'Free education plan with a school email.', 'https://www.notion.com/product/notion-for-education'],
  ['Figma', 'figma.com', 'Design', 'Free education plan for verified students.', 'https://www.figma.com/education/'],
  ['GitHub', 'github.com', 'Education', 'Student Developer Pack: free developer tools.', 'https://education.github.com/pack'],
  ['Adobe', 'adobe.com', 'Design', 'Student pricing on Creative Cloud.', 'https://www.adobe.com/creativecloud/buy/students.html'],
];

async function main() {
  const team = await prisma.user.upsert({
    where: { googleId: 'stackd-seed' },
    update: {},
    create: { googleId: 'stackd-seed', email: 'seed@stackd.app', name: 'Stackd' },
  });
  for (const [brand, domain, category, description, url] of deals) {
    const data = { brand, domain, category, description, url, code: '', source: 'official', isExpired: false };
    const existing = await prisma.referralCode.findFirst({ where: { userId: team.id, domain } });
    if (existing) await prisma.referralCode.update({ where: { id: existing.id }, data });
    else await prisma.referralCode.create({ data: { ...data, userId: team.id } });
  }
  console.log(`Seeded ${deals.length} official student deals.`);
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
