'use strict';
// Tiny, dependency-free markdown renderer for the overlay. Everything is escaped first;
// code blocks, inline code, $math$ and links are handled via placeholders.
// Exposes window.CheshireMD.render(src) -> HTML string.
(function () {
  const escapeHtml = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function inlineFormat(s) {
    // s is already HTML-escaped
    // inline code -> placeholder
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (m, c) => {
      codes.push(c);
      return '\u0001INL' + (codes.length - 1) + '\u0001';
    });
    // links [text](http...) — only http(s) links survive
    s = s.replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g, (m, label, url) => {
      return '<a href="' + url + '" data-external="1" class="md-link">' + label + '</a>';
    });
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    s = s.replace(/\u0001INL(\d+)\u0001/g, (m, i) => '<code class="inline-code">' + codes[Number(i)] + '</code>');
    return s;
  }

  function renderMath(tex, display) {
    const raw = escapeHtml(tex);
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(tex, { throwOnError: false, displayMode: !!display, strict: 'ignore', trust: false });
      } catch {
        /* fall through */
      }
    }
    return '<code>' + raw + '</code>';
  }

  function render(src) {
    if (!src) return '';
    let text = String(src).replace(/\r\n?/g, '\n');
    const codeBlocks = [];
    const mathBlocks = [];
    const codePh = (lang, code) => {
      codeBlocks.push({ lang: (lang || '').trim(), code });
      return '\u0000CODE' + (codeBlocks.length - 1) + '\u0000';
    };
    const mathPh = (tex, display) => {
      mathBlocks.push({ tex, display });
      return '\u0000MATH' + (mathBlocks.length - 1) + '\u0000';
    };

    // fenced code
    text = text.replace(/```([\w+-]*)[ \t]*\n?([\s\S]*?)```/g, (m, lang, code) => codePh(lang, code.replace(/\n$/, '')));
    // unclosed fence while streaming
    text = text.replace(/```([\w+-]*)[ \t]*\n?([\s\S]*)$/, (m, lang, code) => codePh(lang, code));
    // math
    text = text.replace(/\\\[([\s\S]+?)\\\]/g, (m, tex) => mathPh(tex, true));
    text = text.replace(/\\\(([\s\S]+?)\\\)/g, (m, tex) => mathPh(tex, false));
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex) => mathPh(tex, true));
    text = text.replace(/(^|[^\\$\w])\$(?!\s)([^\n$]*?[^\s$])\$(?!\d)/g, (m, pre, tex) => pre + mathPh(tex, false));

    text = escapeHtml(text);

    const lines = text.split('\n');
    let html = '';
    let listType = null;
    let para = [];
    let quote = [];

    const closeList = () => {
      if (listType) {
        html += '</' + listType + '>';
        listType = null;
      }
    };
    const flushPara = () => {
      if (para.length) {
        html += '<p>' + para.map(inlineFormat).join('<br>') + '</p>';
        para = [];
      }
    };
    const flushQuote = () => {
      if (quote.length) {
        html += '<blockquote>' + quote.map(inlineFormat).join('<br>') + '</blockquote>';
        quote = [];
      }
    };
    const flushAll = () => {
      flushPara();
      flushQuote();
      closeList();
    };

    for (let rawLine of lines) {
      const line = rawLine;

      // placeholder-only line (code / math block)
      if (/^\s*\u0000(CODE|MATH)\d+\u0000\s*$/.test(line)) {
        flushAll();
        html += '<div class="md-ph">' + line.trim() + '</div>';
        continue;
      }

      if (!line.trim()) {
        flushAll();
        continue;
      }

      let m;
      // heading
      if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) {
        flushAll();
        const level = Math.min(6, m[1].length);
        html += '<h' + level + '>' + inlineFormat(m[2]) + '</h' + level + '>';
        continue;
      }
      // horizontal rule
      if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
        flushAll();
        html += '<hr>';
        continue;
      }
      // blockquote (the ">" was HTML-escaped to "&gt;" before line parsing)
      if ((m = line.match(/^\s{0,3}&gt;\s?(.*)$/))) {
        flushPara();
        closeList();
        quote.push(m[1]);
        continue;
      }
      // unordered list item
      if ((m = line.match(/^\s{0,3}[-*+]\s+(.*)$/))) {
        flushPara();
        flushQuote();
        if (listType !== 'ul') {
          closeList();
          html += '<ul>';
          listType = 'ul';
        }
        html += '<li>' + inlineFormat(m[1]) + '</li>';
        continue;
      }
      // ordered list item
      if ((m = line.match(/^\s{0,3}\d+[.)]\s+(.*)$/))) {
        flushPara();
        flushQuote();
        if (listType !== 'ol') {
          closeList();
          html += '<ol>';
          listType = 'ol';
        }
        html += '<li>' + inlineFormat(m[1]) + '</li>';
        continue;
      }

      // continuation of a list item (indented)
      if (listType && /^\s{2,}\S/.test(line)) {
        html = html.replace(/<\/li>$/, ' ' + inlineFormat(line.trim()) + '</li>');
        continue;
      }

      closeList();
      flushQuote();
      para.push(line);
    }
    flushAll();

    // restore placeholders
    html = html.replace(/\u0000MATH(\d+)\u0000/g, (m, i) => {
      const b = mathBlocks[Number(i)];
      if (!b) return '';
      return b.display ? '<div class="math-block">' + renderMath(b.tex, true) + '</div>' : '<span class="math-inline">' + renderMath(b.tex, false) + '</span>';
    });
    html = html.replace(/\u0000CODE(\d+)\u0000/g, (m, i) => {
      const b = codeBlocks[Number(i)];
      if (!b) return '';
      return (
        '<div class="codeblock"><div class="code-head"><span class="code-lang">' +
        escapeHtml(b.lang || 'code') +
        '</span><button class="copy-btn" type="button">Copy</button></div><pre><code>' +
        escapeHtml(b.code) +
        '</code></pre></div>'
      );
    });
    return html;
  }

  window.CheshireMD = { render };
})();
