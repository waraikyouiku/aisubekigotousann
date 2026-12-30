import { $, REACTIONS, api, card, el, fillGrades, mark } from './common.js';

let last, turn = 0;
let given = new Set();
try { given = new Set(JSON.parse(localStorage.getItem('reactions') ?? '[]')); } catch {}

function reactions(post) {
  return el('div', { className: 'reactions' }, ...REACTIONS.map(([kind, icon, label]) => {
    const key = `${post.id}:${kind}`;
    const count = el('b');
    const b = el('button', { type: 'button' }, mark(icon), label, count);
    const show = () => {
      count.textContent = post[kind] || '';
      b.setAttribute('aria-pressed', given.has(key));
    };
    b.onclick = async () => {
      b.disabled = true;
      const on = given.has(key);
      try {
        const r = await api(`/api/posts/${post.id}/reactions/${kind}`, { method: on ? 'DELETE' : 'POST' });
        post[kind] = r.count;
        on ? given.delete(key) : given.add(key);
        try { localStorage.setItem('reactions', JSON.stringify([...given])); } catch {}
      } catch (e) { $('error').textContent = e.message; }
      b.disabled = false;
      show();
    };
    show();
    return b;
  }));
}

async function load(reset) {
  const mine = ++turn;
  const grade = $('grade').value;
  if (reset) { last = undefined; $('wall').replaceChildren(); }
  $('error').textContent = '';
  $('more').disabled = true;
  try {
    const q = new URLSearchParams({ grade, ...(last && { before: last }) });
    const { posts, more } = await api(`/api/posts?${q}`);
    if (mine !== turn) return; // 学年を続けて切り替えたときの古い返事は捨てる
    for (const post of posts) {
      const c = card(post, reactions(post));
      c.photo.onclick = () => {
        const img = $('zoom').querySelector('img');
        img.src = `/photo/${post.id}`;
        img.alt = post.tsukkomi;
        $('zoom').showModal();
      };
      $('wall').append(c.node);
      last = post.id;
    }
    $('more').hidden = !more;
    $('empty').hidden = $('wall').childElementCount > 0;
    $('emptyTitle').textContent = grade ? `${grade}のおハガキは、まだありません` : '記念すべき第1通、募集中';
    $('emptyText').textContent = '冷蔵庫に貼ってあるあの答案、ランドセルの底のあの1枚。お待ちしています。';
  } catch (e) {
    if (mine === turn) $('error').textContent = e.message;
  }
  if (mine === turn) $('more').disabled = false;
}

fillGrades($('grade'));
$('grade').onchange = () => load(true);
$('more').onclick = () => load(false);
load(true);
