-- ============================================================
-- 一次性归一化 opportunity_documents 表，让前端 read 逻辑能改成严格匹配
-- ============================================================
-- 解决三类历史数据漂移：
--   A. doc_name 带「1.」「2. 」等编号前缀，跟当前 product.required_documents 写的名字对不上
--      → 剥掉前缀（仅当剥掉后能在当前 required_documents 里找到匹配项时才剥）
--   B. quotation_item_id 是旧的（用户删过重建过报价行），跟现在的 qi 不一样
--      → 同 product 在本商机只剩 1 个 quotation_items 时，强制改为当前那个 qi
--   C. unit_key='' 但 quotation_items.quantity > 1（per_unit 多申请人场景）
--      → 默认补成 '1'（认为是第一个申请人的资料）。如果已存在 unit_key='1' 的同名 doc 则跳过避免冲突
--
-- 用法：
--   cd /www/wwwroot/os.bantuqifu.com
--   cp data/bantucrm.db data/bantucrm.db.bak_$(date +%F_%H%M)        -- 必须先备份
--   sqlite3 data/bantucrm.db < scripts/normalize_opportunity_documents.sql
--
-- 默认会执行 UPDATE 并 COMMIT。想 dry-run 把最后的 COMMIT 改成 ROLLBACK；
-- 整体一个事务，出问题不会落库一半

.mode column
.headers on

BEGIN;

-- ============ B. 修 qi 漂移 ============
-- 把 doc.qi 指向已经不存在 / 非当前商品的 → 改成当前商品唯一的那个 qi
SELECT '== B. 修复 quotation_item_id 漂移（同产品只有 1 个报价行的场景） ==' as info;
SELECT od.id as doc_id, od.opportunity_id, od.product_id, od.doc_name,
       od.quotation_item_id as old_qi,
       (SELECT id FROM quotation_items qi WHERE qi.opportunity_id=od.opportunity_id AND qi.product_id=od.product_id ORDER BY id LIMIT 1) as new_qi
FROM opportunity_documents od
WHERE od.quotation_item_id > 0
  AND od.quotation_item_id NOT IN (
    SELECT id FROM quotation_items
    WHERE opportunity_id=od.opportunity_id AND product_id=od.product_id
  )
  AND (SELECT COUNT(*) FROM quotation_items qi WHERE qi.opportunity_id=od.opportunity_id AND qi.product_id=od.product_id) = 1
LIMIT 200;

UPDATE opportunity_documents
   SET quotation_item_id = (
     SELECT id FROM quotation_items qi
      WHERE qi.opportunity_id=opportunity_documents.opportunity_id
        AND qi.product_id=opportunity_documents.product_id
      ORDER BY id LIMIT 1
   )
 WHERE quotation_item_id > 0
   AND quotation_item_id NOT IN (
     SELECT id FROM quotation_items
     WHERE opportunity_id=opportunity_documents.opportunity_id AND product_id=opportunity_documents.product_id
   )
   AND (SELECT COUNT(*) FROM quotation_items qi
        WHERE qi.opportunity_id=opportunity_documents.opportunity_id
          AND qi.product_id=opportunity_documents.product_id) = 1;

-- ============ A. 剥掉 doc_name 编号前缀 ============
-- 仅当带前缀（^\d+[.、]）且剥掉后跟当前 required_documents 里的名字匹配时才执行
-- SQLite 没原生正则，用 SUBSTR + 字符判断逐位剥
-- 实操：人工列出常见前缀模式，逐个 update
SELECT '== A. 剥掉 doc_name 编号前缀（1./2./3./...） ==' as info;

-- 用 CASE 把开头的 "<数字>." 剥掉。简单覆盖 1-9 位数字开头的场景
UPDATE opportunity_documents
   SET doc_name = TRIM(SUBSTR(doc_name, INSTR(doc_name, '.') + 1))
 WHERE doc_name GLOB '[0-9]*'
   AND doc_name LIKE '%.%'
   AND INSTR(doc_name, '.') <= 4   -- 前缀数字最多 3 位
   AND SUBSTR(doc_name, 1, INSTR(doc_name, '.') - 1) GLOB '[0-9]*[0-9]'
   AND EXISTS (
     -- 剥掉后的名字能在对应产品的 required_documents JSON 字符串里找到
     SELECT 1 FROM products p
      WHERE p.id = opportunity_documents.product_id
        AND p.required_documents LIKE '%' || TRIM(SUBSTR(opportunity_documents.doc_name, INSTR(opportunity_documents.doc_name, '.') + 1)) || '%'
   );
-- 备注：上面这条 UPDATE 是粗略的；如果剥完跟 required_documents 还对不上，下面手工 SELECT 看看再处理

-- ============ C. unit_key='' 在 qty>1 时补为 '1' ============
SELECT '== C. 补 unit_key=''1''（qty>1 的 per_unit 场景下 unit_key 空白的老数据） ==' as info;
SELECT od.id, od.opportunity_id, od.product_id, od.doc_name, od.unit_key,
       qi.quantity, qi.id as qi_id
FROM opportunity_documents od
JOIN quotation_items qi ON qi.opportunity_id=od.opportunity_id AND qi.product_id=od.product_id
WHERE (od.unit_key IS NULL OR od.unit_key = '')
  AND qi.quantity > 1
  AND NOT EXISTS (
    -- 已经有 unit_key='1' 的同名 doc，跳过避免冲突
    SELECT 1 FROM opportunity_documents od2
    WHERE od2.opportunity_id = od.opportunity_id
      AND od2.product_id = od.product_id
      AND od2.doc_name = od.doc_name
      AND od2.unit_key = '1'
  )
LIMIT 200;

UPDATE opportunity_documents
   SET unit_key = '1'
 WHERE (unit_key IS NULL OR unit_key = '')
   AND product_id IN (
     SELECT product_id FROM quotation_items
     WHERE opportunity_id = opportunity_documents.opportunity_id
       AND product_id = opportunity_documents.product_id
       AND quantity > 1
   )
   AND NOT EXISTS (
     SELECT 1 FROM opportunity_documents od2
     WHERE od2.opportunity_id = opportunity_documents.opportunity_id
       AND od2.product_id = opportunity_documents.product_id
       AND od2.doc_name = opportunity_documents.doc_name
       AND od2.unit_key = '1'
       AND od2.id != opportunity_documents.id
   );

-- ============ 核对结果 ============
SELECT '== 修复后概览 ==' as info;
SELECT 'docs 总数' as item, COUNT(*) as cnt FROM opportunity_documents
UNION ALL
SELECT 'qi 漂移剩余（产品有多个报价行无法判别的）', COUNT(*) FROM opportunity_documents od
  WHERE od.quotation_item_id > 0
    AND od.quotation_item_id NOT IN (SELECT id FROM quotation_items
        WHERE opportunity_id=od.opportunity_id AND product_id=od.product_id)
UNION ALL
SELECT 'unit_key='''' 剩余（qty=1 的正常情况）', COUNT(*) FROM opportunity_documents
  WHERE unit_key IS NULL OR unit_key = '';

COMMIT;
-- 想 dry-run 把上一行改成 ROLLBACK;
