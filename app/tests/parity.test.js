/* The browser port and career.py must give the same findings, in the same words, on the same input. */
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const { core, yaml, demo, read, clone, draft } = require('./load.js');

const base = (kind) => {
  const x = { profile: demo('profile.yaml'), cv: demo(`jobs/${kind}/cv.yaml`), interview: demo(`jobs/${kind}/interview.yaml`) };
  return kind === 'target' ? { ...x, jd: demo('jobs/target/jd.yaml') } : x;
};
const cases = [];
const add = (name, change, kind = 'target') => { const x = clone(base(kind)); if (change) x.cv && change(x); cases.push({ name, x }); };
const bullet = (text, n = 0, role = 0) => add(`bullet: ${text}`, (x) => { x.cv.experience[role].bullets[n].text = text; });
const fact = (id, change) => (x) => Object.assign(x.profile.facts.find((f) => f.id === id), change);

add('demo target'); add('demo general', null, 'general');
['Cut month-end closing time by 60% with Excel VBA', 'Grew promoted SKU sales to HK$14.4M with Excel VBA', 'Responsible for month-end closing in Excel VBA',
  'Built my Excel VBA macros for month-end closing', 'Built Excel VBA macros as a results-driven analyst', 'Built Excel VBA macros for [Target Company Name]',
  'Built Excel VBA macros feeding Power BI dashboards', 'Cut month-end closing time by 40%+ with Excel VBA macros', 'Significantly doubled output for various teams',
  'Managed KAM and VM work', 'Tested ' + 'word '.repeat(40), '', 'Grew sales by 1.2 million, 3K units, 12萬 and 5 pp', '負責 月結', 'Cut time (5 to 3 working days), ~40%'].forEach((t) => bullet(t));
bullet('Grew promoted SKU sales to HK$14,200,000 by reallocating 24 promoters', 1);
bullet('Reduced out-of-stock cases by 25% with a weekly inventory control alert', 2);
bullet('Led an ERP migration', 3); bullet('Supported an ERP migration for 9 teams', 3); bullet('Spearheaded a weekly stock alert', 2);
bullet('Supervised 7 merchandisers and won 07 awards, 3 of them regional', 0, 1);
add('wrong employer', (x) => { x.cv.experience[1].bullets[0].facts = ['F01', 'F99']; });
add('no facts cited', (x) => { x.cv.experience[0].bullets[0].facts = []; });
add('disputed fact used', (x) => { x.cv.experience[1].bullets[0].facts = ['F09']; });
add('unlisted skill', (x) => { x.cv.skills[1].items.push('Tableau'); });
add('skill without evidence', (x) => { x.profile.skills[2].evidence = []; });
add('arithmetic', (x) => { x.profile.facts[0].metrics[0].value = '55%'; });
add('pp arithmetic', (x) => { x.profile.facts.at(-1).metrics[0].value = '9 pp'; });
add('kind without from', (x) => { delete x.profile.facts[0].metrics[0].from; });
add('unknown kind', (x) => { x.profile.facts[0].metrics[0].kind = 'ratio'; });
add('no basis', (x) => { x.profile.facts[0].metrics[0].basis = ''; });
add('no value', (x) => { x.profile.facts[0].metrics[0].value = null; });
add('bad status', (x) => { x.profile.facts[0].metrics[0].status = 'sure'; });
add('confidential without public form', (x) => { delete x.profile.facts[1].metrics[0].public_form; });
add('bad contribution and role', fact('F06', { contribution: 'boss', role: 'R9' }));
add('no action, no id', (x) => { x.profile.facts.push({ role: 'R1', contribution: 'led' }); });
add('duplicate id', (x) => { x.profile.facts[1].id = 'F01'; });
add('missing person fields', (x) => { x.profile.person = { name: 'Sam Demo', age: 40 }; });
add('role missing fields', (x) => { delete x.profile.roles[1].company; delete x.profile.roles[2].start; });
add('dates reversed', (x) => { x.profile.roles[1].start = '2021-05'; });
add('placeholder employer', (x) => { x.profile.roles[0].company = '[MISSING DATA: employer]'; });
add('gap explained and shown', (x) => { x.profile.gaps = [{ start: '2017-09', end: '2018-06', reason: 'Full-time study', show_in_cv: true }]; });
add('role left out', (x) => { x.cv.experience.pop(); });
add('role left out on purpose', (x) => { x.cv.experience.pop(); x.profile.roles[2].omit_reason = 'old'; });
add('unknown role in cv', (x) => { x.cv.experience[1].ref = 'R7'; });
add('evidence note is not a source', (x) => { x.profile.facts[4].evidence = 'see file 77'; x.cv.experience[0].bullets[4].text = 'Ran checks across 77 channels'; });
add('years claim ok', (x) => { x.cv.summary = 'Sales operations specialist with 10+ years of experience.'; });
add('years claim too high', (x) => { x.cv.summary = 'Sales operations specialist with 15+ years of retail sales experience. 12 年零售經驗'; });
add('empty summary', (x) => { x.cv.summary = ''; });
add('chinese cv', (x) => { x.cv.language = 'zh'; x.cv.summary = '我喺零售做咗好耐，積極主動。'; });
add('unsupported language', (x) => { x.cv.language = 'fr'; });
add('linkedin headline', (x) => { x.cv.linkedin.headline = 'Sales Operations Lead | Hong Kong'; });
add('linkedin too long', (x) => { x.cv.linkedin.headline = 'x'.repeat(221); x.cv.linkedin.top_skills = ['Power BI', 'SQL', 'ERP', 'Python', 'VBA', 'Excel VBA']; });
add('linkedin number', (x) => { x.cv.linkedin.about = 'I grew sales by 77%.'; });
add('linkedin empty', (x) => { x.cv.linkedin = { headline: '', about: '' }; });
add('jd quote changed', (x) => { x.jd.requirements[3].quote = 'Expert in Power BI'; });
add('jd years', (x) => { x.jd.requirements[1].count_roles = ['R2']; });
add('jd years, bad role', (x) => { x.jd.requirements[1].count_roles = ['R8']; });
add('jd years, no role', (x) => { delete x.jd.requirements[1].count_roles; });
add('jd blocker', (x) => { Object.assign(x.jd.requirements[6], { match: 'none', gap_plan: 'x' }); });
add('jd undecided', (x) => { x.jd.requirements[5].match = ''; x.jd.requirements[7].type = 'maybe'; x.jd.requirements[0].evidence = ['E9']; });
add('jd strong without evidence', (x) => { x.jd.requirements[5].evidence = []; delete x.jd.requirements[3].gap_plan; });
add('jd empty', (x) => { x.jd = { job: {}, text: '', requirements: [] }; });
add('jd only nice', (x) => { x.jd.requirements = x.jd.requirements.filter((q) => q.type === 'nice'); });
add('jd weak', (x) => { x.jd.requirements.forEach((q) => { if (q.type === 'must') q.match = 'partial'; }); });
add('interview number', (x) => { x.interview.questions[3].answer_en = 'I supervised 15 merchandisers.'; });
add('interview year vs month', (x) => { Object.assign(x.interview.questions[3], { facts: ['R2'], answer_en: 'I led 3 regions until 2021.' }); });
add('interview secret', (x) => { x.interview.questions[1].answer_en = 'It was HK$14.4M.'; });
add('interview unknown refs', (x) => { Object.assign(x.interview.questions[0], { facts: ['F77'], requirements: ['Q77'], answer_en: '', answer_zh: '' }); });
add('interview empty', (x) => { x.interview = { questions: [] }; });
add('app draft', (x) => { x.cv = draft.draftCv(x.profile); x.interview = draft.starterInterview(x.profile, x.cv, x.jd); });
add('app tailored', (x) => { x.cv = draft.tailorCv(demo('jobs/general/cv.yaml'), x.jd, x.profile); });

// Values that YAML readers disagree about. Written by the app, they must come back from PyYAML unchanged.
const TRICKY = ['E1', 'E2', '1e5', '1.5e+3', '2024-12', '2024-12-01', 'yes', 'No', 'on', 'OFF', 'y', 'n', 'true', 'null', '~', '', '010', '0x1F', '1_000', '12:30', '.5', '1.', '+852 5550 0000',
  '40%', '%x', '@x', '`x', '- a', 'a: b', 'a #b', '#a', "it's", '"q"', '[MISSING DATA: x]', '{a}', '*a', '&a', '!a', '|', '>', ' lead', 'trail ', 'two\nlines', '中文：冒號', '2021 – 2025', '<<', '=', '.inf', '-'];
const typed = (x) => (Array.isArray(x) ? x.map(typed) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typed(v)])) : x);

const FILES = ['profile.yaml', 'jobs/general/cv.yaml', 'jobs/general/interview.yaml', 'jobs/target/cv.yaml', 'jobs/target/jd.yaml', 'jobs/target/interview.yaml'];
const PLAIN = 'a: E1\nb: yes\nc: 010\nd: 2024-12\ne: 2024-12-01\nf: 1_000\ng: 1e5\nh: ~\ni: 12:30\nj: 1.5\nk: off\nl: 0x1F\nm: 2018\nn: n\no: .5\n';
const texts = [yaml.dump({ v: TRICKY }), PLAIN, ...FILES.flatMap((f) => [read(`demo/${f}`), yaml.print(yaml.parse(read(`demo/${f}`)))])];

const proc = spawnSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'parity.py')], { input: JSON.stringify({ cases: cases.map((c) => c.x), yaml: texts }), encoding: 'utf8', maxBuffer: 1 << 28 });
const skip = proc.error || /No module named 'yaml'/.test(proc.stderr || '') ? 'needs python3 with PyYAML' : false;
const py = skip ? null : JSON.parse(proc.stdout || assert.fail(proc.stderr));

cases.forEach(({ name, x }, i) => test(`same findings: ${name}`, { skip }, () => {
  const want = py.cases[i], { p, a, used, blocks } = core.audit(x);
  assert.deepEqual(a.rows, want.rows);
  assert.deepEqual([...used].sort(), want.used);
  assert.deepEqual([a.blocks(false), a.blocks(true)], want.blocks);
  if (x.jd) { const s = core.score(x.jd); assert.deepEqual([s.verdict, s.must, s.nice], want.score); }
  if (want.cv_md) assert.equal(core.cvMarkdown(blocks), want.cv_md);
  if (want.linkedin_md) assert.equal(core.linkedinMarkdown(x.cv, p), want.linkedin_md);
  if (want.interview_md) assert.equal(core.interviewMarkdown(core.interviewBlocks(x.interview, p, x.jd, used)), want.interview_md);
}));

test('PyYAML reads back exactly what the app writes', { skip }, () => assert.deepEqual(py.yaml[0].v, TRICKY));
test('the app reads plain scalars as PyYAML does', { skip }, () => assert.deepEqual(typed(yaml.toJS(yaml.parse(PLAIN))), py.yaml[1]));
FILES.forEach((f, i) => test(`same data after a round trip: ${f}`, { skip }, () => {
  const [original, printed] = py.yaml.slice(2 + i * 2);
  assert.deepEqual(typed(yaml.toJS(yaml.parse(read(`demo/${f}`)))), original);
  assert.deepEqual(printed, original);
}));
