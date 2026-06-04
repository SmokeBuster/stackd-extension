const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const seedCodes = [
  {
    brand:       'Spotify',
    domain:      'spotify.com',
    emoji:       '🎵',
    code:        'SPOTIFY-STUDENT',
    description: 'Student Premium plan — $5.99/month. Verify at spotify.com/student with your .edu email.',
    category:    'Music',
    coins:       50,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'Apple Music',
    domain:      'music.apple.com',
    emoji:       '🍎',
    code:        'UNIDAYS-VERIFY',
    description: 'Student plan — $5.99/month. Verify via UNiDAYS at music.apple.com/student.',
    category:    'Music',
    coins:       50,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'Amazon Prime Student',
    domain:      'amazon.com',
    emoji:       '📦',
    code:        'PRIME-STUDENT',
    description: '6 months free, then 50% off Prime. Sign up with your .edu email at amazon.com/studentprime.',
    category:    'Shopping',
    coins:       75,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'YouTube Premium',
    domain:      'youtube.com',
    emoji:       '▶️',
    code:        'YT-STUDENT',
    description: 'Student plan — $7.99/month ad-free YouTube + YouTube Music. Verify with .edu email.',
    category:    'Streaming',
    coins:       50,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'Hulu',
    domain:      'hulu.com',
    emoji:       '📺',
    code:        'HULU-STUDENT',
    description: 'Student plan — $1.99/month. Verify via UNiDAYS at hulu.com/student.',
    category:    'Streaming',
    coins:       50,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'Notion',
    domain:      'notion.so',
    emoji:       '📝',
    code:        'NOTION4EDU',
    description: 'Free Personal Pro plan for students. Apply with your .edu email at notion.so/product/notion-for-education.',
    category:    'Productivity',
    coins:       60,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'Figma',
    domain:      'figma.com',
    emoji:       '🎨',
    code:        'FIGMA-EDU',
    description: 'Free Figma Education plan with unlimited projects and full features. Apply at figma.com/education.',
    category:    'Design',
    coins:       60,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'GitHub',
    domain:      'github.com',
    emoji:       '🐙',
    code:        'GITHUB-EDU',
    description: 'Free GitHub Pro + 100+ developer tools via the Student Developer Pack. Apply at education.github.com.',
    category:    'Productivity',
    coins:       75,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'Canva',
    domain:      'canva.com',
    emoji:       '🖌️',
    code:        'CANVA-EDU',
    description: 'Free Canva Pro for students and teachers. Apply with your .edu email at canva.com/education.',
    category:    'Design',
    coins:       60,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
  {
    brand:       'Adobe Creative Cloud',
    domain:      'adobe.com',
    emoji:       '✏️',
    code:        'ADOBE-STUDENT',
    description: '60% off Creative Cloud All Apps. Verify your student status at adobe.com/students.',
    category:    'Design',
    coins:       80,
    expiresIn:   'Ongoing',
    yesVotes:    5,
    source:      'Verified Student Deal',
  },
];

async function main() {
  const teamUser = await prisma.user.upsert({
    where:  { googleId: 'stackd-seed' },
    update: {},
    create: { googleId: 'stackd-seed', email: 'seed@stackd.app', name: 'Stackd Team', coinBalance: 0 },
  });

  // Always replace seed-owned codes so re-running the seed refreshes the data
  const deleted = await prisma.referralCode.deleteMany({ where: { userId: teamUser.id } });
  if (deleted.count > 0) {
    console.log(`Removed ${deleted.count} old seed code(s).`);
  }

  const now = new Date();
  await prisma.referralCode.createMany({
    data: seedCodes.map(c => ({ ...c, userId: teamUser.id, lastVerified: now })),
  });
  console.log(`Seeded ${seedCodes.length} verified student deals.`);
}

main()
  .catch(err => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
