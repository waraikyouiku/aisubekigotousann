// 採用された人に贈る「愛すべき誤答 認定証」の画像をつくる（A4横と同じ比率）
const W = 1684, H = 1190;
const INK = '#26211b', RED = '#c9241b', ROSE = '#c43c63', PALE = '#fbdde5', BERRY = '#5b2b3b';
const HAND = '"Yusei Magic"', MARU = '"Zen Maru Gothic"';
export const TITLE = '笑い教育家', ISSUER = 'ピン芸人かける';
const TEXT = ['ご家庭から生まれたこの誤答は、たいへん愛すべきものであり、', '読む人を笑顔にしました。よって、ここに認定します。', 'なお、正解は急ぎません。'];

// ことばの途中で切れないように、max の幅で行に分ける
function wrap(ctx, text, max) {
  const words = [];
  for (const { segment: s } of new Intl.Segmenter('ja', { granularity: 'word' }).segment(text)) {
    if (words.length && /^[、。！？!?」』）)…ー〜～っゃゅょッャュョ・]/.test(s)) words[words.length - 1] += s;
    else words.push(s);
  }
  const parts = words.flatMap(w => ctx.measureText(w).width > max ? [...w] : [w]);
  const lines = [''];
  for (const p of parts) {
    if (lines.at(-1) && ctx.measureText(lines.at(-1) + p).width > max) lines.push('');
    lines[lines.length - 1] += p;
  }
  return lines;
}
// 行数を増やさない範囲で、各行の長さをそろえる
function balance(ctx, text, max) {
  const count = wrap(ctx, text, max).length;
  let width = max;
  while (width > max * 0.4 && wrap(ctx, text, width - 20).length === count) width -= 20;
  return wrap(ctx, text, width);
}
function hanamaru(ctx, x, y, r) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = PALE;
  ctx.lineWidth = r * 0.075;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 6.3; a += 0.05) ctx.lineTo(Math.cos(a - 1) * r * 0.72 * a / (Math.PI * 6.3), Math.sin(a - 1) * r * 0.72 * a / (Math.PI * 6.3));
  ctx.stroke();
  ctx.beginPath();
  for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.02) {
    const d = r * (0.8 + 0.2 * Math.abs(Math.sin(a * 4)));
    ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  ctx.stroke();
  ctx.restore();
}
function loadImage(src) {
  return new Promise((ok, ng) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ng(new Error('認定証の絵を読み込めませんでした。'));
    img.src = src;
  });
}

export async function makeCertificate(post, date = new Date()) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const day = date.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' });
  const name = `${post.nickname} 殿`, quote = `「${post.tsukkomi}」`;
  const all = `愛すべき誤答さん認定証第通の学年${post.grade}0123456789${day}${name}${quote}${TEXT.join('')}${TITLE}${ISSUER}`;
  // 日本語フォントは文字ごとに分割されているので、使う文字を渡して先に読み込む
  const [fan, bags] = await Promise.all([loadImage('/sensu.svg'), loadImage('/randoseru.svg'),
    document.fonts.load(`40px ${HAND}`, all), document.fonts.load(`500 40px ${MARU}`, all), document.fonts.load(`700 40px ${MARU}`, all)]);

  ctx.fillStyle = PALE;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  ctx.fillRect(48, 48, W - 96, H - 96);
  hanamaru(ctx, W / 2, H / 2 + 20, 440);
  ctx.strokeStyle = ROSE;
  ctx.lineWidth = 8; ctx.strokeRect(72, 72, W - 144, H - 144);
  ctx.lineWidth = 2; ctx.strokeRect(90, 90, W - 180, H - 180);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const line = (text, y, font, color, x = W / 2) => { ctx.font = font; ctx.fillStyle = color; ctx.fillText(text, x, y); };
  line('愛すべき誤答', 185, `56px ${HAND}`, ROSE);
  line('認 定 証', 300, `128px ${HAND}`, INK);
  ctx.drawImage(fan, 330, 215, 150, 150);
  ctx.drawImage(bags, W - 330 - 178, 226, 178, 127);

  let size = 76;
  do ctx.font = `${size}px ${HAND}`; while (ctx.measureText(name).width > 1240 && (size -= 2) > 30);
  ctx.fillStyle = INK;
  ctx.fillText(name, W / 2, 450);
  const half = ctx.measureText(name).width / 2 + 30;
  ctx.fillStyle = ROSE;
  ctx.fillRect(W / 2 - half, 450 + size * 0.68, half * 2, 4);

  ctx.font = `54px ${HAND}`;
  const quotes = balance(ctx, quote, 1240);
  quotes.forEach((q, i) => line(q, 615 + (i - (quotes.length - 1) / 2) * 72, `54px ${HAND}`, RED));
  TEXT.forEach((t, i) => line(t, 775 + i * 58, `500 36px ${MARU}`, INK));

  ctx.textAlign = 'left';
  line(`第${post.id}通（${post.grade}）`, 985, `500 32px ${MARU}`, BERRY, 160);
  line(day, 1035, `500 32px ${MARU}`, BERRY, 160);
  ctx.textAlign = 'right';
  line(`愛すべき誤答さん　${TITLE}`, 975, `500 30px ${MARU}`, BERRY, W - 330);
  line(ISSUER, 1030, `56px ${HAND}`, INK, W - 330);

  // 判子
  ctx.save();
  ctx.translate(W - 225, 1000);
  ctx.rotate(-0.1);
  ctx.strokeStyle = RED;
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.roundRect(-72, -72, 144, 144, 16); ctx.stroke();
  ctx.textAlign = 'center';
  line('誤答', -30, `56px ${HAND}`, RED, 0);
  line('認定', 32, `56px ${HAND}`, RED, 0);
  ctx.restore();

  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('認定証をつくれませんでした。');
  return blob;
}
