// 写真の切り抜きと塗りつぶし。投稿画面と管理画面で使う
// (#canvas #crop #hide #undo #editHint があるページで読み込む)
import { $ } from './common.js';

const canvas = $('canvas'), ctx = canvas.getContext('2d');
// edits は操作の履歴。座標はすべて元の写真のピクセルで持つので、切り抜いても塗りつぶしはずれない
let image = null, edits = [], drawing = null, mode = null;

const rect = b => ({ x: Math.min(b.x, b.x2), y: Math.min(b.y, b.y2), w: Math.abs(b.x2 - b.x), h: Math.abs(b.y2 - b.y) });
const view = () => edits.findLast(e => e.type === 'crop') ?? { x: 0, y: 0, w: image.width, h: image.height };

function draw() {
  const v = view(), scale = Math.min(1, 2400 / Math.max(v.w, v.h));
  const w = Math.max(1, Math.round(v.w * scale)), h = Math.max(1, Math.round(v.h * scale));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.setTransform(w / v.w, 0, 0, h / v.h, -v.x * w / v.w, -v.y * h / v.h);
  ctx.drawImage(image, 0, 0);
  ctx.fillStyle = '#26211b';
  for (const b of edits) if (b.type === 'hide') ctx.fillRect(b.x, b.y, b.w, b.h);
  if (drawing) {
    const d = rect(drawing);
    if (mode === 'crop') { // 残すところだけ明るく見せる
      ctx.fillStyle = '#000a';
      ctx.beginPath();
      ctx.rect(v.x, v.y, v.w, v.h);
      ctx.rect(d.x, d.y, d.w, d.h);
      ctx.fill('evenodd');
    } else ctx.fillRect(d.x, d.y, d.w, d.h);
  }
  $('undo').disabled = !edits.length;
}
const HINTS = {
  crop: '残したいところを、ななめになぞって囲んでください。指をはなすと切り抜きます。',
  hide: 'かくしたいところを、指でなぞってください。何か所でも塗れます。',
};
const HINT = $('editHint').textContent;
function setMode(next) {
  mode = next;
  drawing = null;
  canvas.classList.toggle('editing', !!mode);
  for (const [id, off, on] of [['crop', '誤答だけ切り抜く', '切り抜きをやめる'], ['hide', '名前をかくす', 'かくすのを終わる']]) {
    $(id).setAttribute('aria-pressed', mode === id);
    $(id).textContent = mode === id ? on : off;
  }
  $('editHint').textContent = HINTS[mode] ?? HINT;
  draw();
}
const at = e => {
  const r = canvas.getBoundingClientRect(), v = view();
  const inside = n => Math.min(1, Math.max(0, n));
  return [v.x + inside((e.clientX - r.left) / r.width) * v.w, v.y + inside((e.clientY - r.top) / r.height) * v.h];
};
canvas.onpointerdown = e => {
  if (!mode || !e.isPrimary) return;
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = at(e);
  drawing = { x, y, x2: x, y2: y };
};
canvas.onpointermove = e => {
  if (!drawing || !e.isPrimary) return;
  [drawing.x2, drawing.y2] = at(e);
  draw();
};
canvas.onpointercancel = () => { if (drawing) { drawing = null; draw(); } };
canvas.onpointerup = e => {
  if (!drawing || !e.isPrimary) return;
  const d = rect(drawing), v = view();
  drawing = null;
  if (mode === 'crop') {
    // さわっただけ・線を引いただけで、極端に小さく切り抜かれないようにする
    if (d.w < v.w * 0.05 || d.h < v.h * 0.03 || d.w < 20 || d.h < 20) {
      draw();
      $('editHint').textContent = '囲みが小さすぎました。左上から右下へ、ななめに大きくなぞってください。';
      return;
    }
    // 整数ピクセルにそろえて、囲みの外がふちににじまないようにする
    const x = Math.ceil(d.x), y = Math.ceil(d.y);
    edits.push({ type: 'crop', x, y, w: Math.floor(d.x + d.w) - x, h: Math.floor(d.y + d.h) - y });
    return setMode(null);
  }
  // まっすぐなぞっただけでも文字がかくれる太さにする
  const min = v.w * 0.04;
  if (d.w < min) { d.x -= (min - d.w) / 2; d.w = min; }
  if (d.h < min) { d.y -= (min - d.h) / 2; d.h = min; }
  edits.push({ type: 'hide', ...d });
  draw();
};
for (const id of ['crop', 'hide']) $(id).onclick = () => setMode(mode === id ? null : id);
$('undo').onclick = () => { edits.pop(); drawing = null; draw(); };

export function setImage(next) {
  image?.close();
  image = next;
  edits = [];
  setMode(null);
}
export const hasImage = () => !!image;
export const isEdited = () => edits.length > 0;
export async function exportPhoto() {
  setMode(null);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) throw new Error('写真を準備できませんでした。別の写真でお試しください。');
  return blob;
}
