/* Reads an exported .md exam file. Used by the site (Import files) and by tools/build-questions.js. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExamParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const CHOOSE = /\(?\b(?:choose|select)\s+(\d+|one|two|three|four|five|six)\s+(?:correct\s+)?(?:answers?|options?)(?:\(s\))?\s*\)?\s*[.:]?/i;

  /* Lower case letters and digits only: this is what "the same text" means everywhere on the site. */
  function normalise(s) {
    return String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function hash(str) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function chooseCount(text) {
    const m = text.match(CHOOSE);
    if (!m) return null;
    return WORDS[m[1].toLowerCase()] || parseInt(m[1], 10);
  }

  function cleanOption(raw) {
    let text = raw.trim();
    const marked = /\*\*\s*\(Correct\)\s*\*\*/i.test(text);
    text = text.replace(/✅?\s*\*\*\s*\(Correct\)\s*\*\*/gi, ' ').replace(/✅/g, ' ');
    text = text.replace(/\s*\bCorrect\s+Incorrect\s*$/, '');
    return { text: text.replace(/\s+/g, ' ').trim(), marked };
  }

  function cleanExplanation(lines) {
    const out = { explanation: '', objective: '', detail: '' };
    const keep = [];
    for (const raw of lines) {
      let line = raw.replace(/^\s*>\s?/, '').replace(/\*\*\s*Explanation:?\s*\*\*:?/i, '').replace(/\s+/g, ' ').trim();
      line = line.replace(/\s*Reference Links?\s*\d*\s*(?:Screenshots)?\s*$/, '').trim();
      if (!line || /^(correct|incorrect|correct incorrect|screenshots?)$/i.test(line)) continue;
      let m;
      if ((m = line.match(/^Detailed Objective:\s*(.*)$/i))) out.detail = m[1];
      else if ((m = line.match(/^Objective:\s*(.*)$/i))) out.objective = m[1];
      else keep.push(line);
    }
    out.explanation = keep.join('\n');
    return out;
  }

  function parseQuestion(n, lines) {
    const text = [], options = [], quote = [];
    let where = 'text';
    for (const line of lines) {
      const opt = line.match(/^\s*[-*]\s+\*\*([A-Z])[.)]\*\*\s*(.*)$/);
      if (/^\s*>/.test(line)) { where = 'quote'; quote.push(line); }
      else if (opt) { where = 'option'; options.push(opt[2]); }
      else if (/^\s*-{3,}\s*$/.test(line)) continue;
      else if (!line.trim()) { if (where === 'text') text.push(''); }
      else if (where === 'option') options[options.length - 1] += ' ' + line.trim();
      else if (where === 'quote') quote.push(line);
      else text.push(line.trim());
    }
    const body = text.join('\n').replace(/\n{2,}/g, '\n').trim();
    const seen = {};
    const cleaned = options.map(cleanOption).map(o => {
      let key = normalise(o.text) || o.text;
      if (seen[key]) key = o.text.toLowerCase();            // differ only in punctuation
      while (seen[key]) key += '#';                          // truly repeated option
      seen[key] = true;
      return { id: hash(key), text: o.text, marked: o.marked };
    });
    const choose = chooseCount(body);
    const idText = normalise(body.replace(CHOOSE, ' '));
    const qid = hash(idText + '|' + choose + '|' + cleaned.map(o => o.id).sort().join(','));
    return Object.assign({ n, qid, text: body, choose, options: cleaned }, cleanExplanation(quote));
  }

  /* Where the file belongs, from its title first and its source address second. */
  function describe(title, source) {
    const course = ((source.match(/\/courses\/([^/]+)/) || [])[1] || '').replace(/-practice-(exams?|tests?)$/, '');
    let kind = 'topic', cert = '', topic = '', number = null, name = title;
    const practice = title.match(/^(.*?)[\s:–—|-]*\b(practi[cs]e\s+(?:exam|test))s?\s*#?\s*(\d*)\s*(.*)$/i);
    if (practice) {
      kind = 'practice';
      cert = practice[1].trim() || practice[4].replace(/^[\s:–—|-]+/, '').trim();
      number = practice[3] ? parseInt(practice[3], 10) : null;
      name = 'Practice Exam' + (number ? ' ' + number : '');
    } else {
      const parts = title.split(/\s+[–—|-]\s+/);
      topic = parts[0].trim();
      cert = parts.slice(1).join(' - ').trim();
      name = topic;
    }
    if (!cert) cert = course.split('-').filter(Boolean).map(w => /^(and|of|for)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)).join(' ');
    return { kind, certName: cert || 'Other', course, topic, number, name };
  }

  function parse(md, fileName) {
    const lines = String(md).replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
    const meta = { title: '', source: '', total: null, exported: '' };
    const blocks = [];
    let current = null;
    for (const line of lines) {
      const q = line.match(/^##\s+Question\s+(\d+)/i);
      if (q) { current = { n: parseInt(q[1], 10), lines: [] }; blocks.push(current); continue; }
      if (current) { current.lines.push(line); continue; }
      let m;
      if (!meta.title && (m = line.match(/^#\s+(.+)$/))) meta.title = m[1].trim();
      else if ((m = line.match(/^\*\*Source:\*\*\s*(.*)$/i))) meta.source = m[1].trim();
      else if ((m = line.match(/^\*\*Total Questions:\*\*\s*(\d+)/i))) meta.total = parseInt(m[1], 10);
      else if ((m = line.match(/^\*\*Exported:\*\*\s*(.*)$/i))) meta.exported = m[1].trim();
    }
    const info = describe(meta.title || String(fileName || '').replace(/\.md$/i, ''), meta.source);
    return Object.assign({
      fileName: String(fileName || '').replace(/^k2u-/i, ''),
      total: meta.total, exported: meta.exported
    }, info, { questions: blocks.map(b => parseQuestion(b.n, b.lines)) });
  }

  return { parse, normalise, hash, slug, chooseCount };
});
