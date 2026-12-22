/* Every page except the exam screen, plus the router. */
'use strict';

const KINDS = { topic: 'Topic Exam', practice: 'Practice Exam', bank: 'Question Bank', wrong: 'Extra practice', bookmarked: 'Extra practice' };
const pageHead = (title, sub, ...extra) => h('div', { class: 'head' }, h('h1', {}, title), sub && h('p', { class: 'muted' }, sub), extra);
const certName = id => { const c = App.lib.certs.get(id); return c ? c.name : id; };
const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {},
  h('thead', {}, h('tr', {}, heads.map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))))));

/* ---------- 1. dashboard ---------- */
function dashboard() {
  const certs = [...App.lib.certs.values()];
  if (!certs.length) return [pageHead('Dashboard'), h('p', {}, 'There are no exams yet. '), h('a', { class: 'btn primary', href: link('import') }, 'Import files')];
  const recent = finished().sort((a, b) => b.finishedAt - a.finishedAt);
  return [pageHead('Dashboard'),
    h('div', { class: 'cards' }, certs.map(cert => {
      const ids = Object.values(certExams(cert)).flat();
      const tried = ids.filter(id => examStats(id).attempts).length;
      const scores = recent.filter(a => ids.includes(a.examId)).map(a => ExamCore.score(a, lookup).percent).filter(p => p !== null);
      const mean = scores.length ? Math.round(scores.reduce((x, y) => x + y, 0) / scores.length) : null;
      const resume = paused().filter(a => a.certId === cert.id);
      return h('section', { class: 'card' },
        h('h2', {}, h('a', { href: link('cert', cert.id) }, cert.name)), defaultTag(settings(cert)),
        h('dl', { class: 'facts' },
          h('div', {}, h('dt', {}, 'Exams attempted'), h('dd', {}, tried + ' of ' + ids.length)),
          h('div', {}, h('dt', {}, 'Average score'), h('dd', {}, pct(mean)))),
        h('progress', { max: ids.length, value: tried, 'aria-label': 'Exams attempted' }),
        resume.map(a => h('div', { class: 'row between paused' },
          h('span', {}, h('strong', {}, a.examName), ' paused at question ' + (a.current + 1) + ' of ' + a.items.length + (a.mode === 'exam' ? ', ' + clock(a.secondsLeft) + ' left' : ', study mode')),
          h('button', { class: 'btn primary', onclick: () => Exam.begin(a) }, 'Resume'))),
        h('a', { class: 'btn' + (resume.length ? '' : ' primary'), href: link('cert', cert.id) }, 'See all exams'));
    })),
    h('h2', {}, 'Recent attempts'),
    recent.length ? attemptTable(recent.slice(0, 8)) : h('p', { class: 'muted' }, 'Finished exams will be listed here.')];
}

function attemptTable(list) {
  return table(['Exam', 'Finished', 'Mode', 'Score', 'Result', 'Time', ''], list.map(a => {
    const r = ExamCore.score(a, lookup);
    return [h('a', { href: link('results', a.id) }, a.examName), when(a.finishedAt), a.mode === 'exam' ? 'Exam' : 'Study',
      pct(r.percent) + (r.unverified ? ' (' + r.scored + ' of ' + r.total + ' scored)' : ''), verdict(r), duration(a.secondsUsed), h('a', { href: link('review', a.id) }, 'Review')];
  }));
}

/* ---------- 2. certification ---------- */
function certPage(id) {
  const cert = App.lib.certs.get(id);
  if (!cert) return missing();
  const groups = certExams(cert), s = settings(cert);
  const row = examId => {
    const e = examInfo(examId), st = examStats(examId);
    return h('li', { class: 'examrow' },
      h('div', { class: 'grow' }, h('h3', {}, e.name),
        h('p', { class: 'muted' }, [plural(e.total, 'question'), e.total ? duration(e.seconds) : null, e.weight !== null && e.weight !== undefined ? e.weight + '% of the real exam' : null].filter(Boolean).join(' · ')),
        e.count && e.count.unverified > 0 && h('a', { class: 'tag warn', href: link('keys') }, plural(e.count.unverified, 'answer') + ' not verified')),
      h('dl', { class: 'mini' }, [['Best', pct(st.best)], ['Last', pct(st.last)], ['Attempts', st.attempts]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
      st.active ? h('button', { class: 'btn primary', onclick: () => Exam.begin(st.active) }, 'Resume')
        : h('a', { class: 'btn' + (e.total ? '' : ' off'), href: e.total ? link('start', examId) : null, 'aria-disabled': !e.total }, st.attempts ? 'Retake' : 'Start'));
  };
  const section = (title, ids, note) => [h('h2', {}, title), note && h('p', { class: 'muted' }, note),
    ids.length ? h('ul', { class: 'exams card' }, ids.map(row)) : h('p', { class: 'muted' }, 'None yet. Use Import files to add some.')];
  return [h('p', {}, h('a', { href: '#/' }, '← Dashboard')), pageHead(cert.name, null, defaultTag(s)),
    section('Topic Exams', groups.topic), section('Practice Exams', groups.practice),
    section('Question Bank Exam', groups.bank, 'A new random set each time, drawn from the ' + examInfo(groups.bank[0]).qids.length + ' different questions that have a valid answer key.'),
    section('Extra practice', [id + ':wrong', id + ':bookmarked'], 'A question leaves the wrong list once you answer it correctly. These do not change your average score.')];
}

/* ---------- 3. start ---------- */
function startPage(id) {
  const e = examInfo(id);
  if (!e || !e.total) return missing();
  const active = examStats(id).active, p = prefs();
  let mode = 'exam';
  const choice = (value, title, text) => h('label', { class: 'option' },
    h('input', { type: 'radio', name: 'mode', checked: value === mode, onchange: () => { mode = value; } }),
    h('span', { class: 'otext' }, h('strong', {}, title), h('br'), text));
  const toggle = (key, label) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: p[key], onchange: ev => setPref(key, ev.target.checked) }), label);
  const start = async () => {
    if (active) {
      if (!await ask('Start over?', h('p', {}, 'Your paused attempt at this exam will be deleted.'), 'Start over', 'Cancel', true)) return;
      Store.removeAttempt(active.id);
    }
    const now = prefs();
    const attempt = ExamCore.createAttempt({
      qids: e.qids, limit: e.limit, lookup, certId: e.certId, examId: id, examName: e.name, kind: e.kind, mode,
      seconds: e.seconds, pass: e.pass, fileOrder: e.fileOrder, shuffleQuestions: now.shuffleQuestions, shuffleOptions: now.shuffleOptions
    });
    const archive = Object.assign({}, Store.get('archive', {}));
    let grew = false;
    for (const { qid } of attempt.items) if (!archive[qid]) {
      const q = lookup(qid);
      archive[qid] = { qid, text: q.text, choose: q.choose, options: q.options, correct: q.status === 'valid' ? q.correct : null, explanation: q.status === 'manual' ? '' : q.explanation, topic: q.topic, detail: q.detail, status: q.status === 'valid' ? 'valid' : 'unverified', fixedOrder: q.fixedOrder };
      grew = true;
    }
    if (grew) Store.set('archive', archive);
    Store.saveAttempt(attempt);
    Exam.begin(attempt);
  };
  const unverified = e.qids.filter(q => !lookup(q).correct).length;
  return h('div', { class: 'narrow' }, h('p', {}, h('a', { href: link('cert', e.certId) }, '← ' + e.cert.name)),
    pageHead(e.name, null, defaultTag(e)),
    h('section', { class: 'card' },
      h('dl', { class: 'facts' }, [['Questions', e.total], ['Time', duration(e.seconds)], ['Pass mark', e.pass + '%']].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
      e.expected && e.expected !== e.total && h('p', { class: 'muted' }, 'A full practice exam has ' + e.expected + ' questions. This file has ' + e.total + '.'),
      unverified > 0 && h('p', { class: 'notice' }, plural(unverified, 'question') + ' without a valid answer key will not be scored. ', h('a', { href: link('keys') }, 'Set the answer key')),
      h('fieldset', {}, h('legend', {}, 'Mode'),
        choice('exam', 'Exam mode', 'Timed. No answers are shown until you submit.'),
        choice('study', 'Study mode', 'No timer. Check each answer and read the explanation as you go.')),
      h('fieldset', {}, h('legend', {}, 'Order'), toggle('shuffleQuestions', 'Shuffle questions'), toggle('shuffleOptions', 'Shuffle options')),
      h('div', { class: 'row' },
        active && h('button', { class: 'btn primary big', onclick: () => Exam.begin(active) }, 'Resume paused attempt'),
        h('button', { class: 'btn big' + (active ? '' : ' primary'), onclick: start }, active ? 'Start over' : 'Start'))));
}

/* ---------- 5. results ---------- */
function resultsPage(id) {
  const a = Store.get('attempt:' + id);
  if (!a || !a.finishedAt) return missing();
  const r = ExamCore.score(a, lookup), e = examInfo(a.examId), wrong = examInfo(a.certId + ':wrong');
  return [h('p', {}, h('a', { href: link('cert', a.certId) }, '← ' + certName(a.certId))),
    pageHead('Results: ' + a.examName, when(a.finishedAt) + ' · ' + (a.mode === 'exam' ? 'Exam mode' : 'Study mode') + (a.autoSubmitted ? ' · submitted automatically when time ran out' : '')),
    h('section', { class: 'card result' },
      h('div', {}, h('p', { class: 'score' }, pct(r.percent)), h('p', {}, verdict(r), ' Pass mark ' + a.pass + '%'),
        h('p', { class: 'muted' }, r.scored + ' of ' + r.total + ' questions scored')),
      h('dl', { class: 'facts' }, [['✓ Correct', r.correct], ['✗ Wrong', r.wrong], ['○ Unanswered', r.unanswered], ['? Unverified', r.unverified], ['Time taken', duration(a.secondsUsed)]]
        .map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
    h('div', { class: 'row' }, h('a', { class: 'btn primary', href: link('review', id) }, 'Review answers'),
      e && e.total > 0 && h('a', { class: 'btn', href: link('start', a.examId) }, 'Retake'),
      wrong && wrong.total > 0 && h('a', { class: 'btn', href: link('start', a.certId + ':wrong') }, 'Practise my ' + plural(wrong.total, 'wrong question'))),
    h('h2', {}, 'Score by topic'), h('p', { class: 'muted' }, 'Weakest topic first.'),
    h('section', { class: 'card' }, h('ul', { class: 'topics' }, r.topics.map(t => h('li', {},
      h('span', {}, t.name), h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { style: 'width:' + (t.percent || 0) + '%' })),
      h('span', { class: 'num' }, t.scored ? pct(t.percent) + ' (' + t.correct + ' of ' + t.scored + ')' : 'Not scored'))))),
    h('p', { class: 'muted small' }, 'Scores use the current answer key, so setting a missing key also updates past results.')];
}

/* ---------- 6. review ---------- */
function reviewPage(id) {
  const a = Store.get('attempt:' + id);
  if (!a || !a.finishedAt) return missing();
  const r = ExamCore.score(a, lookup);
  const tests = {
    All: () => true, Wrong: q => r.byQid[q] === 'wrong', Correct: q => r.byQid[q] === 'correct', Unanswered: q => !(a.answers[q] || []).length,
    Marked: q => a.marked[q], Bookmarked: q => marksOf('bookmarks')[q], Unverified: q => r.byQid[q] === 'unverified'
  };
  const tags = { correct: ['good', '✓ Correct'], wrong: ['bad', '✗ Wrong'], unanswered: ['', '○ Unanswered'], unverified: ['warn', '? Answer not verified'] };
  const cards = a.items.map(({ qid, order }, i) => {
    const q = lookup(qid), chosen = a.answers[qid] || [], [cls, words] = tags[r.byQid[qid]];
    const book = h('button', { class: 'btn toggle', onclick: () => { paintBook(toggleBookmark(qid)); paint(); } });
    const paintBook = on => { book.textContent = on ? '★ Bookmarked' : '☆ Bookmark'; book.setAttribute('aria-pressed', on); };
    paintBook(!!marksOf('bookmarks')[qid]);
    const el = h('article', { class: 'card reviewed' },
      h('div', { class: 'row between' }, h('h2', { class: 'count' }, 'Question ' + (i + 1) + ' of ' + a.items.length),
        h('span', { class: 'row' }, a.marked[qid] && h('span', { class: 'tag' }, '⚑ Marked'), h('span', { class: 'tag ' + cls }, words))),
      h('div', { class: 'qtext' }, paragraphs(q.text)),
      h('ul', { class: 'options' }, order.map((oid, n) => {
        const o = q.options.find(x => x.id === oid);
        const li = h('li', { class: 'option still' + (chosen.includes(oid) ? ' selected' : '') }, h('span', { class: 'letter' }, letter(n)), h('span', { class: 'otext' }, o ? o.text : ''), h('span', { class: 'otag' }));
        judge(li, q, oid, chosen.includes(oid));
        return li;
      })),
      !chosen.length && h('p', { class: 'muted' }, 'You did not answer this question.'), explain(q),
      h('label', { class: 'note' }, 'My note', h('textarea', { rows: 2, value: marksOf('notes')[qid] || '', placeholder: 'Saved as you type', oninput: ev => saveNote(qid, ev.target.value) })), book);
    return { qid, el };
  });
  let filter = 'All';
  const list = h('div', {}), bar = h('div', { class: 'row filters', role: 'group', 'aria-label': 'Filter questions' });
  const paint = () => {
    bar.replaceChildren(...Object.keys(tests).map(f => h('button', { class: 'btn toggle', 'aria-pressed': f === filter, onclick: () => { filter = f; paint(); bar.children[Object.keys(tests).indexOf(f)].focus(); } }, f + ' ' + cards.filter(c => tests[f](c.qid)).length)));
    const shown = cards.filter(c => tests[filter](c.qid)).map(c => c.el);
    if (shown.length !== list.children.length || shown.some((el, i) => el !== list.children[i])) list.replaceChildren(...shown);
    if (!shown.length) list.replaceChildren(h('p', { class: 'muted' }, 'No questions match this filter.'));
  };
  paint();
  return h('div', { class: 'reading' }, h('p', {}, h('a', { href: link('results', id) }, '← Results')), pageHead('Review: ' + a.examName, when(a.finishedAt)), bar, list);
}
function saveNote(qid, text) {
  const n = Object.assign({}, marksOf('notes'));
  if (text.trim()) n[qid] = text; else delete n[qid];
  Store.set('notes', n);
}

/* ---------- 7. history ---------- */
function historyPage() {
  const done = finished().sort((a, b) => b.finishedAt - a.finishedAt);
  if (!done.length) return [pageHead('History'), h('p', { class: 'muted' }, 'Finished exams will be listed here, with a score trend for each exam.')];
  const groups = new Map();
  for (const a of done.slice().reverse()) { if (!groups.has(a.examId)) groups.set(a.examId, []); groups.get(a.examId).push(a); }
  return [pageHead('History', plural(done.length, 'attempt')),
    h('h2', {}, 'Score trend by exam'), h('p', { class: 'muted' }, 'The dashed line is the pass mark.'),
    h('div', { class: 'cards' }, [...groups.values()].map(list => h('section', { class: 'card' }, h('h3', {}, list[0].examName),
      App.lib.certs.size > 1 && h('p', { class: 'muted small' }, certName(list[0].certId)), trend(list)))),
    h('h2', {}, 'All attempts'), attemptTable(done)];
}

function trend(list) {
  const pts = list.map(a => ({ a, p: ExamCore.score(a, lookup).percent })).filter(x => x.p !== null).slice(-20);
  if (!pts.length) return h('p', { class: 'muted' }, 'No scored questions yet.');
  const W = 340, H = 150, L = 38, R = 44, T = 12, B = 24, pass = list[list.length - 1].pass;
  const x = i => pts.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (pts.length - 1), y = p => T + (100 - p) * (H - T - B) / 100;
  const s = (tag, attrs, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
  const latest = pts[pts.length - 1];
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'trend', role: 'img', 'aria-label': 'Scores in order: ' + pts.map(q => q.p + '%').join(', ') + '. Pass mark ' + pass + '%.' });
  const tip = h('p', { class: 'muted small tip' }, 'Latest: ' + latest.p + '%, ' + when(latest.a.finishedAt));
  for (const v of [0, 50, 100]) svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'gridline' }), s('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, v + '%'));
  svg.append(s('line', { x1: L, x2: W - R, y1: y(pass), y2: y(pass), class: 'passline' }), s('polyline', { points: pts.map((q, i) => x(i) + ',' + y(q.p)).join(' '), class: 'line' }));
  pts.forEach((q, i) => {
    const words = q.p + '%, ' + when(q.a.finishedAt) + (q.a.mode === 'study' ? ', study mode' : '');
    const hit = s('circle', { cx: x(i), cy: y(q.p), r: 14, class: 'hit' });
    hit.append(s('title', {}, words));
    hit.addEventListener('mouseenter', () => { tip.textContent = words; });
    svg.append(s('circle', { cx: x(i), cy: y(q.p), r: 4.5, class: 'dot' }), hit);
  });
  svg.append(s('text', { x: x(pts.length - 1) + 9, y: y(latest.p) + 4, class: 'value' }, latest.p + '%'), s('text', { x: L, y: H - 6 }, 'Oldest'), s('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, 'Latest'));
  return h('div', {}, svg, tip);
}

/* ---------- answer key ---------- */
function keysPage() {
  const all = [...App.lib.bank.values()], edits = Store.get('edits', {});
  const open = all.filter(q => q.status === 'unverified'), mine = all.filter(q => q.status === 'manual');
  const clash = all.filter(q => q.conflict), beaten = all.filter(q => q.editDiffers);
  const place = q => q.where.map(w => w.exam + ', question ' + w.n).join(' · ');
  const editor = q => {
    const old = edits[q.qid], chosen = new Set(old && q.status === 'manual' ? old.correct : []);
    const need = App.lib.bank.get(q.qid).status === 'manual' && !ExamParser.chooseCount(q.text) ? null : q.choose;
    const note = h('textarea', { rows: 3, value: old ? old.explanation : '' }), message = h('p', { class: 'hint', role: 'status' }, need ? 'Select ' + need : 'Select every correct option');
    const type = need === 1 ? 'radio' : 'checkbox';
    return h('article', { class: 'card reviewed' }, h('p', { class: 'muted' }, place(q)), h('div', { class: 'qtext' }, paragraphs(q.text)), message,
      h('div', { class: 'options' }, q.options.map((o, i) => h('label', { class: 'option' },
        h('input', { type, name: 'key-' + q.qid, checked: chosen.has(o.id), onchange: ev => { if (type === 'radio') chosen.clear(); if (ev.target.checked) chosen.add(o.id); else chosen.delete(o.id); } }),
        h('span', { class: 'letter' }, letter(i)), h('span', { class: 'otext' }, o.text)))),
      h('label', { class: 'note' }, 'Explanation (optional)', note),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => {
          if (!chosen.size || (need && chosen.size !== need)) { message.textContent = need ? 'This question needs exactly ' + need + ' correct. You selected ' + chosen.size + '.' : 'Select at least one correct option.'; message.classList.add('error'); return; }
          saveEdit(q.qid, { correct: [...chosen], explanation: note.value.trim(), at: Date.now() }); toast('Answer key saved.');
        } }, 'Save answer key'),
        q.status === 'manual' && h('button', { class: 'btn', onclick: () => { saveEdit(q.qid, null); toast('Your answer key was removed.'); } }, 'Remove my key')));
  };
  return h('div', { class: 'reading' }, pageHead('Answer key', 'Questions whose file has no valid answer, and no matching copy in another file. They stay out of your score until you set the answer.'),
    h('h2', {}, 'Not verified (' + open.length + ')'),
    open.length ? open.map(editor) : h('p', { class: 'card' }, '✓ Every question has a valid answer key.'),
    mine.length > 0 && [h('h2', {}, 'Set by you (' + mine.length + ')'), mine.map(editor)],
    beaten.length > 0 && [h('h2', {}, 'Your key was replaced (' + beaten.length + ')'), h('p', { class: 'muted' }, 'A file with a valid key now covers these, and it disagrees with what you set. The file’s answer is used.'), h('ul', { class: 'card' }, beaten.map(q => h('li', {}, place(q))))],
    clash.length > 0 && [h('h2', {}, 'Files disagree (' + clash.length + ')'), h('p', { class: 'muted' }, 'Two files give different valid answers. The first one found is used, so check these yourself.'), h('ul', { class: 'card' }, clash.map(q => h('li', {}, place(q))))]);
}
function saveEdit(qid, edit) {
  const e = Object.assign({}, Store.get('edits', {}));
  if (edit) e[qid] = edit; else delete e[qid];
  Store.set('edits', e); rebuild(); render(true);
}

/* ---------- import ---------- */
async function importFiles(fileList) {
  const report = [];
  for (const f of fileList) {
    const name = f.name.replace(/^k2u-/i, '');
    if (!/\.md$/i.test(f.name)) { report.push({ name, note: 'Skipped: not an .md file' }); continue; }
    let file;
    try { file = ExamParser.parse(await f.text(), f.name); } catch (e) { report.push({ name, note: 'Could not be read' }); continue; }
    if (!file.questions.length || !file.questions.some(q => q.options.length)) { report.push({ name, note: 'Skipped: no questions found' }); continue; }
    const { id, action } = ExamCore.placeImport(file, App.lib, EXAM_CONFIG);
    if (action !== 'kept') { await Store.set('import:' + id, file); rebuild(); }
    report.push({ name, id, found: file.questions.length, action });
  }
  for (const r of report) if (r.id) { const e = App.lib.exams.get(r.id); r.exam = e; }   // counts after all files are in
  return report;
}

let lastReport = null;
function importPage() {
  const take = async files => { if (files.length) { lastReport = await importFiles([...files]); render(true); } };
  const input = h('input', { type: 'file', accept: '.md', multiple: true, class: 'hidden-input', onchange: ev => take(ev.target.files) });
  const drop = h('label', { class: 'drop card', ondragover: ev => { ev.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: ev => { ev.preventDefault(); take(ev.dataTransfer.files); } },
    input, h('span', { class: 'btn primary big' }, 'Choose .md files'), h('span', { class: 'muted' }, 'or drop them here. The files are read on this computer and never uploaded.'));
  const words = { added: 'Added', updated: 'Updated the existing exam', kept: 'Not used: the version you have contains more valid answers' };
  const mine = Object.entries(Store.all()).filter(([k]) => k.startsWith('import:'));
  return [pageHead('Import files', 'Add new exams, or re-import an exam that has been exported again with better answers.'), drop,
    lastReport && [h('h2', {}, 'Import report'), table(['File', 'Certification', 'Type', 'Questions', 'Valid keys', 'Recovered', 'Set by you', 'Unverified', 'Result'], lastReport.map(r => {
      if (!r.exam) return [r.name, '', '', '', '', '', '', '', r.note];
      const c = r.exam.count, bad = c.declared !== null && c.declared !== c.found && r.action !== 'kept';
      return [r.name, h('a', { href: link('cert', r.exam.certId) }, certName(r.exam.certId)), KINDS[r.exam.kind], r.found, c.valid, c.recovered, c.manual, c.unverified,
        words[r.action] + (bad ? '. Check: the file says ' + c.declared + ' questions but ' + c.found + ' were found' : '')];
    }))],
    mine.length > 0 && [h('h2', {}, 'Files you imported'), h('ul', { class: 'exams card' }, mine.map(([key, f]) => h('li', { class: 'examrow' },
      h('div', { class: 'grow' }, h('strong', {}, f.name), h('p', { class: 'muted small' }, f.fileName)),
      h('button', { class: 'btn', onclick: async () => {
        if (!await ask('Remove this file?', h('p', {}, f.name + ' will be removed from the site. Past attempts stay in your history.'), 'Remove', 'Cancel', true)) return;
        Store.del(key); lastReport = null; rebuild(); render(true);
      } }, 'Remove'))))]];
}

/* ---------- settings ---------- */
function settingsPage() {
  const p = prefs(), theme = Store.local.get('msep.theme') || '';
  const sw = (key, label) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: p[key], onchange: ev => setPref(key, ev.target.checked) }), label);
  return h('div', { class: 'reading' }, pageHead('Settings'),
    h('section', { class: 'card' }, h('h2', {}, 'General'),
      h('label', { class: 'field' }, 'Appearance', h('select', { onchange: ev => setTheme(ev.target.value) }, [['', 'Same as my computer'], ['light', 'Light'], ['dark', 'Dark']].map(([v, t]) => h('option', { value: v, selected: v === theme }, t)))),
      sw('shuffleQuestions', 'Shuffle questions'), sw('shuffleOptions', 'Shuffle options')),
    [...App.lib.certs.values()].map(certForm),
    h('section', { class: 'card' }, h('h2', {}, 'Backup'),
      h('p', {}, 'The backup file holds your attempts, bookmarks, notes, answer keys, imported exams and settings.'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: exportBackup }, 'Export backup'),
        h('label', { class: 'btn' }, 'Import backup', h('input', { type: 'file', accept: '.json,application/json', class: 'hidden-input', onchange: ev => { if (ev.target.files[0]) importBackup(ev.target.files[0]); ev.target.value = ''; } })))),
    h('section', { class: 'card' }, h('h2', {}, 'Reset'),
      h('p', {}, 'Export a backup first if you might want this back.'),
      h('div', { class: 'row' }, h('button', { class: 'btn danger', onclick: () => reset(false) }, 'Reset progress'), h('button', { class: 'btn danger', onclick: () => reset(true) }, 'Reset everything'))));
}

function certForm(cert) {
  const s = settings(cert), saved = Store.get('certSettings', {});
  const inputs = [];
  const num = (label, obj, key, min, max, stepBy) => {
    const i = h('input', { type: 'number', min, max, step: stepBy || 1, value: obj[key] === undefined ? '' : obj[key], required: true });
    inputs.push(() => { obj[key] = Number(i.value); });
    return h('label', { class: 'field' }, label, i);
  };
  const topics = [...new Set(Object.keys(s.topicWeights).concat(cert.exams.filter(e => e.kind === 'topic').map(e => e.file.topic)))];
  const weights = topics.map(t => {
    const i = h('input', { type: 'number', min: 0, max: 100, step: 'any', value: s.topicWeights[t] === undefined ? '' : s.topicWeights[t], oninput: total });
    return { t, i, el: h('label', { class: 'field' }, t + ' %', i) };
  });
  const sum = h('p', { class: 'muted' });
  function total() { const n = weights.reduce((x, w) => x + Number(w.i.value || 0), 0); sum.textContent = 'Total: ' + Math.round(n * 100) / 100 + '%' + (n && Math.abs(n - 100) > 0.01 ? '. The weights should add up to 100%.' : ''); }
  if (weights.length) total();
  return h('form', { class: 'card', onsubmit: ev => {
    ev.preventDefault();
    inputs.forEach(f => f());
    s.topicWeights = Object.fromEntries(weights.filter(w => w.i.value !== '').map(w => [w.t, Number(w.i.value)]));
    Store.set('certSettings', Object.assign({}, saved, { [cert.id]: { practice: s.practice, topic: s.topic, bank: s.bank, topicWeights: s.topicWeights } }));
    toast('Settings saved. They apply to new attempts.'); render(true);
  } }, h('h2', {}, cert.name), s.isDefault && h('span', { class: 'tag warn' }, 'default, please check'),
    h('h3', {}, 'Practice exams'), h('div', { class: 'fields' }, num('Questions', s.practice, 'questions', 1, 500), num('Minutes', s.practice, 'minutes', 1, 600, 'any'), num('Pass mark %', s.practice, 'pass', 1, 100, 'any')),
    h('h3', {}, 'Topic exams and extra practice'), h('div', { class: 'fields' }, num('Minutes per question', s.topic, 'minutesPerQuestion', 0.1, 60, 'any'), num('Pass mark %', s.topic, 'pass', 1, 100, 'any')),
    h('h3', {}, 'Question bank'), h('div', { class: 'fields' }, num('Questions', s.bank, 'questions', 1, 500), num('Minutes per question', s.bank, 'minutesPerQuestion', 0.1, 60, 'any'), num('Pass mark %', s.bank, 'pass', 1, 100, 'any')),
    weights.length > 0 && [h('h3', {}, 'Topic weights'), h('div', { class: 'fields' }, weights.map(w => w.el)), sum],
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save settings'),
      saved[cert.id] && h('button', { class: 'btn', type: 'button', onclick: () => { const c = Object.assign({}, saved); delete c[cert.id]; Store.set('certSettings', c); toast('Using the config file values.'); render(true); } }, 'Use the config file values')));
}

function setTheme(v) {
  if (v) { Store.local.set('msep.theme', v); document.documentElement.dataset.theme = v; }
  else { Store.local.del('msep.theme'); delete document.documentElement.dataset.theme; }
}

const BACKUP = 'my-salesforce-exam-prep';
function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: BACKUP, version: 1, exportedAt: new Date().toISOString(), data: Store.all() })], { type: 'application/json' });
  const d = new Date(), a = h('a', { href: URL.createObjectURL(blob), download: BACKUP + '-backup-' + [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-') + '.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('Backup saved to your downloads folder.');
}
async function importBackup(file) {
  let b;
  try { b = JSON.parse(await file.text()); } catch (e) { b = null; }
  if (!b || b.app !== BACKUP || !b.data || typeof b.data !== 'object') return toast('That is not a backup file from this site. Nothing was changed.', true);
  const n = Object.keys(b.data).filter(k => k.startsWith('attempt:')).length;
  if (!await ask('Restore this backup?', h('p', {}, 'It was made on ' + when(Date.parse(b.exportedAt)) + ' and holds ' + plural(n, 'attempt') + '. It replaces everything saved in this browser now.'), 'Restore', 'Cancel', true)) return;
  const before = Store.all();
  try { await Store.replaceAll(b.data); rebuild(); dashboard(); historyPage(); settingsPage(); }
  catch (e) { await Store.replaceAll(before); rebuild(); render(); return toast('The backup is damaged. Your data was not changed.', true); }
  render(true); toast('Backup restored.');
}
async function reset(everything) {
  const what = everything ? 'This deletes all attempts, bookmarks, notes, answer keys you set, imported exams and settings.' : 'This deletes all attempts, bookmarks and notes. Answer keys you set, imported exams and settings stay.';
  if (!await ask(everything ? 'Reset everything?' : 'Reset progress?', h('p', {}, what + ' It cannot be undone.'), everything ? 'Reset everything' : 'Reset progress', 'Cancel', true)) return;
  const keep = everything ? {} : Object.fromEntries(Object.entries(Store.all()).filter(([k]) => !/^(attempt:|bookmarks$|notes$|archive$)/.test(k)));
  await Store.replaceAll(keep);
  if (everything) setTheme('');
  lastReport = null; rebuild(); render(true); toast('Reset done.');
}

/* ---------- frame and router ---------- */
const missing = () => [pageHead('Not found', 'This page or exam does not exist any more.'), h('a', { class: 'btn primary', href: '#/' }, 'Go to the dashboard')];
const ROUTES = { '': dashboard, cert: certPage, start: startPage, results: resultsPage, review: reviewPage, history: historyPage, keys: keysPage, import: importPage, settings: settingsPage };

function frame(route) {
  const open = [...App.lib.bank.values()].filter(q => q.status === 'unverified').length;
  const nav = (r, label) => h('a', { href: link(r), 'aria-current': r === route ? 'page' : null }, label);
  $('top').replaceChildren(h('a', { class: 'brand', href: '#/' }, EXAM_CONFIG.siteName),
    h('nav', { 'aria-label': 'Main' }, nav('', 'Dashboard'), nav('history', 'History'), nav('keys', 'Answer key' + (open ? ' (' + open + ')' : '')), nav('settings', 'Settings'), h('a', { class: 'btn', href: link('import') }, 'Import files')));
}
function render(stay) {
  const [route, ...ids] = location.hash.replace(/^#\/?/, '').split('/').map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } });
  Exam.leave();
  document.body.classList.remove('in-exam');
  if (route !== 'import') lastReport = null;
  frame(route);
  if (route === 'exam') return Exam.open(ids[0]);
  const main = $('main');
  main.replaceChildren();
  add(main, [(ROUTES[route] || missing)(...ids)]);
  const title = main.querySelector('h1');
  document.title = (title ? title.textContent + ' · ' : '') + EXAM_CONFIG.siteName;
  if (stay !== true) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

$('skip').addEventListener('click', e => { e.preventDefault(); $('main').focus(); });
addEventListener('hashchange', render);
Store.init(() => toast('Your browser could not save your progress. Free some space or export a backup.', true)).then(() => { rebuild(); render(); });
