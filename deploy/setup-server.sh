#!/usr/bin/env bash
# Skrip penyiapan server Ubuntu 22.04/24.04 (Google Compute Engine, Sumopod, Alibaba ECS, dll).
# Jalankan dari dalam folder proyek yang sudah diunggah:  sudo bash deploy/setup-server.sh
set -euo pipefail

APP_DIR=/var/www/bucket-storage
DATA_DIR=/var/lib/bucket-storage

echo "[1/7] Memasang Node.js 22, Nginx, dan PM2"
apt-get update -y
apt-get install -y curl nginx unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
npm install -g pm2

echo "[2/7] Menempatkan project pada direktori web server: $APP_DIR"
mkdir -p "$APP_DIR" "$DATA_DIR"
cp -r . "$APP_DIR"
cd "$APP_DIR"

echo "[3/7] Memasang dependensi produksi"
npm ci --omit=dev

echo "[4/7] Mengatur hak akses direktori"
chown -R www-data:www-data "$APP_DIR" "$DATA_DIR"

echo "[5/7] Menjalankan aplikasi dengan PM2"
sudo -u www-data STORAGE_DIR="$DATA_DIR" pm2 start ecosystem.config.js
sudo -u www-data pm2 save
env PATH=$PATH:/usr/bin pm2 startup systemd -u www-data --hp /var/www >/dev/null || true

echo "[6/7] Mengonfigurasi Nginx"
cp deploy/nginx.conf /etc/nginx/sites-available/bucket-storage
ln -sf /etc/nginx/sites-available/bucket-storage /etc/nginx/sites-enabled/bucket-storage
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "[7/7] Pemeriksaan"
sleep 2
curl -s http://127.0.0.1/api/health && echo
echo "Selesai. Buka http://<IP-PUBLIK-SERVER>/ dari peramban."
