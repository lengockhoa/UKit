// Sources whose comments are easy to strip wrongly. nativeStrip.test.js compares them one by one, nativeAdoptionParity.test.js inside a built index.
export const STRIP_SAMPLES = {
  'a.js': "import x from './x.js'; // trailing\n/* block */ import('./y.js');\nconst r = require('./z');\n",
  'strings.js': "const s = '// not a comment'; const t = \"/* nope */\"; const u = `a ${b /* c */} // d`;\n",
  'regex.js': "const re = /\\/\\/[/]x/g; // c\nif (a / b / c) return /x\\/*/.test(s); // d\n",
  'kw.js': "xreturn /a/ // c\nreturn /b/ // d\ntypeof /c/ /* e */\n",
  'unicode.js': "// lỗi  \nconst a = 'xin chào'; /* İ */ const b = 1; // c\n",
  'crlf.js': "a // c\r\nb /* x\r\n y */ c\r\n",
  'unterminated.js': "const a = 'abc\n// still in string?\nimport z from 'z'\n",
  'tpl.js': "const a = `x ${ `y ${z}` } // k`; // real\n",
  'empty.js': '',
  'bom.js': '﻿// c\nimport q from "q"\n',
  'jsx.jsx': "const a = <p>Don't // x</p>;\n// require('./dead');\nimport b from './b.js';\nconst g = 'src/*';\nimport c from './c.js';\n",
  'jsx-url.jsx': "const a = <a>https://x.y/z</a>; import('./d.js'); // c\nconst b = <i>http://q</i>; /* c */ const e = 1;\n",
  'continued.js': "const a = 'x\\\n// in'; // c\nconst b = 'y\\\r\n// in'; // c\r\n",
};
