# Bucket Storage

Aplikasi simulasi **Bucket Storage** berbasis web dengan akses publik untuk UAS Cloud Computing
(Universitas Pamulang, Sistem Informasi S-1, Semester Gasal 2026/2027).

Fitur: membuat dan menghapus bucket, membuat folder bertingkat, mengunggah file (tombol atau drag and drop),
mencari file berdasarkan nama, mengunduh file, dan membagikan tautan publik file.

## Teknologi
- Backend: Node.js 20+ dan Express 4 (multer untuk unggahan, helmet dan express-rate-limit untuk keamanan)
- Frontend: HTML, CSS, dan JavaScript murni (tanpa framework, tanpa build)
- Penyimpanan: sistem berkas server (satu bucket = satu direktori)
- Deploy: Nginx (reverse proxy) + PM2, atau Docker

## Menjalankan secara lokal
```bash
npm install
npm start            # http://localhost:3000
npm run seed         # (opsional) isi 5 bucket + 20 file contoh
npm test             # 11 pengujian API otomatis
```
Pengaturan lewat environment variable (lihat `.env.example`): `PORT`, `HOST`, `STORAGE_DIR`, `MAX_FILE_SIZE_MB`, `TRUST_PROXY`, `READ_ONLY`.

## Struktur folder
```
server.js                 titik masuk aplikasi, middleware keamanan
src/config.js             pengaturan dari environment variable
src/storage.js            logika bucket, folder, file, dan pencarian
src/routes.js             endpoint REST API dan akses file publik
public/                   frontend (index.html, css/style.css, js/app.js)
test/api.test.js          pengujian API otomatis
scripts/seed.js           mengisi data contoh
sample-files/             20 file contoh (PDF, DOCX, XLSX, JPG)
deploy/                   nginx.conf, bucket-storage.service, setup-server.sh
ecosystem.config.js       konfigurasi PM2
Dockerfile                image Docker
```

## API
| Method | Endpoint | Fungsi |
|---|---|---|
| GET | /api/buckets | Daftar bucket, jumlah file, total ukuran |
| POST | /api/buckets | Buat bucket `{name}` |
| DELETE | /api/buckets/:bucket | Hapus bucket |
| GET | /api/buckets/:bucket/objects?path= | Isi folder |
| POST | /api/buckets/:bucket/folders | Buat folder `{path, name}` |
| POST | /api/buckets/:bucket/upload?path= | Unggah file (multipart, field `files`) |
| DELETE | /api/buckets/:bucket/objects?path= | Hapus file atau folder |
| GET | /api/search?q=&bucket= | Cari nama file/folder (tanpa `bucket` = semua bucket) |
| GET | /files/:bucket/*path | Akses publik file (`?download=1` untuk unduh) |
| GET | /api/health | Pemeriksaan status |

## Keamanan
Nama bucket/folder divalidasi, path traversal diblokir, hanya PDF/DOCX/XLSX/JPG yang diterima (ekstensi dan
tanda tangan isi file diperiksa), ukuran file dibatasi, operasi tulis dibatasi lajunya, dan header keamanan dipasang.
Karena aplikasi sengaja bersifat publik, set `READ_ONLY=true` setelah demo/penilaian selesai agar tidak ada yang bisa mengubah atau menghapus data.

Panduan deploy lengkap ada di `DEPLOY.md`.
