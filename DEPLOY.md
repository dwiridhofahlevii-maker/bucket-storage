# Panduan Deploy ke Cloud Server

Panduan ini untuk server Ubuntu 22.04/24.04 di penyedia cloud mana pun yang tercantum pada soal
(Google Compute Engine, Sumopod, Alibaba ECS, Cloudways, dll.). Hasil akhirnya: aplikasi dapat diakses publik di `http://<IP-PUBLIK>/`.

## 1. Siapkan server
1. Buat VM Ubuntu (minimal 1 vCPU, 1 GB RAM).
2. Buka firewall / security group untuk **port 80 (HTTP)** dan 22 (SSH).
   - Google Compute Engine: centang *Allow HTTP traffic* pada VM.
3. Catat **IP publik** VM.

## 2. Unggah project
Dari komputer Anda (ganti `USER` dan `IP`):
```bash
scp bucket-storage.zip USER@IP:~
ssh USER@IP
unzip bucket-storage.zip -d bucket-storage && cd bucket-storage
```
(Google Compute Engine: gunakan tombol *Upload file* pada jendela SSH peramban atau `gcloud compute scp`.)

## 3. Jalankan skrip penyiapan (otomatis)
```bash
sudo bash deploy/setup-server.sh
```
Skrip melakukan: memasang Node.js 22, Nginx, PM2; menyalin project ke `/var/www/bucket-storage`;
`npm ci --omit=dev`; menjalankan aplikasi dengan PM2; memasang konfigurasi Nginx; dan menguji `/api/health`.

### Langkah manual (bila ingin tahu isi skrip)
```bash
sudo apt update && sudo apt install -y nginx unzip curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt install -y nodejs
sudo npm install -g pm2
sudo mkdir -p /var/www/bucket-storage /var/lib/bucket-storage
sudo cp -r . /var/www/bucket-storage && cd /var/www/bucket-storage
sudo npm ci --omit=dev
sudo chown -R www-data:www-data /var/www/bucket-storage /var/lib/bucket-storage
sudo -u www-data pm2 start ecosystem.config.js && sudo -u www-data pm2 save
sudo cp deploy/nginx.conf /etc/nginx/sites-available/bucket-storage
sudo ln -sf /etc/nginx/sites-available/bucket-storage /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

## 4. Isi data (opsional)
```bash
cd /var/www/bucket-storage && sudo -u www-data STORAGE_DIR=/var/lib/bucket-storage npm run seed
```
Atau buat bucket, folder, dan unggah file langsung dari antarmuka web (sesuai soal).

## 5. Verifikasi
```bash
pm2 status                              # status: online
curl http://127.0.0.1/api/health        # {"status":"ok",...}
curl -I http://<IP-PUBLIK>/             # HTTP/1.1 200 OK (dari komputer Anda)
```
Buka `http://<IP-PUBLIK>/` di peramban dan ambil screenshot untuk laporan.

## Alternatif: Docker
```bash
docker build -t bucket-storage .
docker run -d --name bucket-storage -p 80:3000 -v bucket-data:/data --restart unless-stopped bucket-storage
docker exec bucket-storage node scripts/seed.js    # opsional
```

## Setelah penilaian
Ubah `READ_ONLY` menjadi `true` pada `ecosystem.config.js`, lalu `pm2 restart bucket-storage --update-env`.
