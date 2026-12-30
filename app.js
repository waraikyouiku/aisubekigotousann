import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createDigest, REPLY_DAYS, REVIEW_DAYS } from './notify.js';

const ROOT = import.meta.dirname;
export const GRADES = ['未就学', '小1', '小2', '小3', '小4', '小5', '小6', '中1', '中2', '中3', '高校生', 'ひみつ'];
export const REACTIONS = ['itoshii', 'eeyan', 'omoroi', 'uchimo'];
const LIMITS = { tsukkomi: 60, nickname: 20 };
const UNREADABLE = 'この写真は読み込めませんでした。JPEGかPNGでお試しください。';
const PAGE = 24;
const SESSION_MS = 12 * 60 * 60 * 1000;

const hash = s => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));
// 改行や制御文字、表示を乱す双方向制御文字を取り除く
const clean = s => (typeof s === 'string' ? s : '')
  .replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
const length = s => [...s].length;

function limiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    let h = hits.get(req.ip);
    if (!h || h.until < now) hits.set(req.ip, h = { n: 0, until: now + windowMs });
    if (++h.n > max) return res.status(429).json({ error: '少し時間をおいてから、もう一度お試しください。' });
    next();
  };
}

export function createApp({ dataDir, adminPassword, trustProxy = 0, sendMail = null, siteUrl = '' }) {
  if (!adminPassword) throw new Error('adminPassword is required');
  const photoDir = path.resolve(dataDir, 'photos');
  mkdirSync(photoDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'gotou.db'));
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      photo TEXT NOT NULL,
      tsukkomi TEXT NOT NULL,
      grade TEXT NOT NULL,
      nickname TEXT NOT NULL,
      ${REACTIONS.map(r => `${r} INTEGER NOT NULL DEFAULT 0,`).join('\n      ')}
      email TEXT NOT NULL DEFAULT '', -- 採用OKの人だけ。お知らせ先を兼ねる。みんなの画面には絶対に出さない
      adopted_at INTEGER, -- 採用メールを送った日時
      approved INTEGER NOT NULL DEFAULT 0,
      withdraw_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );`);
  // あとから増えた項目。以前の投稿は「サイト掲載のみ」になる
  const columns = db.prepare('PRAGMA table_info(posts)').all().map(c => c.name);
  for (const [name, type] of [['email', "TEXT NOT NULL DEFAULT ''"], ['adopted_at', 'INTEGER']])
    if (!columns.includes(name)) db.exec(`ALTER TABLE posts ADD COLUMN ${name} ${type}`);
  const FIELDS = `id, tsukkomi, grade, nickname, ${REACTIONS.join(', ')}, created_at`;
  const ADMIN_FIELDS = `${FIELDS}, approved, email, adopted_at`;

  const sessions = new Map();
  const sessionOf = req => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  const isAdmin = req => (sessions.get(sessionOf(req)) ?? 0) > Date.now();
  const adminOnly = (req, res, next) =>
    isAdmin(req) ? next() : res.status(401).json({ error: 'ログインしてください。' });

  const removePhoto = async photo => {
    for (const name of [photo, `s-${photo}`]) await rm(path.join(photoDir, name), { force: true });
  };
  async function removePost(post) {
    db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
    await removePhoto(post.photo);
  }
  // 作り直して保存することで、位置情報などのメタデータは残らない。読めない画像なら null
  async function savePhoto(buffer) {
    let jpeg, small;
    try {
      jpeg = await sharp(buffer, { limitInputPixels: 50_000_000 }).rotate()
        .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#fff' }).jpeg({ quality: 88 }).toBuffer();
      small = await sharp(jpeg).resize(800, 800, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    } catch { return null; }
    const photo = `${randomUUID()}.jpg`;
    await writeFile(path.join(photoDir, photo), jpeg);
    await writeFile(path.join(photoDir, `s-${photo}`), small);
    return photo;
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 10, fieldSize: 2000 },
  }).single('photo');

  // ---- みんなの画面 ----
  app.get('/api/posts', (req, res) => {
    const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const grade = GRADES.includes(req.query.grade) ? req.query.grade : null;
    const rows = db.prepare(`SELECT ${FIELDS} FROM posts
      WHERE approved = 1 AND id < ? AND (? IS NULL OR grade = ?)
      ORDER BY id DESC LIMIT ?`).all(before, grade, grade, PAGE + 1);
    res.json({ posts: rows.slice(0, PAGE), more: rows.length > PAGE });
  });

  app.post('/api/posts', limiter(20, 60 * 60 * 1000), upload, async (req, res) => {
    const b = req.body ?? {};
    const tsukkomi = clean(b.tsukkomi), nickname = clean(b.nickname);
    const bad = error => res.status(400).json({ error });
    const email = b.adopt === 'yes' ? clean(b.email) : '';
    if (!req.file) return bad('答案の写真を選んでください。');
    if (!tsukkomi || length(tsukkomi) > LIMITS.tsukkomi) return bad(`ツッコミは1〜${LIMITS.tsukkomi}文字で書いてください。`);
    if (!nickname || length(nickname) > LIMITS.nickname) return bad(`ペンネームは1〜${LIMITS.nickname}文字で書いてください。`);
    if (!GRADES.includes(b.grade)) return bad('学年を選んでください。');
    if (b.consent !== 'yes') return bad('公開についての確認にチェックを入れてください。');

    if (b.adopt === 'yes' && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return bad('メールアドレスをたしかめてください。');
    const photo = await savePhoto(req.file.buffer);
    if (!photo) return bad(UNREADABLE);
    const token = randomBytes(18).toString('base64url');
    const { lastInsertRowid } = db.prepare(`INSERT INTO posts
      (photo, tsukkomi, grade, nickname, email, withdraw_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(photo, tsukkomi, b.grade, nickname, email, hash(token).toString('hex'), Date.now());
    res.status(201).json({ id: Number(lastInsertRowid), token });
  });

  app.get('/photo/:id', (req, res) => {
    const post = db.prepare('SELECT photo, approved FROM posts WHERE id = ?').get(req.params.id);
    if (!post || !(post.approved || isAdmin(req))) return res.sendStatus(404);
    // 取り下げがすぐ効くように、共有キャッシュには残さない
    res.set('Cache-Control', 'private, no-cache');
    res.sendFile(req.query.size === 's' ? `s-${post.photo}` : post.photo, { root: photoDir, cacheControl: false });
  });

  // 押す = POST、取り消す = DELETE。列名に使うので、必ず REACTIONS にあるものだけを通す
  const react = step => (req, res) => {
    const kind = REACTIONS.find(r => r === req.params.kind);
    const row = kind && db.prepare(`UPDATE posts SET ${kind} = max(0, ${kind} + ?)
      WHERE id = ? AND approved = 1 RETURNING ${kind} AS count`).get(step, req.params.id);
    row ? res.json(row) : res.status(404).json({ error: 'この投稿は見つかりませんでした。' });
  };
  app.route('/api/posts/:id/reactions/:kind').all(limiter(600, 60 * 60 * 1000)).post(react(1)).delete(react(-1));

  app.post('/api/posts/:id/withdraw', limiter(30, 60 * 60 * 1000), async (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post || !same(hash(req.body?.token).toString('hex'), post.withdraw_hash))
      return res.status(404).json({ error: '投稿が見つかりません。すでに取り下げ済みかもしれません。' });
    await removePost(post);
    res.json({ ok: true });
  });

  // ---- 管理画面 ----
  app.post('/api/admin/login', limiter(10, 15 * 60 * 1000), (req, res) => {
    if (!same(req.body?.password ?? '', adminPassword)) return res.status(401).json({ error: 'パスワードがちがいます。' });
    const now = Date.now();
    for (const [k, until] of sessions) if (until < now) sessions.delete(k);
    const sid = randomBytes(32).toString('base64url');
    sessions.set(sid, now + SESSION_MS);
    res.cookie('sid', sid, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: SESSION_MS });
    res.json({ ok: true });
  });
  app.post('/api/admin/logout', (req, res) => {
    sessions.delete(sessionOf(req));
    res.clearCookie('sid').json({ ok: true });
  });
  app.get('/api/admin/posts', adminOnly, (req, res) => {
    const approved = req.query.approved === '1' ? 1 : 0;
    res.set('Cache-Control', 'no-store').json({
      posts: db.prepare(`SELECT ${ADMIN_FIELDS} FROM posts WHERE approved = ? AND (? = 0 OR email <> '')
        ORDER BY id ${approved ? 'DESC' : 'ASC'} LIMIT 100`).all(approved, req.query.adopt === '1' ? 1 : 0),
      reviewDays: REVIEW_DAYS,
      replyDays: REPLY_DAYS,
      pending: db.prepare('SELECT count(*) AS n FROM posts WHERE approved = 0').get().n,
    });
  });
  app.post('/api/admin/posts/:id/approve', adminOnly, (req, res) => {
    const { changes } = db.prepare('UPDATE posts SET approved = 1 WHERE id = ?').run(req.params.id);
    changes ? res.json({ ok: true }) : res.status(404).json({ error: '投稿が見つかりません。' });
  });
  // 採用メールの記録。sent=送った / cancel=記録を取り消す / declined=辞退（連絡先も消す）
  const ADOPTION = {
    sent: db.prepare("UPDATE posts SET adopted_at = $now WHERE id = $id AND approved = 1 AND email <> '' AND adopted_at IS NULL"),
    cancel: db.prepare('UPDATE posts SET adopted_at = NULL WHERE id = $id AND adopted_at IS NOT NULL'),
    declined: db.prepare("UPDATE posts SET adopted_at = NULL, email = '' WHERE id = $id AND email <> ''"),
  };
  app.post('/api/admin/posts/:id/adoption', adminOnly, (req, res) => {
    const state = req.body?.state;
    if (!Object.hasOwn(ADOPTION, state)) return res.status(400).json({ error: '送信内容を読み取れませんでした。' });
    const { changes } = ADOPTION[state].run({ $id: req.params.id, ...(state === 'sent' && { $now: Date.now() }) });
    changes ? res.json({ ok: true }) : res.status(409).json({ error: '状態が変わっているようです。画面を開き直してください。' });
  });
  // 名前の写り込みなどを塗りつぶした写真に差しかえる。元の写真は残さない
  app.put('/api/admin/posts/:id/photo', adminOnly, upload, async (req, res) => {
    const photo = req.file && await savePhoto(req.file.buffer);
    if (!photo) return res.status(400).json({ error: UNREADABLE });
    const post = db.prepare('SELECT photo FROM posts WHERE id = ?').get(req.params.id);
    if (!post) {
      await removePhoto(photo);
      return res.status(404).json({ error: '投稿が見つかりません。取り下げられたかもしれません。' });
    }
    db.prepare('UPDATE posts SET photo = ? WHERE id = ?').run(photo, req.params.id);
    await removePhoto(post.photo);
    res.json({ ok: true });
  });
  app.delete('/api/admin/posts/:id', adminOnly, async (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    if (!post) return res.status(404).json({ error: '投稿が見つかりません。' });
    await removePost(post);
    res.json({ ok: true });
  });

  app.use('/fonts/yusei', express.static(path.join(ROOT, 'node_modules/@fontsource/yusei-magic'), { maxAge: '30d' }));
  app.use('/fonts/maru', express.static(path.join(ROOT, 'node_modules/@fontsource/zen-maru-gothic'), { maxAge: '30d' }));
  app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
  app.use((req, res) => res.status(404).json({ error: 'ページが見つかりません。' }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: '写真が大きすぎます（12MBまで）。' });
    const status = err.status ?? (err instanceof multer.MulterError ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'サーバーでエラーが起きました。' : '送信内容を読み取れませんでした。' });
  });
  app.locals.digest = sendMail && createDigest({ db, send: sendMail, siteUrl });
  app.locals.close = () => db.close();
  return app;
}
