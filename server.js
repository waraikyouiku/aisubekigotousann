import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';

const port = Number(process.env.PORT) || 3000;
let adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  adminPassword = randomBytes(9).toString('base64url');
  console.log(`ADMIN_PASSWORD が未設定です。今回だけの管理パスワード: ${adminPassword}`);
}
createApp({
  dataDir: process.env.DATA_DIR || './data',
  adminPassword,
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
}).listen(port, err => {
  if (err) throw err;
  console.log(`愛すべき誤答さん: http://localhost:${port}  管理: http://localhost:${port}/admin`);
});
