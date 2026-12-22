/* Shared helpers: building elements, dialogs, formatting, and the current library of exams. */
'use strict';

/* All text goes in as text nodes, so nothing inside an imported file can run as code. */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined) continue;
    if (k.startsWith('aria-')) { el.setAttribute(k, v); continue; }   // these need the words true / false
    if (v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'open') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}
const $ = id => document.getElementById(id);
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
const paragraphs = text => String(text || '').split('\n').filter(Boolean).map(p => h('p', {}, p));
const letter = i => String.fromCharCode(65 + i);
const pct = v => v === null || v === undefined ? '–' : v + '%';
const link = (route, ...ids) => '#/' + [route, ...ids.map(encodeURIComponent)].join('/');
const go = (...parts) => { location.hash = link(...parts); };

function clock(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const p = n => String(n).padStart(2, '0');
  const hrs = Math.floor(sec / 3600), min = Math.floor(sec % 3600 / 60);
  return hrs ? hrs + ':' + p(min) + ':' + p(sec % 60) : min + ':' + p(sec % 60);
}
function duration(sec) {
  sec = Math.round(sec);
  const hrs = Math.floor(sec / 3600), min = Math.floor(sec % 3600 / 60), s = sec % 60;
  return [hrs && hrs + ' h', min && min + ' min', (s || !sec) && s + ' s'].filter(Boolean).join(' ');
}
const when = ms => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

let toastTimer;
function toast(message, strong) {
  const t = $('toast');
  t.textContent = message;
  t.className = 'show' + (strong ? ' strong' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, strong ? 8000 : 4000);
}

function ask(title, body, yes, no, danger) {
  return new Promise(resolve => {
    const d = h('dialog', { 'aria-labelledby': 'ask-title' },
      h('h2', { id: 'ask-title' }, title), h('div', {}, body),
      h('div', { class: 'row end' },
        h('button', { class: 'btn', onclick: () => d.close('no') }, no || 'Cancel'),
        h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => d.close('yes') }, yes)));
    d.addEventListener('close', () => { d.remove(); resolve(d.returnValue === 'yes'); });
    document.body.append(d);
    d.showModal();
  });
}

/* ---------- the library ---------- */
const App = { lib: null };
const prefs = () => Object.assign({ shuffleQuestions: true, shuffleOptions: true }, Store.get('prefs'));
const setPref = (k, v) => Store.set('prefs', Object.assign(prefs(), { [k]: v }));

function rebuild() {
  App.lib = ExamCore.buildLibrary(window.EXAM_FILES || [], Store.list('import:'), EXAM_CONFIG, Store.get('edits', {}));
}
/* Questions from a removed or replaced file stay readable in old attempts through the archive. */
function lookup(qid) {
  if (App.lib.bank.has(qid)) return App.lib.bank.get(qid);
  const old = Store.get('archive', {})[qid];
  if (!old) return { qid, text: 'This question is no longer available.', choose: 1, options: [], correct: null, explanation: '', topic: ExamCore.UNKNOWN, status: 'unverified', where: [] };
  const q = Object.assign({ where: [] }, JSON.parse(JSON.stringify(old)));
  if (!q.correct) ExamCore.applyEdit(q, Store.get('edits', {})[qid]);
  return q;
}
const settings = cert => ExamCore.settingsFor(cert, EXAM_CONFIG, Store.get('certSettings', {}));
const attempts = () => Store.list('attempt:');
const finished = () => attempts().filter(a => a.finishedAt);
const paused = () => attempts().filter(a => !a.finishedAt).sort((a, b) => b.savedAt - a.savedAt);
const marksOf = name => Store.get(name, {});
const isExtra = kind => kind === 'wrong' || kind === 'bookmarked';

function toggleBookmark(qid) {
  const b = Object.assign({}, marksOf('bookmarks'));
  if (b[qid]) delete b[qid]; else b[qid] = true;
  Store.set('bookmarks', b);
  return !!b[qid];
}

/* Everything a page needs to know about one exam, whether it comes from a file or is generated. */
function examInfo(id) {
  const [certId, kind] = id.split(':');
  const cert = App.lib.certs.get(certId);
  if (!cert) return null;
  const s = settings(cert);
  const certQids = [...new Set(cert.exams.flatMap(e => e.qids))];
  const keyed = certQids.filter(q => lookup(q).correct);
  const base = { id, certId, cert, kind, isDefault: s.isDefault };
  const perQuestion = (n, rule) => ({ total: n, seconds: Math.round(n * rule.minutesPerQuestion * 60), pass: rule.pass });
  if (kind === 'bank') return Object.assign(base, { name: 'Question Bank Exam', qids: keyed, limit: s.bank.questions }, perQuestion(Math.min(s.bank.questions, keyed.length), s.bank));
  if (kind === 'wrong') {
    const mine = new Set(certQids), q = ExamCore.wrongQids(finished(), lookup).filter(x => mine.has(x));
    return Object.assign(base, { name: 'Only my wrong questions', qids: q }, perQuestion(q.length, s.topic));
  }
  if (kind === 'bookmarked') {
    const b = marksOf('bookmarks'), q = certQids.filter(x => b[x]);
    return Object.assign(base, { name: 'Only bookmarked questions', qids: q }, perQuestion(q.length, s.topic));
  }
  const e = App.lib.exams.get(id);
  if (!e) return null;
  const rule = kind === 'practice' ? { total: new Set(e.qids).size, seconds: s.practice.minutes * 60, pass: s.practice.pass } : perQuestion(new Set(e.qids).size, s.topic);
  const weight = Object.entries(s.topicWeights).find(([t]) => ExamParser.normalise(t) === ExamParser.normalise(e.file.topic || ''));
  return Object.assign(base, {
    name: e.name, qids: e.qids, count: e.count, weight: weight ? weight[1] : null, expected: kind === 'practice' ? s.practice.questions : null,
    fileOrder: Object.fromEntries(e.file.questions.map(q => [q.qid, q.options.map(o => o.id)]))
  }, rule);
}

function certExams(cert) {
  const order = Object.keys(settings(cert).topicWeights).map(ExamParser.normalise);
  const rank = e => { const i = order.indexOf(ExamParser.normalise(e.file.topic || '')); return i < 0 ? 999 : i; };
  return {
    topic: cert.exams.filter(e => e.kind === 'topic').sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).map(e => e.id),
    practice: cert.exams.filter(e => e.kind === 'practice').sort((a, b) => (a.file.number || 999) - (b.file.number || 999) || a.name.localeCompare(b.name)).map(e => e.id),
    bank: [cert.id + ':bank']
  };
}

function examStats(id) {
  const done = finished().filter(a => a.examId === id).sort((a, b) => a.finishedAt - b.finishedAt);
  const scores = done.map(a => ExamCore.score(a, lookup).percent).filter(p => p !== null);
  return { attempts: done.length, best: scores.length ? Math.max(...scores) : null, last: scores.length ? scores[scores.length - 1] : null, active: paused().find(a => a.examId === id) };
}

const verdict = (r) => r.passed === null ? h('span', { class: 'tag' }, 'No score')
  : r.passed ? h('span', { class: 'tag good' }, '✓ Pass') : h('span', { class: 'tag bad' }, '✗ Fail');
const defaultTag = s => s.isDefault && h('a', { class: 'tag warn', href: link('settings') }, 'default, please check');
