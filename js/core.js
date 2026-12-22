/* Exam rules with no screen code: answer keys, grouping, building an attempt, scoring. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./parser.js'));
  else root.ExamCore = factory(root.ExamParser);
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';

  const UNKNOWN = 'Topic unknown';

  /* ---------- answer keys ---------- */

  /* A key counts only if it has exactly N correct options and does not simply mark everything. */
  function ownKey(q) {
    const marked = q.options.filter(o => o.marked).map(o => o.id);
    if (!q.choose || marked.length !== q.choose || marked.length === q.options.length) return null;
    return marked;
  }

  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

  function mentionsLetters(text) {
    return /\b(?:options?|answers?|choices?|statements?)\s*\(?[A-H]\b/i.test(text.replace(/\b(options?|answers?|choices?|statements?)\s+a\s/g, '$1 _ ')) ||
      /\([A-H]\)/.test(text) || /(?:^|[.\n]\s*)[B-H]\s+(?:is|and|are)\b/.test(text) || /\b[A-H]\s*(?:,|and|or|&)\s*[B-H]\b/.test(text);
  }

  /* ---------- certifications ---------- */

  const canonical = s => P.slug(s)
    .replace(/-(practice-exams?|certification|exams?)$/, '')
    .replace(/^(salesforce-)?(certified-)?(platform-)?/, '');

  function certOf(file, config) {
    const keys = [file.certName, file.course].filter(Boolean).map(canonical);
    for (const c of config.certifications) {
      const wanted = [c.name].concat(c.match || []).map(canonical);
      if (keys.some(k => wanted.includes(k))) return { id: c.id, name: c.name, configured: true };
    }
    const known = canonical(file.course || file.certName) || 'other';
    return { id: known, name: file.certName, configured: false };
  }

  function examId(file, certId) {
    const tail = file.kind === 'practice' ? (file.number || P.slug(file.name)) : P.slug(file.topic || file.name);
    return certId + ':' + file.kind + ':' + tail + (file.variant ? '-v' + file.variant : '');
  }

  /* Decides what an imported file is: a new exam, a newer version of one, or a worse copy to ignore. */
  function placeImport(file, lib, config) {
    const cert = certOf(file, config), base = examId(file, cert.id);
    const family = [...lib.exams.values()].filter(e => e.id === base || e.id.startsWith(base + '-v'));
    const qids = new Set(file.questions.map(q => q.qid));
    const same = family.find(e => e.file.questions.some(q => qids.has(q.qid)));
    if (same) {
      if (same.file.variant) { file.variant = same.file.variant; file.name = same.file.name; }
      return { id: same.id, action: validCount(file) >= validCount(same.file) ? 'updated' : 'kept' };
    }
    if (family.length) {                       // same title, but entirely different questions
      file.variant = Math.max(...family.map(e => e.file.variant || 1)) + 1;
      file.name += ' (' + file.variant + ')';
    }
    return { id: examId(file, cert.id), action: 'added' };
  }

  const validCount = file => file.questions.filter(q => ownKey(q)).length;

  /* ---------- library: everything the site knows, rebuilt whenever files or keys change ---------- */

  function buildLibrary(bundled, imported, config, edits) {
    edits = edits || {};
    const certs = new Map(), exams = new Map(), spare = [];

    for (const file of bundled.concat(imported)) {
      const cert = certOf(file, config);
      if (!certs.has(cert.id)) certs.set(cert.id, Object.assign({ exams: [] }, cert));
      const id = examId(file, cert.id);
      const old = exams.get(id);
      const next = { id, certId: cert.id, file, kind: file.kind, name: file.name };
      if (!old) exams.set(id, next);
      else if (validCount(file) >= validCount(old.file)) { spare.push(old.file); exams.set(id, next); }
      else spare.push(file);
    }

    const active = [...exams.values()].map(e => e.file);
    const copies = new Map();
    active.concat(spare).forEach((file, i) => {
      for (const q of file.questions) {
        if (!copies.has(q.qid)) copies.set(q.qid, []);
        copies.get(q.qid).push({ q, file, active: i < active.length, key: ownKey(q) });
      }
    });

    const bank = new Map();
    for (const [qid, list] of copies) {
      const keyed = list.filter(c => c.key);
      const src = keyed.find(c => c.active) || keyed[0];
      const base = (src || list[0]).q;
      const topicCopy = list.find(c => c.q.objective) || list.find(c => c.file.kind === 'topic');
      const edit = edits[qid];
      const r = {
        qid, text: base.text, choose: base.choose,
        options: base.options.map(o => ({ id: o.id, text: o.text })),
        correct: null, explanation: base.explanation, status: 'unverified',
        topic: topicCopy ? (topicCopy.q.objective || topicCopy.file.topic) : UNKNOWN,
        detail: (list.find(c => c.q.detail) || { q: {} }).q.detail || '',
        where: list.filter(c => c.active).map(c => ({ exam: c.file.name, n: c.q.n })),
        conflict: keyed.some(c => !sameSet(c.key, src.key)), editDiffers: false
      };
      if (src) {
        r.correct = src.key; r.status = 'valid'; r.keyFrom = src.file;
        if (!r.explanation) r.explanation = (keyed.find(c => c.q.explanation) || { q: {} }).q.explanation || '';
        r.editDiffers = !!edit && !sameSet(edit.correct, src.key);
      } else applyEdit(r, edit);
      r.fixedOrder = mentionsLetters(r.explanation || '');
      bank.set(qid, r);
    }

    for (const e of exams.values()) {
      e.qids = e.file.questions.map(q => q.qid);
      const count = { found: e.qids.length, declared: e.file.total, valid: 0, recovered: 0, manual: 0, unverified: 0 };
      for (const q of e.file.questions) {
        const r = bank.get(q.qid);
        if (ownKey(q)) count.valid++;
        else if (r.status === 'valid') count.recovered++;
        else count[r.status]++;
      }
      e.count = count;
      certs.get(e.certId).exams.push(e);
    }
    return { certs, exams, bank };
  }

  function applyEdit(r, edit) {
    if (!edit || !edit.correct.length || !edit.correct.every(id => r.options.some(o => o.id === id))) return;
    if (r.choose && edit.correct.length !== r.choose) return;
    r.correct = edit.correct.slice();
    if (!r.choose) r.choose = edit.correct.length;
    if (edit.explanation) r.explanation = edit.explanation;
    r.status = 'manual';
  }

  /* ---------- attempts ---------- */

  function shuffled(list, random) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* The drawn order is stored in the attempt, so resuming always shows the same order. */
  function createAttempt(o) {
    const random = o.random || Math.random;
    let qids = [...new Set(o.qids)];
    if (o.shuffleQuestions || o.limit) qids = shuffled(qids, random);
    if (o.limit) qids = qids.slice(0, o.limit);
    const items = qids.map(qid => {
      const q = o.lookup(qid);
      /* Unshuffled means the order of the exam's own file, unless the explanation names letters. */
      const own = o.fileOrder && o.fileOrder[qid];
      const ids = own && !q.fixedOrder ? own.slice() : q.options.map(x => x.id);
      return { qid, order: o.shuffleOptions && !q.fixedOrder ? shuffled(ids, random) : ids };
    });
    const now = o.now || Date.now();
    return {
      id: 'a' + now.toString(36) + Math.floor(random() * 1e6).toString(36),
      certId: o.certId, examId: o.examId, examName: o.examName, kind: o.kind, mode: o.mode,
      items, answers: {}, marked: {}, checked: {}, current: 0, pass: o.pass,
      secondsTotal: o.mode === 'exam' ? o.seconds : null,
      secondsLeft: o.mode === 'exam' ? o.seconds : null,
      secondsUsed: 0, startedAt: now, savedAt: now, finishedAt: null, autoSubmitted: false
    };
  }

  /* Adds or removes one option. Returns 'full' if the question already has its N choices. */
  function choose(attempt, q, optionId) {
    const now = attempt.answers[q.qid] || [];
    let next;
    if (q.choose === 1) next = [optionId];
    else if (now.includes(optionId)) next = now.filter(x => x !== optionId);
    else if (q.choose && now.length >= q.choose) return 'full';
    else next = now.concat(optionId);
    if (next.length) attempt.answers[q.qid] = next; else delete attempt.answers[q.qid];
    return 'ok';
  }

  function answerState(attempt, q) {
    const n = (attempt.answers[q.qid] || []).length;
    if (!n) return 'unanswered';
    return q.choose && n < q.choose ? 'incomplete' : 'answered';
  }

  function tick(attempt, seconds) {
    attempt.secondsUsed += seconds;
    if (attempt.secondsLeft === null) return false;
    attempt.secondsLeft = Math.max(0, attempt.secondsLeft - seconds);
    if (attempt.secondsLeft === 0) attempt.secondsUsed = Math.min(attempt.secondsUsed, attempt.secondsTotal);
    return attempt.secondsLeft === 0;
  }

  /* ---------- scoring ---------- */

  function outcome(q, answer) {
    if (!q || !q.correct) return 'unverified';
    if (!answer || !answer.length) return 'unanswered';
    return sameSet(answer, q.correct) ? 'correct' : 'wrong';
  }

  const percent = (part, whole) => whole ? Math.round(part * 1000 / whole) / 10 : null;

  function score(attempt, lookup) {
    const r = { total: attempt.items.length, correct: 0, wrong: 0, unanswered: 0, unverified: 0, byQid: {}, topics: [] };
    const topics = new Map();
    for (const { qid } of attempt.items) {
      const q = lookup(qid);
      const o = outcome(q, attempt.answers[qid]);
      r[o]++; r.byQid[qid] = o;
      const name = (q && q.topic) || UNKNOWN;
      if (!topics.has(name)) topics.set(name, { name, total: 0, scored: 0, correct: 0 });
      const t = topics.get(name);
      t.total++;
      if (o !== 'unverified') t.scored++;
      if (o === 'correct') t.correct++;
    }
    r.scored = r.total - r.unverified;
    r.percent = percent(r.correct, r.scored);
    r.passed = r.scored ? r.correct * 100 >= attempt.pass * r.scored : null;
    r.topics = [...topics.values()].map(t => Object.assign(t, { percent: percent(t.correct, t.scored) }))
      .sort((a, b) => (a.percent === null) - (b.percent === null) || a.percent - b.percent || a.name.localeCompare(b.name));
    return r;
  }

  /* Questions whose most recent given answer was wrong. Leaving one blank later does not clear it. */
  function wrongQids(finished, lookup) {
    const last = new Map();
    for (const a of finished.slice().sort((x, y) => x.finishedAt - y.finishedAt)) {
      for (const { qid } of a.items) {
        const o = outcome(lookup(qid), a.answers[qid]);
        if (o === 'wrong' || o === 'correct') last.set(qid, o);
      }
    }
    return [...last].filter(([, o]) => o === 'wrong').map(([qid]) => qid);
  }

  /* ---------- settings ---------- */

  function settingsFor(cert, config, saved) {
    const own = config.certifications.find(c => c.id === cert.id);
    const s = JSON.parse(JSON.stringify(Object.assign({}, config.defaults, own || {})));
    const mine = saved && saved[cert.id];
    if (mine) Object.assign(s, JSON.parse(JSON.stringify(mine)));
    s.topicWeights = s.topicWeights || {};
    s.isDefault = !own && !mine;
    return s;
  }

  return {
    UNKNOWN, ownKey, sameSet, validCount, mentionsLetters, certOf, examId, placeImport, buildLibrary, applyEdit,
    createAttempt, choose, answerState, tick, outcome, score, wrongQids, settingsFor
  };
});
