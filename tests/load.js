// Loads the DOM-free engine modules into this Node process (same order as the HTML build).
const fs = require('fs'), path = require('path'), vm = require('vm');
const ORDER = require('../tools/modules.json');
module.exports = function load(filter) {
  for (const f of ORDER.core) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), { filename: f });
  return globalThis.EGP;
};
