// 確認待ちのお知らせ。1通ごとではなく、朝に多くても1回だけまとめて送る
const DAY = 24 * 60 * 60 * 1000;
export const REVIEW_DAYS = 3; // 投稿者には「2〜3日以内に確認」と案内している
const REMIND_AFTER = 2 * DAY;
const HOUR = 8; // 日本時間

export function createDigest({ db, send, siteUrl }) {
  db.exec('CREATE TABLE IF NOT EXISTS digest (id INTEGER PRIMARY KEY CHECK (id = 1), day TEXT NOT NULL, last_post INTEGER NOT NULL)');
  let running = false;
  return async function tick(now = Date.now()) {
    const jst = new Date(now + 9 * 60 * 60 * 1000);
    const day = jst.toISOString().slice(0, 10);
    const state = db.prepare('SELECT day, last_post FROM digest').get() ?? { day: '', last_post: 0 };
    if (running || jst.getUTCHours() < HOUR || state.day === day) return false;
    running = true;
    try {
      const waiting = db.prepare('SELECT id, created_at FROM posts WHERE approved = 0 ORDER BY id').all();
      const fresh = waiting.filter(p => p.id > state.last_post).length;
      const old = waiting.filter(p => now - p.created_at >= REMIND_AFTER).length;
      const needed = fresh > 0 || old > 0;
      if (needed) {
        await send({
          key: `digest-${day}`,
          subject: old ? `【そろそろ掲載を】確認待ちのおハガキが${waiting.length}通あります` : `おハガキが${fresh}通届きました`,
          // 投稿の中身や写真は、メールには載せない
          text: [
            '「愛すべき誤答さん」からのお知らせです。', '',
            `確認待ち：${waiting.length}通（うち新着 ${fresh}通）`,
            ...(old ? [`届いてから2日以上たったもの：${old}通`, `投稿者には「2〜3日以内に確認」とお伝えしています。`] : []),
            ...(siteUrl ? ['', `管理画面：${siteUrl.replace(/\/+$/, '')}/admin`] : []),
          ].join('\n'),
        });
      }
      const last = waiting.at(-1)?.id ?? 0;
      db.prepare('INSERT INTO digest VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET day = excluded.day, last_post = excluded.last_post')
        .run(day, Math.max(state.last_post, last));
      return needed;
    } finally { running = false; }
  };
}

export const resendMailer = ({ apiKey, from, to }) => async ({ key, subject, text }) => {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from, to: [to], subject, text }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`メールを送れませんでした (${res.status}): ${(await res.text()).slice(0, 300)}`);
};
