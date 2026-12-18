// 毎朝、期限が今日（または過ぎている）未完了タスクを、担当の人のBarkへ送る
import { createHash } from 'node:crypto';
const KEY = 'AIzaSyB2ihx0FQhZTUD5bS0I7HVXD7WoijxRGBo';
const PROJECT = 'appsakusei-7b807';
const code = process.env.APP_CODE;
if (!code) { console.error('APP_CODE（合言葉）が設定されていません'); process.exit(1); }
const dry = process.env.DRY_RUN === '1';
const sid = createHash('sha256').update('space:' + code).digest('hex').slice(0, 32);
const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/spaces/${sid}`;

const su = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"returnSecureToken":true}' });
if (!su.ok) { console.error('ログイン失敗', su.status); process.exit(1); }
const { idToken } = await su.json();
const H = { authorization: 'Bearer ' + idToken };
const val = v => v == null ? null : 'stringValue' in v ? v.stringValue : 'booleanValue' in v ? v.booleanValue : 'integerValue' in v ? Number(v.integerValue) : null;
const flat = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
async function list(col) {
  const out = []; let tok = '';
  do {
    const r = await fetch(`${base}/${col}?pageSize=300${tok ? '&pageToken=' + tok : ''}`, { headers: H });
    if (!r.ok) throw new Error(col + ' ' + r.status);
    const j = await r.json();
    for (const d of j.documents || []) out.push({ id: d.name.split('/').pop(), ...flat(d) });
    tok = j.nextPageToken || '';
  } while (tok);
  return out;
}
const [tasks, lists, cfg] = await Promise.all([list('tasks'), list('lists'), list('config')]);
const keys = cfg.find(c => c.id === 'bark') || {};
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const lname = id => (lists.find(l => l.id === id) || {}).name || '';
const per = { m: [], f: [] };
for (const t of tasks) {
  if (t.done || !t.due || t.due > today) continue;
  const rs = t.assignee === 'm' ? ['m'] : t.assignee === 'f' ? ['f'] : ['m', 'f'];
  for (const r of rs) per[r].push(t);
}
for (const r of ['m', 'f']) {
  const ts = per[r].sort((a, b) => a.due.localeCompare(b.due));
  if (!ts.length) continue;
  if (!keys[r]) { console.log(r, 'Bark未登録のためスキップ'); continue; }
  const lines = ts.slice(0, 15).map(t => (t.due < today ? '⚠️' : '・') + '【' + lname(t.listId) + '】' + t.title + (t.due < today ? '（期限切れ ' + t.due.slice(5).replace('-', '/') + '）' : ''));
  const title = `⏰ 今日の期限 ${ts.filter(t => t.due === today).length}件` + (ts.some(t => t.due < today) ? `／期限切れ ${ts.filter(t => t.due < today).length}件` : '');
  const url = 'https://api.day.app/' + encodeURIComponent(keys[r]) + '/' + encodeURIComponent(title) + '/' + encodeURIComponent(lines.join('\n')) + '?group=tasks&level=timeSensitive';
  if (dry) { console.log('DRY', r, title, lines); continue; }
  const res = await fetch(url);
  console.log(r, '送信', res.status);
}
console.log('完了', today);
