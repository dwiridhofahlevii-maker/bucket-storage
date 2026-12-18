// Konfigurasi PM2 (process manager) agar aplikasi berjalan terus dan hidup kembali saat server restart.
module.exports = {
  apps: [{
    name: 'bucket-storage',
    script: 'server.js',
    instances: 1,
    autorestart: true,
    max_memory_restart: '300M',
    env: {
      NODE_ENV: 'production',
      PORT: 3000,
      HOST: '127.0.0.1',
      STORAGE_DIR: '/var/lib/bucket-storage',
      TRUST_PROXY: 'true',
      MAX_FILE_SIZE_MB: 25,
      READ_ONLY: 'false',
    },
  }],
};
