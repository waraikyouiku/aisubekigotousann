import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { createApp, GRADES, REACTIONS } from '../app.js';
import { GRADES as clientGrades, REACTIONS as clientReactions } from '../public/common.js';

test('投稿 → 承認 → 公開 → リアクション → 取り下げ', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'gotou-'));
  const app = createApp({ dataDir, adminPassword: 'himitsu' });
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  t.after(async () => { server.closeAllConnections(); server.close(); app.locals.close(); await rm(dataDir, { recursive: true }); });
  const base = `http://localhost:${server.address().port}`;
  const jpeg = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: 'white' } })
    .withExif({ IFD0: { Artist: 'secret-name' } }).jpeg().toBuffer();
  const send = (over = {}, photo = jpeg) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ tsukkomi: '季節が来た！', grade: '小3', nickname: '消しゴムのカド', consent: 'yes', ...over })) f.append(k, v);
    if (photo) f.append('photo', new Blob([photo]), 'a.jpg');
    return fetch(`${base}/api/posts`, { method: 'POST', body: f });
  };
  const post = (url, json, headers) => fetch(base + url, { method: 'POST', body: JSON.stringify(json ?? {}), headers: { 'Content-Type': 'application/json', ...headers } });
  const list = async (q = '') => (await (await fetch(`${base}/api/posts${q}`)).json()).posts;

  assert.deepEqual(GRADES, clientGrades);
  assert.deepEqual(REACTIONS, clientReactions.map(r => r[0]));
  for (const r of [send({ tsukkomi: ' ' }), send({ tsukkomi: 'あ'.repeat(61) }), send({ nickname: '' }), send({ grade: '大人' }),
    send({ consent: '' }), send({}, null), send({}, Buffer.from('not an image'))])
    assert.equal((await r).status, 400);

  const made = await send();
  assert.equal(made.status, 201);
  const { id, token } = await made.json();
  assert.equal((await list()).length, 0, '承認前は一覧に出ない');
  assert.equal((await fetch(`${base}/photo/${id}`)).status, 404, '承認前は写真も見えない');
  assert.equal((await post(`/api/posts/${id}/reactions/eeyan`)).status, 404);

  assert.equal((await fetch(`${base}/api/admin/posts`)).status, 401);
  assert.equal((await post(`/api/admin/posts/${id}/approve`)).status, 401);
  assert.equal((await fetch(`${base}/api/admin/posts/${id}`, { method: 'DELETE' })).status, 401);
  assert.equal((await post('/api/admin/login', { password: 'x' })).status, 401);
  const cookie = (await post('/api/admin/login', { password: 'himitsu' })).headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${base}/photo/${id}`, { headers: { cookie } })).status, 200);
  assert.equal((await post(`/api/admin/posts/${id}/approve`, {}, { cookie })).status, 200);

  const [p] = await list();
  assert.equal(p.nickname, '消しゴムのカド');
  assert.ok(!('withdraw_hash' in p) && !('photo' in p));
  assert.equal((await list('?grade=小3')).length, 1);
  assert.equal((await list('?grade=小4')).length, 0);
  const saved = Buffer.from(await (await fetch(`${base}/photo/${id}`)).arrayBuffer());
  const meta = await sharp(saved).metadata();
  assert.equal(meta.width, 2400);
  assert.equal(meta.exif, undefined, 'メタデータは消える');

  const thumb = Buffer.from(await (await fetch(`${base}/photo/${id}?size=s`)).arrayBuffer());
  assert.equal((await sharp(thumb).metadata()).width, 800);

  const swap = (target, headers, photo) => {
    const f = new FormData();
    f.append('photo', new Blob([photo]), 'a.jpg');
    return fetch(`${base}/api/admin/posts/${target}/photo`, { method: 'PUT', body: f, headers });
  };
  const black = await sharp({ create: { width: 500, height: 300, channels: 3, background: 'black' } }).png().toBuffer();
  assert.equal((await swap(id, {}, black)).status, 401);
  assert.equal((await swap(id, { cookie }, Buffer.from('x'))).status, 400);
  assert.equal((await swap(999, { cookie }, black)).status, 404);
  assert.equal((await swap(id, { cookie }, black)).status, 200);
  const swapped = Buffer.from(await (await fetch(`${base}/photo/${id}`)).arrayBuffer());
  assert.equal((await sharp(swapped).metadata()).width, 500);
  assert.equal((await readdir(path.join(dataDir, 'photos'))).length, 2, '元の写真は残らない');

  const url = `/api/posts/${id}/reactions/`;
  for (const r of REACTIONS) assert.equal((await (await post(url + r)).json()).count, 1);
  assert.equal((await post(url + 'approved')).status, 404, '決めた種類以外は受けつけない');
  for (const n of [0, 0]) assert.equal((await (await fetch(base + url + 'eeyan', { method: 'DELETE' })).json()).count, n);
  const [after] = await list();
  assert.deepEqual(REACTIONS.map(r => after[r]), [1, 0, 1, 1]);

  const reusable = async () => (await (await fetch(`${base}/api/admin/posts?approved=1&reuse=1`, { headers: { cookie } })).json()).posts;
  assert.equal((await reusable()).length, 0, '同意なしは講演・書籍の候補に出ない');
  assert.ok(!('reuse' in after));
  const second = await (await send({ reuse: 'yes' })).json();
  await post(`/api/admin/posts/${second.id}/approve`, {}, { cookie });
  assert.deepEqual((await reusable()).map(x => x.id), [second.id]);
  const goods = async () => (await (await fetch(`${base}/api/admin/posts?approved=1&goods=1`, { headers: { cookie } })).json()).posts;
  assert.equal((await goods()).length, 0, '講演・書籍の同意だけでは、教材・グッズの候補に出ない');
  const third = await (await send({ goods: 'yes' })).json();
  await post(`/api/admin/posts/${third.id}/approve`, {}, { cookie });
  assert.deepEqual((await goods()).map(x => x.id), [third.id]);
  assert.deepEqual((await reusable()).map(x => x.id), [second.id]);
  assert.ok(!('goods' in (await list())[0]));
  for (const p of [second, third]) await fetch(`${base}/api/admin/posts/${p.id}`, { method: 'DELETE', headers: { cookie } });

  assert.equal((await post(`/api/posts/${id}/withdraw`, { token: 'wrong' })).status, 404);
  assert.equal((await post(`/api/posts/${id}/withdraw`, { token })).status, 200);
  assert.equal((await list()).length, 0);
  assert.deepEqual(await readdir(path.join(dataDir, 'photos')), [], '写真ファイルも消える');
});

test('以前のデータは残り、新しい同意は「なし」になる', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'gotou-'));
  t.after(() => rm(dataDir, { recursive: true }));
  const file = path.join(dataDir, 'gotou.db');
  createApp({ dataDir, adminPassword: 'x' }).locals.close();
  const old = new DatabaseSync(file);
  old.exec(`ALTER TABLE posts DROP COLUMN goods;
    INSERT INTO posts (photo, tsukkomi, grade, nickname, reuse, approved, withdraw_hash, created_at) VALUES ('a.jpg', 't', '小1', 'n', 1, 1, 'h', 1)`);
  old.close();
  for (let i = 0; i < 2; i++) createApp({ dataDir, adminPassword: 'x' }).locals.close();
  const db = new DatabaseSync(file);
  assert.deepEqual({ ...db.prepare('SELECT nickname, reuse, goods, approved FROM posts').get() }, { nickname: 'n', reuse: 1, goods: 0, approved: 1 });
  db.close();
});
