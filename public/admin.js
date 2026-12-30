import { $, REACTIONS, api, card, el, mark } from './common.js';
import { exportPhoto, isEdited, setImage } from './editor.js';

let tab = 0, editing = null;
const DAY = 24 * 60 * 60 * 1000;
function waiting(post, reviewDays) {
  const left = Math.ceil(reviewDays - (Date.now() - post.created_at) / DAY);
  return el('p', { className: left <= 1 ? 'error' : 'hint',
    textContent: left > 0 ? `掲載のめやすまで、あと${left}日` : `掲載のめやす（${reviewDays}日）を過ぎています` });
}
const QUERY = ['approved=0', 'approved=1', 'approved=1&reuse=1', 'approved=1&goods=1'];
const fail = e => {
  if (e.status === 401) { $('panel').hidden = true; $('login').hidden = false; }
  $('error').textContent = e.message;
};
async function load() {
  const mine = tab;
  try {
    const { posts, pending, reviewDays } = await api(`/api/admin/posts?${QUERY[mine]}`);
    if (mine !== tab) return;
    $('error').textContent = '';
    $('login').hidden = true;
    $('panel').hidden = false;
    $('tab0').textContent = `確認待ち（${pending}）`;
    for (const t of [0, 1, 2, 3]) $(`tab${t}`).setAttribute('aria-pressed', t === tab);
    $('none').hidden = posts.length > 0;
    $('wall').replaceChildren(...posts.map(post => {
      const c = card(post);
      c.photo.firstChild.src += `&v=${Date.now()}`; // なおした直後に古い写真が出ないように
      if (!post.approved) c.node.append(waiting(post, reviewDays));
      const tags = [post.reuse && '講演・書籍OK', post.goods && '教材・グッズOK'].filter(Boolean);
      c.node.append(tags.length ? el('div', { className: 'row' }, ...tags.map(t => el('span', { className: 'tag', textContent: t })))
        : el('p', { className: 'hint', textContent: 'サイト掲載のみ' }));
      if (post.approved) c.node.append(el('p', { className: 'hint' }, ...REACTIONS.flatMap(([k, m, l]) => [mark(m), `${l} ${post[k]}　`])));
      c.photo.onclick = () => open(`/photo/${post.id}`, '_blank', 'noopener');
      const act = async (url, method) => { try { await api(url, { method }); await load(); } catch (e) { fail(e); } };
      const row = el('div', { className: 'row' });
      if (!post.approved) row.append(el('button', { className: 'main', textContent: '掲載する', onclick: () => act(`/api/admin/posts/${post.id}/approve`, 'POST') }));
      row.append(el('button', { textContent: '写真をなおす', onclick: () => openEditor(post) }));
      row.append(el('button', { textContent: '削除', onclick: () => confirm('写真ごと完全に削除します。よろしいですか？') && act(`/api/admin/posts/${post.id}`, 'DELETE') }));
      c.node.append(row);
      return c.node;
    }));
  } catch (e) { fail(e); }
}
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
for (const t of [0, 1, 2, 3]) $(`tab${t}`).onclick = () => { tab = t; load(); };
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
