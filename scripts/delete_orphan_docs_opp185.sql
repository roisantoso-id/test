-- opp 185：[变更]EVISA基本信息 服务已主动删除，常祖浩那 3 条配套资料不再需要，彻底删除
-- 1086 护照首页照片 / 1087 EVISA / 1088 MOLINA账户密码（原属已下架产品 1373）
-- 注：文件本身留在 OSS，这里只删 opportunity_documents 记录
-- 用法：sqlite3 data/bantucrm.db < scripts/delete_orphan_docs_opp185.sql
.mode column
.headers on

SELECT '== 删除前确认这 3 条 ==' as info;
SELECT id, opportunity_id, product_id, quotation_item_id, doc_name, file_name
FROM opportunity_documents WHERE id IN (1086, 1087, 1088);

BEGIN;
DELETE FROM opportunity_documents WHERE id IN (1086, 1087, 1088);
COMMIT;

SELECT '== 删除后核对（应为空） ==' as info;
SELECT id FROM opportunity_documents WHERE id IN (1086, 1087, 1088);
