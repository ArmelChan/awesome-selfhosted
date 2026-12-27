/* JD side: split the advert into requirements, find known keywords, and compare them with the fact bank.
 * This is keyword matching, not judgement. Every automatic result can be overruled, and the page says so. */
(function (root) {
  'use strict';
  const C = root.HK.core, { arr, hasTerm, squash } = C;

  // Canonical term: other spellings. The canonical term is what a CV should say.
  const TERMS = {
    'Sales operations': ['sales ops', 'sales administration', 'sales support', '銷售營運', '營銷支援'],
    'Commercial operations': ['commercial planning', '商業營運'],
    'Key account management': ['key account', 'key accounts', 'KAM', 'account management', 'account servicing', '大客戶', '客戶管理'],
    'Business development': ['new business', 'client acquisition', '業務拓展', '開拓客戶'],
    'Negotiation': ['negotiate', 'negotiated', 'negotiating', 'negotiation skills', '談判', '議價'],
    'Client relationship': ['customer relationship', 'client relationships', 'customer relationships', 'relationship building', '客戶關係'],
    'Sales target': ['sales targets', 'target achievement', 'quota', '銷售目標', '達標'],
    'Sales analysis': ['sales performance', 'sales data', 'sales report', 'sales reports', 'sales reporting', 'performance analysis', 'sell-out', 'sell-in', 'sell-through', '銷售分析', '銷售報告', '銷售數據'],
    'Data analysis': ['data analytics', 'analytical', 'data-driven', 'business analysis', 'business intelligence', '數據分析', '分析能力'],
    'Reporting': ['reports', 'management report', 'management reports', 'dashboard', 'dashboards', 'kpi', 'kpis', '報告', '報表'],
    'Pricing': ['price check', 'price checks', 'pricing strategy', 'price and promotion', '定價', '價格'],
    'Promotion planning': ['promotion', 'promotions', 'promotional', 'campaign', 'campaigns', '推廣', '促銷'],
    'Trade marketing': ['trade promotion', 'trade promotions', '通路行銷', '渠道推廣'],
    'E-commerce': ['ecommerce', 'online channel', 'online channels', 'online platform', 'online store', 'o2o', 'marketplace', '電商', '網店', '網購'],
    'Promoter scheduling': ['promoter', 'promoters', 'promoter deployment', 'promoter management', '推廣員'],
    'Rostering': ['roster', 'rosters', 'duty roster', 'scheduling', 'shift planning', 'manpower planning', 'manpower', 'workforce planning', '編更', '更表', '人手安排'],
    'Payroll': ['commission', 'commissions', 'commission calculation', 'incentive scheme', '計糧', '佣金'],
    'Monthly settlement': ['settlement', 'month-end', 'month end', 'monthly closing', 'monthly close', 'reconciliation', 'reconcile', '月結', '對帳', '對數'],
    'Budgeting': ['budget', 'budgets', 'budget control', 'cost control', '預算', '成本控制'],
    'P&L': ['profit and loss', 'p & l', 'gross profit', 'gross margin', 'profitability', '損益', '毛利'],
    'Inventory control': ['inventory', 'inventory management', 'stock control', 'stock management', 'stock level', 'stock levels', 'stock accuracy', 'cycle count', 'stock take', 'stock count', '庫存', '存貨', '盤點'],
    'Replenishment': ['replenish', 'stock allocation', 'allocation', '補貨', '配貨'],
    'Demand forecasting': ['forecast', 'forecasts', 'forecasting', 'demand planning', 'sales forecast', '需求預測', '銷售預測'],
    'Order management': ['order processing', 'order fulfilment', 'order fulfillment', 'purchase order', 'purchase orders', '訂單'],
    'Procurement': ['purchasing', 'sourcing', 'buying', '採購'],
    'Supply chain': ['logistics', 'warehouse', 'warehousing', 'shipping', 'supplier', 'suppliers', 'vendor', 'vendors', 'vendor management', '供應鏈', '物流', '倉務', '供應商'],
    'Process improvement': ['process optimisation', 'process optimization', 'streamline', 'streamlined', 'workflow', 'workflows', 'operational efficiency', 'automation', 'automate', '流程改善', '流程優化', '自動化'],
    'SOP': ['sops', 'standard operating procedure', 'standard operating procedures', 'user guide', 'user guides', '標準作業', '工作指引'],
    'Project management': ['project coordination', 'manage projects', 'project manager', '項目管理'],
    'Event coordination': ['events', 'roadshow', 'roadshows', 'exhibition', 'exhibitions', 'pop-up', '展覽', '活動統籌'],
    'Stakeholder management': ['stakeholder', 'stakeholders', 'cross-functional', 'cross functional', 'cross-department', 'cross-departmental', 'work closely with', 'liaise', 'liaison', '跨部門', '溝通協調'],
    'Team supervision': ['people management', 'team management', 'supervise', 'supervised', 'supervisory', 'supervising', 'lead a team', 'leading a team', 'team leader', 'leadership', '團隊管理', '管理團隊', '督導', '帶領團隊'],
    'Training': ['coaching', 'coached', 'coach', 'trained', 'train staff', 'onboarding', '培訓', '教練'],
    'Recruitment': ['recruit', 'recruited', 'recruiting', 'hiring', '招聘'],
    'Store operations': ['store operation', 'shop operations', 'retail operations', 'store management', 'store manager', 'daily operations', '門市營運', '店舖營運', '店舖管理'],
    'Visual merchandising': ['VM', 'display', 'planogram', 'store display', '陳列'],
    'Merchandising': ['merchandiser', 'merchandisers', 'assortment', 'category management', 'product mix', '商品企劃', '品類管理'],
    'Customer service': ['customer experience', 'customer satisfaction', 'complaint handling', 'customer complaints', '客戶服務', '顧客服務', '處理投訴'],
    'Loss prevention': ['shrinkage', '防損', '損耗'],
    'Store opening': ['new store', 'new stores', 'store openings', 'shop opening', 'renovation', '開店', '新店', '裝修'],
    'Contract management': ['contracts', 'trading terms', 'tender', 'tenders', '合約', '標書'],
    'Excel': ['ms excel', 'microsoft excel', 'spreadsheet', 'spreadsheets', 'pivot table', 'pivot tables', 'vlookup', 'xlookup'],
    'VBA': ['macro', 'macros', 'excel vba', '巨集'],
    'PowerPoint': ['ms powerpoint', 'presentation skills', '簡報'],
    'MS Office': ['microsoft office', 'office applications', 'ms word', 'office 365'],
    'Power BI': ['powerbi', 'power query', 'dax'],
    'Tableau': ['looker', 'qlik'],
    'SQL': ['mysql', 'postgresql', 'bigquery'],
    'Python': ['pandas'],
    'ERP': ['erp system', 'erp systems', 'odoo', 'netsuite', 'oracle', 'dynamics 365', '企業資源'],
    'SAP': [],
    'POS': ['epos', 'pos system', 'point of sale', '收銀'],
    'CRM': ['salesforce', 'hubspot', 'crm system'],
    'Shopify': ['shopline', 'magento'],
    'Google Analytics': ['ga4', 'google analytics 4'],
    'AI tools': ['chatgpt', 'generative ai', 'gen ai', 'genai', 'claude', 'gemini', 'copilot', '人工智能'],
    'Health and beauty': ['h&b', 'beauty', 'cosmetics', 'skincare', 'pharmacy', 'drugstore', '美容', '化妝品', '藥妝', '藥房'],
    'FMCG': ['fast moving consumer goods', 'consumer goods', '快速消費品'],
    'Fashion retail': ['apparel', 'fashion', 'luxury', '服裝', '時裝'],
    'Macau': ['澳門'],
    'Greater Bay Area': ['gba', 'mainland china', '大灣區', '內地'],
  };
  const LANGS = { Cantonese: ['廣東話', '粵語'], English: ['英文', '英語'], Mandarin: ['putonghua', '普通話', '國語'], Japanese: ['日文', '日語'], Korean: ['韓文', '韓語'] };
  const CHINESE = ['chinese', '中文'];
  // Two-to-six capitals that are not a skill.
  const NOT_A_TOOL = new Set(['HK', 'HKD', 'MNC', 'CV', 'JD', 'HR', 'IT', 'US', 'UK', 'EU', 'AL', 'OT', 'MPF', 'ID', 'AM', 'PM', 'KPI', 'KPIS', 'MS', 'BU', 'HQ', 'APAC', 'SME', 'COM', 'AND', 'OR', 'THE', 'B2B', 'B2C', 'FT', 'PT', 'BBA', 'BA', 'BSC', 'MBA', 'DSE', 'HKDSE', 'HKCEE', 'HKALE', 'PC', 'TBC', 'NA', 'AI', 'SOP', 'SOPS', 'FMCG', 'KAM', 'VM', 'GBA', 'POS', 'EPOS']);

  // When a line names a tool, knowing "reporting" in general does not answer it.
  const TOOLS = new Set(['Excel', 'VBA', 'PowerPoint', 'Power BI', 'Tableau', 'SQL', 'Python', 'SAP', 'CRM', 'POS', 'ERP', 'Shopify', 'Google Analytics', 'AI tools']);
  const isTool = (k) => TOOLS.has(k) || !TERMS[k];

  const NICE = /prefer|advantage|\ba plus\b|\bplus\b|nice to have|bonus point|desirable|ideally|優先|更佳|優勢|加分|為佳/i;
  const REQ_HEAD = /^(?:(?:job |key |minimum |basic |general |the )?(?:requirements?|qualifications?|skills?(?: (?:&|and) (?:experience|qualifications?))?|experience(?: (?:&|and) skills?)?|who you are|what (?:you(?:'|’)ll need|we(?:'|’)?re looking for|we are looking for|you(?:'|’)ll bring|you need|you bring)|about you|candidate profile|ideal candidate|your profile)|入職要求|職位要求|要求|資格|任職要求|應徵條件|技能要求)\s*[:：]?$/i;
  const DUTY_HEAD = /^(?:(?:job |key |main |major |your |the )?(?:responsibilit(?:y|ies)|duties(?: (?:&|and) responsibilities)?|job description|role(?: overview)?|accountabilities|what you(?:'|’)ll do|what you will do|job duties)|職責|工作內容|職位描述|主要職責|工作範圍)\s*[:：]?$/i;
  const END_HEAD = /^(?:benefits?|what we offer|we offer|remuneration|perks|package|why join us|how to apply|application|about us|about the company|company overview|福利|待遇|員工福利|公司簡介|申請方法)\b.*$|^(?:福利|待遇|員工福利|公司簡介|申請方法)/i;
  const NOISE = /interested (?:parties|candidates|applicants)|please (?:send|apply|submit|click)|personal data|equal opportunit|expected salary|recruitment purpose|we offer|attractive remuneration|competitive (?:salary|package)|有意者|請將履歷|個人資料|five-day|5-day|bank holiday/i;
  const YEARS = /(?:minimum|at least|min\.?|over|more than)?\s*(\d{1,2})\s*(?:\+|plus|or above|or more|以上)?\s*(?:[-–to]+\s*\d{1,2}\s*)?\s*(?:years?|yrs?)\b|(\d{1,2})\s*年/i;
  const WORDY_YEARS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10 };
  const LICENCE = /licen[cs]e|permit|right to work|work visa|visa sponsorship|certificate of|牌照|執照|工作簽證|安全督導/i;
  const DEGREE = [[4, /master(?:'|’)?s? degree|\bmba\b|碩士/i], [3, /degree|bachelor|university graduate|tertiary|學士|學位|大學/i], [2, /higher diploma|associate degree|高級文憑|副學士/i], [1, /diploma|certificate holder|文憑/i], [0, /hkdse|form 5|form 7|\bf\.?5\b|secondary|中五|中七|中學/i]];

  const variants = (k) => [k, ...(TERMS[k] || [])];
  const inText = (k, text) => variants(k).some((v) => hasTerm(v, text));
  const count = (k, text) => {
    const low = text.toLowerCase();
    return Math.max(...variants(k).map((v) => {
      const t = v.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return (low.match(/[a-z0-9]/i.test(v) ? new RegExp(`(?<![a-z0-9])${t}(?![a-z0-9])`, 'g') : new RegExp(t, 'g')) || []).length;
    }));
  };

  function keywordsIn(text) {
    const found = Object.keys(TERMS).filter((k) => inText(k, text));
    const taken = found.flatMap(variants).map((x) => x.toUpperCase());
    const rest = found.flatMap(variants).sort((a, b) => b.length - a.length).reduce((s, v) => s.replace(new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' '), text);
    for (const m of rest.matchAll(/(?<![A-Za-z0-9])[A-Z][A-Z0-9]{1,5}(?![A-Za-z0-9])/g)) {
      if (!NOT_A_TOOL.has(m[0]) && !taken.includes(m[0]) && !found.includes(m[0]) && !/^\d+$/.test(m[0])) found.push(m[0]);
    }
    return found;
  }

  // "Good English, Putonghua is a plus": the tail is a bonus, the head is not. "Beauty, retail or FMCG preferred" is one list.
  const NICE_TAIL = /[,，]\s*(?=(?![^,，]*\b(?:and|or)\b)[^,，]{2,60}?(?:\s(?:(?:is|are|would be|will be)\s+)?(?:an?\s+)?(?:\w+\s+)?(?:plus|advantage|asset|preferred|desirable)|優先(?:考慮)?|更佳|加分|為佳)[.。]?$)/i;

  /** JD lines, cut at list marks and semicolons. Each piece stays a verbatim substring of the advert. */
  function pieces(text) {
    const out = [];
    let zone = 'intro';
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.replace(/^[\s•●▪◦·*\-–—►✓✔➢○]+|^\s*\(?\d{1,2}[.)、]\s+/g, '').trim();
      if (!line) continue;
      const head = line.replace(/[*_#]/g, '').trim();
      if (REQ_HEAD.test(head)) { zone = 'req'; continue; }
      if (DUTY_HEAD.test(head)) { zone = 'duty'; continue; }
      if (END_HEAD.test(head) && head.length < 60) { zone = 'end'; continue; }
      if (zone === 'end' || NOISE.test(line)) continue;
      for (const part of line.split(/[;；]|(?<=[a-z)）。])[.。]\s+(?=[A-Z\u4e00-\u9fff])|。/)) {
        for (const bit of part.split(NICE_TAIL)) {
          const t = bit.trim().replace(/[.。,，]+$/, '');
          if (t.length > 3) out.push({ text: t, zone });
        }
      }
    }
    return out;
  }

  function guessJob(text) {
    const lines = String(text || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const named = /^(?:company|公司(?:名稱)?|employer)\s*[:：]\s*(.+)$/i, post = /^(?:job title|position|title|post|職位(?:名稱)?)\s*[:：]\s*(.+)$/i;
    const hit = (rx) => { for (const l of lines) { const m = rx.exec(l); if (m) return m[1].trim(); } return ''; };
    const first = lines[0] && lines[0].length <= 80 && !/[.。:：]$/.test(lines[0]) ? lines[0] : '';
    const org = lines.slice(0, 6).find((l) => l !== first && l.length <= 80 && /\b(?:limited|ltd\.?|group|company|holdings)\b|有限公司|集團/i.test(l) && !/[.。]$/.test(l));
    return { title: hit(post) || first, company: hit(named) || org || '' };
  }

  // ---------------------------------------------------- compare with facts
  /** strong: done in a paid role, as doer. partial: only supported it, only a side project, or only listed as a skill. */
  function evidenceFor(k, p) {
    const d = p.data;
    let best = 'none';
    const ids = [], up = (m) => { if (C.CREDIT[m] > C.CREDIT[best]) best = m; };
    const look = (f, viaSkill) => {
      if (!f || f.disputed || ids.includes(f.id)) return;
      const text = C.flat([f.action, f.situation, f.result, f.skills, arr(f.metrics).map((m) => m && m.name)]);
      if (!viaSkill && !inText(k, text)) return;
      ids.push(f.id);
      up(p.get(f.role, 'roles') && f.contribution !== 'supported' ? 'strong' : 'partial');
    };
    arr(d.facts).forEach((f) => look(f, false));
    for (const s of arr(d.skills)) {
      if (![s.name, ...arr(s.aliases)].some((n) => inText(k, String(n)) || variants(k).some((v) => squash(v) === squash(n)))) continue;
      const refs = arr(s.evidence);
      refs.forEach((id) => (p.get(id, 'facts') ? look(p.get(id, 'facts'), true) : p.index.has(id) && !ids.includes(id) && (ids.push(id), up('partial'))));
      if (!refs.length && s.id) { ids.push(s.id); up('partial'); }
    }
    for (const r of arr(d.roles)) {
      if (inText(k, C.flat([r.title, r.title_market, r.context])) && !ids.includes(r.id)) { ids.push(r.id); up('partial'); }
    }
    for (const c of arr(d.certifications)) if (c.id && inText(k, String(c.name)) && !ids.includes(c.id)) { ids.push(c.id); up('partial'); }
    return { match: best, ids };
  }

  function judge(q, p) {
    const text = q.quote, d = p.data;
    const y = YEARS.exec(text), wordy = /\b(one|two|three|four|five|six|seven|eight|ten)\b(?:\s*\(\d+\))?\s+years?/i.exec(text);
    const need = y ? Number(y[1] || y[2]) : wordy ? WORDY_YEARS[wordy[1].toLowerCase()] : 0;
    const langs = Object.keys(LANGS).filter((k) => [k, ...LANGS[k]].some((v) => hasTerm(v, text)));
    const chinese = CHINESE.some((v) => hasTerm(v, text));
    const deg = DEGREE.find(([, rx]) => rx.test(text));

    if (need && need <= 20 && /experience|exposure|background|經驗|年資/i.test(text)) {
      const roles = arr(d.roles).filter((r) => r.id && C.validMonth(r.start) && C.validMonth(r.end));
      const got = C.years(roles);
      return { ...q, kind: 'years', min_years: need, count_roles: roles.map((r) => r.id), evidence: roles.map((r) => r.id),
        match: got >= need ? 'strong' : got >= need * 0.6 ? 'partial' : 'none', note: `全部工作計得 ${got.toFixed(1)} 年；唔相關嘅工要剔走` };
    }
    if (langs.length || chinese) {
      const have = arr(d.languages), hit = (names) => have.find((x) => names.some((n) => hasTerm(n, C.flat([x.name, x.name_zh]))));
      const wants = [...langs.map((k) => [k, ...LANGS[k]]), ...(chinese && !langs.includes('Cantonese') ? [['Cantonese', '廣東話', 'Chinese', '中文']] : [])];
      const got = wants.map(hit), ready = got.filter((x) => x && x.level && !C.holes(x.level).length);
      return { ...q, kind: 'language', blocker: q.type === 'must', evidence: got.filter(Boolean).map((x) => x.id).filter(Boolean),
        match: ready.length === wants.length ? 'strong' : got.some(Boolean) ? 'partial' : 'none', note: ready.length === wants.length ? '程度要自己對返 JD 用字' : '有語言程度未填' };
    }
    if (LICENCE.test(text)) {
      const c = arr(d.certifications).find((x) => String(x.name).split(/\s+/).filter((w) => w.length > 4).some((w) => hasTerm(w, text)));
      return { ...q, kind: 'licence', blocker: q.type === 'must', evidence: c && c.id ? [c.id] : [], match: c ? 'strong' : '', note: '牌照或者簽證：冇就通常唔使投，請自己判斷' };
    }
    if (deg && !keywordsIn(text).some((k) => /Excel|SQL|Python|SAP|Power BI/.test(k))) {
      const rank = (s) => (DEGREE.find(([, rx]) => rx.test(s)) || [/\b(?:BA|BSc|BBA|BEng|BSSc)\b/.test(s) ? 3 : /\b(?:MA|MSc|MBA)\b/.test(s) ? 4 : -1])[0];
      const rows = [...arr(d.education)].map((e) => [rank(/\b(?:BA|BSc|BBA|BEng|BSSc)\b/.test(e.name) ? 'bachelor' : String(e.name)), e]).filter(([, e]) => e.id);
      const top = rows.sort((a, b) => b[0] - a[0])[0];
      return { ...q, kind: 'education', evidence: top ? [top[1].id] : [], match: top && top[0] >= deg[0] ? 'strong' : top ? 'partial' : 'none', note: '學科係咪相關要自己判斷' };
    }
    const keys = q.keywords || keywordsIn(text);
    if (!keys.length) return { ...q, kind: 'soft', evidence: [], match: '', note: '冇認到關鍵字，請自己判斷' };
    const res = keys.map((k) => evidenceFor(k, p)), marks = res.map((r) => r.match);
    const core = keys.some(isTool) ? marks.filter((_, i) => isTool(keys[i])) : marks;
    const match = core.every((m) => m === 'strong') ? 'strong' : core.every((m) => m === 'none') ? 'none' : 'partial';
    const missing = keys.filter((_, i) => marks[i] === 'none');
    return { ...q, kind: 'keyword', keywords: keys, evidence: [...new Set(res.flatMap((r) => r.ids))].slice(0, 6), match,
      note: missing.length && match !== 'none' ? `未搵到：${missing.join('、')}` : match === 'partial' ? '只做過協助、個人項目，或者只列喺技能／職銜' : '' };
  }

  /** Text -> jd.yaml structure. Earlier decisions are kept for lines that did not change. */
  function analyse(text, p, old) {
    const all = pieces(text), hasReq = all.some((x) => x.zone === 'req');
    const prev = new Map(arr(old && old.requirements).map((q) => [squash(q.quote), q]));
    const wanted = all.filter((x) => (hasReq ? x.zone === 'req' : keywordsIn(x.text).length || YEARS.test(x.text) || DEGREE.some(([, rx]) => rx.test(x.text))));
    const ids = new Set([...prev.values()].map((q) => q.id));
    let n = 0;
    const next = () => { do n += 1; while (ids.has(`Q${n}`)); ids.add(`Q${n}`); return `Q${n}`; };
    const seen = new Set(), requirements = [];
    for (const { text: quote } of wanted) {
      const key = squash(quote), was = prev.get(key);
      if (seen.has(key) || quote.length > 400) continue;
      seen.add(key);
      if (was && was.confirmed) { requirements.push(was); continue; }
      const q = judge({ id: was ? was.id : next(), quote, type: NICE.test(quote) ? 'nice' : 'must', weight: 1 }, p);
      if (was && was.gap_plan) q.gap_plan = was.gap_plan;
      requirements.push(q);
    }
    const guess = guessJob(text), job = { ...guess, ...Object.fromEntries(Object.entries((old && old.job) || {}).filter(([, v]) => v)) };
    return { job, text, requirements, inferred: !hasReq };
  }

  /** Re-check automatic rows after the fact bank changed. Confirmed rows are the user's call and stay. */
  const refresh = (jd, p) => ({ ...jd, requirements: arr(jd.requirements).map((q) => (q.confirmed || !q.kind ? q : { ...judge({ id: q.id, quote: q.quote, type: q.type, weight: q.weight, keywords: q.kind === 'keyword' ? q.keywords : undefined }, p), ...(q.gap_plan ? { gap_plan: q.gap_plan } : {}) })) });

  /** Rows nobody has judged are left out of the score and make the verdict provisional. */
  function verdict(jd) {
    const reqs = arr(jd.requirements), known = reqs.filter((q) => q.match in C.CREDIT);
    return { ...C.score({ requirements: known }), unknown: reqs.length - known.length, auto: reqs.filter((q) => q.kind && !q.confirmed).length, total: reqs.length };
  }

  /** Every keyword of the whole advert, most frequent first, against the fact bank and the CV text. */
  function keywordTable(text, p, cv) {
    const body = pieces(text).map((x) => x.text).join('\n'), [exp, skl] = cv ? C.cvText(cv, p) : ['', ''];
    return keywordsIn(body).map((k) => {
      const e = evidenceFor(k, p);
      return { k, n: count(k, body), match: e.match, ids: e.ids, place: inText(k, exp) ? '經驗內文' : inText(k, skl) ? '只在技能欄' : '未出現' };
    }).sort((a, b) => b.n - a.n || C.CREDIT[a.match] - C.CREDIT[b.match]);
  }

  /** jd.yaml as career.py reads it: app-only fields removed, matched keywords in the advert's own words. */
  function toYamlShape(jd) {
    return {
      job: jd.job || {}, text: jd.text || '', ...(jd.rationale ? { rationale: jd.rationale } : {}), ...(arr(jd.problems).length ? { problems: jd.problems } : {}),
      requirements: arr(jd.requirements).map((q) => {
        const { kind, note, confirmed, ...keep } = q;
        if (keep.keywords) keep.keywords = keep.keywords.filter((k) => hasTerm(k, q.quote)).concat(keep.keywords.filter((k) => !hasTerm(k, q.quote)).map((k) => variants(k).find((v) => hasTerm(v, q.quote)) || k));
        return keep;
      }),
      ...(arr(jd.unknowns).length ? { unknowns: jd.unknowns } : {}),
    };
  }

  // --------------------------------------------------------------- prompts
  /** What may leave this browser: no contact details, no confidential originals, no provenance notes. */
  /** What may leave the machine: facts the CV could use. No contact details, sources, open questions or disputed claims. */
  function shareable(d, withBasis = false) {
    const { person, ...rest } = JSON.parse(JSON.stringify(d || {}));
    void person;
    const held = new Set(arr(rest.facts).filter((f) => f.disputed).map((f) => f.id));
    rest.facts = arr(rest.facts).filter((f) => !held.has(f.id));
    for (const x of arr(rest.skills)) if (Array.isArray(x.evidence)) x.evidence = x.evidence.filter((id) => !held.has(id));
    for (const g of arr(rest.gaps)) if (!g.show_in_cv) delete g.reason;
    for (const r of arr(rest.roles)) delete r.omit_reason;
    for (const f of rest.facts) {
      delete f.evidence;
      f.metrics = arr(f.metrics).map((m) => (m.confidential ? { name: m.name, value: m.public_form || '[confidential]', period: m.period, status: m.status } : m));
      for (const m of f.metrics) { delete m.ask; if (!withBasis) delete m.basis; }
      if (!f.metrics.length) delete f.metrics;
    }
    return rest;
  }
  const secrets = (d) => arr(d.facts).flatMap((f) => arr(f.metrics)).filter((m) => m && m.confidential).flatMap((m) => [m.value, m.from, m.to]).filter(Boolean).map(String);

  function buildPrompt({ profile, cv, jd, withSkill, withBasis, dump }) {
    const v = verdict(jd), job = jd.job || {}, clean = cv ? JSON.parse(JSON.stringify(cv)) : null;
    const rules = withSkill
      ? '用 hk-career-consultant skill。以下已有事實庫同 JD 對照，直接由「寫 CV」一步開始。'
      : `你係香港中階 Sales／Operations／Retail 求職顧問。
規則：
1. 只可以用 <profile> 嘅事實。每個數字、公司、職銜、日期都要喺引用嘅 fact 搵到。冇就寫 [MISSING DATA: 要問咩]，唔好估。
2. status: estimated 嘅數字一定加 approx.；status: missing 唔可以出現。
3. 開頭動詞要跟 contribution：contributed／supported 唔准用 Led、Managed、Drove、Supervised、Directed；co-led 唔准用 Spearheaded、Headed、Owned。
4. 每點 = 動詞 + 改變咗咩 + 量度 + 點做到，35 字內，開頭動詞唔重複。最近一份 4–6 點，舊工 2–3 點，最貼 JD 嘅排第一。
5. 摘要 50–150 字，唔用第一人稱，唔寫性格同套話（results-driven、team player 等）。
6. 用 JD 原本字眼，但冇做過嘅嘢唔寫。match: none 嘅關鍵字唔准喺 CV 出現。
7. skills 只可以列 <profile> 入面 skills 有嘅項目。
8. 面試題 8–12 條：每個必備要求、每個 CV 數字、每個落差至少一條。英文答案用短句，中文答案用廣東話口語，用第一人稱；唔知嘅細節寫 [MISSING DATA: ...]。`;
    const body = [rules, '',
      '<task>', `為「${job.title || '[職位]'}」${job.company ? `（${job.company}）` : ''}寫針對版英文 CV 同中英面試題。`,
      '交付兩個 ```yaml 區塊：第一個係 cv.yaml，第二個係 interview.yaml。區塊以外只講三件事：最大落差、面試點答、仲欠咩資料。', '</task>', '',
      '<cv_yaml_format>', `language: en
target_role: ${JSON.stringify(job.title || '')}
summary: ""
summary_facts: []
skills:
  - {group: "", items: []}
experience:
  - ref: R1            # profile 嘅 role id，全部工作都要列
    bullets:
      - {text: "", facts: [F01]}
projects:
  - ref: P1
    bullets:
      - {text: "", facts: []}
linkedin: {headline: "", about: "", top_skills: [], facts: []}`, '</cv_yaml_format>', '',
      '<interview_yaml_format>', `pitch: {en: "", zh: "", facts: []}
questions:
  - id: I1
    q_en: ""
    q_zh: ""
    why: ""
    requirements: [Q1]
    facts: [F01]
    answer_en: ""
    answer_zh: ""
    followups: []
    avoid: ""
case_task: {brief: "", rubric: []}
ask_them:
  - {q: "", why: ""}
logistics: []`, '</interview_yaml_format>', '',
      '<jd>', String(jd.text || '').trim(), '</jd>', '',
      `<jd_match verdict="${v.verdict}"${v.unknown ? ` undecided="${v.unknown}"` : ''}>`,
      '關鍵字比對結果，未必準確。match 留空代表未判斷，請你按事實判斷。', dump(toYamlShape({ requirements: jd.requirements }).requirements).trim(), '</jd_match>', '',
      '<profile>', dump(shareable(profile, withBasis)).trim(), '</profile>',
      ...(clean ? ['', '<current_cv>', '現有版本，用字可以改，事實唔可以加。', dump(clean).trim(), '</current_cv>'] : [])].join('\n');
    return body + '\n';
  }

  /** YAML blocks out of a pasted AI reply; plain YAML works too. */
  function yamlBlocks(reply) {
    const text = String(reply || ''), out = [...text.matchAll(/```(?:ya?ml)?[^\n]*\n([\s\S]*?)```/gi)].map((m) => m[1]);
    return out.length ? out : [text];
  }
  function kindOf(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
    if (x.person || x.facts || x.roles) return 'profile';
    if (x.questions || x.pitch) return 'interview';
    if (x.requirements || (x.job && x.text)) return 'jd';
    if (x.experience || x.summary) return 'cv';
    return null;
  }

  root.HK.match = { TERMS, keywordsIn, pieces, analyse, refresh, judge, evidenceFor, verdict, keywordTable, toYamlShape, shareable, secrets, buildPrompt, yamlBlocks, kindOf, guessJob };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HK.match;
})(typeof globalThis !== 'undefined' ? globalThis : this);
