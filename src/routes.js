'use strict';
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const config = require('./config');
const store = require('./storage');

const { HttpError } = store;
const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Mode baca-saja: semua operasi yang mengubah data ditolak.
const writeGuard = (req, res, next) => {
  if (config.readOnly) return next(new HttpError(403, 'Aplikasi berjalan dalam mode baca-saja.'));
  return next();
};

// Tanda tangan (magic bytes) tiap format agar ekstensi tidak bisa dipalsukan.
const MAGIC = {
  '.pdf': [Buffer.from('%PDF')],
  '.docx': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  '.xlsx': [Buffer.from([0x50, 0x4b, 0x03, 0x04])],
  '.jpg': [Buffer.from([0xff, 0xd8, 0xff])],
  '.jpeg': [Buffer.from([0xff, 0xd8, 0xff])],
};
async function hasValidSignature(file) {
  const ext = path.extname(file.filename).toLowerCase();
  const fh = await fsp.open(file.path, 'r');
  try {
    const buf = Buffer.alloc(8); await fh.read(buf, 0, 8, 0);
    return (MAGIC[ext] || []).some((m) => buf.subarray(0, m.length).equals(m));
  } finally { await fh.close(); }
}

function safeFileName(original) {
  const ext = path.extname(original).toLowerCase();
  let base = path.basename(original, path.extname(original)).replace(/[^\p{L}\p{N} _.\-()]/gu, '_').replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 100);
  if (!base) base = 'file';
  return { base, ext };
}

const uploader = multer({
  defParamCharset: 'utf8',
  limits: { fileSize: config.maxFileSizeMB * 1024 * 1024, files: config.maxFilesPerUpload },
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      store.resolve(req.params.bucket, req.query.path || '')
        .then(async ({ abs }) => {
          if (!(await fsp.stat(abs)).isDirectory()) throw new HttpError(400, 'Lokasi tujuan bukan folder.');
          req.uploadDir = abs; cb(null, abs);
        }).catch(cb);
    },
    filename: (req, file, cb) => {
      const { base, ext } = safeFileName(file.originalname);
      let name = base + ext; let i = 1;
      while (fs.existsSync(path.join(req.uploadDir, name))) { name = `${base} (${i})${ext}`; i += 1; }
      cb(null, name);
    },
  }),
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!config.allowedExt.includes(ext)) return cb(new HttpError(415, `Format "${ext || 'tanpa ekstensi'}" tidak diizinkan. Gunakan PDF, DOCX, XLSX, atau JPG.`));
    return cb(null, true);
  },
});

router.get('/health', (req, res) => res.json({ status: 'ok', uptime: Math.round(process.uptime()), time: new Date().toISOString() }));
router.get('/config', (req, res) => res.json({ readOnly: config.readOnly, allowedExt: config.allowedExt, maxFileSizeMB: config.maxFileSizeMB }));

router.get('/buckets', wrap(async (req, res) => res.json(await store.listBuckets())));
router.post('/buckets', writeGuard, wrap(async (req, res) => res.status(201).json(await store.createBucket(req.body && req.body.name))));
router.delete('/buckets/:bucket', writeGuard, wrap(async (req, res) => { await store.deleteBucket(req.params.bucket); res.json({ message: 'Bucket dihapus.' }); }));

router.get('/buckets/:bucket/objects', wrap(async (req, res) => res.json(await store.listObjects(req.params.bucket, req.query.path || ''))));
router.post('/buckets/:bucket/folders', writeGuard, wrap(async (req, res) => {
  const { path: rel = '', name } = req.body || {};
  res.status(201).json(await store.createFolder(req.params.bucket, rel, name));
}));
router.delete('/buckets/:bucket/objects', writeGuard, wrap(async (req, res) => {
  await store.deleteObject(req.params.bucket, req.query.path || '');
  res.json({ message: 'Berhasil dihapus.' });
}));

router.post('/buckets/:bucket/upload', writeGuard, uploader.array('files'), wrap(async (req, res) => {
  const files = req.files || [];
  if (!files.length) throw new HttpError(400, 'Tidak ada file yang dipilih.');
  const uploaded = []; const rejected = [];
  for (const f of files) {
    if (await hasValidSignature(f)) {
      const segs = [...(req.query.path || '').split('/').filter(Boolean), f.filename];
      uploaded.push({ name: f.filename, size: f.size, path: segs.join('/'), url: store.fileUrl(req.params.bucket, segs) });
    } else {
      await fsp.rm(f.path, { force: true });
      rejected.push({ name: f.originalname, reason: 'Isi file tidak sesuai dengan ekstensinya.' });
    }
  }
  if (!uploaded.length) throw new HttpError(415, 'Isi file tidak sesuai dengan ekstensinya.');
  res.status(201).json({ uploaded, rejected });
}));

router.get('/search', wrap(async (req, res) => {
  const results = await store.search(req.query.q, req.query.bucket);
  res.json({ query: req.query.q, bucket: req.query.bucket || null, count: results.length, results });
}));

// Akses publik ke file: GET /files/<bucket>/<folder>/<file>
const filesRouter = express.Router();
filesRouter.get('/:bucket/*', wrap(async (req, res) => {
  const rel = req.params[0];
  const { abs } = await store.resolve(req.params.bucket, rel);
  const st = await fsp.stat(abs);
  if (!st.isFile()) throw new HttpError(404, 'File tidak ditemukan.');
  if (!config.allowedExt.includes(path.extname(abs).toLowerCase())) throw new HttpError(404, 'File tidak ditemukan.');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(path.basename(abs))}`);
  res.sendFile(abs);
}));

module.exports = { api: router, files: filesRouter };
