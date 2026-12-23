'use strict';
// Quick unit check for the overlay markdown renderer (no Electron needed).
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'markdown.js'), 'utf8');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(code, ctx);
const md = ctx.window.CheshireMD;
const src = [
  '## Answer: **A**',
  '',
  'Since $2x^2-8x+6=0$ factors as `2(x-1)(x-3)=0`:',
  '',
  '- x = 1',
  '- x = 3',
  '',
  '1. first',
  '2. second',
  '',
  '```js',
  'const x = 1;',
  '```',
  '',
  '$$x = \\frac{8 \\pm 4}{4}$$',
  '',
  '> quoted',
  '',
  'See [link](https://example.com).'
].join('\n');
const out = md.render(src);
const checks = [
  ['heading+bold', out.includes('<h2>Answer: <strong>A</strong></h2>')],
  ['inline code', out.includes('class="inline-code"')],
  ['codeblock', out.includes('class="codeblock"') && out.includes('const x = 1;')],
  ['ul', out.includes('<ul><li>x = 1</li><li>x = 3</li></ul>')],
  ['ol', out.includes('<ol><li>first</li><li>second</li></ol>')],
  ['math block', out.includes('math-block')],
  ['inline math', out.includes('math-inline')],
  ['blockquote', out.includes('<blockquote>quoted</blockquote>')],
  ['link', out.includes('href="https://example.com"')],
  ['escapes html', md.render('<script>alert(1)</script>').includes('&lt;script&gt;')],
  ['streaming unclosed fence', md.render('text\n```py\nprint(1)').includes('class="codeblock"')]
];
let bad = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name);
  if (!ok) bad++;
}
process.exit(bad ? 1 : 0);
