'use strict';
// Mengisi storage dengan 5 bucket, struktur folder, dan file contoh dari folder sample-files/.
// Jalankan: npm run seed   (berguna untuk mengulang kondisi awal setelah deploy)
const fs = require('fs');
const path = require('path');
const config = require('../src/config');

const SRC = path.join(__dirname, '..', 'sample-files');
if (!fs.existsSync(SRC)) { console.error('Folder sample-files tidak ditemukan.'); process.exit(1); }
let count = 0;
for (const bucket of fs.readdirSync(SRC)) {
  const from = path.join(SRC, bucket);
  if (!fs.statSync(from).isDirectory()) continue;
  fs.cpSync(from, path.join(config.storageDir, bucket), { recursive: true });
  count += 1;
}
console.log(`Selesai: ${count} bucket diisi pada ${config.storageDir}`);
