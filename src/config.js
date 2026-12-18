'use strict';
const path = require('path');

// Seluruh pengaturan dibaca dari environment variable (lihat .env.example).
module.exports = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  // Lokasi penyimpanan fisik seluruh bucket. Setiap bucket = satu direktori.
  storageDir: path.resolve(process.env.STORAGE_DIR || path.join(__dirname, '..', 'storage')),
  maxFileSizeMB: Number(process.env.MAX_FILE_SIZE_MB || 25),
  maxFilesPerUpload: 20,
  // Format file yang diizinkan sesuai ketentuan soal: PDF, DOCX, XLSX, JPG.
  allowedExt: ['.pdf', '.docx', '.xlsx', '.jpg', '.jpeg'],
  // Mode baca-saja: menonaktifkan semua operasi tulis (berguna setelah demo).
  readOnly: process.env.READ_ONLY === 'true',
  // Set true bila aplikasi berada di belakang Nginx / load balancer.
  trustProxy: process.env.TRUST_PROXY === 'true',
};
