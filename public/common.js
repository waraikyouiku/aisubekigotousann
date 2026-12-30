export const GRADES = ['未就学', '小1', '小2', '小3', '小4', '小5', '小6', '中1', '中2', '中3', '高校生', 'ひみつ'];
export const REACTIONS = [
  ['itoshii', '/heart.svg', '愛おしい'], ['eeyan', '/sensu.svg', 'ええやん'],
  ['omoroi', '/zabuton.svg', '面白い'], ['uchimo', '/randoseru.svg', 'うちもうちも'],
];
export const $ = id => document.getElementById(id);
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
// リアクションの印。文字か、画像のパス。となりに必ず名前を書くので、読み上げからは外す
export function mark(m) {
  const span = el('span', { className: 'mark' }, m.startsWith('/') ? el('img', { src: m, alt: '' }) : m);
  span.setAttribute('aria-hidden', 'true');
  return span;
}
export const fillGrades = select => select.append(...GRADES.map(g => el('option', { value: g, textContent: g })));
export async function api(url, { method = 'GET', json, body } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method, body: json ? JSON.stringify(json) : body,
      headers: json ? { 'Content-Type': 'application/json' } : undefined,
    });
  } catch {
    throw new Error('通信できませんでした。電波のよいところでもう一度お試しください。');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'うまくいきませんでした。'), { status: res.status });
  return data;
}
export function card(post, ...extra) {
  const img = el('img', { src: `/photo/${post.id}?size=s`, alt: `${post.nickname}さんから届いた答案`, loading: 'lazy' });
  const photo = el('button', { type: 'button', className: 'photo', title: '大きく見る' }, img);
  const from = el('span', {}, el('small', { textContent: `${post.grade}・第${post.id}通` }), `ペンネーム「${post.nickname}」さん`);
  return { photo, node: el('article', { className: 'card' }, photo,
    el('p', { className: 'tsukkomi', textContent: post.tsukkomi }),
    el('div', { className: 'from' }, from), ...extra) };
}
