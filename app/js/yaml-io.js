/* YAML in and out, reading scalars the way PyYAML does, because career.py reads the same files. */
(function (root) {
  'use strict';
  const Y = root.YAML;
  // The YAML 1.1 schema of the library reads "E1" (an education id) as a float. PyYAML does not.
  const EXP = /^[-+]?[0-9][0-9_]*\.[0-9_]*[eE][-+][0-9]+$|^\.[0-9][0-9_]*[eE][-+][0-9]+$/;
  const FLOAT = /^[-+]?[0-9][0-9_]*\.[0-9_]*$|^\.[0-9][0-9_]*$/;
  const customTags = (tags) => tags.filter((t) => t.tag !== 'tag:yaml.org,2002:merge').map((t) => {
    // It also reads a bare y or n as true or false.
    if (t.tag === 'tag:yaml.org,2002:bool' && t.test) return { ...t, test: t.test.test('yes') ? /^(?:[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/ : /^(?:[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/ };
    if (t.tag !== 'tag:yaml.org,2002:float' || !t.test) return t;
    if (t.format === 'EXP') return { ...t, test: EXP };
    if (t.format === 'TIME' || t.test.test('.inf')) return t;
    return { ...t, test: FLOAT };
  });
  const OPTIONS = { version: '1.1', customTags, merge: false };
  const PRINT = { lineWidth: 0, flowCollectionPadding: false };

  function plain(x) {
    if (x instanceof Date) return x.toISOString().slice(0, 10);
    if (Array.isArray(x)) return x.map(plain);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)]));
    return x;
  }
  /** The document keeps comments and layout, so an edited profile.yaml still carries the notes in it. */
  function parse(text) {
    const doc = Y.parseDocument(String(text), OPTIONS);
    if (doc.errors.length) throw new Error(`YAML 格式錯誤：${doc.errors[0].message.split('\n')[0]}`);
    return doc;
  }
  function parseAll(text) {
    const docs = Y.parseAllDocuments(String(text), OPTIONS);
    const all = Array.isArray(docs) ? docs : [];
    const bad = all.find((d) => d.errors.length);
    if (bad) throw new Error(`YAML 格式錯誤：${bad.errors[0].message.split('\n')[0]}`);
    return all;
  }
  const toJS = (doc) => plain(doc.toJS()) || {};
  const create = (data) => new Y.Document(data, OPTIONS);
  /** PyYAML gives a bare "=" or "<<" a special meaning, and the library leaves them unquoted. */
  function quote(node) {
    if (!node) return;
    if (Y.isScalar(node) && (node.value === '=' || node.value === '<<')) node.type = 'QUOTE_DOUBLE';
    else if (Y.isMap(node)) node.items.forEach((x) => quote(x.value));
    else if (Y.isSeq(node)) node.items.forEach(quote);
  }
  const print = (doc) => { quote(doc.contents); return doc.toString(PRINT); };
  const dump = (data) => print(create(data));

  root.HK.yaml = { parse, parseAll, toJS, create, print, dump, isMap: Y.isMap, isSeq: Y.isSeq, isScalar: Y.isScalar };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.HK.yaml;
})(typeof globalThis !== 'undefined' ? globalThis : this);
