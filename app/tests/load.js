/* Loads the browser scripts into Node, in the same order as index.html. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const APP = path.join(__dirname, '..');
vm.runInThisContext(`${fs.readFileSync(path.join(APP, 'vendor/yaml.min.js'), 'utf8')};globalThis.YAML=YAML;`);
for (const f of ['core', 'yaml-io', 'draft', 'match']) require(path.join(APP, 'js', `${f}.js`));
const read = (f) => fs.readFileSync(path.join(APP, f), 'utf8');
const demo = (f) => HK.yaml.toJS(HK.yaml.parse(read(`demo/${f}`)));
module.exports = { ...HK, APP, read, demo, clone: (x) => JSON.parse(JSON.stringify(x)) };
