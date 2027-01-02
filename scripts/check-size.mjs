import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve(process.cwd(), 'dist/assets');
if (!fs.existsSync(assetsDir)) {
  console.error('dist/assets not found. Run npm run build first.');
  process.exit(1);
}

const BUDGETS_KB = [
  { match: /^index-.*\.js$/, maxGzipKb: 80, label: 'App shell JS' },
  { match: /^index-.*\.css$/, maxGzipKb: 28, label: 'Main CSS' },
  { match: /^fsrs-.*\.js$/, maxGzipKb: 15, label: 'FSRS-6 chunk' },
  { match: /^gsap-.*\.js$/, maxGzipKb: 32, label: 'GSAP chunk' },
  { match: /^questions-bank-.*\.js$/, maxGzipKb: 75, label: 'Questions bank chunk' },
];

const files = fs.readdirSync(assetsDir).filter((f) => /\.(js|css)$/.test(f));
let failed = false;

console.log('\nBundle Size Budget Report (gzip):');
console.log('-------------------------------------------------------------------');

for (const file of files) {
  const full = path.join(assetsDir, file);
  const buf = fs.readFileSync(full);
  const gz = zlib.gzipSync(buf, { level: 9 });
  const rawKb = (buf.length / 1024).toFixed(2);
  const gzKb = gz.length / 1024;

  const rule = BUDGETS_KB.find((b) => b.match.test(file));
  if (rule) {
    const ok = gzKb <= rule.maxGzipKb;
    if (!ok) failed = true;
    console.log(
      `${ok ? 'OK  ' : 'FAIL'} ${file.padEnd(36)} ${rawKb.padStart(7)} kB | ${gzKb.toFixed(2).padStart(6)} kB gzip (limit ${rule.maxGzipKb} kB) [${rule.label}]`
    );
  } else {
    console.log(`INFO ${file.padEnd(36)} ${rawKb.padStart(7)} kB | ${gzKb.toFixed(2).padStart(6)} kB gzip`);
  }
}

console.log('-------------------------------------------------------------------');
if (failed) {
  console.error('Size budget exceeded!');
  process.exit(1);
}
console.log('All size budgets passed.');
