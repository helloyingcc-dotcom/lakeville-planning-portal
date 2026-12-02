// Run with: MOCK_MAIL=1 node test/harness.mjs > /tmp/harness.log &  then node test/notify-test.mjs
import { readFileSync } from 'node:fs';
const T = JSON.parse(readFileSync('/tmp/harness.log', 'utf8').split('TOKENS ')[1]);
const B = 'http://localhost:8787', O = { Origin: B };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const call = async (who, path, opts = {}) => { const r = await fetch(B + path, { ...opts, headers: { 'Cf-Access-Jwt-Assertion': T[who], ...(opts.method && opts.method !== 'GET' ? O : {}), 'Content-Type': 'application/json', ...opts.headers } }); let j = null; try { j = await r.clone().json(); } catch {} return { s: r.status, j }; };
const J = (method, body) => ({ method, body: JSON.stringify(body) });
const id = () => crypto.randomUUID();
const mail = async () => (await fetch(B + '/__mail')).json();

await call('jessie', '/api/me', J('PUT', { name: 'Jessie' }));
const target = 'field:start:improve';
const r1 = id(), r2 = id(), a1 = id();
ok((await call('ying', '/api/decisions', J('POST', { id: r1, title: 'Fewer volunteers at the door', answer: 'QR check-in', askedBy: 'Jessie', target, plan: 'essentials', ord: 1 }))).j?.ok, 'post row 1');
await call('ying', '/api/decisions', J('POST', { id: r2, title: 'Cash at the door', answer: 'Record it', askedBy: 'Jessie', target, plan: 'essentials', ord: 2 }));
await call('ying', '/api/decisions', J('POST', { id: a1, kind: 'ask', title: 'Do you use Zelle?', askedBy: 'Jessie', target, ord: 3 }));
let g = await call('ying', '/api/decisions');
ok(g.j.notify?.ready === true && g.j.notify.people.Jessie === 'jessie.smith@example.com', 'owner sees notify info ' + JSON.stringify(g.j.notify));
ok(!(await call('jessie', '/api/decisions')).j.notify, 'Lakeville does not get notify info');
ok((await call('jessie', '/api/notify', J('POST', { target }))).s === 403, 'Lakeville cannot send');
ok((await call('ying', '/api/notify', J('POST', { target: 'field:start:nothing' }))).s === 400, 'no response → refused');
const s = await call('ying', '/api/notify', J('POST', { target }));
ok(s.j?.ok && s.j.to === 'Jessie', 'sent ' + JSON.stringify(s.j));
let m = await mail();
ok(m.length === 1 && m[0].to[0] === 'jessie.smith@example.com' && m[0].reply_to === 'ying@example.com', 'email to Jessie, reply to Ying');
ok(/is ready for your response. Please go here/.test(m[0].text) && /^Ready for your response/.test(m[0].subject) && m[0].text.includes('/#q=' + encodeURIComponent(target) + '&v=resp'), 'body counts + deep link');
ok(!/\bPro\b|\$\d/.test(m[0].html + m[0].text + m[0].subject), 'no Pro or prices');
g = await call('ying', '/api/decisions');
ok(g.j.notify.sent[target]?.to === 'Jessie', 'sent recorded');

// owner alerts: Lakeville activity is grouped into one email by the cron
const ver = g.j.decisions.find(d => d.id === r1).version;
await call('jessie', '/api/decisions', J('POST', { id: r1, action: 'approve', version: ver }));
await call('jessie', '/api/decisions', J('POST', { id: r2, action: 'changes', note: 'We also take checks', version: 1 }));
await call('jessie', '/api/decisions', J('POST', { id: a1, action: 'answer', note: 'Yes, Zelle' }));
await call('ying', '/api/decisions', J('POST', { id: r2, action: 'reply', note: 'Got it' }));
await fetch(B + '/__cron');
m = await mail();
ok(m.length === 2 && m[1].to[0] === 'ying@example.com', 'one alert to Ying');
ok(/3 updates/.test(m[1].subject) && /approved “Fewer volunteers/.test(m[1].text) && /responded to “Cash at the door”: We also take checks/.test(m[1].text) && /answered/.test(m[1].text) && !/Got it/.test(m[1].text), 'alert lists Lakeville actions only: ' + m[1].subject);
await fetch(B + '/__cron');
ok((await mail()).length === 2, 'nothing new → no email');
await call('jimmy', '/api/comments', J('POST', { requestId: id(), section: 'workflow', quote: '', body: 'Can volunteers see payments?' }));
await fetch(B + '/__cron');
m = await mail();
ok(m.length === 3 && /Jimmy/.test(m[2].subject) && m[2].text.includes('/#tab=workflow'), 'question for DBY alert ' + m[2]?.subject);
await call('ying', '/api/comments', J('POST', { requestId: id(), section: 'workflow', quote: '', body: 'owner note' }));
await fetch(B + '/__cron');
ok((await mail()).length === 3, 'Ying’s own activity → no alert');
// who's been here: last emailed + came back since
const pr = await call('ying', '/api/presence');
const pj = pr.j.people.find(x => x.email === 'jessie.smith@example.com');
ok(pj && pj.lastEmailed && pj.lastSeen, 'presence shows Jessie last seen + last emailed ' + JSON.stringify(pj));
ok(!pr.j.people.some(x => x.email === 'ying@example.com'), 'owner not listed');
ok((await call('jessie', '/api/presence')).s === 403, 'Lakeville cannot see presence');
// notify-all with a personal message
{ const before = (await mail()).length;
  const r = await call('ying', '/api/notify-all', J('POST', { send: true, subject: 'Pilot: answers by Dec 15', intro: 'Line one.\n\nThis is a design preview only.', outro: 'Thanks <b>so</b> much' }));
  const m2 = (await mail()).slice(before);
  ok(r.j?.ok && m2.length >= 1 && m2[0].subject === 'Pilot: answers by Dec 15', 'custom subject ' + JSON.stringify(m2.map(x => x.subject)));
  ok(m2[0] && m2[0].html.includes('<p>This is a design preview only.</p>') && m2[0].html.includes('Thanks &lt;b&gt;so&lt;/b&gt; much') && m2[0].text.includes('Here’s what’s waiting for you:'), 'intro/outro escaped and placed'); }
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
