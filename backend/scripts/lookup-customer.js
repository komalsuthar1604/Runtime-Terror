'use strict';

// Manual check of the returning-customer lookup (rules R9 + R10) against DATABASE_URL.
// Usage: node scripts/lookup-customer.js "Sunita Devi Kumari" 1978-01-19 [PAN]
const { loadConfig } = require('../src/config');
const { createRepo, SIMILAR_NAME_THRESHOLD } = require('../src/repo');

async function main() {
  const [name, dob, pan] = process.argv.slice(2);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(dob || '')) {
    throw new Error('Usage: node scripts/lookup-customer.js "<name>" <YYYY-MM-DD> [PAN]');
  }
  const config = loadConfig();
  if (!config.databaseUrl) throw new Error('DATABASE_URL is not set in the root .env');

  const repo = createRepo(config.databaseUrl);
  try {
    if (pan) {
      const exact = await repo.findCustomerByPanAndDob(pan.toUpperCase(), dob);
      console.log('R9 exact PAN + DOB:', exact ? `${exact.customer_code} ${exact.name}` : 'no match');
    }
    const similar = await repo.findSimilarCustomers(name, dob);
    console.log(`R10 same DOB + similar name (threshold ${SIMILAR_NAME_THRESHOLD}):`);
    if (similar.length === 0) console.log('  no candidates');
    for (const c of similar) {
      console.log(`  ${c.customer_code}  "${c.name}"  similarity=${c.similarity.toFixed(2)}  PAN ${c.pan ? 'on file' : 'missing'}`);
    }
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error(`[lookup] failed: ${err.message}`);
  process.exit(1);
});
