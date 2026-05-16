#!/usr/bin/env node
// 从 api/notif_templates.php 读出模板，输出 3 个 locale 文件待插入的 JS 键值对。
// 用法：node scripts/gen_notif_locale.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const phpFile = join(__dirname, '..', 'api', 'notif_templates.php');
const src = readFileSync(phpFile, 'utf8');

// 抓 notif_templates() 返回的数组体；然后正则解析每个 tplKey 的 zh/en/id title/content
// 模板格式约定（与 notif_templates.php 保持一致）：
//   'tplKey' => [
//       'zh' => ['title' => '...', 'content' => '...'],
//       'en' => [...],
//       'id' => [...],
//   ],
const bodyMatch = src.match(/return\s*\[([\s\S]*?)\n\s*\];\s*\}/);
if (!bodyMatch) { console.error('failed to locate templates array'); process.exit(1); }
const body = bodyMatch[1];

// 抓每个顶层 key block：'tplKey' => [ ... 'zh' ... 'en' ... 'id' ... ],
const tplBlockRe = /'([a-z0-9_]+)'\s*=>\s*\[([\s\S]*?)\n\s*\],/g;
// 容忍字符串里 \' 转义（PHP 字符串）
const langRe = /'(zh|en|id)'\s*=>\s*\[\s*'title'\s*=>\s*'((?:[^'\\]|\\.)*)'\s*,\s*'content'\s*=>\s*'((?:[^'\\]|\\.)*)'\s*\]/g;

const tpls = [];
let m;
while ((m = tplBlockRe.exec(body)) !== null) {
  const key = m[1];
  const inner = m[2];
  const byLang = {};
  let lm;
  while ((lm = langRe.exec(inner)) !== null) {
    // 反转义 PHP 字符串里的 \' \\ \n
    const unphp = (s) => s.replace(/\\([\\'n])/g, (_, ch) => (ch === 'n' ? '\n' : ch));
    byLang[lm[1]] = { title: unphp(lm[2]), content: unphp(lm[3]) };
  }
  if (byLang.zh) tpls.push({ key, byLang });
}

console.log(`Parsed ${tpls.length} templates`);

const convertBraces = (s) => s.replace(/\{\{(\w+)\}\}/g, '{$1}');
const escapeJs = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n');

for (const loc of ['zh', 'en', 'id']) {
  const lines = [];
  for (const { key, byLang } of tpls) {
    const e = byLang[loc] || byLang.zh;
    const title = escapeJs(convertBraces(e.title));
    const content = escapeJs(convertBraces(e.content));
    lines.push(`  'notif.tpl.${key}.title': '${title}',`);
    lines.push(`  'notif.tpl.${key}.content': '${content}',`);
  }
  const out = `/tmp/notif_${loc}.txt`;
  writeFileSync(out, lines.join('\n') + '\n');
  console.log(`Wrote ${out} (${lines.length} lines)`);
}
