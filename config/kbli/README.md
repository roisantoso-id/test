# KBLI 数据字典

KBLI = Klasifikasi Baku Lapangan Usaha Indonesia (印尼标准行业分类)

5 位编码 → 行业 title / description / 风险等级 (rendah / menengah / menengah_tinggi / tinggi)

## 文件

- `kbli.json` 主数据。新加分类直接编辑这里再 commit。
- 完整 KBLI 约 1700 条，本仓库只录用得到的高频条目，按需扩充。

## 数据来源

OSS 官方 (Online Single Submission) https://oss.go.id/informasi/kbli-berbasis-risiko 的 KBLI 2020 版本

每条记录字段：
- `code` 5 位数字编码
- `title` 印尼文标题
- `title_zh` 中文翻译（可空）
- `description` 印尼文描述
- `risk_level` "rendah" | "menengah" | "menengah_tinggi" | "tinggi"
- `min_capital` 该行业最低注册资本（IDR），可空时取通用 10B (PMA) / 1B (PMDN)

## 维护

新加 KBLI 编码：
1. 去 OSS 官网搜代码
2. 复制 title/description
3. 添加到 `kbli.json` 数组
4. commit + 部署
