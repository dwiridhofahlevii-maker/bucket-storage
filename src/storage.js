'use strict';
const fs = require('fs/promises');
const path = require('path');
const config = require('./config');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Nama bucket mengikuti aturan mirip Amazon S3: huruf kecil, angka, tanda hubung, 3-63 karakter.
const BUCKET_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
// Nama folder / file: diawali huruf atau angka, tanpa garis miring dan tanpa "..".
const SEGMENT_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.\-()]{0,119}$/u;

function validateBucketName(name) {
  if (typeof name !== 'string' || !BUCKET_RE.test(name)) {
    throw new HttpError(400, 'Nama bucket harus 3-63 karakter: huruf kecil, angka, dan tanda hubung (-), diawali dan diakhiri huruf atau angka.');
  }
  return name;
}

function validateFolderName(name) {
  if (typeof name !== 'string' || !SEGMENT_RE.test(name.trim())) {
    throw new HttpError(400, 'Nama folder tidak valid. Gunakan huruf, angka, spasi, garis bawah, titik, atau tanda hubung.');
  }
  return name.trim();
}

function splitPath(rel = '') {
  const segs = String(rel).split('/').filter((s) => s !== '');
  for (const s of segs) {
    if (!SEGMENT_RE.test(s)) throw new HttpError(400, 'Path tidak valid.');
  }
  return segs;
}

const exists = async (p) => { try { await fs.access(p); return true; } catch { return false; } };

async function ensureRoot() { await fs.mkdir(config.storageDir, { recursive: true }); }

// Menghasilkan path absolut yang dijamin berada di dalam bucket (mencegah path traversal).
async function resolve(bucket, rel = '', { mustExist = true } = {}) {
  validateBucketName(bucket);
  const root = path.join(config.storageDir, bucket);
  if (!(await exists(root))) throw new HttpError(404, 'Bucket tidak ditemukan.');
  const segs = splitPath(rel);
  const abs = path.join(root, ...segs);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new HttpError(400, 'Path tidak valid.');
  if (mustExist && !(await exists(abs))) throw new HttpError(404, 'Folder atau file tidak ditemukan.');
  return { root, abs, segs };
}

const fileUrl = (bucket, segs) => `/files/${bucket}/${segs.map(encodeURIComponent).join('/')}`;

async function walk(dir, visit, segs = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    const here = [...segs, e.name];
    if (e.isDirectory()) { await visit({ type: 'folder', name: e.name, abs: full, segs: here }); await walk(full, visit, here); }
    else if (e.isFile()) { await visit({ type: 'file', name: e.name, abs: full, segs: here }); }
  }
}

async function bucketStats(bucket) {
  const dir = path.join(config.storageDir, bucket);
  let files = 0; let size = 0;
  await walk(dir, async (item) => { if (item.type === 'file') { files += 1; size += (await fs.stat(item.abs)).size; } });
  const st = await fs.stat(dir);
  return { name: bucket, fileCount: files, size, createdAt: st.birthtime.toISOString() };
}

async function listBuckets() {
  await ensureRoot();
  const entries = await fs.readdir(config.storageDir, { withFileTypes: true });
  const names = entries.filter((e) => e.isDirectory() && BUCKET_RE.test(e.name)).map((e) => e.name).sort();
  const buckets = [];
  for (const n of names) buckets.push(await bucketStats(n));
  return { buckets, totalSize: buckets.reduce((a, b) => a + b.size, 0), bucketCount: buckets.length };
}

async function createBucket(name) {
  validateBucketName(name);
  await ensureRoot();
  const dir = path.join(config.storageDir, name);
  if (await exists(dir)) throw new HttpError(409, `Bucket "${name}" sudah ada.`);
  await fs.mkdir(dir);
  return bucketStats(name);
}

async function deleteBucket(name) {
  const { root } = await resolve(name);
  await fs.rm(root, { recursive: true, force: true });
}

async function listObjects(bucket, rel = '') {
  const { abs, segs } = await resolve(bucket, rel);
  const st = await fs.stat(abs);
  if (!st.isDirectory()) throw new HttpError(400, 'Path bukan folder.');
  const entries = await fs.readdir(abs, { withFileTypes: true });
  const folders = []; const files = [];
  for (const e of entries) {
    const full = path.join(abs, e.name); const s = await fs.stat(full); const here = [...segs, e.name];
    if (e.isDirectory()) {
      const itemCount = (await fs.readdir(full)).length;
      folders.push({ name: e.name, path: here.join('/'), itemCount, modifiedAt: s.mtime.toISOString() });
    } else if (e.isFile()) {
      files.push({ name: e.name, path: here.join('/'), size: s.size, modifiedAt: s.mtime.toISOString(), ext: path.extname(e.name).slice(1).toLowerCase(), url: fileUrl(bucket, here) });
    }
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'id', { numeric: true, sensitivity: 'base' });
  folders.sort(byName); files.sort(byName);
  return { bucket, path: segs.join('/'), folders, files };
}

async function createFolder(bucket, rel, name) {
  const folderName = validateFolderName(name);
  const { abs, segs } = await resolve(bucket, rel);
  if (!(await fs.stat(abs)).isDirectory()) throw new HttpError(400, 'Lokasi tujuan bukan folder.');
  const target = path.join(abs, folderName);
  if (await exists(target)) throw new HttpError(409, `"${folderName}" sudah ada di lokasi ini.`);
  await fs.mkdir(target);
  return { name: folderName, path: [...segs, folderName].join('/') };
}

async function deleteObject(bucket, rel) {
  const { abs, segs } = await resolve(bucket, rel);
  if (segs.length === 0) throw new HttpError(400, 'Gunakan hapus bucket untuk menghapus bucket.');
  await fs.rm(abs, { recursive: true, force: true });
}

// Normalisasi untuk pencarian: tanpa huruf besar, aksen, dan pemisah (_ - . spasi).
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_\-.()\s]+/g, ' ').trim();

async function search(query, bucket) {
  const q = norm(String(query || ''));
  if (!q) throw new HttpError(400, 'Kata kunci pencarian tidak boleh kosong.');
  const tokens = q.split(' ');
  let names;
  if (bucket) { validateBucketName(bucket); await resolve(bucket); names = [bucket]; }
  else names = (await listBuckets()).buckets.map((b) => b.name);
  const results = [];
  for (const b of names) {
    const dir = path.join(config.storageDir, b);
    await walk(dir, async (item) => {
      const n = norm(item.name);
      if (!tokens.every((t) => n.includes(t))) return;
      const base = { type: item.type, bucket: b, name: item.name, path: item.segs.join('/'), parentPath: item.segs.slice(0, -1).join('/') };
      if (item.type === 'file') {
        const s = await fs.stat(item.abs);
        results.push({ ...base, size: s.size, modifiedAt: s.mtime.toISOString(), ext: path.extname(item.name).slice(1).toLowerCase(), url: fileUrl(b, item.segs) });
      } else results.push(base);
    });
  }
  results.sort((a, b) => (a.bucket + '/' + a.path).localeCompare(b.bucket + '/' + b.path, 'id', { numeric: true }));
  return results.slice(0, 200);
}

module.exports = { HttpError, validateBucketName, validateFolderName, resolve, ensureRoot, listBuckets, createBucket, deleteBucket, listObjects, createFolder, deleteObject, search, fileUrl, exists };
