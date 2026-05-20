-- 修 opp 185 孤儿 doc：原挂 1373([变更]EVISA基本信息, 已不在报价里)
-- 按文件名 CHANG ZUHAO + 任务419(常祖浩#1) 判断，归到 ID067 [变更]ITAS基本信息
-- 新报价行：qi_id=1151, product_id=1375, qty=1 → unit_key=''（单申请人）
-- 涉及 doc：1086 护照首页照片 / 1087 EVISA / 1088 MOLINA账户密码
-- 用法：sqlite3 data/bantucrm.db < scripts/fix_orphan_docs_opp185.sql
.mode column
.headers on

BEGIN;

UPDATE opportunity_documents
   SET product_id=1375, quotation_item_id=1151, unit_key=''
 WHERE id IN (1086, 1087, 1088);

SELECT '== 修复后 opp 185 这批 doc ==' as info;
SELECT id, product_id, quotation_item_id, unit_key, doc_name, file_name
FROM opportunity_documents WHERE id IN (1086, 1087, 1088) ORDER BY id;

COMMIT;
-- dry-run 改成 ROLLBACK;
