'use strict';
// Pengujian API otomatis (Node.js built-in test runner). Jalankan: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const ZIPLIKE = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);

async function startServer(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bucket-test-'));
  const port = 41000 + Math.floor(Math.random() * 2000);
  const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', STORAGE_DIR: dir, ...env }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i += 1) { try { const r = await fetch(`${base}/api/health`); if (r.ok) break; } catch { /* tunggu */ } await new Promise((r) => setTimeout(r, 100)); }
  return { base, dir, stop: () => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const j = (base, p, opts = {}) => fetch(base + p, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
const up = (base, bucket, folder, name, buf, type = 'application/octet-stream') => {
  const fd = new FormData(); fd.append('files', new Blob([buf], { type }), name);
  return fetch(`${base}/api/buckets/${bucket}/upload?path=${encodeURIComponent(folder)}`, { method: 'POST', body: fd });
};

let s;
before(async () => { s = await startServer(); });
after(() => s.stop());

test('health check berjalan', async () => {
  const r = await fetch(`${s.base}/api/health`); assert.equal(r.status, 200); assert.equal((await r.json()).status, 'ok');
});

test('membuat bucket: valid, nama tidak valid, dan duplikat', async () => {
  let r = await j(s.base, '/api/buckets', { method: 'POST', body: { name: 'bucket-akademik' } }); assert.equal(r.status, 201);
  r = await j(s.base, '/api/buckets', { method: 'POST', body: { name: 'Bucket Akademik' } }); assert.equal(r.status, 400);
  r = await j(s.base, '/api/buckets', { method: 'POST', body: { name: '../etc' } }); assert.equal(r.status, 400);
  r = await j(s.base, '/api/buckets', { method: 'POST', body: { name: 'bucket-akademik' } }); assert.equal(r.status, 409);
  for (const n of ['bucket-dosen', 'bucket-materi', 'bucket-administrasi', 'bucket-arsip']) assert.equal((await j(s.base, '/api/buckets', { method: 'POST', body: { name: n } })).status, 201);
  const list = await (await j(s.base, '/api/buckets')).json(); assert.equal(list.bucketCount, 5);
});

test('membuat folder bertingkat dan menolak nama berbahaya', async () => {
  let r = await j(s.base, '/api/buckets/bucket-akademik/folders', { method: 'POST', body: { path: '', name: 'Data_Mahasiswa' } }); assert.equal(r.status, 201);
  r = await j(s.base, '/api/buckets/bucket-akademik/folders', { method: 'POST', body: { path: 'Data_Mahasiswa', name: 'Angkatan_2024' } }); assert.equal(r.status, 201);
  r = await j(s.base, '/api/buckets/bucket-akademik/folders', { method: 'POST', body: { path: '', name: '../luar' } }); assert.equal(r.status, 400);
  r = await j(s.base, '/api/buckets/bucket-akademik/folders', { method: 'POST', body: { path: '', name: 'Data_Mahasiswa' } }); assert.equal(r.status, 409);
  r = await j(s.base, '/api/buckets/bucket-akademik/folders', { method: 'POST', body: { path: 'tidak-ada', name: 'X' } }); assert.equal(r.status, 404);
});

test('upload: format valid diterima, format/isi palsu ditolak', async () => {
  let r = await up(s.base, 'bucket-akademik', 'Data_Mahasiswa', 'Data Mahasiswa.pdf', PDF); assert.equal(r.status, 201);
  r = await up(s.base, 'bucket-akademik', 'Data_Mahasiswa', 'rekap.xlsx', ZIPLIKE); assert.equal(r.status, 201);
  r = await up(s.base, 'bucket-akademik', 'Data_Mahasiswa', 'foto.jpg', JPG); assert.equal(r.status, 201);
  r = await up(s.base, 'bucket-akademik', 'Data_Mahasiswa', 'virus.exe', PDF); assert.equal(r.status, 415);
  r = await up(s.base, 'bucket-akademik', 'Data_Mahasiswa', 'palsu.pdf', Buffer.from('ini bukan pdf')); assert.equal(r.status, 415);
  const list = await (await j(s.base, '/api/buckets/bucket-akademik/objects?path=Data_Mahasiswa')).json();
  assert.deepEqual(list.files.map((f) => f.name).sort(), ['Data Mahasiswa.pdf', 'foto.jpg', 'rekap.xlsx']);
});

test('nama file duplikat diberi akhiran (1) dan nama unicode dipertahankan', async () => {
  await up(s.base, 'bucket-akademik', '', 'Laporan Nilai.pdf', PDF);
  const r = await up(s.base, 'bucket-akademik', '', 'Laporan Nilai.pdf', PDF); const body = await r.json();
  assert.equal(body.uploaded[0].name, 'Laporan Nilai (1).pdf');
  const u = await (await up(s.base, 'bucket-akademik', '', 'Skripsi_Zoë.pdf', PDF)).json(); assert.equal(u.uploaded[0].name, 'Skripsi_Zoë.pdf');
});

test('upload ke bucket atau folder yang tidak ada ditolak', async () => {
  assert.equal((await up(s.base, 'bucket-tidak-ada', '', 'a.pdf', PDF)).status, 404);
  assert.equal((await up(s.base, 'bucket-akademik', 'folder-fiktif', 'a.pdf', PDF)).status, 404);
});

test('path traversal diblokir', async () => {
  let r = await fetch(`${s.base}/api/buckets/bucket-akademik/objects?path=${encodeURIComponent('../bucket-dosen')}`); assert.equal(r.status, 400);
  r = await fetch(`${s.base}/api/buckets/bucket-akademik/objects?path=${encodeURIComponent('..')}`); assert.equal(r.status, 400);
  r = await fetch(`${s.base}/files/bucket-akademik/..%2f..%2fserver.js`); assert.ok([400, 404].includes(r.status));
  // Path absolut dianggap relatif terhadap bucket, sehingga tidak pernah keluar dari bucket (hasilnya 404).
  r = await fetch(`${s.base}/api/buckets/bucket-akademik/objects?path=${encodeURIComponent('/etc/passwd')}`); assert.equal(r.status, 404);
});

test('file dapat diakses publik, inline dan sebagai unduhan', async () => {
  let r = await fetch(`${s.base}/files/bucket-akademik/Data_Mahasiswa/Data%20Mahasiswa.pdf`);
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /pdf/); assert.match(r.headers.get('content-disposition'), /^inline/);
  r = await fetch(`${s.base}/files/bucket-akademik/Data_Mahasiswa/Data%20Mahasiswa.pdf?download=1`); assert.match(r.headers.get('content-disposition'), /^attachment/);
  assert.equal((await fetch(`${s.base}/files/bucket-akademik/Data_Mahasiswa/tidak-ada.pdf`)).status, 404);
});

test('pencarian: nama, huruf besar-kecil, beberapa kata, lintas bucket, tanpa hasil', async () => {
  await up(s.base, 'bucket-dosen', '', 'RPS_Cloud_Computing.pdf', PDF);
  let d = await (await fetch(`${s.base}/api/search?q=mahasiswa&bucket=bucket-akademik`)).json();
  assert.ok(d.count >= 2); d.results.forEach((x) => assert.match(x.name.toLowerCase(), /mahasiswa/));
  d = await (await fetch(`${s.base}/api/search?q=REKAP&bucket=bucket-akademik`)).json(); assert.equal(d.count, 1);
  d = await (await fetch(`${s.base}/api/search?q=cloud%20rps`)).json(); assert.equal(d.count, 1); assert.equal(d.results[0].bucket, 'bucket-dosen');
  d = await (await fetch(`${s.base}/api/search?q=zzzxxx`)).json(); assert.equal(d.count, 0);
  assert.equal((await fetch(`${s.base}/api/search?q=%20`)).status, 400);
  assert.equal((await fetch(`${s.base}/api/search?q=a&bucket=bucket-tidak-ada`)).status, 404);
});

test('menghapus file, folder, dan bucket', async () => {
  assert.equal((await j(s.base, '/api/buckets/bucket-akademik/objects?path=Data_Mahasiswa%2Ffoto.jpg', { method: 'DELETE' })).status, 200);
  assert.equal((await j(s.base, '/api/buckets/bucket-akademik/objects?path=Data_Mahasiswa', { method: 'DELETE' })).status, 200);
  assert.equal((await j(s.base, '/api/buckets/bucket-akademik/objects?path=Data_Mahasiswa', { method: 'DELETE' })).status, 404);
  assert.equal((await j(s.base, '/api/buckets/bucket-arsip', { method: 'DELETE' })).status, 200);
  assert.equal((await j(s.base, '/api/buckets/bucket-arsip', { method: 'DELETE' })).status, 404);
  assert.equal((await j(s.base, '/api/buckets')).status, 200);
});

test('mode baca-saja menolak operasi tulis', async () => {
  const ro = await startServer({ READ_ONLY: 'true' });
  try {
    assert.equal((await j(ro.base, '/api/buckets', { method: 'POST', body: { name: 'bucket-uji' } })).status, 403);
    assert.equal((await j(ro.base, '/api/buckets')).status, 200);
    assert.equal((await (await fetch(`${ro.base}/api/config`)).json()).readOnly, true);
  } finally { ro.stop(); }
});
