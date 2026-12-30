import { $, REACTIONS, api, card, el, mark } from './common.js';

let tab = 0;
const QUERY = ['approved=0', 'approved=1', 'approved=1&reuse=1'];
const fail = e => {
  if (e.status === 401) { $('panel').hidden = true; $('login').hidden = false; }
  $('error').textContent = e.message;
};
async function load() {
  const mine = tab;
  try {
    const { posts, pending } = await api(`/api/admin/posts?${QUERY[mine]}`);
    if (mine !== tab) return;
    $('error').textContent = '';
    $('login').hidden = true;
    $('panel').hidden = false;
    $('tab0').textContent = `確認待ち（${pending}）`;
    for (const t of [0, 1, 2]) $(`tab${t}`).setAttribute('aria-pressed', t === tab);
    $('none').hidden = posts.length > 0;
    $('wall').replaceChildren(...posts.map(post => {
      const c = card(post);
      c.node.append(el('p', { className: post.reuse ? 'tag' : 'hint', textContent: post.reuse ? '講演・書籍OK' : 'サイト掲載のみ' }));
      if (post.approved) c.node.append(el('p', { className: 'hint' }, ...REACTIONS.flatMap(([k, m, l]) => [mark(m), `${l} ${post[k]}　`])));
      c.photo.onclick = () => open(`/photo/${post.id}`, '_blank', 'noopener');
      const act = async (url, method) => { try { await api(url, { method }); await load(); } catch (e) { fail(e); } };
      const row = el('div', { className: 'row' });
      if (!post.approved) row.append(el('button', { className: 'main', textContent: '掲載する', onclick: () => act(`/api/admin/posts/${post.id}/approve`, 'POST') }));
      row.append(el('button', { textContent: '削除', onclick: () => confirm('写真ごと完全に削除します。よろしいですか？') && act(`/api/admin/posts/${post.id}`, 'DELETE') }));
      c.node.append(row);
      return c.node;
    }));
  } catch (e) { fail(e); }
}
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
