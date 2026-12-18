'use strict';
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const config = require('./src/config');
const store = require('./src/storage');
const { api, files } = require('./src/routes');

const app = express();
if (config.trustProxy) app.set('trust proxy', 1);

app.use(helmet({
  // Aplikasi dapat diakses lewat HTTP (tanpa sertifikat TLS) di IP publik, sehingga
  // HSTS dan upgrade-insecure-requests dimatikan agar CSS/JS tidak dipaksa ke HTTPS.
  hsts: false,
  contentSecurityPolicy: { directives: { upgradeInsecureRequests: null, defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:'], objectSrc: ["'self'"], frameAncestors: ["'self'"] } },
  crossOriginResourcePolicy: { policy: 'same-origin' },
}));
app.use(express.json({ limit: '10kb' }));

// Pembatasan laju pada operasi yang mengubah data.
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, skip: (req) => req.method === 'GET' }));

app.use('/api', api);
app.use('/files', files);
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

// Penanganan galat terpusat (JSON untuk /api, teks untuk lainnya).
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = err.status || 500; let message = err.message || 'Terjadi kesalahan pada server.';
  if (err.code === 'LIMIT_FILE_SIZE') { status = 413; message = `Ukuran file melebihi batas ${config.maxFileSizeMB} MB.`; }
  else if (err.code === 'LIMIT_FILE_COUNT') { status = 400; message = `Maksimal ${config.maxFilesPerUpload} file per unggahan.`; }
  else if (err.type === 'entity.parse.failed') { status = 400; message = 'Format permintaan tidak valid.'; }
  if (status >= 500) { console.error(err); message = 'Terjadi kesalahan pada server.'; }
  if (req.path.startsWith('/api') || req.accepts('json') === 'json' && !req.accepts('html')) return res.status(status).json({ error: message });
  return res.status(status).type('text').send(message);
});

if (require.main === module) {
  store.ensureRoot().then(() => {
    app.listen(config.port, config.host, () => {
      console.log(`Bucket Storage berjalan di http://${config.host}:${config.port}`);
      console.log(`Direktori penyimpanan: ${config.storageDir}${config.readOnly ? ' (mode baca-saja)' : ''}`);
    });
  });
}

module.exports = app;
