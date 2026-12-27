/* State, undo and saving. Personal data lives in this object and, if allowed, in localStorage. Nothing is sent anywhere. */
(function (root) {
  'use strict';
  const { yaml: Y, draft: D, match: M, core: C } = root.HK;
  const KEY = 'hkcc:v1', PREF = 'hkcc:remember';
  const BLANK = `person:
  name: ""
  phone: ""
  email: ""
  location: Hong Kong
  linkedin: ""
roles: []
projects: []
facts: []
skills: []
education: []
certifications: []
languages: []
gaps: []
`;

  function createStore(storage, demo) {
    let s, history = [];
    const listeners = new Set();
    const get = (k) => { try { return storage && storage.getItem(k); } catch { return null; } };
    const put = (k, v) => { try { if (v === null) storage.removeItem(k); else storage.setItem(k, v); return true; } catch { return false; } };
    const pack = () => JSON.stringify({ mode: s.mode, profile: Y.print(s.doc), general: s.general, target: s.target });
    const unpack = (text) => {
      const x = JSON.parse(text), doc = Y.parse(x.profile);
      return { mode: x.mode, doc, profile: Y.toJS(doc), general: x.general || {}, target: x.target || {} };
    };
    const api = {
      saved: true, // false when real data exists only in memory
      get state() { return s; },
      get canUndo() { return history.length > 0; },
      get remember() { return get(PREF) !== 'no'; },
      get canStore() { const k = `${KEY}:test`; const ok = put(k, '1'); if (ok) put(k, null); return ok && Boolean(storage); },
      on(fn) { listeners.add(fn); },
      save() {
        if (s.mode !== 'mine') { api.saved = true; return; }
        api.saved = api.remember && put(KEY, pack());
      },
      setRemember(yes) { put(PREF, yes ? null : 'no'); if (!yes) put(KEY, null); api.save(); },
      emit(what) { listeners.forEach((fn) => fn(what)); },
      /** Every change goes through here, so every change can be undone. */
      edit(fn, what = 'data') {
        const before = pack();
        try { fn(s); s.profile = Y.toJS(s.doc); if (s.target.jd) s.target.jd = M.refresh(s.target.jd, new C.Profile(s.profile)); } catch (e) { s = unpack(before); throw e; }
        if (pack() !== before) { history.push(before); if (history.length > 60) history.shift(); }
        api.save();
        api.emit(what);
      },
      undo() {
        if (!history.length) return;
        const was = s.mode;
        s = unpack(history.pop());
        if (was === 'mine' && s.mode !== 'mine') put(KEY, null); // undoing an import must not leave the file behind
        api.save(); api.emit('undo');
      },
      /** Another tab saved or cleared the data. */
      adopt(text) {
        if (text === null) { if (s.mode !== 'mine') return; if (!api.remember) { api.saved = false; api.emit('data'); return; } api.loadDemo(); } else {
          try { s = unpack(text); } catch { return; }
          history = []; api.saved = true;
        }
        api.emit('undo');
      },
      loadDemo() {
        const doc = Y.parse(demo.profile), js = (t) => Y.toJS(Y.parse(t));
        s = { mode: 'demo', doc, profile: Y.toJS(doc), general: { cv: js(demo.general_cv), interview: js(demo.general_interview) },
          target: { jd: js(demo.target_jd), cv: js(demo.target_cv), interview: js(demo.target_interview), source: 'demo' } };
        history = []; api.saved = true;
      },
      reset() { api.loadDemo(); api.emit('undo'); },
      startBlank() { api.replaceProfile(BLANK); },
      /** A new person: the other person's CV, JD and answers must not survive. */
      replaceProfile(text) {
        const doc = Y.parse(text);
        void new C.Profile(Y.toJS(doc)); // throws on a file that is not a fact bank
        api.edit((x) => { const who = (p) => ((p && p.person) || {}).name || '', same = x.mode === 'mine' && (!who(x.profile) || who(Y.toJS(doc)) === who(x.profile)); Object.assign(x, { mode: 'mine', doc }, same ? {} : { general: {}, target: {} }); }, 'undo');
      },
      forget() { put(KEY, null); api.loadDemo(); api.emit('undo'); },

      // ------------------------------------------------------ profile edits
      set(path, value) {
        api.edit((x) => {
          const empty = value === '' || value === null || value === undefined || value === false || (Array.isArray(value) && !value.length);
          if (empty && path[0] !== 'person') x.doc.deleteIn(path);
          else x.doc.setIn(path, value && typeof value === 'object' ? x.doc.createNode(value) : value ?? '');
        });
      },
      add(path, item) {
        api.edit((x) => {
          const seq = x.doc.getIn(path);
          if (!Y.isSeq(seq) || !seq.items.length) { const n = x.doc.createNode([item]); x.doc.setIn(path, n); } else seq.add(x.doc.createNode(item));
        });
      },
      remove(path) { api.edit((x) => x.doc.deleteIn(path)); },
      nextId(prefix) {
        const ids = [...new C.Profile(s.profile).index.keys()].map((k) => new RegExp(`^${prefix}(\\d+)$`).exec(k)).filter(Boolean).map((m) => Number(m[1]));
        const n = (ids.length ? Math.max(...ids) : 0) + 1;
        return prefix === 'F' ? `F${String(n).padStart(2, '0')}` : `${prefix}${n}`;
      },

      // ------------------------------------------------- what is shown now
      cv(which) {
        if (which === 'general') return s.general.cv || D.draftCv(s.profile);
        return s.target.jd ? s.target.cv || D.tailorCv(api.cv('general'), s.target.jd, s.profile) : null;
      },
      interview(which) {
        if (which === 'general') return s.general.interview || D.starterInterview(s.profile, api.cv('general'), null);
        return s.target.jd ? s.target.interview || D.starterInterview(s.profile, api.cv('target'), s.target.jd) : null;
      },
      isAuto(which, part) { return !s[which][part]; },
      /** The first edit of an automatic draft turns it into the user's own version. */
      editPart(which, part, fn) {
        const now = JSON.parse(JSON.stringify(part === 'cv' ? api.cv(which) : api.interview(which)));
        fn(now);
        api.edit((x) => { x[which][part] = now; if (which === 'target') x.target.source = x.target.source || 'edit'; }, part);
      },
      bundle(which) { return { profile: s.profile, jd: which === 'target' ? M.toYamlShape(s.target.jd || {}) : null, cv: api.cv(which), interview: api.interview(which) }; },

      // ------------------------------------------------------ import/export
      /** One text may hold several YAML documents (the backup file). */
      recognise(text) {
        return Y.parseAll(text).map((doc) => {
          const data = Y.toJS(doc), { app_slot: slot, ...rest } = data;
          return { kind: M.kindOf(data), slot, data: rest, text: Y.print(doc) };
        }).filter((x) => Object.keys(x.data).length);
      },
      load(items) {
        const prof = items.find((x) => x.kind === 'profile');
        if (!prof && s.mode === 'demo') throw new Error('先匯入 profile.yaml：其他檔案要對住你自己嘅事實庫先核對到。');
        const before = pack(), depth = history.length;
        try {
          if (prof) api.replaceProfile(prof.text);
          api.edit((x) => {
            for (const it of items) {
              if (it.kind === 'jd') x.target.jd = { ...it.data, requirements: C.arr(it.data.requirements) };
              if (it.kind === 'cv' || it.kind === 'interview') x[it.slot === 'target' ? 'target' : 'general'][it.kind] = it.data;
              if (it.kind === 'cv' && it.slot === 'target') x.target.source = 'file';
            }
          }, 'undo');
        } catch (e) { s = unpack(before); history.length = depth; api.save(); throw e; }
        history.length = depth; history.push(before);
      },
      backup() {
        const parts = [Y.print(s.doc)], add = (x, slot) => { if (x) parts.push(Y.dump(slot ? { app_slot: slot, ...x } : x)); };
        add(s.general.cv, 'general'); add(s.general.interview, 'general');
        if (s.target.jd) add(M.toYamlShape(s.target.jd));
        add(s.target.cv, 'target'); add(s.target.interview, 'target');
        return parts.join('---\n');
      },
    };
    const kept = get(KEY);
    api.loadDemo();
    if (kept) { try { s = unpack(kept); s.mode = 'mine'; } catch { api.broken = kept; } }
    return api;
  }
  root.HK.store = { createStore, BLANK, KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HK.store;
})(typeof globalThis !== 'undefined' ? globalThis : this);
