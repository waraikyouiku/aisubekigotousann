import { $, api } from './common.js';

const [, id, token] = /^#(\d+)\.([\w-]+)$/.exec(location.hash) ?? [];
if (!id) {
  $('text').textContent = 'リンクが途中で切れているようです。投函したときの取り下げ用リンクを、もう一度開いてください。';
  $('go').hidden = true;
}
$('go').onclick = async () => {
  $('go').disabled = true;
  $('error').textContent = '';
  try {
    await api(`/api/posts/${id}/withdraw`, { method: 'POST', json: { token } });
    $('text').textContent = '取り下げました。写真も削除済みです。またのおハガキ、お待ちしています。';
    $('go').hidden = true;
  } catch (e) { $('error').textContent = e.message; $('go').disabled = false; }
};
