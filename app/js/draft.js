/* App-only helpers: the to-do list, and rule-based first drafts for when no cv.yaml / interview.yaml exists.
 * Drafts only rearrange what the fact bank already says; anything unknown becomes [MISSING DATA: ...]. */
(function (root) {
  'use strict';
  const C = root.HK.core, { arr, holes, tidy } = C;
  const RECHECK = /覆核一次|待覆核|待核對|待確認|未確認|未核對|not (?:yet )?(?:re)?checked|to be confirmed/i;
  const PERSON = { name: '英文全名', phone: '電話', email: '電郵', location: '所在地', linkedin: 'LinkedIn' };
  const ROLE = { title: '正式職銜', company: '公司', start: '開始年月', end: '完結年月' };

  // ---------------------------------------------------------------- to-do
  /** level "block" stops a final CV; "todo" does not, but an interviewer will ask. */
  function pending(profile) {
    const out = [], d = profile || {}, person = d.person || {};
    const add = (level, kind, title, detail, path, extra) => out.push({ level, kind, title, detail, path, key: `${kind}:${path.join('.')}`, ...extra });
    const roleName = (id) => {
      const r = [...arr(d.roles), ...arr(d.projects)].find((x) => x.id === id);
      return r ? r.company || r.name || id : String(id);
    };
    for (const [f, label] of Object.entries(PERSON)) {
      if (!person[f]) add(f === 'linkedin' ? 'todo' : 'block', 'field', label, '聯絡資料未填', ['person', f]);
    }
    arr(d.roles).forEach((r, i) => {
      for (const [f, label] of Object.entries(ROLE)) {
        if (!r[f] || ((f === 'start' || f === 'end') && !C.validMonth(r[f]))) add('block', 'field', `${r.company || r.id || `工作 ${i + 1}`}：${label}`, r[f] ? `「${r[f]}」唔係 YYYY-MM 或 present` : '未填', ['roles', i, f]);
      }
      if (!r.omit_reason && !arr(d.facts).some((f) => f.role === r.id)) {
        add('todo', 'newfact', `${r.company || r.id}：未有任何事實`, 'CV 只會見到職銜同日期，睇落似漏咗。寫一件你做過嘅事。', ['roles', i], { role: r.id });
      }
    });
    arr(d.facts).forEach((f, i) => {
      const at = ['facts', i], name = `${roleName(f.role)}：${f.action ? tidy(f.action) : f.id || '未命名事實'}`;
      if (!f.action) add('block', 'field', `${roleName(f.role)}：做咗咩`, '未填', [...at, 'action']);
      if (!f.contribution) add('block', 'contribution', name, '未講明你喺入面嘅角色', at);
      if (f.disputed) add('todo', 'disputed', name, tidy(f.disputed), at);
      if (f.evidence && RECHECK.test(f.evidence)) add('todo', 'recheck', name, tidy(f.evidence), [...at, 'evidence']);
      arr(f.metrics).forEach((m, j) => {
        const mp = [...at, 'metrics', j], label = `${roleName(f.role)}：${m.name || '未命名指標'}`;
        if (m.status === 'missing') add('todo', 'metric', label, tidy(m.ask) || '未有數字', mp);
        else {
          if (!m.basis || m.value === null || m.value === undefined || m.value === '' || !['verified', 'estimated'].includes(m.status)) add('block', 'metric', label, '數值、計法或者狀態未填齊', mp);
          else if (RECHECK.test(m.basis)) add('todo', 'recheck', `${label}（${m.confidential ? m.public_form || '機密' : m.value}）`, tidy(m.basis), [...mp, 'basis']);
          const sums = new C.Audit();
          C.checkMath(m, '', sums);
          if (sums.failed) add('block', 'metric', label, sums.rows[0][2], mp);
          if (m.confidential && !m.public_form) add('todo', 'field', `${label}：對外講法`, '機密數字未有對外講法，CV 同面試都唔會用', [...mp, 'public_form']);
        }
      });
    });
    let gaps = [];
    try { gaps = C.openGaps(d); } catch { /* an unreadable date is already listed above */ }
    for (const [s, e] of gaps) add('todo', 'gap', `空窗期：${C.fmt(s)} 至 ${C.fmt(e)}`, `${e - s + 1} 個月，未有解釋`, ['gaps', s, e], { start: s, end: e });
    arr(d.languages).forEach((x, i) => {
      if (!x.level || holes(x.level).length) add(x.level ? 'block' : 'todo', 'level', `語言程度：${x.name_zh || x.name}`, '未填', ['languages', i, 'level']);
    });
    arr(d.skills).forEach((x, i) => {
      if (!arr(x.evidence).length) add('todo', 'skill', `技能：${x.name}`, '冇事例支持，寫咗會被追問', ['skills', i]);
    });
    // Any other [ ... ] left anywhere in the file.
    const covered = new Set(out.map((x) => x.path.join('.')));
    (function walk(v, path) {
      if (typeof v === 'string') {
        if (holes(v).length && !covered.has(path.join('.'))) add('block', 'field', `${path[0] === 'person' ? PERSON[path[1]] || path[1] : path.join(' › ')}`, holes(v)[0], path);
      } else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, [...path, Array.isArray(v) ? Number(k) : k]));
    })(d, []);
    return out.sort((a, b) => (a.level === 'todo') - (b.level === 'todo'));
  }

  // ------------------------------------------------------------------- CV
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const uncap = (s) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  const trim = (s) => tidy(s).replace(/[.。]+$/, '');
  const usable = (f) => f.action && !f.disputed && !holes(f.action).length;

  function factBullet(f) {
    let text = cap(trim(f.action));
    const m = arr(f.metrics).find((x) => (x.status === 'verified' || x.status === 'estimated') && (x.confidential ? x.public_form : x.value));
    if (m) {
      const about = m.status === 'estimated' ? 'approx. ' : '';
      const shown = m.confidential ? m.public_form : m.from && m.to ? `${m.from} to ${m.to}` : m.value;
      const have = C.numbers(text), fresh = [...C.numbers(shown).keys()].some((k) => !have.has(k));
      if (fresh) text += ` (${uncap(trim(m.name || 'result'))}: ${about}${trim(shown)})`;
    }
    return { text, facts: [f.id] };
  }

  function draftCv(d) {
    const roles = arr(d.roles).filter((r) => !r.omit_reason && r.id), now = roles[0] || {};
    const bullets = (id) => arr(d.facts).filter((f) => f.role === id && usable(f)).map(factBullet);
    const good = arr(d.skills).filter((s) => arr(s.evidence).length).map((s) => s.name);
    let n = 0;
    try { n = Math.floor(C.years(roles)); } catch { /* bad date: the audit reports it */ }
    const past = roles.slice(1).map((r) => r.company).filter(Boolean);
    const join = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] || '');
    const summary = !now.title ? '' : [
      `${now.title}${n >= 1 ? ` with ${n} years of work experience` : ''}, currently at ${now.company || '[MISSING DATA: company]'}.`,
      past.length ? `Earlier roles at ${join(past.slice(0, 4))}.` : '',
      good.length ? `Skills include ${join(good.slice(0, 6))}.` : '',
      '[MISSING DATA: one or two results that fit the role, and what you want to do next]',
    ].filter(Boolean).join(' ');
    return {
      language: 'en', target_role: now.title || '', show_availability: Boolean((d.person || {}).availability), summary,
      summary_facts: arr(d.facts).filter((f) => f.role === now.id && usable(f)).slice(0, 2).map((f) => f.id),
      skills: good.length ? [{ group: 'Skills', items: good }] : [],
      experience: roles.map((r) => ({ ref: r.id, bullets: bullets(r.id).slice(0, 6) })),
      projects: arr(d.projects).filter((r) => bullets(r.id).length).map((r) => ({ ref: r.id, bullets: bullets(r.id).slice(0, 3) })),
      linkedin: {
        headline: [now.title, good.slice(0, 3).join(', '), (d.person || {}).location].filter(Boolean).join(' | '),
        about: `${now.title ? `I work as ${now.title} at ${now.company}.` : ''}\n[MISSING DATA: two or three sentences on your strongest results and what you want next]`.trim(),
        top_skills: good.slice(0, 5), facts: [],
      },
    };
  }

  /** Same wording, new order: what the JD asks for goes first. Nothing is added that the fact bank does not hold. */
  function tailorCv(cv, jd, d) {
    const out = JSON.parse(JSON.stringify(cv));
    const want = arr(jd.requirements).filter((q) => q.match === 'strong' || q.match === 'partial');
    const weight = new Map();
    for (const q of want) for (const id of arr(q.evidence)) weight.set(id, (weight.get(id) || 0) + (q.weight || 1) * (q.type === 'must' ? 2 : 1));
    const hits = (text) => want.reduce((n, q) => n + arr(q.keywords).filter((k) => C.hasTerm(k, text)).length * (q.type === 'must' ? 2 : 1), 0);
    const rank = (xs, f) => xs.map((x, i) => [f(x), i, x]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[2]);
    if (jd.job && jd.job.title) out.target_role = jd.job.title;
    for (const sec of ['experience', 'projects']) {
      for (const e of arr(out[sec])) e.bullets = rank(arr(e.bullets), (b) => hits(b.text || '') + arr(b.facts).reduce((n, id) => n + (weight.get(id) || 0), 0));
    }
    const listed = new Set(arr(out.skills).flatMap((x) => arr(x.items)).map(C.squash));
    const extra = arr(d.skills).filter((s) => arr(s.evidence).length && ![s.name, ...arr(s.aliases)].some((x) => listed.has(C.squash(x))) && hits([s.name, ...arr(s.aliases)].join(' ')) > 0).map((s) => s.name);
    if (extra.length) out.skills = [...arr(out.skills), { group: 'Also relevant', items: extra }];
    for (const x of arr(out.skills)) x.items = rank(arr(x.items), hits);
    out.skills = rank(arr(out.skills), (x) => x.items.reduce((n, i) => n + hits(i), 0));
    return out;
  }

  // ------------------------------------------------------------ interview
  function starterInterview(d, cv, jd) {
    const p = new C.Profile(d), qs = [], facts = arr(d.facts);
    const now = arr(d.roles)[0] || {};
    const push = (q) => qs.push({ id: `I${qs.length + 1}`, ...q });
    const story = (f) => `${f.situation ? `${trim(f.situation)}. ` : ''}I ${uncap(trim(f.action))}. ${f.result ? `${trim(f.result)}. ` : ''}`;
    for (const q of arr(jd && jd.requirements)) {
      if (qs.length >= 9) break;
      const f = arr(q.evidence).map((id) => p.get(id, 'facts')).find((x) => x && usable(x));
      if (q.match === 'none') {
        push({ q_en: `The role asks for "${q.quote}". What is your experience?`, q_zh: `呢份工要求「${q.quote}」，你有咩經驗？`, why: '落差題，考官一定會問。', requirements: [q.id], facts: [],
          answer_en: '[MISSING DATA: say plainly that you have not done this, then your closest real experience and what you are doing about it]',
          answer_zh: '[MISSING DATA: 照直講未做過 → 最接近嘅真實經驗 → 而家做緊咩補救]', avoid: '話「有基本認識」，但答唔到第二條問題。' });
      } else if (q.type === 'must') {
        push({ q_en: `The role asks for "${q.quote}". Give me one example.`, q_zh: `「${q.quote}」：講一個實例。`, why: '必備要求，要證明你真係做過。', requirements: [q.id], facts: f ? [f.id] : arr(q.evidence),
          answer_en: `${f ? story(f) : ''}[MISSING DATA: what you decided yourself, and how you know it worked]`,
          answer_zh: '[MISSING DATA: 用廣東話講一次：當時情況、你做咗咩、結果點]', avoid: '只講「我哋」，冇講自己做咗邊一步。' });
      }
    }
    const used = new Set([...arr(cv.experience), ...arr(cv.projects)].flatMap((e) => arr(e.bullets)).flatMap((b) => arr(b.facts)));
    for (const f of facts) {
      const m = p.metrics(f).find((x) => x.status !== 'missing' && (x.confidential ? x.public_form : x.value));
      if (!m || !used.has(f.id) || qs.length >= 11) continue;
      const shown = m.confidential ? m.public_form : m.value;
      push({ q_en: `Your CV mentions ${shown} for ${uncap(trim(m.name))}. How was that measured, and how much was your own work?`, q_zh: `CV 寫「${m.name}：${shown}」，點計？有幾多係你做？`, why: 'CV 上嘅數字一定會被追問。', facts: [f.id],
        answer_en: `${story(f)}[MISSING DATA: how it was measured, and what else affected the result]`, answer_zh: '[MISSING DATA: 點計、來自邊份紀錄、仲有咩因素影響]', avoid: m.confidential ? '講出公司原本嘅數字。' : '講唔出計法。' });
    }
    let gaps = [];
    try { gaps = C.findGaps(d.roles); } catch { /* reported elsewhere */ }
    for (const [s, e] of gaps) {
      push({ q_en: `What did you do between ${C.fmt(s)} and ${C.fmt(e)}?`, q_zh: `${C.fmt(s)} 至 ${C.fmt(e)} 你做緊咩？`, why: '空窗期超過 6 個月，CV 見得到。', facts: [],
        answer_en: '[MISSING DATA: one honest sentence on the gap]', answer_zh: '[MISSING DATA: 一句講完真實原因]', avoid: '解釋太長。一句就夠。' });
    }
    push({ q_en: 'Why do you want to leave your current job?', q_zh: '點解想離開而家份工？', why: '動機同穩定性。', facts: [],
      answer_en: '[MISSING DATA: one sentence on the reason, then what you want to do next]', answer_zh: '[MISSING DATA: 一句講原因，重點放喺想做嘅範疇]', avoid: '批評舊公司或者舊上司。' });
    return {
      pitch: { en: `${now.title ? `I work as ${now.title} at ${now.company}. ` : ''}[MISSING DATA: two results that fit this role, then what you want next; under 60 seconds]`, zh: '[MISSING DATA: 60 秒廣東話自我介紹：而家做咩、兩件最貼嘅事、想做咩]', facts: [now.id].filter(Boolean) },
      questions: qs,
      logistics: ['期望人工：[MISSING DATA: 現時底薪、花紅、目標幅度]', '通知期：[MISSING DATA: 合約通知期]'],
    };
  }

  /** Per-item completeness for the interview checklist. */
  function interviewStatus(iv) {
    const p = (iv && iv.pitch) || {}, miss = (...xs) => xs.reduce((n, x) => n + holes(x).length, 0);
    return {
      pitch: miss(p.en, p.zh) + (p.en || p.zh ? 0 : 1),
      questions: arr(iv && iv.questions).map((q) => miss(q.answer_en, q.answer_zh) + (q.answer_en || q.answer_zh ? 0 : 1)),
      logistics: arr(iv && iv.logistics).map((x) => miss(x)),
    };
  }

  root.HK.draft = { pending, factBullet, usable, draftCv, tailorCv, starterInterview, interviewStatus, RECHECK };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HK.draft;
})(typeof globalThis !== 'undefined' ? globalThis : this);
