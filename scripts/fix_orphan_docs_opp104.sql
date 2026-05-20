-- 修 opp 104 孤儿 doc：产品从 1345([新办]D2 常规, inactive) 升级成 1346([新办]D2 加急)
-- 老 qi 717 = 鲍次专（新任务#1, unit_key=1），老 qi 718 = 袁功利（新任务#2, unit_key=2）
-- 新报价行：qi_id=776, product_id=1346, qty=2
-- 用法：sqlite3 data/bantucrm.db < scripts/fix_orphan_docs_opp104.sql
.mode column
.headers on

BEGIN;

-- 鲍次专 #1（老 qi=717 → 611/612/613/614）
UPDATE opportunity_documents
   SET product_id=1346, quotation_item_id=776, unit_key='1'
 WHERE id IN (611, 612, 613, 614);

-- 袁功利 #2（老 qi=718 → 615/616/617）
UPDATE opportunity_documents
   SET product_id=1346, quotation_item_id=776, unit_key='2'
 WHERE id IN (615, 616, 617);

SELECT '== 修复后 opp 104 这批 doc ==' as info;
SELECT id, product_id, quotation_item_id, unit_key, doc_name, file_name
FROM opportunity_documents WHERE id BETWEEN 611 AND 617 ORDER BY id;

COMMIT;
-- dry-run 改成 ROLLBACK;
