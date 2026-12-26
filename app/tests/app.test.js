/* State, job matching, the prompt, and the promise that nothing leaves the browser. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { core: C, yaml: Y, draft: D, match: M, APP, read, demo } = require('./load.js');
require(path.join(APP, 'js/demo-data.js'));
const { createStore, KEY } = require(path.join(APP, 'js/store.js'));
const box = (start = {}) => { const m = new Map(Object.entries(start)); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const mine = (text = read('demo/profile.yaml').replace('Sam Demo', 'Pat Example')) => { const b = box(), s = createStore(b, HK_DEMO); s.load(s.recognise(text).map((x) => x)); return [s, b]; };
const P = () => new C.Profile(demo('profile.yaml'));

test('demo mode starts by default and never writes to storage', () => {
  const b = box(), s = createStore(b, HK_DEMO);
  assert.equal(s.state.mode, 'demo');
  s.set(['person', 'name'], 'Typed Name');
  assert.equal(b.m.has(KEY), false);
});
test('a page without storage still works, and says the data is not saved', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  for (const st of [null, broken]) { const s = createStore(st, HK_DEMO); s.startBlank(); assert.equal(s.canStore, false); assert.equal(s.saved, false); }
});
test('importing a profile removes every trace of the demo person', () => {
  const [s, b] = mine();
  assert.equal(s.state.mode, 'mine');
  assert.deepEqual([s.state.general, s.state.target], [{}, {}]);
  assert.ok(!b.m.get(KEY).includes('Sam Demo'));
  assert.ok(!JSON.stringify([s.cv('general'), s.interview('general')]).includes('Victoria Demo'));
});
test('a CV alone is refused in demo mode: it would be checked against the wrong person', () => {
  const s = createStore(box(), HK_DEMO);
  assert.throws(() => s.load(s.recognise(read('demo/jobs/general/cv.yaml'))), /先匯入 profile/);
  assert.equal(s.state.mode, 'demo');
});
test('undoing an import also removes the file from storage', () => {
  const [s, b] = mine();
  s.undo();
  assert.equal(s.state.mode, 'demo');
  assert.equal(b.m.has(KEY), false);
});
test('saved data comes back after a reload; forgetting clears it, undo included', () => {
  const [s, b] = mine();
  s.set(['person', 'phone'], 'new number');
  const again = createStore(b, HK_DEMO);
  assert.equal(again.state.profile.person.phone, 'new number');
  again.forget();
  assert.equal(b.m.has(KEY), false);
  assert.equal(again.canUndo, false);
});
test('memory-only mode deletes the saved copy and writes no more', () => {
  const [s, b] = mine();
  s.setRemember(false);
  s.set(['person', 'name'], 'Other');
  assert.equal(b.m.has(KEY), false);
  assert.equal(s.saved, false);
});
test('unreadable saved data is kept for rescue, not overwritten', () => {
  const b = box({ [KEY]: '{broken' }), s = createStore(b, HK_DEMO);
  s.set(['person', 'name'], 'x');
  assert.equal(s.broken, '{broken');
  assert.equal(b.m.get(KEY), '{broken');
});
test('another tab: its save is picked up, and its clear is followed', () => {
  const [a, b] = mine(), other = createStore(b, HK_DEMO);
  a.set(['person', 'name'], 'New Name'); other.adopt(b.m.get(KEY));
  assert.equal(other.state.profile.person.name, 'New Name');
  a.forget(); other.adopt(null);
  assert.equal(other.state.mode, 'demo');
});
test('edits keep the comments in profile.yaml, and undo restores the exact file', () => {
  const [s] = mine('# my own note\nperson:\n  name: Pat Example # legal name\n  phone: "1"\nroles: []\nfacts: []\n'), before = Y.print(s.state.doc);
  s.set(['person', 'phone'], '2');
  s.add(['roles'], { id: s.nextId('R'), title: 'Clerk', company: 'X', start: '2020-01', end: 'present' });
  const now = Y.print(s.state.doc);
  assert.match(now, /# my own note/); assert.match(now, /# legal name/); assert.match(now, /title: Clerk/);
  s.undo(); s.undo();
  assert.equal(Y.print(s.state.doc), before);
});
test('a failed edit changes nothing', () => {
  const [s] = mine(), before = Y.print(s.state.doc);
  assert.throws(() => s.edit((x) => { x.doc.setIn(['person', 'name'], 'half'); throw new Error('boom'); }));
  assert.equal(Y.print(s.state.doc), before);
});
test('a backup restores profile, both CVs, both interview packs and the JD', () => {
  const a = createStore(box(), HK_DEMO), text = a.backup(), s = createStore(box(), HK_DEMO);
  s.load(s.recognise(text));
  assert.deepEqual(s.state.profile, a.state.profile);
  for (const w of ['general', 'target']) for (const k of ['cv', 'interview']) assert.deepEqual(s.state[w][k], a.state[w][k]);
  assert.equal(s.state.target.jd.text, a.state.target.jd.text);
});
test('a blank start gives a usable CV, pack and to-do list', () => {
  const s = createStore(box(), HK_DEMO);
  s.startBlank();
  assert.ok(D.pending(s.state.profile).some((x) => x.level === 'block'));
  assert.equal(C.audit(s.bundle('general')).a.blocks(false), true);
});

const AD = `Retail Officer
Example Stores Limited
Requirements:
- Diploma or above
- Good command of English and Chinese, Putonghua is a plus
- Experience in beauty, retail or FMCG preferred
- 大專畢業，具零售經驗優先
- Knowledge of Tableau
- Good communication skills
We offer free gym`;
test('job advert: every quote is verbatim, bonus tails are split off, benefits are dropped', () => {
  const jd = M.analyse(AD, P()), q = Object.fromEntries(jd.requirements.map((r) => [r.quote, r.type]));
  for (const k of Object.keys(q)) assert.ok(AD.includes(k), k);
  assert.equal(q['Good command of English and Chinese'], 'must');
  assert.equal(q['Putonghua is a plus'], 'nice');
  assert.equal(q['Experience in beauty, retail or FMCG preferred'], 'nice');
  assert.equal(q['大專畢業'], 'must'); assert.equal(q['具零售經驗優先'], 'nice');
  assert.ok(!Object.keys(q).some((k) => /gym/.test(k)));
  assert.deepEqual([jd.job.title, jd.job.company], ['Retail Officer', 'Example Stores Limited']);
});
test('a requirement the tool cannot read is left undecided and out of the score', () => {
  const jd = M.analyse(AD, P()), by = (t) => jd.requirements.find((r) => r.quote.includes(t));
  assert.equal(by('communication').match || '', '');
  assert.equal(by('Tableau').match, 'none');
  assert.ok(M.verdict(jd).unknown >= 1);
});
test("the user's own judgement survives a change to the fact bank", () => {
  const p = P(), jd = M.analyse(AD, p), r = jd.requirements.find((x) => x.quote.includes('Tableau'));
  Object.assign(r, { match: 'partial', gap_plan: 'mine', confirmed: true });
  const again = M.refresh(jd, p).requirements.find((x) => x.id === r.id);
  assert.deepEqual([again.match, again.gap_plan], ['partial', 'mine']);
});
test('the prompt carries no contact details, sources, confidential originals or unconfirmed claims', () => {
  const profile = demo('profile.yaml');
  profile.gaps = [{ start: '2017-09', end: '2018-06', reason: 'PRIVATE REASON' }];
  profile.roles[0].omit_reason = 'PRIVATE OMIT';
  for (const withSkill of [true, false]) {
    const text = M.buildPrompt({ profile, cv: demo('jobs/general/cv.yaml'), jd: demo('jobs/target/jd.yaml'), withSkill, dump: Y.dump });
    for (const v of Object.values(profile.person).filter((x) => x && !['Hong Kong'].includes(x))) assert.ok(!text.includes(v), v);
    for (const v of M.secrets(profile)) assert.ok(!text.includes(v), v);
    for (const f of profile.facts) {
      if (f.evidence) assert.ok(!text.includes(f.evidence), f.evidence);
      if (f.disputed) { assert.ok(!text.includes(f.disputed)); assert.ok(!text.includes(f.action)); }
      for (const m of f.metrics || []) { if (m.basis) assert.ok(!text.includes(m.basis), m.basis); if (m.ask) assert.ok(!text.includes(m.ask), m.ask); }
    }
    assert.ok(!/PRIVATE/.test(text));
    assert.ok(text.includes('20% year on year'));
  }
});
test('an AI reply is read with or without code fences', () => {
  const s = createStore(box(), HK_DEMO), cv = read('demo/jobs/target/cv.yaml');
  for (const t of [`Sure\n\`\`\`yaml\n${cv}\n\`\`\`\nDone`, cv]) assert.equal(M.yamlBlocks(t).flatMap((x) => s.recognise(x))[0].kind, 'cv');
});

test('js/demo-data.js matches demo/*.yaml', async () => {
  const { output } = await import(path.join(APP, 'scripts/embed-demo.mjs'));
  assert.equal(read('js/demo-data.js'), output);
});
test('no network, no HTML injection, no code evaluation in the source', () => {
  for (const f of ['core', 'yaml-io', 'draft', 'match', 'store', 'ui']) {
    const src = read(`js/${f}.js`);
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/, f);
  }
  const html = read('index.html');
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /(?:src|href)="(?:https?:)?\/\//);
  assert.match(read('vercel.json'), /connect-src 'none'/);
});
test('no profile file sits in the app outside demo/', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (['node_modules', 'dist'].includes(e.name) ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
  assert.deepEqual(walk(APP).map((f) => path.relative(APP, f)).filter((f) => /\.ya?ml$/.test(f) && !f.startsWith('demo')), []);
  assert.equal(demo('profile.yaml').person.name, 'Sam Demo');
});
