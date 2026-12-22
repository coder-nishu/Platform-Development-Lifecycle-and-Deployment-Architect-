/* Optional. Rebuilds data/questions.js from the .md files next to the website folder.
   You do not need this to use the site: the Import files button does the same job.
   Run with:  node website/tools/build-questions.js   (it only reads the .md files) */
const fs = require('fs'), path = require('path');
const P = require('../js/parser.js'), C = require('../js/core.js'), config = require('../data/config.js');
const site = path.resolve(__dirname, '..'), root = path.dirname(site);

const files = [];
for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
  if (!dir.isDirectory() || path.join(root, dir.name) === site) continue;
  for (const f of fs.readdirSync(path.join(root, dir.name)).filter(f => /\.md$/i.test(f)).sort()) {
    const parsed = P.parse(fs.readFileSync(path.join(root, dir.name, f), 'utf8'), f);
    if (parsed.questions.length) files.push(parsed);
    else console.warn('No questions found, skipped: ' + f);
  }
}
fs.writeFileSync(path.join(site, 'data', 'questions.js'),
  '/* Made from the .md files by tools/build-questions.js. */\nvar EXAM_FILES = ' + JSON.stringify(files, null, 1) + ';\n');

const lib = C.buildLibrary(files, [], config, {});
console.table([...lib.exams.values()].map(e => Object.assign({ exam: e.name, type: e.kind }, e.count)));
console.log('Different questions:', lib.bank.size, ' still without a key:', [...lib.bank.values()].filter(q => !q.correct).length);
if (module) module.exports = { files, lib };
