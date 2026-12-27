/* Port of .claude/skills/hk-career-consultant/scripts/career.py.
 * Same rules, same wording: tests/parity.test.js runs both on the same files and compares every row.
 * Change a rule in career.py first, then here. */
(function (root) {
  'use strict';

  const LEAD_VERBS = new Set(['led', 'spearheaded', 'orchestrated', 'headed', 'directed', 'owned', 'drove', 'managed',
    'supervised', 'championed', 'pioneered', 'architected']);
  const SOLE_VERBS = new Set(['spearheaded', 'headed', 'owned', 'pioneered', 'directed']);
  const WEAK_OPENERS = ['responsible for', 'in charge of', 'duties include', 'helped with', 'worked on',
    'assisted in', 'tasked with', '負責', '協助處理'];
  const CLICHES = ['good communicator', 'team player', 'can-do attitude', 'hard working', 'hard-working', 'hardworking',
    'self-starter', 'results-driven', 'result-driven', 'results-oriented', 'results-focused', 'result-focused',
    'track record of success', 'detail-oriented', 'go-getter', 'proven track record', 'think outside the box',
    'dynamic professional', 'passionate about', 'seasoned professional', 'leverage synergies', '積極主動', '勤奮好學', '具團隊精神'];
  const FIRST_PERSON = /(?<![A-Za-z/&.])(?:I|I'm|I've|my|My|me|we|We|our|Our)(?![A-Za-z/&.'])|(?<!自)我們?/;
  const HEDGE = /\b(?:approx(?:\.|imately)?|about|around|roughly|circa|estimated|nearly|over|c\.)|~|約|估算|大概/i;
  const VAGUE_MULTIPLES = /\b(?:doubled|tripled|halved|quadrupled|dozens|hundreds|thousands|significant(?:ly)?|substantial(?:ly)?|numerous|various)\b/i;
  const PLACEHOLDER = /\[[^\]]+\]/g;
  const YEARS_CLAIM = /(\d+)\s*\+?\s*years?['’]?(?:\s+of)?(?:\s+[\w&/-]+){0,4}\s+experience|(\d+)\s*年(?:以上)?[^，。]{0,12}經驗/gi;
  const SENIOR_WORDS = ['Lead', 'Manager', 'Head', 'Director', 'Chief', 'VP'];
  const ACRONYMS = { KAM: 'Key Account Management', SSSG: 'Same-Store Sales Growth', UPT: 'Units Per Transaction',
    ATV: 'Average Transaction Value', CRM: 'Customer Relationship Management', EPOS: 'Electronic Point of Sale',
    VM: 'Visual Merchandising', NPS: 'Net Promoter Score' };
  const LABELS = {
    en: { summary: 'PROFESSIONAL SUMMARY', skills: 'CORE SKILLS & SYSTEMS', experience: 'PROFESSIONAL EXPERIENCE',
      projects: 'SELECTED PROJECTS', education: 'EDUCATION & CERTIFICATIONS', languages: 'LANGUAGES',
      present: 'Present', availability: 'Availability', colon: ': ' },
    zh: { summary: '履歷摘要', skills: '核心技能與系統', experience: '工作經驗', projects: '專案經驗',
      education: '學歷及專業資格', languages: '語言能力', present: '現在', availability: '可到職時間', colon: '：' },
  };
  const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const PRESENT = new Set(['present', 'now', 'current', '現在']);

  class InputError extends Error {}

  // ---------------------------------------------------------------- helpers
  const arr = (x) => (Array.isArray(x) ? x : []);
  const str = (x) => (x === null || x === undefined ? 'None' : String(x)); // as Python prints it in a message
  const list = (x) => '[' + x.map((v) => (typeof v === 'string' ? `'${v}'` : str(v))).join(', ') + ']';
  const blank = (x) => x === null || x === undefined || x === '' || x === false || x === 0 || (Array.isArray(x) && !x.length);
  const g = (n) => String(Number(Number(n).toPrecision(6)));

  function flat(x) {
    if (x === null || x === undefined) return '';
    if (Array.isArray(x)) return x.map(flat).join(' ');
    if (typeof x === 'object') return Object.values(x).map(flat).join(' ');
    return String(x);
  }
  const words = (s) => String(s || '').split(/\s+/).filter(Boolean);
  const tidy = (s) => words(s).join(' ').replace(/(?<=[，。；：、！？」）]) /g, '');
  const squash = (s) => words(s).join(' ').toLowerCase();
  const cell = (x) => tidy(x).replace(/\|/g, '\\|');
  const holes = (s) => String(s || '').match(PLACEHOLDER) || [];

  const SCALE = { k: 1e3, thousand: 1e3, 千: 1e3, m: 1e6, million: 1e6, 萬: 1e4, 億: 1e8 };
  /** Map of "value|unit" -> literal. "HK$1.2M" equals "1,200,000"; "12%" never equals "12". */
  function numbers(text) {
    const NUM = /(?<![A-Za-z\d.,])(\d[\d,]*(?:\.\d+)?)\s*(%|pp\b|percentage points?|percent|[KkMm](?![A-Za-z])|million|thousand|萬|億|千)?/g;
    const out = new Map();
    for (const m of String(text ?? '').replace(PLACEHOLDER, ' ').matchAll(NUM)) {
      const raw = Number(m[1].replace(/,/g, ''));
      const unit = (m[2] || '').toLowerCase();
      const kind = unit.startsWith('%') || unit.startsWith('p') ? '%' : '';
      out.set(`${Number((raw * (SCALE[unit] || 1)).toFixed(6))}|${kind}`, m[0].trim());
    }
    return out;
  }
  function firstNumber(text) {
    const k = numbers(text).keys().next();
    return k.done ? null : Number(k.value.split('|')[0]);
  }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function hasTerm(term, text) {
    const t = String(term).trim();
    if (/[a-z0-9]/i.test(t)) return new RegExp(`(?<![a-z0-9])${esc(t.toLowerCase())}(?![a-z0-9])`).test(String(text).toLowerCase());
    return String(text).includes(t);
  }

  function month(value, fallback = null) {
    if (value === null || value === undefined) return fallback;
    const v = String(value).trim();
    if (PRESENT.has(v.toLowerCase())) {
      const d = new Date();
      return d.getFullYear() * 12 + d.getMonth();
    }
    const m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(v);
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new InputError(`日期 '${value}' 要用 YYYY-MM 或 present`);
    return Number(m[1]) * 12 + Number(m[2]) - 1;
  }
  const validMonth = (v) => { try { return month(v) !== null; } catch { return false; } };
  const fmt = (n) => `${MONTHS[n % 12]} ${Math.floor(n / 12)}`;
  function showMonth(value, lang) {
    if (PRESENT.has(String(value).trim().toLowerCase())) return LABELS[lang].present;
    const n = month(value);
    return lang === 'zh' ? `${Math.floor(n / 12)}/${String((n % 12) + 1).padStart(2, '0')}` : fmt(n);
  }
  function span(item, lang) {
    if (!item.start) return item.end ? showMonth(item.end, lang) : '';
    return `${showMonth(item.start, lang)} – ${showMonth(item.end ?? 'present', lang)}`;
  }
  const pick = (item, key, lang) => (lang === 'zh' && item[`${key}_zh`]) || item[key] || '';

  const DATES = ['id', 'start', 'end'];
  const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

  class Audit {
    constructor() { this.rows = []; }
    fail(where, msg) { this.rows.push(['FAIL', where, msg]); }
    warn(where, msg) { this.rows.push(['WARN', where, msg]); }
    get failed() { return this.rows.some((r) => r[0] === 'FAIL'); }
    blocks(interview) {
      return this.rows.some((r) => r[0] === 'FAIL' && !r[1].startsWith('linkedin')
        && (r[1].startsWith('interview') === interview || /^(profile|fact|role)/.test(r[1])));
    }
  }

  // ------------------------------------------------------------ 1. fact bank
  const KINDS = ['roles', 'projects', 'facts', 'education', 'certifications', 'languages', 'skills'];
  class Profile {
    constructor(data) {
      this.data = data || {};
      this.index = new Map();
      this.dupes = [];
      for (const kind of KINDS) {
        for (const item of arr(this.data[kind])) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) throw new InputError(`profile.yaml ${kind} 每項都要係 key: value`);
          if (!item.id) continue;
          if (this.index.has(item.id)) this.dupes.push(item.id);
          this.index.set(item.id, [kind, item]);
        }
      }
    }
    get(key, ...kinds) {
      const hit = this.index.get(key);
      return hit && (!kinds.length || kinds.includes(hit[0])) ? hit[1] : null;
    }
    metrics(fact) { return arr(fact && fact.metrics).filter((m) => m && typeof m === 'object'); }
    allowed(ids, spoken = false) {
      const ok = new Map(), est = new Map(), secret = new Map();
      const add = (to, from) => from.forEach((v, k) => to.set(k, v));
      for (const i of arr(ids)) {
        const hit = this.index.get(i);
        if (!hit) continue;
        const [kind, item] = hit;
        add(ok, numbers(flat(without(item, [...DATES, 'metrics', ...(spoken ? [] : ['evidence', 'disputed'])]))));
        if (kind === 'roles' || kind === 'projects') {
          for (const k of ['start', 'end']) {
            if (/^\d{4}-/.test(String(item[k]))) ok.set(`${Number(String(item[k]).slice(0, 4))}|`, String(item[k]).slice(0, 4));
          }
        }
        const parent = kind === 'facts' ? this.get(item.role, 'roles', 'projects') : null;
        if (parent) add(ok, numbers(flat(without(parent, DATES))));
        for (const m of this.metrics(item)) {
          const vals = numbers(flat([m.value, m.from, m.to])), pub = numbers(m.public_form);
          if (m.status === 'missing') continue;
          if (m.confidential) vals.forEach((v, k) => { if (!pub.has(k)) secret.set(k, v); });
          else add(ok, vals);
          add(ok, pub);
          add(ok, numbers(flat([m.period, m.name, spoken ? m.basis : null])));
          if (m.status === 'estimated') { add(est, vals); add(est, pub); }
        }
      }
      secret.forEach((_, k) => ok.delete(k));
      return { ok, est, secret };
    }
  }

  function intervals(roles) {
    const out = [];
    const rows = arr(roles).filter((r) => r.start && r.end).map((r) => [month(r.start), month(r.end)])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [s, e] of rows) {
      const last = out[out.length - 1];
      if (last && s <= last[1] + 1) last[1] = Math.max(last[1], e);
      else out.push([s, e]);
    }
    return out;
  }
  function findGaps(roles) {
    const iv = intervals(roles);
    return iv.slice(1).map((b, i) => [iv[i][1] + 1, b[0] - 1]).filter(([s, e]) => e - s + 1 > 6);
  }
  const years = (roles) => intervals(roles).reduce((n, [s, e]) => n + e - s + 1, 0) / 12;
  const openGaps = (d) => findGaps(d.roles).filter(([s, e]) =>
    !arr(d.gaps).some((x) => month(x.start) <= s + 1 && month(x.end) >= e - 1));

  function checkMath(m, where, a) {
    if (!m.kind) return;
    const v = firstNumber(m.value), x = firstNumber(m.from), y = firstNumber(m.to);
    if (v === null || x === null || y === null || (m.kind === 'pct_change' && x === 0)) {
      a.fail(where, '填咗 kind 就要有 value / from / to，而且 from 唔可以係 0');
      return;
    }
    const calc = m.kind === 'pct_change' ? (Math.abs(y - x) / x) * 100 : m.kind === 'pp' ? Math.abs(y - x) : null;
    if (calc === null) a.fail(where, 'kind 只接受 pct_change 或 pp');
    else if (Math.abs(calc - v) > 1) a.fail(where, `計數唔對：${g(x)} → ${g(y)} 應為 ${calc.toFixed(1)}，填咗 ${g(v)}`);
  }

  function checkProfile(p, a) {
    const d = p.data, person = d.person || {};
    for (const f of ['name', 'phone', 'email', 'location']) if (!person[f]) a.fail('profile.person', `[MISSING DATA: ${f}]`);
    if (!person.linkedin) a.warn('profile.person', '冇 LinkedIn；如有，補上並核對職銜同日期一致');
    for (const f of ['hkid', 'age', 'date_of_birth', 'marital_status', 'photo']) {
      if (person[f]) a.fail('profile.person', `移除 ${f}：招聘階段唔需要，亦會帶入偏見`);
    }
    for (const k of p.dupes) a.fail('profile', `ID 重複：${k}`);
    for (const r of arr(d.roles)) {
      for (const f of ['id', 'title', 'company', 'start', 'end']) if (!r[f]) a.fail(`role ${r.id ?? '?'}`, `[MISSING DATA: ${f}]`);
      if (r.start && r.end && month(r.start) > month(r.end)) a.fail(`role ${str(r.id)}`, '開始日期遲過完結日期');
    }
    for (const f of arr(d.facts)) {
      const where = `fact ${f.id ?? '?'}`;
      if (!f.id) a.fail(where, '[MISSING DATA: id]');
      if (!p.get(f.role, 'roles', 'projects')) a.fail(where, `role '${str(f.role)}' 唔存在`);
      if (!['led', 'co-led', 'contributed', 'supported'].includes(f.contribution)) {
        a.fail(where, '[MISSING DATA: contribution]，要填 led / co-led / contributed / supported');
      }
      if (!f.action) a.fail(where, '[MISSING DATA: action]');
      if (f.disputed) a.warn(where, `文件互相矛盾，未確認前唔可以用：${f.disputed}`);
      for (const m of p.metrics(f)) {
        const name = `${where} · ${m.name ?? '?'}`;
        if (!['verified', 'estimated', 'missing'].includes(m.status)) a.fail(name, 'status 要填 verified / estimated / missing');
        if (m.status === 'verified' || m.status === 'estimated') {
          if (!m.basis) a.fail(name, '[MISSING DATA: basis]，寫明數字點計、來自邊份紀錄');
          if (m.value === null || m.value === undefined || m.value === '') a.fail(name, '[MISSING DATA: value]');
        }
        if (m.status === 'missing') a.warn(name, `待補數：${m.ask || str(m.name)}`);
        if (m.confidential && !m.public_form) a.warn(name, '機密數字冇 public_form，CV 同面試都唔會用得');
        checkMath(m, name, a);
      }
    }
    for (const [s, e] of openGaps(d)) a.warn('profile.gaps', `${fmt(s)} 至 ${fmt(e)} 空窗期超過 6 個月，未有解釋`);
  }

  // -------------------------------------------------------------- 2. JD side
  const CREDIT = { strong: 1, partial: 0.5, none: 0 };
  const MATCH_ZH = { strong: '符合', partial: '部分符合', none: '未符合' };

  function checkJd(jd, p, a) {
    const text = squash(jd.text), job = jd.job || {};
    for (const f of ['company', 'title']) if (!job[f]) a.fail('jd.job', `[MISSING DATA: ${f}]`);
    if (!text) a.fail('jd.text', '[MISSING DATA: JD 原文]');
    if (!arr(jd.requirements).length) a.fail('jd.requirements', '未拆解任何要求');
    for (const q of arr(jd.requirements)) {
      const where = `jd ${q.id ?? '?'}`;
      if (!squash(q.quote) || !text.includes(squash(q.quote))) a.fail(where, `quote 喺 JD 原文搵唔到：「${str(q.quote)}」`);
      if (!['must', 'nice'].includes(q.type)) a.fail(where, 'type 要填 must / nice');
      if (!(q.match in CREDIT)) a.fail(where, 'match 要填 strong / partial / none');
      const refs = arr(q.evidence);
      for (const r of refs) if (!p.index.has(r)) a.fail(where, `證據 ${r} 喺 profile 唔存在`);
      if ((q.match === 'strong' || q.match === 'partial') && !refs.length) a.fail(where, '話符合但冇引用證據');
      if ((q.match === 'partial' || q.match === 'none') && !q.gap_plan) a.warn(where, '有落差但冇 gap_plan');
      if (q.min_years) {
        const roles = arr(q.count_roles), bad = roles.filter((r) => !p.get(r, 'roles'));
        if (bad.length || !roles.length) {
          a.fail(where, `min_years 要配合有效嘅 count_roles ${bad.length ? list(bad) : ''}`);
          continue;
        }
        const got = years(roles.map((r) => p.get(r, 'roles')));
        if (got < Number(q.min_years) && q.match === 'strong') {
          a.fail(where, `相關年資計得 ${got.toFixed(1)} 年，未到 ${q.min_years} 年，唔可以標 strong`);
        }
      }
    }
  }

  function score(jd) {
    const reqs = arr(jd.requirements);
    const cov = (kind) => {
      const rows = reqs.filter((q) => q.type === kind);
      const total = rows.reduce((n, q) => n + (q.weight ?? 1), 0);
      return total ? rows.reduce((n, q) => n + (q.weight ?? 1) * (CREDIT[q.match] ?? 0), 0) / total : null;
    };
    const must = cov('must'), nice = cov('nice');
    const blockers = reqs.filter((q) => q.blocker && q.match === 'none');
    let verdict = '建議申請';
    if (must === null) verdict = '資料不足';
    else if (blockers.length || must < 0.5) verdict = '暫緩';
    else if (must < 0.7 || reqs.some((q) => q.type === 'must' && q.match === 'none')) verdict = '可申請，先補落差';
    return { must, nice, blockers, verdict };
  }

  function keywordRows(jd, expText, skillText) {
    const out = [];
    for (const q of arr(jd.requirements)) {
      for (const k of arr(q.keywords)) {
        out.push([q, k, hasTerm(k, expText) ? '經驗內文' : hasTerm(k, skillText) ? '只在技能欄' : '未出現']);
      }
    }
    return out;
  }

  // -------------------------------------------------------------- 3. CV side
  function trace(text, ids, p, a, where, extra = [], spoken = false) {
    const { ok, est, secret } = p.allowed(ids, spoken), free = numbers(flat(extra));
    for (const [key, literal] of numbers(text)) {
      if (free.has(key)) continue;
      if (secret.has(key)) a.fail(where, `「${literal}」標咗機密，改用 public_form`);
      else if (!ok.has(key)) a.fail(where, `「${literal}」喺引用嘅事實 ${arr(ids).length ? list(ids) : '（未引用）'} 搵唔到出處`);
      else if (est.has(key) && !HEDGE.test(String(text))) a.fail(where, `「${literal}」係估算，要加 approx. / 約`);
    }
  }
  function traceClaims(text, ids, p, a, where) {
    const total = years(p.data.roles);
    for (const m of text.matchAll(YEARS_CLAIM)) {
      if (total < Number(m[1] || m[2])) a.fail(where, `「${m[0]}」：按 profile 日期只計得 ${total.toFixed(1)} 年`);
    }
    text = text.replace(YEARS_CLAIM, ' ');
    trace(text, ids, p, a, where);
    for (const m of text.matchAll(/\d[\d,.]*\s*(?:%|[KkMm](?![A-Za-z]))?\+/g)) a.warn(where, `「${m[0]}」：有實數就寫實數，唔好加「+」`);
  }
  function languageChecks(text, where, a, firstPersonOk = false) {
    const low = text.toLowerCase(), me = FIRST_PERSON.exec(text), vague = VAGUE_MULTIPLES.exec(text);
    if (!firstPersonOk && me) a.fail(where, `用咗第一人稱「${me[0]}」`);
    for (const c of CLICHES) if (low.includes(c)) a.fail(where, `空泛字眼「${c}」，改寫事例或刪除`);
    if (holes(text).length) a.fail(where, `仲有待補數位：${holes(text)[0]}`);
    if (vague) a.warn(where, `「${vague[0]}」冇數字支持，寫返實數或刪除`);
  }
  function cvText(cv, p) {
    const exp = [cv.summary];
    for (const sec of ['experience', 'projects']) {
      for (const e of arr(cv[sec])) {
        exp.push(...arr(e.bullets).map((b) => b.text));
        const r = p && p.get(e.ref);
        if (r) exp.push(r.title, r.title_market, r.name, r.context);
      }
    }
    const skills = [cv.skills];
    if (p) skills.push(p.data.education, p.data.certifications, p.data.languages);
    return [flat(exp), flat(skills)];
  }
  function knownSkills(p) {
    const out = new Map();
    for (const s of arr(p.data.skills)) for (const n of [s.name, ...arr(s.aliases)]) out.set(squash(n), s);
    return out;
  }
  function checkLinkedin(cv, p, a) {
    const li = cv.linkedin, head = tidy(li.headline), about = tidy(li.about), top = arr(li.top_skills);
    for (const [name, text, limit] of [['headline', head, 220], ['about', about, 2600]]) {
      const n = [...text].length;
      if (!text) a.fail(`linkedin.${name}`, `[MISSING DATA: ${name}]`);
      else if (n > limit) a.fail(`linkedin.${name}`, `${n} 字元，上限 ${limit}`);
      languageChecks(text, `linkedin.${name}`, a, true);
      traceClaims(text, arr(li.facts), p, a, `linkedin.${name}`);
    }
    const held = arr(p.data.roles).map((r) => `${str(r.title)} ${r.title_market || ''}`).join(' ');
    for (const w of SENIOR_WORDS) {
      if (hasTerm(w, head) && !hasTerm(w, held)) a.fail('linkedin.headline', `「${w}」唔係任何一份工嘅職銜；想申請嘅職位寫 Open to …，唔好當成現職`);
    }
    if (top.length > 5) a.fail('linkedin.top_skills', `${top.length} 項，上限 5 項`);
    const known = knownSkills(p);
    for (const x of top) if (!known.has(squash(x))) a.fail('linkedin.top_skills', `「${x}」喺 profile.skills 冇紀錄`);
  }

  function checkCv(cv, p, jd, a) {
    const lang = cv.language ?? 'en';
    if (!LABELS[lang]) { a.fail('cv.language', '只接受 en / zh'); return new Set(); }
    const summary = String(cv.summary || '').trim();
    if (!summary) a.fail('cv.summary', '[MISSING DATA: summary]');
    const size = lang === 'zh' ? (summary.match(/[\u4e00-\u9fff]/g) || []).length : words(summary).length;
    const [low, high] = lang === 'zh' ? [80, 250] : [50, 150];
    if (summary && (size < low || size > high)) a.warn('cv.summary', `${size} 字，建議 ${low}–${high}`);
    languageChecks(summary, 'cv.summary', a);
    traceClaims(summary, arr(cv.summary_facts), p, a, 'cv.summary');

    const openers = new Map(), used = new Set(arr(cv.summary_facts));
    const listed = arr(cv.experience).map((e) => e.ref);
    for (const r of arr(p.data.roles)) {
      if (!listed.includes(r.id) && !r.omit_reason) a.warn('cv.experience', `${str(r.id)} ${str(r.title)} 冇列出；刻意省略就喺 profile 填 omit_reason`);
    }
    for (const [sec, kind] of [['experience', 'roles'], ['projects', 'projects']]) {
      arr(cv[sec]).forEach((e, pos) => {
        const ref = e.ref, bullets = arr(e.bullets);
        if (!p.get(ref, kind)) { a.fail(`cv.${sec}`, `ref '${str(ref)}' 喺 profile.${kind} 唔存在`); return; }
        if (sec === 'experience' && (bullets.length > 6 || (pos === 0 && bullets.length < 4))) {
          a.warn(`cv ${ref}`, `${bullets.length} 點；最近一份 4–6 點，舊工可以少啲`);
        }
        bullets.forEach((b, i) => {
          const where = `cv ${ref} #${i + 1}`, t = String(b.text || ''), ids = arr(b.facts), first = words(t)[0] || '';
          ids.forEach((x) => used.add(x));
          if (!ids.length) a.fail(where, '冇引用任何事實');
          for (const id of ids) {
            const f = p.get(id, 'facts');
            if (!f) { a.fail(where, `事實 ${id} 唔存在`); continue; }
            if (f.disputed) a.fail(where, `${id} 未確認：${f.disputed}`);
            if (f.role !== ref) a.fail(where, `${id} 屬於 ${str(f.role)}，唔可以擺喺 ${ref}`);
            const verb = first.toLowerCase().replace(/[^a-z-]/g, ''), c = f.contribution;
            if (((c === 'contributed' || c === 'supported') && LEAD_VERBS.has(verb)) || (c === 'co-led' && SOLE_VERBS.has(verb))) {
              a.fail(where, `動詞 '${verb}' 誇大咗角色，${id} 紀錄係 ${c}`);
            }
          }
          traceClaims(t, ids, p, a, where);
          languageChecks(t, where, a);
          if (WEAK_OPENERS.some((w) => t.toLowerCase().startsWith(w))) a.fail(where, '職責式開頭，改用動詞 + 結果');
          if (lang === 'en') {
            if (words(t).length > 35) a.warn(where, `${words(t).length} 字，建議 35 字內`);
            const verb = first.toLowerCase();
            if (openers.has(verb)) a.warn(where, `開頭動詞 '${verb}' 同 ${openers.get(verb)} 重複`);
            else openers.set(verb, where);
          }
        });
      });
    }
    const known = knownSkills(p);
    for (const grp of arr(cv.skills)) {
      for (const item of arr(grp.items)) {
        const s = known.get(squash(item));
        if (!s) a.fail('cv.skills', `「${item}」喺 profile.skills 冇紀錄`);
        else if (!arr(s.evidence).length) a.warn('cv.skills', `「${item}」冇事例支持，面試會被追問`);
      }
    }
    if (cv.linkedin) checkLinkedin(cv, p, a);
    const [exp, skl] = cvText(cv, p), full = `${summary} ${exp} ${skl}`;
    for (const [short, long] of Object.entries(ACRONYMS)) {
      if (lang === 'en' && hasTerm(short, full) && !full.toLowerCase().includes(long.toLowerCase())) a.warn('cv', `${short} 首次出現要寫全稱：${long} (${short})`);
    }
    if (jd) {
      for (const [q, k, place] of keywordRows(jd, exp, skl)) {
        if (q.match === 'none' && place !== '未出現') a.fail('cv.keywords', `「${k}」標咗未符合，但 CV 有寫（${place}）`);
        else if (q.match !== 'none' && place !== '經驗內文') a.warn('cv.keywords', `「${k}」${place}（${str(q.id)}）`);
      }
    }
    return used;
  }

  /** One linear block list feeds preview, print and Markdown, so they can never differ. */
  function cvBlocks(cv, p) {
    const lang = LABELS[cv.language] ? cv.language : 'en', L = LABELS[lang], d = p.data, person = d.person || {};
    const out = [['name', pick(person, 'name', lang)],
      ['contact', ['phone', 'email', 'location', 'linkedin'].filter((k) => person[k]).map((k) => String(person[k])).join(' | ')],
      ['h1', L.summary], ['p', tidy(cv.summary)]];
    if (arr(cv.skills).length) {
      out.push(['h1', L.skills]);
      for (const x of cv.skills) out.push(['kv', [x.group, arr(x.items).join(', ')]]);
    }
    for (const [sec, kind] of [['experience', 'roles'], ['projects', 'projects']]) {
      const entries = arr(cv[sec]).map((e) => [p.get(e.ref, kind), e]).filter(([i]) => i);
      if (!entries.length) continue;
      const gaps = sec === 'experience' ? arr(d.gaps).filter((x) => x.show_in_cv).map((x) => [x, null]) : [];
      out.push(['h1', L[sec]]);
      const rows = [...entries, ...gaps].sort((x, y) => month(y[0].end, 0) - month(x[0].end, 0) || month(y[0].start, 0) - month(x[0].start, 0));
      for (const [item, e] of rows) {
        if (!e) { out.push(['h2', `${pick(item, 'reason', lang)} | ${span(item, lang)}`]); continue; }
        let title = pick(item, kind === 'roles' ? 'title' : 'name', lang);
        if (item.title_market) title += ` (${item.title_market})`;
        out.push(['h2', [title, pick(item, 'company', lang)].filter(Boolean).join(' | ')]);
        out.push(['sub', [span(item, lang), pick(item, 'context', lang)].filter(Boolean).join(' | ')]);
        for (const b of arr(e.bullets)) out.push(['bullet', tidy(b.text)]);
      }
    }
    const edu = ['education', 'certifications'].flatMap((k) => arr(d[k]))
      .map((e) => [pick(e, 'name', lang), pick(e, 'institution', lang), String(e.year || '')].filter(Boolean).join(' | '));
    if (edu.length) out.push(['h1', L.education], ...edu.map((x) => ['p', x]));
    if (arr(d.languages).length) {
      out.push(['h1', L.languages], ['p', d.languages.map((x) => `${pick(x, 'name', lang)} (${pick(x, 'level', lang)})`).join(', ')]);
    }
    if (cv.show_availability && person.availability) out.push(['p', `${L.availability}${L.colon}${pick(person, 'availability', lang)}`]);
    return out;
  }
  function checkLeftovers(blocks, a) {
    let seen = a.rows.map((r) => r[2]).join(' ');
    for (const m of holes(blocks.map(([, v]) => flat(v)).join(' '))) {
      if (!seen.includes(m)) { a.fail('cv', `仲有待補資料：${m}`); seen += m; }
    }
  }

  const squeeze = (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
  const MD = { name: (v) => `# ${v}\n`, contact: (v) => `${v}\n`, h1: (v) => `\n## ${v}\n`, h2: (v) => `\n### ${v}\n`,
    sub: (v) => `${v}\n`, p: (v) => `${v}\n`, bullet: (v) => `- ${v}`, kv: (v) => `**${v[0]}:** ${v[1]}\n` };
  const cvMarkdown = (blocks) => squeeze(blocks.map(([k, v]) => MD[k](v)));

  /** Experience comes from the same entries as the CV, so titles, dates and figures cannot drift apart. */
  function linkedinMarkdown(cv, p) {
    const li = cv.linkedin || {}, L = LABELS[LABELS[cv.language] ? cv.language : 'en'];
    const out = ['# LinkedIn 更新稿', '', '逐欄複製；Experience 同 CV 用同一份資料產生。', '',
      `## Headline（${[...tidy(li.headline)].length}/220）`, '', tidy(li.headline), '',
      `## About（${[...tidy(li.about)].length}/2600）`, '', String(li.about || '').trim(), '',
      '## Top skills', '', ...arr(li.top_skills).map((x) => `- ${x}`), ''];
    let keep = false;
    const lines = cvBlocks(cv, p).filter(([k, v]) => {
      if (k === 'h1') keep = v === L.experience || v === L.projects;
      return keep;
    });
    return out.join('\n') + cvMarkdown(lines);
  }

  // -------------------------------------------------------- 4. interview pack
  function checkInterview(iv, p, jd, used, a) {
    const qs = arr(iv.questions), pitch = iv.pitch || {};
    if (!qs.length) a.fail('interview', '未有題目');
    for (const k of ['en', 'zh']) trace(pitch[k], arr(pitch.facts), p, a, `interview pitch.${k}`, [], true);
    const coveredReq = new Set(), coveredFact = new Set();
    const reqs = new Map(arr(jd && jd.requirements).map((q) => [q.id, q]));
    qs.forEach((q, i) => {
      const where = `interview ${q.id ?? i + 1}`;
      arr(q.requirements).forEach((r) => coveredReq.add(r));
      arr(q.facts).forEach((f) => coveredFact.add(f));
      for (const f of arr(q.facts)) if (!p.index.has(f)) a.fail(where, `證據 ${f} 唔存在`);
      for (const r of arr(q.requirements)) if (!reqs.has(r)) a.fail(where, `JD 要求 ${r} 唔存在`);
      if (!q.answer_en && !q.answer_zh) a.fail(where, '未有答案');
      for (const k of ['answer_en', 'answer_zh']) {
        trace(q[k], arr(q.facts), p, a, `${where} ${k}`, arr(q.allow_numbers), true);
        if (holes(q[k]).length) a.warn(where, `待候選人補答：${holes(q[k])[0]}`);
      }
    });
    for (const [r, q] of reqs) if (q.type === 'must' && !coveredReq.has(r)) a.warn('interview', `必備要求 ${r} 冇題目：${str(q.quote)}`);
    for (const i of [...(used || [])].sort()) {
      const f = p.get(i, 'facts');
      if (f && p.metrics(f).some((m) => m.status !== 'missing') && !coveredFact.has(i)) a.warn('interview', `CV 用咗 ${i} 嘅數字，但冇題目練過`);
    }
  }
  function numberDefence(p, used) {
    const rows = [], states = { verified: '有紀錄可查', estimated: '估算，要講明' };
    for (const i of [...(used || [])].sort()) {
      for (const m of p.metrics(p.get(i, 'facts'))) {
        const shown = m.confidential ? m.public_form : m.value;
        if (m.status === 'missing' || !shown) continue;
        const calc = m.from && m.to && !m.confidential ? `${m.from} → ${m.to}` : '';
        rows.push([i, m.name, shown, calc || '—', m.basis, (states[m.status] || '?') + (m.confidential ? '；原數機密，唔好講' : '')]);
      }
    }
    return rows;
  }
  function interviewBlocks(iv, p, jd, used) {
    const job = (jd && jd.job) || {}, pitch = iv.pitch || {};
    const out = [['name', `面試準備：${job.title || '通用'}${job.company ? `｜${job.company}` : ''}`], ['h1', '一分鐘自我介紹']];
    for (const [k, lab] of [['en', 'EN'], ['zh', '廣東話']]) if (pitch[k]) out.push(['lab', [lab, pitch[k]]]);
    const defence = numberDefence(p, used);
    if (defence.length) {
      out.push(['h1', 'CV 數字答辯表'], ['p', 'CV 上每個數字都要答得出點計、來自邊度。'],
        ['table', [['事實', '指標', 'CV 講法', '前後', '計法及來源', '狀態'], defence]]);
    }
    const gaps = arr(jd && jd.requirements).filter((q) => q.match === 'partial' || q.match === 'none');
    if (gaps.length) {
      out.push(['h1', '落差應對'], ['table', [['JD 要求', '現況', '應對'],
        gaps.map((q) => [q.quote, MATCH_ZH[q.match], q.gap_plan || '[MISSING DATA: gap_plan]'])]]);
    }
    out.push(['h1', '題目及答案']);
    arr(iv.questions).forEach((q, i) => {
      out.push(['h2', `${i + 1}. ${q.q_en || str(q.q_zh)}`]);
      for (const [k, lab] of [['q_zh', '中文問法'], ['why', '考官想知'], ['answer_en', 'EN 答案'], ['answer_zh', '廣東話答案'], ['avoid', '避免']]) {
        if (q[k] && !(k === 'q_zh' && !q.q_en)) out.push(['lab', [lab, q[k]]]);
      }
      if (arr(q.followups).length) out.push(['lab', ['追問', '']], ...q.followups.map((x) => ['bullet', x]));
      const refs = [...arr(q.requirements), ...arr(q.facts)];
      if (refs.length) out.push(['lab', ['依據', refs.join(', ')]]);
    });
    if (iv.case_task && (iv.case_task.brief || arr(iv.case_task.rubric).length)) {
      out.push(['h1', '實戰題'], ['p', tidy(iv.case_task.brief)], ...arr(iv.case_task.rubric).map((x) => ['bullet', x]));
    }
    if (arr(iv.ask_them).length) out.push(['h1', '反問對方'], ...iv.ask_them.map((x) => ['bullet', `${str(x.q)}（${str(x.why)}）`]));
    if (arr(iv.logistics).length) out.push(['h1', '人工、通知期及文件'], ...iv.logistics.map((x) => ['bullet', x]));
    return out;
  }
  function interviewMarkdown(blocks) {
    const out = [];
    for (const [k, v] of blocks) {
      if (k === 'table') {
        const [head, rows] = v;
        out.push(`| ${head.join(' | ')} |`, '|' + '---|'.repeat(head.length), ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`), '');
      } else if (k === 'lab') out.push(`**${v[0]}：** ${tidy(v[1])}\n`);
      else out.push(MD[k](v));
    }
    return squeeze(out);
  }

  /** Everything `career.py check` does, except the DOCX/PDF read-back. */
  function audit({ profile, jd, cv, interview }) {
    const p = new Profile(profile), a = new Audit();
    let used = new Set(), blocks = null;
    checkProfile(p, a);
    if (jd) checkJd(jd, p, a);
    if (cv) used = checkCv(cv, p, jd, a);
    if (interview) checkInterview(interview, p, jd, used, a);
    if (cv && LABELS[cv.language ?? 'en']) { blocks = cvBlocks(cv, p); checkLeftovers(blocks, a); }
    return { p, a, used, blocks };
  }
  const slug = (s) => String(s || '').trim().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '');
  const fileStem = (profile, cv) => [slug(String((profile.person || {}).name || '').replace(PLACEHOLDER, '')) || 'CV', slug(cv && cv.target_role)].filter(Boolean).join('_');

  const api = { InputError, Profile, Audit, audit, score, years, intervals, findGaps, openGaps, numbers, hasTerm, holes, words, checkMath, tidy, squash, flat,
    month, validMonth, fmt, span, keywordRows, cvText, knownSkills, cvBlocks, cvMarkdown, linkedinMarkdown, interviewBlocks,
    interviewMarkdown, numberDefence, fileStem, arr, CREDIT, MATCH_ZH, LEAD_VERBS, PLACEHOLDER };
  root.HK = Object.assign(root.HK || {}, { core: api });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
