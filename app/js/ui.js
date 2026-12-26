/* The page. Text from files and adverts is only ever inserted as text nodes, never as HTML. */
(function (root) {
  'use strict';
  const { core: C, yaml: Y, draft: D, match: M } = root.HK, { arr, holes, tidy } = C;
  let local = null;
  try { local = root.localStorage; } catch { /* blocked: the page then works from memory */ }
  const store = root.HK.store.createStore(local, root.HK_DEMO);
  const $ = (id) => document.getElementById(id);
  const view = { tab: 'facts', facts: 'todo', which: 'general', part: 'cv', skill: false, basis: false, open: new Set(), editing: new Set(), filter: false };

  // ------------------------------------------------------------ DOM helper
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k in el && !['list', 'role', 'for'].includes(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false).map((x) => (x instanceof Node ? x : document.createTextNode(String(x)))));
    return el;
  }
  /** Text with every [MISSING DATA: ...] drawn as a highlighter stroke. */
  function marked(text) {
    const out = [], s = String(text ?? '');
    let at = 0;
    for (const m of s.matchAll(C.PLACEHOLDER)) { out.push(s.slice(at, m.index), h('mark', null, m[0])); at = m.index + m[0].length; }
    out.push(s.slice(at));
    return out.filter((x) => x !== '');
  }
  const button = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...extra }, label);
  const options = (pairs, now) => pairs.map(([v, t]) => h('option', { value: v, selected: v === (now ?? '') }, t));
  const labelled = (label, control, hint, cls = '') => h('label', { class: `field ${cls}` }, h('span', { class: 'label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  let toastTimer;
  function toast(text, action) {
    $('toast').replaceChildren(h('span', null, text), action || '');
    $('toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('on'), action ? 9000 : 4000);
  }
  const undoButton = () => button('復原', () => { store.undo(); toast('已復原'); }, 'quiet');
  const guard = (fn) => (...a) => { try { return fn(...a); } catch (e) { toast(e.message); return undefined; } };

  // ---------------------------------------------------------------- shared
  const CONTRIB = [['', '未揀'], ['led', '我主導（led）'], ['co-led', '同人一齊主導（co-led）'], ['contributed', '有份參與（contributed）'], ['supported', '協助（supported）']];
  const STATUS = [['verified', '有紀錄可查'], ['estimated', '估算'], ['missing', '未知']];
  const LEVELS = [['Native', '母語'], ['Fluent', '流利'], ['Professional working proficiency', '工作應用'], ['Conversational', '一般會話'], ['Basic', '基本']];
  const today = () => new Date().toISOString().slice(0, 10);
  const ym = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
  const owners = () => [...arr(store.state.profile.roles).map((r) => [r.id, r.company || r.title || r.id]), ...arr(store.state.profile.projects).map((r) => [r.id, `項目：${r.name || r.id}`])];
  function check(which) {
    const b = store.bundle(which);
    if (which === 'target' && !store.state.target.jd) return null;
    try { return { ...C.audit(b), ...b, error: null }; } catch (e) { return { ...b, error: e.message, p: null, a: { rows: [['FAIL', 'profile', e.message]], blocks: () => true }, used: new Set(), blocks: null }; }
  }

  // ---------------------------------------------------------------- header
  function drawHeader() {
    const mine = store.state.mode === 'mine';
    $('mode').replaceChildren(
      h('span', { class: `badge ${mine ? 'mine' : 'demo'}` }, mine ? '我嘅資料' : '示範資料'),
      h('span', { class: 'mode-note' }, !mine ? '虛構人物，修改唔會儲存' : store.saved ? '只存喺呢個瀏覽器' : '只喺記憶體，關分頁就冇，記得匯出'));
    $('actions').replaceChildren(
      button('匯入', () => openImport(), 'main'),
      button('匯出', () => openExport()),
      button('復原', () => { store.undo(); }, 'quiet', { disabled: !store.canUndo }),
      button('資料設定', () => openSettings(), 'quiet'));
    const todo = D.pending(store.state.profile), jd = store.state.target.jd, v = jd && M.verdict(jd), now = check(view.which) || check('general');
    const draft = now.a.blocks(false);
    const tab = (id, n, label, info, tone) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, class: 'tab', 'aria-selected': String(view.tab === id), 'aria-controls': 'main', tabIndex: view.tab === id ? 0 : -1, onclick: () => go(id), onkeydown: tabKeys },
      h('span', { class: 'tab-label' }, `${n} ${label}`), info ? h('span', { class: `tab-info ${tone || ''}` }, info) : null);
    $('tabs').replaceChildren(
      tab('facts', 1, '事實庫', todo.length ? `待補 ${todo.length}` : '已補齊', todo.length ? 'hole' : 'ok'),
      tab('match', 2, 'JD 對照', v ? v.verdict : '未有 JD', v && v.verdict === '建議申請' ? 'ok' : ''),
      tab('preview', 3, '預覽同匯出', draft ? '草稿' : '可出街', draft ? 'stop' : 'ok'));
  }
  const TABS = ['facts', 'match', 'preview'];
  function tabKeys(e) {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    go(TABS[(TABS.indexOf(view.tab) + d + 3) % 3]);
    $(`tab-${view.tab}`).focus();
  }
  function go(tab, change) {
    Object.assign(view, { tab }, change);
    try { history.replaceState(null, '', `#${tab}`); } catch { /* not allowed in some embedded viewers */ }
    draw();
    window.scrollTo(0, 0);
  }
  function draw() {
    drawHeader();
    $('main').replaceChildren(...{ facts: drawFacts, match: drawMatch, preview: drawPreview }[view.tab]());
    $('main').setAttribute('aria-labelledby', `tab-${view.tab}`);
    if (view.tab === 'preview') fitPages();
  }
  const segments = (name, items, now, pick) => h('div', { class: 'segments', role: 'group', 'aria-label': name },
    items.map(([v, t, info]) => h('button', { type: 'button', class: 'segment', 'aria-pressed': String(v === now), onclick: () => pick(v) }, t, info ? h('span', { class: 'count' }, info) : null)));

  // ================================================= Tab 1: the fact bank
  /** An input bound to one place in profile.yaml. Saved when the field is left. */
  function bound(label, path, { type = 'text', hint, choices, cls = '', placeholder, date } = {}) {
    let now = store.state.profile;
    for (const k of path) now = now === null || now === undefined ? undefined : now[k];
    const bad = () => el.classList.toggle('has-hole', type !== 'list' && holes(el.value).length > 0);
    const change = () => {
      let v = type === 'check' ? el.checked : type === 'list' ? el.value.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : el.value.trim();
      if (date && v && !C.validMonth(v)) { el.setCustomValidity('用 YYYY-MM，例如 2024-05；仲做緊就填 present'); el.reportValidity(); return; }
      if (el.setCustomValidity) el.setCustomValidity('');
      if (path[path.length - 1] === 'year' && /^\d{4}$/.test(v)) v = Number(v);
      guard(() => store.set(path, v))();
      bad();
    };
    const text = type === 'list' ? arr(now).join(', ') : now === null || now === undefined ? '' : String(now);
    const props = { onchange: change, placeholder: placeholder || '', id: `f-${path.join('-')}` };
    const el = type === 'area' ? h('textarea', { ...props, rows: 2, value: text }) : type === 'select' ? h('select', { ...props }, options(choices, text))
      : type === 'check' ? h('input', { type: 'checkbox', checked: Boolean(now), onchange: change, id: props.id }) : h('input', { type: 'text', ...props, value: text });
    if (type !== 'check') bad();
    if (type === 'check') return h('label', { class: `tick ${cls}` }, el, h('span', null, label));
    return labelled(label, el, hint, cls);
  }

  function drawFacts() {
    const todo = D.pending(store.state.profile), d = store.state.profile;
    const parts = [['todo', '待補清單', todo.length || null], ['person', '聯絡及語言'], ['roles', '工作經歷', arr(d.roles).length || null], ['projects', '項目', arr(d.projects).length || null], ['skills', '技能及學歷']];
    const body = { todo: () => drawTodo(todo), person: drawPerson, roles: () => drawOwners('roles'), projects: () => drawOwners('projects'), skills: drawSkills }[view.facts]();
    return [h('div', { class: 'tools' }, segments('事實庫分類', parts, view.facts, (v) => { view.facts = v; draw(); })), ...body];
  }

  // ------------------------------------------------------------ to-do list
  function drawTodo(todo) {
    if (!todo.length) return [h('section', { class: 'empty' }, h('h2', null, '全部補齊'), h('p', null, '事實庫冇待補或者待核對嘅項目。'), button('對照 JD', () => go('match'), 'main'))];
    const block = todo.filter((x) => x.level === 'block'), rest = todo.filter((x) => x.level !== 'block');
    const group = (title, note, items) => (items.length ? h('section', { class: 'todo-group' }, h('h2', null, title, h('span', { class: 'count' }, items.length)), h('p', { class: 'note' }, note), h('ul', { class: 'todo' }, items.map(todoItem))) : null);
    return [group('補咗先出到正式 CV', '未補之前，CV 會標做草稿。', block), group('補咗會更穩陣', '唔補都出得 CV，但工具唔會用未確認嘅內容，面試亦可能被問到。', rest)];
  }
  function todoItem(x) {
    const vals = {}, put = (k) => (e) => { vals[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; };
    const inp = (k, label, props = {}, hint) => { vals[k] = props.value ?? ''; return labelled(label, h(props.rows ? 'textarea' : 'input', { ...(props.rows ? {} : { type: 'text' }), ...props, oninput: put(k) }), hint, props.rows ? 'wide' : ''); };
    const sel = (k, label, pairs, now) => { vals[k] = now ?? pairs[0][0]; return labelled(label, h('select', { onchange: put(k) }, options(pairs, vals[k]))); };
    const need = (...ks) => ks.every((k) => String(vals[k] ?? '').trim()) || (toast('仲有空格未填'), false);
    const done = (msg = '已儲存') => { draw(); toast(msg, undoButton()); };
    const set = store.set, facts = arr(store.state.profile.facts), P = x.path;
    let form, act;
    if (x.kind === 'field') {
      form = [inp('v', x.detail && !holes(x.detail).length ? x.detail : '內容', { placeholder: /start|end/.test(P[P.length - 1]) ? 'YYYY-MM 或 present' : '' })];
      act = [button('儲存', guard(() => { if (!need('v')) return; if (/^(start|end)$/.test(P[P.length - 1]) && !C.validMonth(vals.v)) { toast('用 YYYY-MM，例如 2024-05；仲做緊就填 present'); return; } set(P, vals.v.trim()); done(); }), 'main')];
    } else if (x.kind === 'level') {
      form = [sel('v', '程度', [['', '揀一個'], ...LEVELS.map(([en, zh]) => [en, `${zh}（${en}）`])], '')];
      act = [button('儲存', guard(() => { if (!need('v')) return; store.edit((s) => { s.doc.setIn(P, vals.v); s.doc.setIn([...P.slice(0, -1), 'level_zh'], LEVELS.find((l) => l[0] === vals.v)[1]); }); done(); }), 'main')];
    } else if (x.kind === 'contribution') {
      form = [sel('v', '你嘅角色', CONTRIB, '')];
      act = [button('儲存', guard(() => { if (!need('v')) return; set([...P, 'contribution'], vals.v); done(); }), 'main')];
    } else if (x.kind === 'disputed') {
      const f = facts[P[1]];
      form = [sel('role', '實際屬於邊份工', owners(), f.role), sel('c', '你嘅角色', CONTRIB, f.contribution)];
      act = [button('確認歸屬', guard(() => {
        if (!need('role', 'c')) return;
        const name = (owners().find((o) => o[0] === vals.role) || [])[1];
        store.edit((s) => {
          s.doc.setIn([...P, 'role'], vals.role); s.doc.setIn([...P, 'contribution'], vals.c); s.doc.deleteIn([...P, 'disputed']);
          s.doc.setIn([...P, 'evidence'], [f.evidence, `${today()} 本人確認屬於 ${name}`].filter(Boolean).join('；'));
        });
        offerBullet(f.id, '已確認');
      }), 'main'), button('刪除呢項', guard(() => { store.remove(P); done('已刪除'); }), 'quiet')];
    } else if (x.kind === 'recheck') {
      const isBasis = P[P.length - 1] === 'basis', m = isBasis ? facts[P[1]].metrics[P[3]] : null;
      const clean = x.detail.split(/(?<=[，；。;,.])/).filter((t) => !D.RECHECK.test(t)).join('').replace(/[，；;,\s]+$/, '');
      form = [m ? inp('value', '數值', { value: String(m.value ?? '') }) : null, inp('t', isBasis ? '數字點計、來自邊份紀錄' : '出處', { value: clean, rows: 2 })];
      act = [button('已對返原檔', guard(() => {
        if (!need(...(m ? ['value', 't'] : ['t']))) return;
        store.edit((s) => { if (m) { s.doc.setIn([...P.slice(0, -1), 'value'], vals.value.trim()); if (m.status === 'estimated') s.doc.setIn([...P.slice(0, -1), 'status'], 'verified'); } s.doc.setIn(P, `${vals.t.trim()}；${today()} 已對返原檔`); });
        done(m && String(m.value) !== vals.value.trim() ? '數值已更新。CV 用緊舊數嘅句子要一齊改' : '已核對');
      }), 'main')];
    } else if (x.kind === 'metric') {
      const m = facts[P[1]].metrics[P[3]];
      form = [inp('value', '數值', { value: String(m.value ?? ''), placeholder: '例如 40%、12 stores、5 working days' }), inp('basis', '數字點計、來自邊份紀錄', { value: String(m.basis ?? ''), rows: 2 }), sel('status', '可信度', STATUS.slice(0, 2), m.status === 'verified' ? 'verified' : 'estimated')];
      if (m.kind || m.from || m.to) form.push(inp('from', '之前', { value: String(m.from ?? '') }), inp('to', '之後', { value: String(m.to ?? '') }));
      act = [button('儲存', guard(() => {
        if (!need('value', 'basis')) return;
        store.edit((s) => { for (const k of ['value', 'basis', 'status', 'from', 'to']) if (k in vals) { if (vals[k]) s.doc.setIn([...P, k], vals[k].trim()); else s.doc.deleteIn([...P, k]); } });
        offerBullet(facts[P[1]].id, '數字已加入事實庫');
      }), 'main'), button('冇呢個數，刪除', guard(() => { store.remove(P); done('已刪除'); }), 'quiet')];
    } else if (x.kind === 'gap') {
      form = [inp('reason', '一句原因（英文，CV 可能用到）', { placeholder: '例如 Career break / Full-time study' }), h('label', { class: 'tick' }, h('input', { type: 'checkbox', onchange: put('show') }), h('span', null, '喺 CV 列出呢段時間'))];
      act = [button('儲存', guard(() => { if (!need('reason')) return; store.add(['gaps'], { start: ym(x.start), end: ym(x.end), reason: vals.reason.trim(), ...(vals.show ? { show_in_cv: true } : {}) }); done(); }), 'main')];
    } else if (x.kind === 'newfact') {
      form = [inp('action', '你做過咩（英文，動詞開頭）', { rows: 2, placeholder: '例如 Prepared weekly sales reports for 3 stores' }), sel('c', '你嘅角色', CONTRIB, '')];
      act = [button('加入事實庫', guard(() => {
        if (!need('action', 'c')) return;
        const id = store.nextId('F');
        store.add(['facts'], { id, role: x.role, contribution: vals.c, action: vals.action.trim() });
        offerBullet(id, '已加入事實庫');
      }), 'main')];
    } else {
      form = [sel('id', '用邊件事證明', [['', '揀一個'], ...facts.map((f) => [f.id, `${f.id} ${tidy(f.action).slice(0, 60)}`])], '')];
      act = [button('連結', guard(() => { if (!need('id')) return; set([...P, 'evidence'], [vals.id]); done(); }), 'main'), button('刪除技能', guard(() => { store.remove(P); done('已刪除'); }), 'quiet')];
    }
    const hole = holes(x.detail).length > 0;
    return h('li', { class: 'todo-item' },
      h('div', { class: 'todo-text' }, h('h3', null, x.title), x.kind === 'field' && !hole ? null : h('p', null, x.kind === 'level' ? null : hole ? marked(x.detail) : h('mark', null, x.detail))),
      h('div', { class: 'todo-form' }, form, h('div', { class: 'row' }, act)));
  }
  /** After a fact becomes usable: one click puts it in the CV, if the CV is a fixed text rather than an automatic draft. */
  function offerBullet(id, msg) {
    draw();
    const f = arr(store.state.profile.facts).find((x) => x.id === id), cv = store.state.general.cv;
    const inCv = cv && [...arr(cv.experience), ...arr(cv.projects)].some((e) => arr(e.bullets).some((b) => arr(b.facts).includes(id)));
    if (!f || !cv || inCv || !D.usable(f)) { toast(msg, undoButton()); return; }
    toast(`${msg}。`, button('加入通用版 CV', guard(() => { addBullet('general', f); toast('已加入通用版 CV，去第 3 步執字', undoButton()); }), 'quiet'));
  }
  function addBullet(which, f) {
    store.editPart(which, 'cv', (cv) => {
      const isRole = arr(store.state.profile.roles).some((r) => r.id === f.role), sec = isRole ? 'experience' : 'projects';
      cv[sec] = arr(cv[sec]);
      let e = cv[sec].find((x) => x.ref === f.role);
      if (!e) { e = { ref: f.role, bullets: [] }; cv[sec].push(e); }
      e.bullets = [...arr(e.bullets), D.factBullet(f)];
    });
  }

  // ---------------------------------------------------------- plain forms
  function drawPerson() {
    const d = store.state.profile;
    return [h('section', { class: 'card' }, h('h2', null, '聯絡資料'), h('div', { class: 'grid' },
      bound('英文全名', ['person', 'name']), bound('中文姓名', ['person', 'name_zh']), bound('電話', ['person', 'phone']), bound('電郵', ['person', 'email']), bound('所在地', ['person', 'location']),
      bound('LinkedIn', ['person', 'linkedin'], { placeholder: 'linkedin.com/in/…' }), bound('可到職時間', ['person', 'availability'], { placeholder: "1 month's notice" })),
      h('p', { class: 'note' }, '唔使填身份證、年齡、婚姻狀況同相片。')),
    h('section', { class: 'card' }, h('h2', null, '語言'),
      arr(d.languages).map((x, i) => h('div', { class: 'line' }, bound('語言（英文）', ['languages', i, 'name']), labelled('程度', h('select', {
        class: holes(x.level).length || !x.level ? 'has-hole' : '', onchange: guard((e) => { const zh = (LEVELS.find((l) => l[0] === e.target.value) || [])[1]; store.edit((s) => { s.doc.setIn(['languages', i, 'level'], e.target.value); if (zh) s.doc.setIn(['languages', i, 'level_zh'], zh); }); draw(); }) },
      options([['', '未填'], ...LEVELS.map(([en, zh]) => [en, `${zh}（${en}）`]), ...(x.level && !LEVELS.some((l) => l[0] === x.level) ? [[x.level, x.level]] : [])], x.level))), remover(['languages', i]))),
      button('＋ 語言', guard(() => { store.add(['languages'], { id: store.nextId('L'), name: '', level: '' }); draw(); })))];
  }
  const remover = (path, label = '刪除') => button(label, guard(() => { store.remove(path); draw(); toast('已刪除', undoButton()); }), 'quiet small');

  function drawOwners(kind) {
    const d = store.state.profile, isRole = kind === 'roles', todo = D.pending(d);
    const cards = arr(d[kind]).map((r, i) => {
      const at = [kind, i], key = `${kind}:${r.id}`, mine = arr(d.facts).map((f, n) => [f, n]).filter(([f]) => f.role === r.id);
      const n = todo.filter((x) => (x.path[0] === kind && x.path[1] === i) || (x.path[0] === 'facts' && mine.some(([, m]) => m === x.path[1]))).length;
      let when = '';
      try { when = C.span(r, 'zh'); } catch { when = '日期未啱'; }
      return h('details', { class: 'card role', open: view.open.has(key), ontoggle: (e) => { if (e.target.open) view.open.add(key); else view.open.delete(key); } },
        h('summary', null, h('span', { class: 'role-title' }, (isRole ? r.title : r.name) || '未命名'), h('span', { class: 'role-sub' }, [isRole ? r.company : null, when, `${mine.length} 件事`].filter(Boolean).join('　')), n ? h('mark', null, `待補 ${n}`) : null),
        h('div', { class: 'grid' }, isRole ? [bound('正式職銜（跟合約）', [...at, 'title']), bound('市場通用職銜', [...at, 'title_market'], { hint: '會用括號跟喺正式職銜後面' }), bound('公司', [...at, 'company'])] : bound('項目名', [...at, 'name']),
          bound('一句背景（英文）', [...at, 'context'], { hint: '賣咩、幾多間店、幾多人' }), bound('開始', [...at, 'start'], { date: true, placeholder: 'YYYY-MM' }), bound('完結', [...at, 'end'], { date: true, placeholder: 'YYYY-MM 或 present' }),
          isRole ? bound('唔列入 CV 嘅原因', [...at, 'omit_reason'], { hint: '要列出就留空' }) : null),
        h('h3', null, '做過嘅事'), mine.length ? mine.map(([f, m]) => factCard(f, m)) : h('p', { class: 'note' }, '未有。CV 只會見到職銜同日期。'),
        h('div', { class: 'row' }, button('＋ 做過嘅事', guard(() => { store.add(['facts'], { id: store.nextId('F'), role: r.id, contribution: '', action: '' }); draw(); })),
          mine.length ? null : remover(at, isRole ? '刪除呢份工' : '刪除項目')));
    });
    return [...cards, h('div', { class: 'row' }, button(isRole ? '＋ 工作' : '＋ 項目', guard(() => {
      const id = store.nextId(isRole ? 'R' : 'P');
      view.open.add(`${kind}:${id}`);
      store.add([kind], isRole ? { id, title: '', company: '', context: '', start: '', end: '' } : { id, name: '', context: 'Personal project', start: '', end: '' });
      draw();
    }), cards.length ? '' : 'main'))];
  }
  function factCard(f, i) {
    const at = ['facts', i];
    return h('div', { class: `fact ${f.disputed ? 'disputed' : ''}` },
      h('div', { class: 'grid' }, bound('你做咗咩（英文，動詞開頭）', [...at, 'action'], { type: 'area', cls: 'wide' }), bound('你嘅角色', [...at, 'contribution'], { type: 'select', choices: CONTRIB }),
        labelled('屬於', h('select', { onchange: guard((e) => { store.set([...at, 'role'], e.target.value); draw(); toast('已搬去另一份工。CV 嗰句要自己搬', undoButton()); }) }, options(owners(), f.role)))),
      f.disputed ? bound('未確認嘅地方（確認咗就清空；有內容就唔會用喺 CV）', [...at, 'disputed']) : null,
      arr(f.metrics).map((m, j) => metricCard(m, [...at, 'metrics', j])),
      h('details', { class: 'more' }, h('summary', null, '背景、結果、出處'), h('div', { class: 'grid' }, bound('當時嘅問題（英文）', [...at, 'situation'], { type: 'area' }), bound('結果（英文）', [...at, 'result'], { type: 'area' }), bound('出處', [...at, 'evidence'], { type: 'area' }), bound('相關技能（逗號分隔）', [...at, 'skills'], { type: 'list' }), f.disputed ? null : bound('未確認嘅地方', [...at, 'disputed'], { hint: '例如兩份舊 CV 講法唔同。有內容就唔會用喺 CV' }))),
      h('div', { class: 'row' }, h('span', { class: 'id' }, f.id), button('＋ 數字', guard(() => { store.add([...at, 'metrics'], { name: '', status: 'missing', ask: '數值係幾多？點計？' }); draw(); }), 'small'), remover(at)));
  }
  function metricCard(m, at) {
    const hole = m.status === 'missing' || D.RECHECK.test(m.basis || '') || !m.basis;
    return h('div', { class: `metric ${hole ? 'hole' : ''}` }, h('div', { class: 'grid tight' },
      bound('指標（英文）', [...at, 'name']), bound('數值', [...at, 'value']), bound('可信度', [...at, 'status'], { type: 'select', choices: STATUS }), bound('之前', [...at, 'from']), bound('之後', [...at, 'to']),
      bound('期間', [...at, 'period']), bound('對外講法', [...at, 'public_form'], { placeholder: '20% year on year' }),
      bound('點計、來自邊份紀錄', [...at, 'basis'], { type: 'area', cls: 'wide' }), m.status === 'missing' ? bound('要答嘅問題', [...at, 'ask'], { cls: 'wide' }) : null),
    h('div', { class: 'row' }, bound('機密：CV 同 Prompt 只會用「對外講法」', [...at, 'confidential'], { type: 'check' }), remover(at, '刪除數字')));
  }

  function drawSkills() {
    const d = store.state.profile;
    const simple = (kind, title, prefix, fields) => h('section', { class: 'card' }, h('h2', null, title), arr(d[kind]).map((_, i) => h('div', { class: 'line' }, fields.map(([k, l]) => bound(l, [kind, i, k])), remover([kind, i]))),
      button(`＋ ${title}`, guard(() => { store.add([kind], { id: store.nextId(prefix), name: '' }); draw(); })));
    return [h('section', { class: 'card' }, h('h2', null, '技能'), h('p', { class: 'note' }, '冇事例支持嘅技能，寫入 CV 會被追問。事例填事實編號，例如 F01, F02。'),
      arr(d.skills).map((_, i) => h('div', { class: 'line' }, bound('技能（英文）', ['skills', i, 'name']), bound('其他寫法', ['skills', i, 'aliases'], { type: 'list' }), bound('事例', ['skills', i, 'evidence'], { type: 'list' }), remover(['skills', i]))),
      button('＋ 技能', guard(() => { store.add(['skills'], { name: '', evidence: [] }); draw(); }))),
    simple('education', '學歷', 'E', [['name', '學位或課程'], ['institution', '院校'], ['year', '年份']]), simple('certifications', '證書', 'C', [['name', '名稱'], ['institution', '頒發機構'], ['year', '年份']]),
    h('section', { class: 'card' }, h('h2', null, '空窗期'), arr(d.gaps).map((_, i) => h('div', { class: 'line' }, bound('開始', ['gaps', i, 'start'], { date: true }), bound('完結', ['gaps', i, 'end'], { date: true }), bound('原因（英文）', ['gaps', i, 'reason']), bound('喺 CV 列出', ['gaps', i, 'show_in_cv'], { type: 'check' }), remover(['gaps', i]))), arr(d.gaps).length ? null : h('p', { class: 'note' }, '超過 6 個月而未解釋嘅空窗期會自動出現喺待補清單。'))];
  }

  // ==================================================== Tab 2: job match
  let jdTimer;
  const saveJd = (fn) => guard(() => { store.edit((s) => { s.target.jd = fn(s.target.jd || { job: {}, text: '', requirements: [] }); }, 'jd'); })();
  function drawMatch() {
    const jd = store.state.target.jd, out = h('div', { id: 'jd-out' });
    const read = (text) => {
      clearTimeout(jdTimer);
      jdTimer = setTimeout(() => {
        const was = store.state.target.jd;
        if (!text.trim()) { guard(() => store.edit((s) => { s.target = {}; }, 'jd'))(); } else {
          // A new advert: the title and company typed for the old one, and its CV, no longer apply.
          const fresh = !was || !C.squash(text).includes(C.squash(was.text).slice(0, 40)), old = fresh ? null : was;
          guard(() => store.edit((s) => { s.target = { ...(fresh ? {} : s.target), jd: M.analyse(text, new C.Profile(s.profile), old) }; }, 'jd'))();
        }
        drawHeader(); jobFields.replaceChildren(...jobInputs()); out.replaceChildren(...matchResults());
      }, 300);
    };
    const jobInputs = () => ['title', 'company'].map((k) => labelled(k === 'title' ? '職位' : '公司', h('input', { type: 'text', value: ((store.state.target.jd || {}).job || {})[k] || '', onchange: (e) => { saveJd((x) => ({ ...x, job: { ...x.job, [k]: e.target.value.trim() } })); drawHeader(); } })));
    const jobFields = h('div', { class: 'grid' }, jobInputs());
    out.append(...matchResults());
    return [h('div', { class: 'split' },
      h('section', { class: 'card jd-in' }, h('h2', null, '貼上 JD 全文'), h('textarea', { id: 'jd-text', rows: 16, value: jd ? jd.text : '', placeholder: '由職位名貼到最後一行。留返分行同「Requirements」標題，拆得更準。', oninput: (e) => read(e.target.value), 'aria-label': 'JD 全文' }), jobFields,
        jd ? h('div', { class: 'row' }, button('重新抽取', guard(() => { store.edit((s) => { s.target.jd = M.analyse(s.target.jd.text, new C.Profile(s.profile), { job: s.target.jd.job }); }, 'jd'); draw(); toast('已重新抽取，之前手動改嘅判斷已清走', undoButton()); }), 'small'), button('清走 JD', guard(() => { store.edit((s) => { s.target = {}; }, 'jd'); draw(); toast('已清走 JD 同針對版', undoButton()); }), 'quiet small')) : null),
      out)];
  }
  const pct = (x) => (x === null ? '不適用' : `${Math.round(x * 100)}%`);
  const MATCH = [['strong', '符合'], ['partial', '部分'], ['none', '未符合'], ['', '未判斷']];
  function setReq(id, change) {
    saveJd((jd) => ({ ...jd, requirements: jd.requirements.map((q) => (q.id === id ? { ...q, ...change, confirmed: true } : q)) }));
    drawHeader();
    $('jd-out').replaceChildren(...matchResults());
  }
  function matchResults() {
    const jd = store.state.target.jd;
    if (!jd) return [h('section', { class: 'empty' }, h('h2', null, '貼上 JD 就會即時對照'), h('p', null, '會拆出每項要求，對返你事實庫有冇做過，再計應唔應該申請。'))];
    const v = M.verdict(jd), p = new C.Profile(store.state.profile), reqs = jd.requirements, by = (m) => reqs.filter((q) => (q.match || '') === m);
    const say = { 建議申請: '必備要求大致有事例支持，而且冇完全未符合嘅項目。', '可申請，先補落差': by('none').some((q) => q.type === 'must') ? '有必備要求未符合。諗好補救同面試講法先投。' : '必備要求覆蓋未夠 70%。', 暫緩: v.blockers.length ? '有硬性要求未符合，通常第一輪就會篩走。' : '必備要求覆蓋低過 50%。', 資料不足: '未拆到必備要求。檢查 JD 有冇貼齊，或者自己判斷下面嘅項目。' }[v.verdict];
    const tone = { 建議申請: 'ok', 暫緩: 'stop' }[v.verdict] || 'warn';
    const meter = (label, x) => {
      const fill = h('span', { class: 'fill' });
      fill.style.width = `${(x || 0) * 100}%`;
      return h('div', { class: 'meter' }, h('span', null, label), h('span', { class: 'meter-bar', 'aria-hidden': 'true' }, fill), h('strong', null, pct(x)));
    };
    const panel = h('section', { class: `card verdict ${tone}` },
      h('p', { class: 'note' }, v.unknown || v.auto ? '暫定決定' : '決定'), h('h2', null, v.verdict), h('p', null, say),
      meter('必備要求', v.must), meter('加分要求', v.nice),
      h('p', { class: 'note' }, [`符合 ${by('strong').length}、部分 ${by('partial').length}、未符合 ${by('none').length}`, v.unknown ? `、未判斷 ${v.unknown}（未計入）` : '', '。', v.auto ? `有 ${v.auto} 項係自動比對字眼，未經你確認。` : '']),
      h('details', { class: 'more' }, h('summary', null, '點樣計出嚟'), h('table', null, h('thead', null, h('tr', null, h('th', null, '決定'), h('th', null, '條件'), h('th', null, '之後做咩'))), h('tbody', null,
        [['建議申請', '必備覆蓋 70% 或以上，而且冇未符合嘅必備要求', '出針對版 CV'], ['可申請，先補落差', '50% 至 70%，或者有必備要求未符合', '每個落差寫好補救同面試講法'], ['暫緩', '低過 50%，或者有硬性要求未符合', '搵更貼嘅職位方向']].map((r) => h('tr', { class: r[0] === v.verdict ? 'now' : '' }, r.map((c) => h('td', null, c)))))),
      h('p', { class: 'note' }, '符合計 1，部分計 0.5，未符合計 0，再按比重加權。門檻係起步值，未用實際申請結果校準。最後都係你決定。')));
    const rank = { '': 0, none: 1, partial: 2, strong: 3 };
    const sorted = [...reqs].sort((a, b) => (a.type !== 'must') - (b.type !== 'must') || rank[a.match || ''] - rank[b.match || '']);
    const gaps = sorted.filter((q) => q.match !== 'strong'), fits = sorted.filter((q) => q.match === 'strong');
    const table = M.keywordTable(jd.text, p, store.cv('target'));
    return [panel,
      h('section', { class: 'card' }, h('h2', null, '缺口項', h('span', { class: 'count' }, gaps.length)), jd.inferred ? h('p', { class: 'note' }, '搵唔到「Requirements」一類標題，以下由全文推斷。') : null, gaps.length ? h('ul', { class: 'reqs' }, gaps.map((q) => reqRow(q, p))) : h('p', { class: 'note' }, '冇。')),
      h('section', { class: 'card' }, h('h2', null, '匹配項', h('span', { class: 'count' }, fits.length)), fits.length ? h('ul', { class: 'reqs' }, fits.map((q) => reqRow(q, p))) : h('p', { class: 'note' }, '未有。')),
      h('section', { class: 'card' }, h('h2', null, 'JD 關鍵字', h('span', { class: 'count' }, table.length)), table.length ? h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, ['關鍵字', 'JD 次數', '事實庫', '針對版 CV'].map((x) => h('th', null, x)))), h('tbody', null, table.map((r) => h('tr', null, h('td', null, r.k), h('td', { class: 'num' }, r.n), h('td', null, h('span', { class: `chip ${r.match}` }, MATCH.find((m) => m[0] === r.match)[1]), ' ', h('span', { class: 'id' }, r.ids.slice(0, 4).join(' '))), h('td', { class: r.place === '未出現' && r.match !== 'none' ? 'missed' : '' }, r.place)))))) : null, h('p', { class: 'note' }, '事實庫冇嘅字唔好寫入 CV。事實庫有而 CV 未出現，先值得加。')),
      promptCard(jd)];
  }
  function reqRow(q, p) {
    const ids = arr(q.evidence), all = [...arr(p.data.facts).filter((f) => !f.disputed).map((f) => [f.id, `${f.id} ${tidy(f.action).slice(0, 50)}`]), ...['roles', 'education', 'certifications', 'languages'].flatMap((k) => arr(p.data[k])).filter((x) => x.id).map((x) => [x.id, `${x.id} ${x.title || x.name}`])];
    const name = (id) => { const f = p.get(id); return f ? tidy(f.action || f.title || f.name) : ''; };
    return h('li', { class: 'req' }, h('p', { class: 'quote' }, q.quote),
      h('div', { class: 'row' }, segments('對照結果', MATCH, q.match || '', (m) => setReq(q.id, { match: m })), h('select', { 'aria-label': '類別', class: 'small', onchange: (e) => setReq(q.id, { type: e.target.value }) }, options([['must', '必備'], ['nice', '加分']], q.type)),
        h('label', { class: 'tick small' }, h('input', { type: 'checkbox', checked: Boolean(q.blocker), onchange: (e) => setReq(q.id, { blocker: e.target.checked }) }), h('span', null, '硬性'))),
      h('div', { class: 'row' }, ids.map((id) => h('span', { class: 'ref', title: name(id) }, id, ' ', name(id).slice(0, 34), name(id).length > 34 ? '…' : '', h('button', { type: 'button', 'aria-label': `移除 ${id}`, onclick: () => setReq(q.id, { evidence: ids.filter((x) => x !== id), ...(q.count_roles ? { count_roles: q.count_roles.filter((x) => x !== id) } : {}) }) }, '×'))),
        h('select', { class: 'small add', 'aria-label': '加證據', onchange: (e) => e.target.value && setReq(q.id, { evidence: [...ids, e.target.value], ...(q.count_roles && /^R/.test(e.target.value) ? { count_roles: [...q.count_roles, e.target.value] } : {}) }) }, options([['', '＋ 證據'], ...all.filter(([id]) => !ids.includes(id))], ''))),
      q.note || q.confirmed ? h('p', { class: 'note' }, q.confirmed ? '你已判斷' : q.note) : null,
      q.match === 'none' || q.match === 'partial' ? labelled('補救同面試講法', h('textarea', { rows: 2, class: q.gap_plan ? '' : 'has-hole', value: q.gap_plan || '', placeholder: '照直講未做過 → 最接近嘅經驗 → 投遞前做到嘅補救', onchange: (e) => setReq(q.id, { gap_plan: e.target.value.trim(), match: q.match }) })) : null);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = h('textarea', { value: text, class: 'off' });
      document.body.append(t); t.select();
      const ok = document.execCommand('copy');
      t.remove();
      if (!ok) { toast('瀏覽器唔准複製，請自己揀晒再複製'); return; }
    }
    toast('已複製');
  }
  function promptCard(jd) {
    const s = store.state, text = M.buildPrompt({ profile: s.profile, cv: store.cv('general'), jd, withSkill: view.skill, withBasis: view.basis, dump: Y.dump });
    const low = text.toLowerCase(), person = s.profile.person || {};
    const leaks = [...M.secrets(s.profile).filter((x) => /\d/.test(x)).map((x) => [x, '機密原數']), ...['name', 'phone', 'email', 'linkedin'].filter((k) => person[k]).map((k) => [String(person[k]), '聯絡資料'])].filter(([x]) => low.includes(x.toLowerCase()));
    const reply = h('textarea', { id: 'reply', rows: 6, placeholder: '貼返 AI 成段回覆，或者 cv.yaml / interview.yaml 內容', 'aria-label': 'AI 回覆' });
    const take = guard(() => {
      const items = M.yamlBlocks(reply.value).flatMap((t) => store.recognise(t)).filter((x) => x.kind === 'cv' || x.kind === 'interview').map((x) => ({ ...x, slot: 'target' }));
      if (!items.length) { toast('認唔到 cv.yaml 或 interview.yaml。叫 AI 用 ```yaml 區塊再出一次'); return; }
      store.edit((st) => { for (const it of items) st.target[it.kind] = it.data; st.target.source = 'ai'; }, 'undo');
      const res = check('target'), n = res.a.rows.filter((r) => r[0] === 'FAIL').length;
      go('preview', { which: 'target', part: 'cv' });
      toast(n ? `已載入，有 ${n} 項對唔返事實庫，要改` : '已載入，全部對得返事實庫', undoButton());
    });
    return h('section', { class: 'card' }, h('h2', null, '生成針對版'),
      h('p', null, '唔用 AI 都有一份：工具會將最貼 JD 嘅技能同句子排前，唔改字眼。'), h('div', { class: 'row' }, button('睇自動排序版', () => go('preview', { which: 'target', part: 'cv' }))),
      h('h3', null, '要改寫字句，就用 AI'), segments('Prompt 版本', [['no', '任何 AI'], ['yes', '已安裝 skill 嘅 Claude']], view.skill ? 'yes' : 'no', (v) => { view.skill = v === 'yes'; $('jd-out').replaceChildren(...matchResults()); }),
      h('p', { class: 'warnbox' }, h('strong', null, '貼出去就離開咗呢部機。'), 'Prompt 會帶住公司名、職銜、工作內容同非機密數字。唔會帶姓名、電話、電郵、LinkedIn、出處、未確認嘅事，同標咗「機密」嘅原數。'),
      h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: view.basis, onchange: (e) => { view.basis = e.target.checked; $('jd-out').replaceChildren(...matchResults()); } }), h('span', null, '連埋「數字點計」（面試答案會具體啲，但會帶出內部檔案名）')),
      leaks.length ? h('p', { class: 'warnbox stop' }, `但係文字入面仲見到：${leaks.map(([x, k]) => `${x}（${k}）`).join('、')}。先去事實庫或者 CV 改走。`) : null,
      h('div', { class: 'row' }, button('複製 Prompt', () => copy(text), 'main'), h('span', { class: 'note' }, `${text.length.toLocaleString()} 字元`)),
      h('details', { class: 'more' }, h('summary', null, '睇 Prompt 內容'), h('pre', { tabIndex: 0 }, text)),
      labelled('貼返 AI 回覆', reply), h('div', { class: 'row' }, button('載入同核對', take, 'main')));
  }

  // ================================================== Tab 3: preview
  function drawPreview() {
    if (view.which === 'target' && !store.state.target.jd) view.which = 'general';
    const hasJd = Boolean(store.state.target.jd), res = check(view.which), iv = D.interviewStatus(res.interview);
    const missing = [iv.pitch, ...iv.questions, ...iv.logistics].filter(Boolean).length;
    const tools = h('div', { class: 'tools' },
      segments('版本', [['general', '通用版'], ['target', '針對版']], view.which, (v) => { if (v === 'target' && !hasJd) { toast('先喺第 2 步貼 JD', button('去貼 JD', () => go('match'), 'quiet')); return; } view.which = v; view.editing.clear(); draw(); }),
      segments('文件', [['cv', '英文 CV'], ['linkedin', 'LinkedIn'], ['interview', '面試包', missing || null]], view.part, (v) => { view.part = v; draw(); }));
    return [tools, ...{ cv: previewCv, linkedin: previewLinkedin, interview: previewInterview }[view.part](res)];
  }
  function sourceNote(part) {
    const t = store.state.target, auto = store.isAuto(view.which, part);
    if (!auto) return view.which === 'target' && t.source === 'ai' ? 'AI 改寫版，已對過事實庫' : null;
    return part === 'cv' ? (view.which === 'target' ? '自動排序版：由通用版按 JD 重新排次序，冇改字眼' : '由事實庫自動砌嘅初稿，要執字') : '自動出嘅題目，答案要你補';
  }
  function findings(res, test) {
    const rows = res.a.rows.filter((r) => test(r[1], r[0])).sort((a, b) => (a[0] === 'WARN') - (b[0] === 'WARN')), fails = rows.filter((r) => r[0] === 'FAIL').length;
    return h('details', { class: 'more findings', open: fails > 0 }, h('summary', null, fails ? h('span', { class: 'stop-text' }, `${fails} 項必須修正`) : '冇必須修正', rows.length - fails ? `，${rows.length - fails} 項建議` : ''),
      h('ul', null, rows.map((r) => h('li', { class: r[0] === 'FAIL' ? 'stop-text' : '' }, h('span', { class: 'id' }, r[1]), ' ', marked(r[2])))));
  }

  // --------------------------------------------------------------- CV
  function previewCv(res) {
    const which = view.which, paper = h('div', { id: 'paper', class: 'paper' }), status = h('div', { id: 'cv-status' });
    const redraw = () => { const r = check(which); status.replaceChildren(...cvStatus(r)); showPages(paper, r.blocks); drawHeader(); };
    const change = (fn, full) => { guard(() => store.editPart(which, 'cv', fn))(); if (full) draw(); else redraw(); };
    const cv = res.cv, d = store.state.profile, used = new Set([...arr(cv.experience), ...arr(cv.projects)].flatMap((e) => arr(e.bullets)).flatMap((b) => arr(b.facts)));
    const area = (value, set, rows, label) => {
      let timer, last = value;
      const flush = () => { clearTimeout(timer); if (el.value === last) return; last = el.value; set(last); el.classList.toggle('has-hole', holes(last).length > 0); };
      const el = h('textarea', { rows, value, 'aria-label': label, class: holes(value).length ? 'has-hole' : '', oninput: () => { clearTimeout(timer); timer = setTimeout(flush, 350); }, onchange: flush });
      return el;
    };
    const section = (sec, kind) => arr(cv[sec]).map((e, ei) => {
      const r = arr(d[kind]).find((x) => x.id === e.ref) || {}, spare = arr(d.facts).filter((f) => f.role === e.ref && f.action && !used.has(f.id));
      return h('div', { class: 'cv-role' }, h('h3', null, [r.title || r.name, r.company].filter(Boolean).join(' | ') || e.ref),
        arr(e.bullets).map((b, bi) => h('div', { class: 'cv-bullet' }, area(b.text || '', (t) => change((x) => { x[sec][ei].bullets[bi].text = t; }), 3, `第 ${bi + 1} 點`),
          h('div', { class: 'row' }, h('span', { class: 'id' }, arr(b.facts).join(' ') || '未引用事實'),
            button('↑', () => change((x) => { const l = x[sec][ei].bullets; [l[bi - 1], l[bi]] = [l[bi], l[bi - 1]]; }, true), 'quiet small', { disabled: bi === 0, 'aria-label': '搬上' }),
            button('↓', () => change((x) => { const l = x[sec][ei].bullets; [l[bi + 1], l[bi]] = [l[bi], l[bi + 1]]; }, true), 'quiet small', { disabled: bi === e.bullets.length - 1, 'aria-label': '搬落' }),
            button('移除', () => { change((x) => { x[sec][ei].bullets.splice(bi, 1); }, true); toast('已移除', undoButton()); }, 'quiet small')))),
        spare.length ? h('div', { class: 'spare' }, h('p', { class: 'note' }, '事實庫有，CV 未用：'), spare.map((f) => h('div', { class: 'row' }, f.disputed ? h('mark', null, `${f.id} 未確認歸屬`) : button('加入', guard(() => { addBullet(which, f); draw(); }), 'small'), h('span', null, tidy(f.action))))) : null);
    });
    status.append(...cvStatus(res));
    showPages(paper, res.blocks);
    return [h('div', { class: 'split preview' },
      h('div', { class: 'editor' }, h('section', { class: 'card' }, status),
        h('section', { class: 'card' }, h('h2', null, '內容'), sourceNote('cv') ? h('p', { class: 'note' }, sourceNote('cv')) : null,
          labelled('目標職位（用嚟做檔名）', h('input', { type: 'text', value: cv.target_role || '', onchange: (e) => change((x) => { x.target_role = e.target.value.trim(); }) })),
          labelled('摘要', area(cv.summary || '', (t) => change((x) => { x.summary = t; }), 6, '摘要')),
          h('h3', null, '技能'), arr(cv.skills).map((g, i) => h('div', { class: 'line two' }, labelled('組別', h('input', { type: 'text', value: g.group || '', onchange: (e) => change((x) => { x.skills[i].group = e.target.value.trim(); }) })), labelled('項目（逗號分隔）', h('input', { type: 'text', value: arr(g.items).join(', '), onchange: (e) => change((x) => { x.skills[i].items = splitItems(e.target.value); }) })))),
          section('experience', 'roles'), section('projects', 'projects'),
          !store.isAuto(which, 'cv') ? h('div', { class: 'row' }, button('掉返自動版', guard(() => { store.edit((s) => { delete s[which].cv; }, 'cv'); draw(); toast('已轉返自動版', undoButton()); }), 'quiet small')) : null)),
      h('div', { class: 'paper-wrap' }, paper))];
  }
  /** Commas inside brackets, as in "AI tools (A, B)", do not split an item. */
  const splitItems = (s) => s.split(/[,，](?![^(（]*[)）])/).map((x) => x.trim()).filter(Boolean);
  function cvStatus(res) {
    const pages = res.blocks ? paginate(res.blocks).length : 0, tooLong = pages > 2, draft = res.a.blocks(false) || tooLong;
    return [h('div', { class: 'status' }, h('h2', { class: draft ? 'stop-text' : 'ok-text' }, draft ? '草稿，未好寄' : '可出街'), h('span', { class: tooLong ? 'stop-text' : 'note' }, res.error ? '有日期或者格式要改' : `${pages} 頁${tooLong ? '，中階 CV 上限 2 頁' : ''}`)),
      findings(res, (w) => !w.startsWith('interview') && !w.startsWith('linkedin') && !w.startsWith('jd')),
      h('div', { class: 'row' }, button('列印／存 PDF', () => printNow(), 'main', { disabled: !res.blocks }), button('下載 cv.yaml', () => download(`${stem(res, draft)}.cv.yaml`, Y.dump(res.cv))), button('下載純文字', () => download(`${stem(res, draft)}.md`, C.cvMarkdown(res.blocks)), '', { disabled: !res.blocks })),
      h('p', { class: 'note' }, '「可出街」只代表數字、日期、角色同格式對得返事實庫。冇數字嘅誇大，工具睇唔到，寄出前自己逐句讀一次。')];
  }
  const stem = (res, draft) => (draft ? 'DRAFT_' : '') + C.fileStem(store.state.profile, res.cv);

  // ------------------------------------------------------------- A4 pages
  const paperBlock = ([k, v]) => (k === 'kv' ? h('p', { class: 'b-kv' }, h('b', null, `${v[0]}: `), marked(v[1])) : h({ name: 'h1', h1: 'h2', h2: 'h3', bullet: 'li' }[k] || 'p', { class: `b-${k}` }, marked(v)));
  /** Splits by measured height, so the printed file breaks exactly where the preview does. */
  function paginate(blocks) {
    const els = blocks.map(paperBlock), probe = h('div', { class: 'sheet probe' }, h('div', { class: 'sheet-in' }, els));
    document.body.append(probe);
    const top = probe.firstChild.getBoundingClientRect().top, limit = probe.firstChild.clientHeight;
    const box = els.map((e) => { const r = e.getBoundingClientRect(); return [r.top - top, r.bottom - top]; });
    probe.remove();
    const keep = new Set(['h1', 'h2', 'sub']), pages = [];
    let from = 0, start = 0;
    for (let i = 0; i < els.length; i += 1) {
      if (box[i][1] - start <= limit) continue;
      let cut = i;
      while (cut > from + 1 && keep.has(blocks[cut - 1][0])) cut -= 1; // never leave a heading alone at the foot
      if (cut === from) continue;
      pages.push(els.slice(from, cut));
      from = cut; start = box[cut][0];
      i = cut;
    }
    pages.push(els.slice(from));
    return pages;
  }
  const sheets = (blocks) => paginate(blocks).map((els) => h('div', { class: 'sheet' }, h('div', { class: 'sheet-in' }, els)));
  function showPages(paper, blocks) { paper.replaceChildren(...(blocks ? sheets(blocks) : [h('p', { class: 'note' }, '改好左邊列出嘅問題先睇到預覽。')])); fitPages(); }
  function fitPages() {
    const paper = $('paper');
    if (!paper || !paper.parentElement) return;
    const room = paper.parentElement.clientWidth;
    if (room) paper.style.setProperty('zoom', String(Math.min(1, room / 794)));
  }

  // ------------------------------------------------------------- LinkedIn
  function previewLinkedin(res) {
    const which = view.which, li = res.cv.linkedin || {}, change = (fn) => { guard(() => store.editPart(which, 'cv', (cv) => { cv.linkedin = cv.linkedin || {}; fn(cv.linkedin); }))(); draw(); };
    const bad = res.a.blocks(false) || res.a.rows.some((r) => r[0] === 'FAIL' && r[1].startsWith('linkedin'));
    const block = (title, value, limit, rows, key) => h('section', { class: 'card' }, h('div', { class: 'status' }, h('h2', null, title), limit ? h('span', { class: [...tidy(value)].length > limit ? 'stop-text' : 'note' }, `${[...tidy(value)].length}/${limit}`) : null, button('複製', () => copy(String(value).trim()), 'small')),
      h('textarea', { rows, value, class: holes(value).length ? 'has-hole' : '', 'aria-label': title, onchange: (e) => change((x) => { x[key] = key === 'top_skills' ? splitItems(e.target.value) : e.target.value.trim(); }) }));
    let md = '';
    if (res.blocks) md = C.linkedinMarkdown(res.cv, res.p);
    const exp = md.split(/\n(?=## (?:PROFESSIONAL EXPERIENCE|SELECTED PROJECTS|工作經驗|專案經驗))/).slice(1).join('\n').trim();
    return [h('section', { class: 'card' }, h('div', { class: 'status' }, h('h2', { class: bad ? 'stop-text' : 'ok-text' }, bad ? '草稿' : '可以貼上 LinkedIn'), button('下載 linkedin.md', () => download(`${bad ? 'DRAFT_' : ''}linkedin.md`, md), 'main', { disabled: !md })), findings(res, (w, level) => w.startsWith('linkedin') || (level === 'FAIL' && !w.startsWith('interview')))),
      block('Headline', li.headline || '', 220, 2, 'headline'), block('About', li.about || '', 2600, 8, 'about'), block('Top skills（最多 5 項）', arr(li.top_skills).join(', '), null, 1, 'top_skills'),
      h('section', { class: 'card' }, h('div', { class: 'status' }, h('h2', null, 'Experience'), button('複製', () => copy(exp), 'small')), h('p', { class: 'note' }, '同 CV 用同一份資料，職銜、日期同數字一定一致。'), h('pre', { class: 'plain' }, marked(exp)))];
  }

  // ------------------------------------------------------------ interview
  function previewInterview(res) {
    const which = view.which, iv = res.interview, st = D.interviewStatus(iv), qs = arr(iv.questions), bad = res.a.blocks(true);
    const change = (fn) => { guard(() => store.editPart(which, 'interview', fn))(); draw(); };
    const ready = st.questions.filter((n) => !n).length;
    const answer = (key, label, value, set) => {
      const on = view.editing.has(key), done = (e) => { view.editing.delete(key); if (e.target.value.trim() !== String(value || '').trim()) change((x) => set(x, e.target.value.trim())); else draw(); };
      return h('div', { class: 'answer' }, h('div', { class: 'status' }, h('h4', null, label), button(on ? '完成' : holes(value).length || !value ? '補答案' : '編輯', () => { if (!on) { view.editing.add(key); draw(); const t = $(`a-${key}`); if (t) { t.focus(); const m = holes(t.value)[0]; if (m) t.setSelectionRange(t.value.indexOf(m), t.value.indexOf(m) + m.length); } } }, 'small quiet')),
        on ? h('textarea', { id: `a-${key}`, rows: 6, value: tidy(value), onchange: done }) : h('p', null, value ? marked(tidy(value)) : h('mark', null, '未有答案')));
    };
    const shown = qs.map((q, i) => [q, i]).filter(([, i]) => !view.filter || st.questions[i]);
    const defence = res.p ? C.numberDefence(res.p, res.used) : [];
    return [
      h('section', { class: 'card' }, h('div', { class: 'status' }, h('h2', null, `${ready}/${qs.length} 題已補齊`), h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: view.filter, onchange: (e) => { view.filter = e.target.checked; draw(); } }), h('span', null, '只睇未補'))),
        sourceNote('interview') ? h('p', { class: 'note' }, sourceNote('interview')) : null,
        h('ol', { class: 'checklist' }, h('li', { class: st.pitch ? 'hole' : 'done' }, h('a', { href: '#q-pitch', onclick: jump }, '一分鐘自我介紹'), st.pitch ? h('mark', null, `欠 ${st.pitch}`) : null), qs.map((q, i) => h('li', { class: st.questions[i] ? 'hole' : 'done' }, h('a', { href: `#q-${i}`, onclick: jump }, q.q_zh || q.q_en), st.questions[i] ? h('mark', null, `欠 ${st.questions[i]}`) : null))),
        findings(res, (w, level) => w.startsWith('interview') || level === 'FAIL'),
        h('div', { class: 'row' }, button('列印／存 PDF', () => printNow(), 'main'), button('下載 interview.yaml', () => download(`${bad ? 'DRAFT_' : ''}interview.yaml`, Y.dump(iv))), button('下載純文字', () => download(`${bad ? 'DRAFT_' : ''}interview_pack.md`, C.interviewMarkdown(C.interviewBlocks(iv, res.p, res.jd, res.used))), '', { disabled: !res.p }))),
      view.filter && !st.pitch ? null : h('section', { class: `card q ${st.pitch ? 'hole' : ''}`, id: 'q-pitch' }, h('h2', null, '一分鐘自我介紹'), answer('pitch-en', 'EN', (iv.pitch || {}).en, (x, t) => { x.pitch = { ...x.pitch, en: t }; }), answer('pitch-zh', '廣東話', (iv.pitch || {}).zh, (x, t) => { x.pitch = { ...x.pitch, zh: t }; })),
      ...shown.map(([q, i]) => h('section', { class: `card q ${st.questions[i] ? 'hole' : ''}`, id: `q-${i}` }, h('h2', null, `${i + 1}. ${q.q_en || q.q_zh}`), q.q_en && q.q_zh ? h('p', null, q.q_zh) : null, q.why ? h('p', { class: 'note' }, `考官想知：${tidy(q.why)}`) : null,
        answer(`${i}-en`, 'EN 答案', q.answer_en, (x, t) => { x.questions[i].answer_en = t; }), answer(`${i}-zh`, '廣東話答案', q.answer_zh, (x, t) => { x.questions[i].answer_zh = t; }),
        arr(q.followups).length ? h('div', null, h('h4', null, '追問'), h('ul', null, q.followups.map((x) => h('li', null, x)))) : null, q.avoid ? h('p', { class: 'note' }, `避免：${tidy(q.avoid)}`) : null, arr(q.facts).length ? h('p', { class: 'id' }, `依據 ${[...arr(q.requirements), ...q.facts].join(' ')}`) : null)),
      defence.length ? h('section', { class: 'card' }, h('h2', null, 'CV 數字答辯表'), h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, ['指標', 'CV 講法', '前後', '計法及來源', '狀態'].map((x) => h('th', null, x)))), h('tbody', null, defence.map((r) => h('tr', null, r.slice(1).map((c, n) => h('td', null, n === 3 && D.RECHECK.test(c || '') ? h('mark', null, tidy(c)) : tidy(c))))))))) : null,
      arr(iv.ask_them).length ? h('section', { class: 'card' }, h('h2', null, '反問對方'), h('ul', null, iv.ask_them.map((x) => h('li', null, x.q, h('span', { class: 'note' }, `　${x.why || ''}`))))) : null,
      arr(iv.logistics).length ? h('section', { class: `card ${st.logistics.some(Boolean) ? 'hole' : ''}` }, h('h2', null, '人工、通知期及文件'), iv.logistics.map((x, i) => answer(`log-${i}`, `第 ${i + 1} 項`, x, (y, t) => { y.logistics[i] = t; }))) : null];
  }
  function jump(e) { e.preventDefault(); view.filter = view.filter && Boolean($(e.target.getAttribute('href').slice(1))); const t = $(e.target.getAttribute('href').slice(1)); if (t) t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }

  // ---------------------------------------------------------------- print
  let oldTitle = null;
  function fillPrint() {
    const res = view.tab === 'preview' ? check(view.which) : check('general'), part = view.tab === 'preview' ? view.part : 'cv';
    if (!res || !res.p) { $('print-root').replaceChildren(); return; }
    if (oldTitle === null) oldTitle = document.title;
    if (part === 'interview') {
      document.title = `${res.a.blocks(true) ? 'DRAFT_' : ''}interview_pack`;
      $('print-root').className = 'flow';
      $('print-root').replaceChildren(...C.interviewBlocks(res.interview, res.p, res.jd, res.used).map(([k, v]) => {
        if (k === 'table') return h('table', null, h('thead', null, h('tr', null, v[0].map((x) => h('th', null, x)))), h('tbody', null, v[1].map((r) => h('tr', null, r.map((c) => h('td', null, marked(tidy(c))))))));
        if (k === 'lab') return h('p', null, h('b', null, `${v[0]}：`), marked(tidy(v[1])));
        return h({ name: 'h1', h1: 'h2', h2: 'h3', bullet: 'li' }[k] || 'p', null, marked(v));
      }));
    } else {
      const pages = sheets(res.blocks);
      document.title = stem(res, res.a.blocks(false) || pages.length > 2);
      $('print-root').className = 'cv';
      $('print-root').replaceChildren(...pages);
    }
  }
  function printNow() { fillPrint(); window.print(); }
  window.addEventListener('beforeprint', fillPrint);
  window.addEventListener('afterprint', () => { if (oldTitle !== null) { document.title = oldTitle; oldTitle = null; } $('print-root').replaceChildren(); });

  // ------------------------------------------------------- files, settings
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function dialog(title, ...body) {
    const box = h('dialog', { class: 'dialog', onclose: () => box.remove() }, h('div', { class: 'status' }, h('h2', null, title), button('關閉', () => box.close(), 'quiet small')), body);
    document.body.append(box); box.showModal();
    return box;
  }
  function openImport() {
    let items = [];
    const NAMES = { profile: 'profile.yaml（事實庫）', cv: 'cv.yaml', jd: 'jd.yaml', interview: 'interview.yaml' };
    const found = h('div'), go2 = button('載入', guard(() => {
      const real = items.filter((x) => x.kind);
      const wasDemo = store.state.mode === 'demo';
      store.load(real); box.close(); view.which = 'general'; view.editing.clear();
      go('facts', { facts: 'todo' });
      toast(wasDemo ? '已載入。示範資料已移走' : '已載入', undoButton());
    }), 'main', { disabled: true });
    const show = () => {
      const jd = items.some((x) => x.kind === 'jd');
      found.replaceChildren(items.length ? h('ul', { class: 'files' }, items.map((x) => { if (!x.slot && (x.kind === 'cv' || x.kind === 'interview')) x.slot = /target/i.test(x.name || '') || (jd && items.filter((y) => y.kind === x.kind).length === 1) ? 'target' : 'general';
        return h('li', null, h('span', null, x.kind ? NAMES[x.kind] : `認唔到：${x.name || '貼上嘅內容'}`), x.slot ? h('select', { class: 'small', 'aria-label': '放去', onchange: (e) => { x.slot = e.target.value; } }, options([['general', '通用版'], ['target', '針對版']], x.slot)) : null); })) : '');
      go2.disabled = !items.some((x) => x.kind);
    };
    const take = (text, name) => guard(() => { items = [...items, ...store.recognise(text).map((x) => ({ ...x, name }))]; show(); })();
    const files = async (list) => { for (const f of list) { if (f.size > 2e6) toast(`${f.name} 太大，唔似 YAML`); else take(await f.text(), f.name); } };
    const pick = h('input', { type: 'file', multiple: true, accept: '.yaml,.yml,.txt', onchange: (e) => files([...e.target.files]) });
    const drop = h('div', { class: 'drop', ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); files([...e.dataTransfer.files]); } }, h('p', null, '揀檔案，或者拖入嚟'), pick);
    const box = dialog('匯入', h('p', null, '檔案只喺呢個瀏覽器入面讀，唔會上載。可以一次過揀 profile.yaml、cv.yaml、interview.yaml、jd.yaml，或者之前匯出嘅備份。'), drop,
      labelled('或者貼上 YAML', h('textarea', { rows: 5, onchange: (e) => { if (e.target.value.trim()) { take(e.target.value, ''); e.target.value = ''; } } })), found,
      h('div', { class: 'row' }, go2, button('由空白開始', guard(() => { store.startBlank(); box.close(); go('facts', { facts: 'person' }); toast('已開一份空白事實庫', undoButton()); }), 'quiet')));
  }
  function openExport() {
    const s = store.state, mine = s.mode === 'mine', row = (name, note, fn, cls) => h('li', null, h('div', null, h('strong', null, name), h('span', { class: 'note' }, note)), button('下載', guard(fn), cls || ''));
    dialog('匯出', mine ? h('p', { class: 'warnbox' }, '檔案有你嘅個人資料。唔好放入公開 repo。') : h('p', { class: 'note' }, '而家係示範資料，匯出嘅都係虛構內容。'),
      h('ul', { class: 'files' }, row('profile.yaml', '更新後嘅事實庫，保留原有註解', () => download('profile.yaml', Y.print(s.doc)), 'main'), row('全部備份', '事實庫、CV、JD、面試包，一個檔案', () => download(`career-backup-${today()}.yaml`, store.backup())),
        s.target.jd ? row('jd.yaml', 'JD 原文同對照結果', () => download('jd.yaml', Y.dump(M.toYamlShape(s.target.jd)))) : null),
      h('p', { class: 'note' }, 'CV、LinkedIn 同面試包喺第 3 步匯出。'));
  }
  function openSettings() {
    const mine = store.state.mode === 'mine';
    const box = dialog('資料設定', h('p', null, '所有內容只存喺呢個瀏覽器。頁面冇後端，瀏覽器亦設定咗唔准佢連去任何網址。'),
      h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: store.remember, disabled: !store.canStore, onchange: (e) => { store.setRemember(e.target.checked); drawHeader(); } }), h('span', null, '記住喺呢個瀏覽器（localStorage，冇加密）')),
      h('p', { class: 'note' }, store.canStore ? '共用電腦就熄咗佢：資料只留喺記憶體，關分頁就清走。' : '呢個瀏覽器唔准儲存，資料只留喺記憶體。'),
      h('div', { class: 'row' }, mine ? button('清走我嘅資料', () => { if (box.dataset.sure) { store.forget(); box.close(); go('facts', { facts: 'todo', which: 'general' }); toast('已清走，轉返示範資料'); } else { box.dataset.sure = '1'; box.querySelector('.danger').textContent = '確定清走？清走之後救唔返'; } }, 'danger') : button('重設示範資料', () => { store.reset(); box.close(); draw(); }, '')));
  }

  // ----------------------------------------------------------------- start
  store.on((what) => { if (what === 'undo') { view.editing.clear(); draw(); } else drawHeader(); });
  window.addEventListener('resize', fitPages);
  window.addEventListener('storage', (e) => { if (e.key === root.HK.store.KEY) { store.adopt(e.newValue); toast('另一個分頁改咗資料，呢度已更新'); } });
  window.addEventListener('beforeunload', (e) => { if (store.state.mode === 'mine' && !store.saved) e.preventDefault(); });
  window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== view.tab) go(t); });
  if (TABS.includes(location.hash.slice(1))) view.tab = location.hash.slice(1);
  draw();
  if (store.broken) toast('之前儲存嘅資料讀唔到，暫時顯示示範資料。', button('下載原始資料', () => download('recovered.json', store.broken), 'quiet'));
  root.HK.app = { store, view };
})(typeof globalThis !== 'undefined' ? globalThis : this);
