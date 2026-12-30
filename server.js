import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { resendMailer } from './notify.js';

const port = Number(process.env.PORT) || 3000;
let adminPassword = process.env.ADMIN_PASSWORD;
if (!adminPassword) {
  adminPassword = randomBytes(9).toString('base64url');
  console.log(`ADMIN_PASSWORD が未設定です。今回だけの管理パスワード: ${adminPassword}`);
}
const { RESEND_API_KEY: apiKey, MAIL_TO: to, MAIL_FROM: from, SITE_URL: siteUrl } = process.env;
const app = createApp({
  dataDir: process.env.DATA_DIR || './data',
  adminPassword,
  trustProxy: Number(process.env.TRUST_PROXY) || 0,
  siteUrl,
  sendMail: apiKey && to ? resendMailer({ apiKey, to, from: from || '愛すべき誤答さん <onboarding@resend.dev>' }) : null,
});
if (app.locals.digest) {
  const check = () => app.locals.digest().catch(e => console.error(e.message)); // 失敗したら次の回でやり直す
  check();
  setInterval(check, 15 * 60 * 1000);
} else console.log('お知らせメールは未設定です（.env.example を参照）。');
app.listen(port, err => {
  if (err) throw err;
  console.log(`愛すべき誤答さん: http://localhost:${port}  管理: http://localhost:${port}/admin`);
});
