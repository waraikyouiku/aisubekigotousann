import { $, REACTIONS, api, card, el, mark } from './common.js';
import { ISSUER, TITLE, makeCertificate } from './certificate.js';
import { exportPhoto, isEdited, setImage } from './editor.js';

let tab = 0, editing = null;
const DAY = 24 * 60 * 60 * 1000;
// 日付はすべて日本時間で数える
const jstDay = ms => Math.floor((ms + 9 * 60 * 60 * 1000) / DAY);
const showDay = day => new Date(day * DAY).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
const mailto = (to, subject, body) =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
const SIGN = `愛すべき誤答さん\n${TITLE}　${ISSUER}`;
// メールの下書き。使い道は送る前に書き足してもらう
const adoptMail = (post, until) => mailto(post.email, 'おハガキ採用のお知らせ｜愛すべき誤答さん', `ペンネーム「${post.nickname}」さん

「愛すべき誤答さん」です。おハガキの採用が決まりました！

第${post.id}通「${post.tsukkomi}」

使い道：【ここに、本の題名や発売時期などを書く】

採用の記念に、「愛すべき誤答 認定証」をお贈りします（添付の画像をご覧ください）。

このまま使ってよければ、お返事はいりません。
やめておく場合は、${showDay(until)}までにこのメールへご返信ください。

${SIGN}`);
const remindMail = (post, until) => mailto(post.email, '【明日まで】おハガキ採用の確認｜愛すべき誤答さん', `ペンネーム「${post.nickname}」さん

「愛すべき誤答さん」です。先日お知らせした、おハガキ採用の確認です。

第${post.id}通「${post.tsukkomi}」

使い道：【ここに、本の題名や発売時期などを書く】

このまま使ってよければ、お返事はいりません。
やめておく場合は、明日 ${showDay(until)}までにこのメールへご返信ください。

${SIGN}`);

// 採用の進みぐあい：メール前 → 返事待ち（前日に念押し）→ 期限をすぎたら使える
function adoption(post, replyDays, act) {
  const record = (state, question) => () => (!question || confirm(question)) && act(`/api/admin/posts/${post.id}/adoption`, 'POST', { state });
  const button = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });
  const link = (textContent, href, main) => el('a', { className: main ? 'btn main' : 'btn', textContent, href });
  const box = el('div', { className: 'adoption' });
  const certificate = button('認定証をつくる', () => openCertificate(post));
  if (!post.adopted_at) {
    box.append(certificate, link('採用メールを書く', adoptMail(post, jstDay(Date.now()) + replyDays)),
      button('採用メールを送った', record('sent', `今日から数えて${replyDays}日後を、返事の期限にします。メールは送りましたか？`)));
    return box;
  }
  const until = jstDay(post.adopted_at) + replyDays, left = until - jstDay(Date.now());
  box.append(el('p', { className: left === 1 ? 'error' : '', textContent:
    left < 0 ? `返事の期限（${showDay(until)}）をすぎました。使えます`
      : left === 0 ? '返事の期限は今日です'
        : left === 1 ? '期限は明日。今日、念押しメールを送りましょう' : `返事待ち：${showDay(until)}まで` }));
  if (left === 1) box.append(link('念押しメールを書く', remindMail(post, until), true));
  box.append(certificate,
    button('辞退された', record('declined', '「サイト掲載のみ」に戻し、メールアドレスを消します。よろしいですか？')),
    button('記録を取り消す', record('cancel', '「採用メールを送った」の記録を取り消します。よろしいですか？')));
  return box;
}
function waiting(post, reviewDays) {
  const left = Math.ceil(reviewDays - (Date.now() - post.created_at) / DAY);
  return el('p', { className: left <= 1 ? 'error' : 'hint',
    textContent: left > 0 ? `掲載のめやすまで、あと${left}日` : `掲載のめやす（${reviewDays}日）を過ぎています` });
}
const QUERY = ['approved=0', 'approved=1', 'approved=1&adopt=1'];
const fail = e => {
  if (e.status === 401) { $('panel').hidden = true; $('login').hidden = false; }
  $('error').textContent = e.message;
};
async function load() {
  const mine = tab;
  try {
    const { posts, pending, reviewDays, replyDays } = await api(`/api/admin/posts?${QUERY[mine]}`);
    if (mine !== tab) return;
    $('error').textContent = '';
    $('login').hidden = true;
    $('panel').hidden = false;
    $('tab0').textContent = `確認待ち（${pending}）`;
    for (const t of [0, 1, 2]) $(`tab${t}`).setAttribute('aria-pressed', t === tab);
    $('none').hidden = posts.length > 0;
    $('wall').replaceChildren(...posts.map(post => {
      const c = card(post);
      c.photo.firstChild.src += `&v=${Date.now()}`; // なおした直後に古い写真が出ないように
      if (!post.approved) c.node.append(waiting(post, reviewDays));
      c.node.append(el('p', { className: post.email ? 'tag' : 'hint', textContent: post.email ? '採用OK' : 'サイト掲載のみ' }));
      if (post.approved) c.node.append(el('p', { className: 'hint' }, ...REACTIONS.flatMap(([k, m, l]) => [mark(m), `${l} ${post[k]}　`])));
      c.photo.onclick = () => open(`/photo/${post.id}`, '_blank', 'noopener');
      const act = async (url, method, json) => { try { await api(url, { method, json }); await load(); } catch (e) { fail(e); } };
      const row = el('div', { className: 'row' });
      if (!post.approved) row.append(el('button', { className: 'main', textContent: '掲載する', onclick: () => act(`/api/admin/posts/${post.id}/approve`, 'POST') }));
      if (post.approved && post.email) c.node.append(adoption(post, replyDays, act));
      row.append(el('button', { textContent: '写真をなおす', onclick: () => openEditor(post) }));
      row.append(el('button', { textContent: '削除', onclick: () => confirm('写真ごと完全に削除します。よろしいですか？') && act(`/api/admin/posts/${post.id}`, 'DELETE') }));
      c.node.append(row);
      return c.node;
    }));
  } catch (e) { fail(e); }
}
let certUrl = '';
async function openCertificate(post) {
  try {
    const blob = await makeCertificate(post);
    URL.revokeObjectURL(certUrl);
    certUrl = URL.createObjectURL(blob);
    $('certImage').src = certUrl;
    $('certImage').alt = `${post.nickname}さんへの認定証`;
    $('certSave').href = certUrl;
    $('certSave').download = `愛すべき誤答-認定証-第${post.id}通.png`;
    $('cert').showModal();
  } catch (e) { fail(e); }
}
$('certClose').onclick = () => $('cert').close();
async function openEditor(post) {
  try {
    const res = await fetch(`/photo/${post.id}?v=${Date.now()}`);
    if (!res.ok) throw new Error('写真を読み込めませんでした。画面を開き直してください。');
    const image = await createImageBitmap(await res.blob());
    editing = post;
    $('editError').textContent = '';
    setImage(image);
    $('edit').showModal();
    $('edit').scrollTop = 0;
  } catch (e) { fail(e); }
}
$('cancel').onclick = () => $('edit').close();
$('save').onclick = async () => {
  if (!isEdited()) { $('editError').textContent = 'まだ何もなおしていません。'; return; }
  $('save').disabled = true;
  try {
    const body = new FormData();
    body.append('photo', await exportPhoto(), 'photo.jpg');
    await api(`/api/admin/posts/${editing.id}/photo`, { method: 'PUT', body });
    $('edit').close();
    await load();
  } catch (e) { $('editError').textContent = e.message; }
  $('save').disabled = false;
};
for (const t of [0, 1, 2]) $(`tab${t}`).onclick = () => { tab = t; load(); };
$('login').onsubmit = async e => {
  e.preventDefault();
  try {
    await api('/api/admin/login', { method: 'POST', json: { password: $('password').value } });
    $('password').value = '';
    await load();
  } catch (err) { fail(err); }
};
$('logout').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }).catch(() => {}); location.reload(); };
load();
