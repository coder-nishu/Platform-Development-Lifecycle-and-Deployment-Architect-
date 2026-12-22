/* The exam screen: one question at a time, navigator, timer, pause and submit. */
'use strict';

const Exam = (function () {
  let a = null, ui = null, timer = null, last = 0, sinceSave = 0, startNow = null;

  function begin(attempt) { startNow = attempt.id; go('exam', attempt.id); }

  function open(id) {
    const attempt = Store.get('attempt:' + id);
    if (!attempt) return go('');
    if (attempt.finishedAt) return location.replace(link('results', id));
    a = attempt;
    build();
    show(a.current);
    if (startNow === id) run(); else pause();
    startNow = null;
  }

  /* ---- clock ---- */
  function run() {
    ui.shell.classList.remove('is-paused');
    ui.cover.hidden = true;
    last = performance.now();
    clearInterval(timer);
    timer = setInterval(step, 1000);
    drawClock();
    ui.text.focus({ preventScroll: true });
  }
  function step() {
    const now = performance.now();
    const seconds = Math.min((now - last) / 1000, 90);      // a sleeping laptop must not eat the exam time
    last = now;
    const before = a.secondsLeft;
    const over = ExamCore.tick(a, seconds);
    drawClock();
    if (a.mode === 'exam') {
      for (const [limit, words] of [[600, '10 minutes left'], [60, '1 minute left']])
        if (before > limit && a.secondsLeft <= limit) toast('⏱ ' + words, true);
    }
    if (over) return finish(true);
    if ((sinceSave += seconds) >= 5) save();
  }
  function save() { sinceSave = 0; Store.saveAttempt(a); }
  function stop() {
    if (!a) return;
    if (timer) { clearInterval(timer); timer = null; const s = Math.min((performance.now() - last) / 1000, 90); ExamCore.tick(a, s); }
    save();
  }
  function pause() {
    stop();
    ui.shell.classList.add('is-paused');
    ui.cover.hidden = false;
    drawClock();
    ui.resume.focus();
  }
  function leave() { if (a) { stop(); a = null; ui = null; } }

  function drawClock() {
    if (a.mode !== 'exam') return;
    ui.clock.textContent = clock(a.secondsLeft) + ' left';
    ui.clock.className = 'clock' + (a.secondsLeft <= 60 ? ' urgent' : a.secondsLeft <= 600 ? ' low' : '');
  }

  /* ---- screen ---- */
  function build() {
    const btn = (label, onclick, cls, extra) => h('button', Object.assign({ class: 'btn ' + (cls || ''), type: 'button', onclick }, extra), label);
    ui = {};
    ui.clock = h('span', { class: 'clock' }, a.mode === 'study' ? 'Study mode, no timer' : '');
    ui.count = h('p', { class: 'count' });
    ui.bar = h('progress', { max: a.items.length, 'aria-label': 'Questions answered' });
    ui.topic = h('span', { class: 'tag' });
    ui.text = h('div', { class: 'qtext', tabindex: '-1' });
    ui.hint = h('p', { class: 'hint', id: 'hint' });
    ui.options = h('div', { class: 'options' });
    ui.answer = h('div', { class: 'answer' });
    ui.prev = btn('← Previous', () => show(a.current - 1));
    ui.next = btn('Next →', () => show(a.current + 1), 'primary');
    ui.clear = btn('Clear answer', clear);
    ui.mark = btn('', mark, 'toggle');
    ui.book = btn('', book, 'toggle');
    ui.check = btn('Check answer', check, 'primary');
    ui.submit = btn(a.mode === 'exam' ? 'Submit exam' : 'Finish', confirmSubmit, 'primary');
    ui.grid = h('div', { class: 'grid' }, a.items.map((_, i) => h('button', { type: 'button', onclick: () => show(i) }, i + 1)));
    ui.resume = btn('Resume', run, 'primary big');
    ui.cover = h('section', { class: 'cover card', hidden: true },
      h('h1', {}, 'Paused'),
      h('p', {}, a.examName + '. Your answers are saved' + (a.mode === 'exam' ? ' and the clock is stopped at ' + clock(a.secondsLeft) + '.' : '.')),
      h('div', { class: 'row' }, ui.resume, h('a', { class: 'btn big', href: link('cert', a.certId) }, 'Leave for now')));
    const key = (cls, text, label) => h('li', {}, h('span', { class: 'key ' + cls, 'aria-hidden': 'true' }, text), label);
    ui.panel = h('details', { class: 'navigator card', open: matchMedia('(min-width: 900px)').matches },
      h('summary', {}, 'Question navigator'), ui.grid,
      h('ul', { class: 'legend' }, key('answered', '✓', 'Answered'), key('incomplete', '…', 'Incomplete'), key('', '', 'Unanswered'), key('marked', '⚑', 'Marked'), key('current', '', 'Current')));
    ui.shell = h('div', { class: 'exam' },
      h('div', { class: 'exam-bar' },
        h('strong', {}, a.examName), ui.clock,
        h('span', { class: 'row' }, btn('Pause', pause, '', { id: 'pause' }), ui.submit)),
      ui.cover,
      h('div', { class: 'exam-body' },
        h('section', { class: 'question card' },
          h('div', { class: 'row between' }, ui.count, ui.topic), ui.bar, ui.text, ui.hint, ui.options, ui.answer,
          h('div', { class: 'row tools' }, a.mode === 'study' && ui.check, ui.clear, ui.mark, ui.book),
          h('div', { class: 'row between step' }, ui.prev, ui.next)),
        h('aside', {}, ui.panel, h('p', { class: 'muted small keys' }, 'Keys: 1–5 select, ← → move, M marks.'))));
    document.body.classList.add('in-exam');
    $('main').replaceChildren(ui.shell);
  }

  const item = () => a.items[a.current];
  const question = () => lookup(item().qid);

  function show(i) {
    if (i < 0 || i >= a.items.length) return;
    a.current = i;
    const q = question();
    ui.count.textContent = 'Question ' + (i + 1) + ' of ' + a.items.length;
    ui.topic.textContent = q.topic;
    ui.text.replaceChildren(...paragraphs(q.text));
    ui.options.setAttribute('role', q.choose === 1 ? 'radiogroup' : 'group');
    ui.options.setAttribute('aria-label', 'Answer options');
    ui.options.setAttribute('aria-describedby', 'hint');
    ui.options.replaceChildren(...item().order.map((id, n) => {
      const o = q.options.find(x => x.id === id);
      return h('label', { class: 'option', 'data-id': id },
        h('input', { type: q.choose === 1 ? 'radio' : 'checkbox', name: 'answer', onclick: e => { pick(id); if (e.detail) e.target.blur(); } }),
        h('span', { class: 'letter' }, letter(n)), h('span', { class: 'otext' }, o ? o.text : ''), h('span', { class: 'otag' }));
    }));
    sync();
    save();
    if (timer) { ui.text.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }

  function sync() {
    const q = question(), chosen = a.answers[q.qid] || [], checked = !!a.checked[q.qid];
    ui.hint.textContent = !q.choose ? 'Select all that apply'
      : 'Select ' + q.choose + (q.choose > 1 ? ' (' + chosen.length + ' of ' + q.choose + ' selected)' : '');
    for (const el of ui.options.children) {
      const input = el.querySelector('input'), id = el.dataset.id, on = chosen.includes(id);
      input.checked = on;
      input.disabled = checked;
      el.classList.toggle('selected', on);
      if (checked) judge(el, q, id, on);
    }
    ui.answer.replaceChildren(...(checked ? verdictFor(q) : []));
    ui.check.disabled = checked || !chosen.length;
    ui.clear.disabled = checked || !chosen.length;
    const marked = !!a.marked[q.qid], booked = !!marksOf('bookmarks')[q.qid];
    ui.mark.textContent = marked ? '⚑ Marked for review' : '⚐ Mark for review';
    ui.mark.setAttribute('aria-pressed', marked);
    ui.book.textContent = booked ? '★ Bookmarked' : '☆ Bookmark';
    ui.book.setAttribute('aria-pressed', booked);
    ui.prev.disabled = a.current === 0;
    ui.next.disabled = a.current === a.items.length - 1;
    let done = 0;
    a.items.forEach(({ qid }, i) => {
      const state = ExamCore.answerState(a, lookup(qid)), b = ui.grid.children[i], flag = !!a.marked[qid];
      if (state === 'answered') done++;
      b.className = state + (flag ? ' marked' : '') + (i === a.current ? ' current' : '');
      b.setAttribute('aria-label', 'Question ' + (i + 1) + ', ' + state + (flag ? ', marked' : ''));
      if (i === a.current) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    ui.bar.value = done;
    ui.bar.title = done + ' of ' + a.items.length + ' answered';
  }

  function verdictFor(q) {
    const o = ExamCore.outcome(q, a.answers[q.qid]);
    const words = { correct: ['good', '✓ Correct'], wrong: ['bad', '✗ Wrong'], unverified: ['warn', '? Answer not verified'] }[o];
    return [h('p', {}, h('span', { class: 'tag ' + words[0] }, words[1])), ...explain(q)];
  }

  /* ---- actions ---- */
  function pick(id) {
    const q = question();
    if (a.checked[q.qid] || !timer) return;
    if (ExamCore.choose(a, q, id) === 'full') toast('You can select ' + q.choose + '. Unselect one first.');
    sync(); save();
  }
  function clear() { delete a.answers[item().qid]; sync(); save(); }
  function mark() { const id = item().qid; if (a.marked[id]) delete a.marked[id]; else a.marked[id] = true; sync(); save(); }
  function book() { toggleBookmark(item().qid); sync(); }
  function check() {
    const q = question(), n = (a.answers[q.qid] || []).length;
    if (q.choose && n < q.choose) return toast('Select ' + q.choose + ' answers before checking.');
    a.checked[q.qid] = true; sync(); save();
  }

  async function confirmSubmit() {
    const states = a.items.map(({ qid }) => ExamCore.answerState(a, lookup(qid)));
    const count = s => states.filter(x => x === s).length;
    const marked = a.items.filter(({ qid }) => a.marked[qid]).length;
    const attempt = a;
    const yes = await ask(a.mode === 'exam' ? 'Submit this exam?' : 'Finish this study session?', h('ul', {},
      h('li', {}, plural(count('unanswered'), 'unanswered question')),
      count('incomplete') > 0 && h('li', {}, plural(count('incomplete'), 'question') + ' with fewer choices than asked for (counted as wrong)'),
      h('li', {}, plural(marked, 'question') + ' marked for review')), a.mode === 'exam' ? 'Submit' : 'Finish', 'Keep going');
    if (yes && a === attempt) finish(false);
  }
  function finish(auto) {
    const done = a;
    stop();
    done.finishedAt = Date.now();
    done.autoSubmitted = auto;
    Store.saveAttempt(done);
    a = null; ui = null;
    document.querySelectorAll('dialog').forEach(d => d.close('no'));
    location.replace(link('results', done.id));
    if (auto) toast('Time is up. Your exam was submitted.', true);
  }

  document.addEventListener('keydown', e => {
    if (!a || !timer || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || /^(TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (/^[1-9]$/.test(e.key)) { const it = item().order[e.key - 1]; if (it) { e.preventDefault(); pick(it); } }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(a.current - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); show(a.current + 1); }
    else if (e.key.toLowerCase() === 'm') mark();
    else if (/^Arrow(Up|Down)$/.test(e.key) && e.target.type === 'radio') {
      e.preventDefault();                                    // move the focus without changing the answer
      const all = [...ui.options.querySelectorAll('input')], i = all.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
      if (all[i]) all[i].focus();
    }
  });
  addEventListener('pagehide', () => { if (a) stop(); });
  addEventListener('pageshow', e => { if (e.persisted && a) pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && a) save(); });

  return { begin, open, leave };
})();

/* Marks one option as correct, chosen or wrong, always in words as well as colour. */
function judge(el, q, id, chosen) {
  const right = q.correct && q.correct.includes(id);
  el.classList.toggle('right', !!right);
  el.classList.toggle('wrong', !!q.correct && chosen && !right);
  el.querySelector('.otag').textContent = !q.correct ? (chosen ? 'Your choice' : '')
    : right ? (chosen ? '✓ Correct, your choice' : '✓ Correct answer') : chosen ? '✗ Wrong, your choice' : '';
}
function explain(q) {
  return [
    q.correct ? null : h('p', {}, 'No valid answer key exists for this question, so it is left out of the score. ', h('a', { href: link('keys') }, 'Set the answer key')),
    q.explanation ? h('div', { class: 'explanation' }, h('h3', {}, 'Explanation'), paragraphs(q.explanation)) : null,
    h('div', { class: 'objective' }, h('h3', {}, 'Objective'), h('p', {}, q.topic), q.detail && h('p', { class: 'muted' }, q.detail))
  ].filter(Boolean);
}
