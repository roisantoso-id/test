-- 迁移：把"股东股本变更"产品替换成"公司变更（ID098）"
-- 用法：
--   cd /www/wwwroot/os.bantuqifu.com
--   cp data/bantucrm.db data/bantucrm.db.bak_$(date +%F_%H%M)        -- 必须先备份
--   sqlite3 data/bantucrm.db < scripts/migrate_shareholder_to_company_change.sql
--
-- 默认会执行 UPDATE 并 COMMIT。如果只想 dry-run 看看受影响行，
-- 把最后的 `COMMIT;` 改成 `ROLLBACK;`

.mode column
.headers on

-- ============ 1. 确认两个产品 ============
SELECT '== 老产品（含 股东股本 关键字） ==' as info;
SELECT id, code, name_zh, status FROM products WHERE name_zh LIKE '%股东股本%';

SELECT '== 新产品 ID098 公司变更 ==' as info;
SELECT id, code, name_zh, status FROM products WHERE code = 'ID098';

-- ============ 2. 受影响商机 + 报价行 ============
SELECT '== 受影响的报价行（按商机状态） ==' as info;
SELECT o.id as opp_id, o.name as opp_name, o.status, qi.id as qi_id,
       qi.product_id as old_pid, qi.service_name, qi.amount
FROM quotation_items qi
JOIN opportunities o ON o.id = qi.opportunity_id
WHERE qi.product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%')
ORDER BY o.status, o.id;

SELECT '== 受影响的交付任务 ==' as info;
SELECT dt.id as task_id, dt.opportunity_id, dt.product_id as old_pid,
       dt.service_name, dt.status, dt.assigned_to_name
FROM delivery_tasks dt
WHERE dt.product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%')
ORDER BY dt.opportunity_id, dt.id;

SELECT '== 受影响的办理资料行 ==' as info;
SELECT od.id, od.opportunity_id, od.product_id as old_pid, od.doc_name,
       od.status, od.file_name
FROM opportunity_documents od
WHERE od.product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%')
ORDER BY od.opportunity_id, od.id;

-- ============ 3. 执行替换（事务包裹） ============
BEGIN;

-- 用 CTE 缓存两个 id 避免重复子查询
-- SQLite 不支持 SET @var，下面三个 UPDATE 都直接子查询 lookup

UPDATE quotation_items
   SET product_id = (SELECT id FROM products WHERE code = 'ID098' LIMIT 1)
 WHERE product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%');

UPDATE delivery_tasks
   SET product_id = (SELECT id FROM products WHERE code = 'ID098' LIMIT 1),
       updated_at = (datetime('now','+7 hours'))
 WHERE product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%');

UPDATE opportunity_documents
   SET product_id = (SELECT id FROM products WHERE code = 'ID098' LIMIT 1)
 WHERE product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%');

SELECT '== 替换后核对（应为 0 行） ==' as info;
SELECT 'quotation_items 残留' as table_name, COUNT(*) as cnt FROM quotation_items
  WHERE product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%')
UNION ALL
SELECT 'delivery_tasks 残留', COUNT(*) FROM delivery_tasks
  WHERE product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%')
UNION ALL
SELECT 'opportunity_documents 残留', COUNT(*) FROM opportunity_documents
  WHERE product_id IN (SELECT id FROM products WHERE name_zh LIKE '%股东股本%');

COMMIT;
-- 想 dry-run 把上一行改成 ROLLBACK;
