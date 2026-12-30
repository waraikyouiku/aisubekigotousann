import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createDigest } from '../notify.js';

test('お知らせは1日1回まで、必要なときだけ', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE posts (id INTEGER PRIMARY KEY, approved INTEGER DEFAULT 0, created_at INTEGER)');
  const add = at => db.prepare('INSERT INTO posts (created_at) VALUES (?)').run(at);
  const jst = s => Date.parse(`${s}:00+09:00`);
  const mails = [];
  let broken = false;
  const tick = createDigest({ db, siteUrl: 'https://example.com/', send: async m => { if (broken) throw new Error('down'); mails.push(m); } });

  assert.equal(await tick(jst('2027-04-01T09:00')), false, '投稿がなければ送らない');
  add(jst('2027-04-01T10:00')); add(jst('2027-04-01T11:00'));
  assert.equal(await tick(jst('2027-04-01T12:00')), false, 'その日はもう確認済み');
  assert.equal(await tick(jst('2027-04-02T07:59')), false, '朝8時より前は送らない');
  broken = true;
  await assert.rejects(tick(jst('2027-04-02T08:00')));
  broken = false;
  assert.equal(await tick(jst('2027-04-02T08:15')), true, '失敗したらやり直す');
  assert.match(mails[0].subject, /2通届きました/);
  assert.match(mails[0].text, /https:\/\/example\.com\/admin/);
  assert.equal(await tick(jst('2027-04-02T20:00')), false);
  assert.equal(await tick(jst('2027-04-03T08:00')), false, '新着なし・2日未満なら送らない');
  assert.equal(await tick(jst('2027-04-04T08:00')), true, '4/1 の投稿が2日以上待っている');
  assert.match(mails[1].subject, /そろそろ/);
  db.exec('UPDATE posts SET approved = 1');
  assert.equal(await tick(jst('2027-04-05T08:00')), false, '全部掲載したら送らない');
  assert.equal(mails.length, 2);
});
