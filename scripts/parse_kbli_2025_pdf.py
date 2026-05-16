#!/usr/bin/env python3
"""
解析 BPS 第 7/2025 号规章 PDF（KBLI 2025 标准）为 JSON。

用法:
    pip install pypdf
    python3 scripts/parse_kbli_2025_pdf.py <pdf路径> [输出json路径]
    # 默认输出到 config/kbli/kbli_2025.json

输出格式: [{code, title, description}, ...] —— 1500 多条 5 位 KBLI leaf 码。
不含 risk_level / min_capital —— 那是 PP 5/2021 / PP 28/2025 法规的独立数据集，
由 sync_kbli.php --fetch-risk 单独从 OSS 详情页抓。

未来 BPS 更新 KBLI 时，重跑这个脚本生成新版 JSON，提交后再跑
scripts/import_kbli_pdf.php 导入差异即可。
"""
import re
import json
import sys
from pathlib import Path

try:
    import pypdf
except ImportError:
    print('需要先装依赖: pip install pypdf', file=sys.stderr)
    sys.exit(1)

# 描述段的起始词变体（"Kelompok/Subgolongan/Golongan/Kegiatan ini mencakup/meliputi/..."）
DESC_START = re.compile(r'\b(Kelompok|Subgolongan|Golongan|Kegiatan)\s+ini\s+(mencakup|meliputi|termasuk|adalah)')
# 下一个类别码（2-4 位）+ 大写标题 —— 标题/描述结束的另一种边界
NEXT_CAT = re.compile(r'(?<!\d)\d{2,4}\s+[A-Z][A-Z][A-Z]')
# 页码 "- 312 -" 之类
PAGE_NO = re.compile(r'\s*-\s*\d+\s*-\s*')


def parse(pdf_path: Path) -> list[dict]:
    reader = pypdf.PdfReader(str(pdf_path))
    text = ''.join((p.extract_text() or '') + '\n' for p in reader.pages)
    text = re.sub(r'\s+', ' ', text).strip()

    # 找所有 5 位码位置：要求前面不是数字、后面紧跟空格 + 大写字母（排除嵌在长数字里的）
    candidates = [
        m for m in re.finditer(r'(?<!\d)(\d{5})(?!\d)', text)
        if m.end() + 1 < len(text) and text[m.end()] == ' ' and text[m.end() + 1].isupper()
    ]

    entries: list[dict] = []
    seen: set[str] = set()
    for i, m in enumerate(candidates):
        code = m.group(1)
        if code in seen:
            continue
        seg_end = candidates[i + 1].start() if i + 1 < len(candidates) else len(text)
        seg = text[m.end() + 1: seg_end].strip()

        # 标题 / 描述切分点 = 最早出现的「描述起始词」或「下一个类别码」
        cuts: list[int] = []
        md = DESC_START.search(seg)
        if md:
            cuts.append(md.start())
        mc = NEXT_CAT.search(seg)
        if mc:
            cuts.append(mc.start())
        if cuts:
            cut = min(cuts)
            title = seg[:cut].strip()
            desc = seg[cut:].strip()
        else:
            title = seg.strip()
            desc = ''

        # 清理标题：去页码、去末尾标点、压缩空白
        title = PAGE_NO.sub(' ', title).strip().rstrip(',.')
        title = re.sub(r'\s+', ' ', title)

        # 清理描述：去页码、砍到下一个类别码之前
        desc = PAGE_NO.sub(' ', desc).strip()
        md2 = NEXT_CAT.search(desc)
        if md2:
            desc = desc[:md2.start()].strip()
        desc = re.sub(r'\s+', ' ', desc).strip()

        if len(title) < 3:
            continue
        seen.add(code)
        entries.append({'code': code, 'title': title, 'description': desc})

    entries.sort(key=lambda x: x['code'])
    return entries


def main():
    if len(sys.argv) < 2:
        print('用法: python3 parse_kbli_2025_pdf.py <pdf> [output.json]', file=sys.stderr)
        sys.exit(1)
    pdf = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) >= 3 else Path(__file__).parent.parent / 'config' / 'kbli' / 'kbli_2025.json'
    if not pdf.is_file():
        print(f'PDF 不存在: {pdf}', file=sys.stderr)
        sys.exit(1)
    entries = parse(pdf)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(entries, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'解析 {len(entries)} 条，写入 {out} ({out.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main()
