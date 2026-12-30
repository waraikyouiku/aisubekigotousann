import { $, api, fillGrades } from './common.js';
import { exportPhoto, hasImage, setImage } from './editor.js';

const NAMES = ['消しゴムのカド', '筆算うっかり八兵衛', '三度のメシより給食', '赤ペンの妖精', 'くり上がり忘れ太郎',
  '空欄はロマン', '部分点ください', 'ランドセルの底', '裏面に気づかなかった人', '名前だけは満点',
  '早弁の貴公子', '漢字一画多い係', '分母の行方', 'てにをは迷子', '見直しはした',
  '答えは風の中', 'えんぴつ転がし名人', '連絡帳の余白', '九九の七の段', '上履きは月曜日'];
let picking = 0;

fillGrades($('grade'));

async function pick(file) {
  if (!file) return;
  const mine = ++picking;
  $('error').textContent = '';
  let next;
  try { next = await createImageBitmap(file); }
  catch { $('error').textContent = 'この写真は読み込めませんでした。JPEGかPNGでお試しください。'; return; }
  if (mine !== picking) return next.close();
  setImage(next);
  $('drop').hidden = true;
  $('editor').hidden = false;
}
for (const id of ['camera', 'photo']) $(id).onchange = e => { pick(e.target.files[0]); e.target.value = ''; };
$('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('over'); };
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = e => { e.preventDefault(); $('drop').classList.remove('over'); pick(e.dataTransfer.files[0]); };

const showAdopt = () => { $('adoptMore').hidden = !$('adopt').checked; };
$('adopt').onchange = showAdopt;
showAdopt(); // 「戻る」で入力が復元されたとき用
$('omakase').onclick = () => {
  const rest = NAMES.filter(n => n !== $('nickname').value);
  $('nickname').value = rest[Math.floor(Math.random() * rest.length)];
};

$('form').onsubmit = async e => {
  e.preventDefault();
  const stop = (id, text) => { $('error').textContent = text; $(id).focus(); };
  if (!hasImage()) return stop('photo', '答案の写真をえらんでください。');
  if (!$('tsukkomi').value.trim()) return stop('tsukkomi', '愛あるツッコミをひとことお願いします。');
  if (!$('grade').value) return stop('grade', '学年をえらんでください。');
  if (!$('nickname').value.trim()) return stop('nickname', 'ペンネームを書いてください。「おまかせ」もあります。');
  if ($('adopt').checked && !($('email').value.trim() && $('email').checkValidity())) return stop('email', '採用のお知らせ先のメールアドレスをたしかめてください。');
  if (!$('consent').checked) return stop('consent', '公開についての確認にチェックを入れてください。');
  $('error').textContent = '';
  $('send').disabled = true;
  $('send').textContent = '投函中…';
  try {
    const blob = await exportPhoto();
    const body = new FormData();
    for (const id of ['tsukkomi', 'grade', 'nickname']) body.append(id, $(id).value);
    body.append('consent', 'yes');
    if ($('adopt').checked) { body.append('adopt', 'yes'); body.append('email', $('email').value); }
    body.append('photo', blob, 'photo.jpg');
    const { id, token } = await api('/api/posts', { method: 'POST', body });
    $('link').textContent = `${location.origin}/withdraw#${id}.${token}`;
    $('form').hidden = true;
    $('done').hidden = false;
    $('done').focus();
    scrollTo(0, 0);
  } catch (err) {
    $('error').textContent = err.message;
  }
  $('send').disabled = false;
  $('send').textContent = '投函する';
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('link').textContent); $('copy').textContent = 'コピーしました'; }
  catch { getSelection().selectAllChildren($('link')); $('copy').textContent = '長押しでコピーしてください'; }
};
