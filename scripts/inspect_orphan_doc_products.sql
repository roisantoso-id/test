-- 看 opp 104 / 185 现在的报价行都是什么产品，以及孤儿 doc 引用的老产品
-- 用法：sqlite3 data/bantucrm.db < scripts/inspect_orphan_doc_products.sql
.mode column
.headers on

SELECT '== opp 104 当前报价行 ==' as info;
SELECT qi.id as qi_id, qi.product_id, p.code, p.name_zh, qi.service_name, qi.quantity
FROM quotation_items qi LEFT JOIN products p ON p.id=qi.product_id
WHERE qi.opportunity_id=104 ORDER BY qi.id;

SELECT '== opp 185 当前报价行 ==' as info;
SELECT qi.id as qi_id, qi.product_id, p.code, p.name_zh, qi.service_name, qi.quantity
FROM quotation_items qi LEFT JOIN products p ON p.id=qi.product_id
WHERE qi.opportunity_id=185 ORDER BY qi.id;

SELECT '== 孤儿 doc 引用的老产品 1345 / 1373 是什么 ==' as info;
SELECT id, code, name_zh, status FROM products WHERE id IN (1345, 1373);

SELECT '== opp 104 / 185 的交付任务（看产品对得上哪个） ==' as info;
SELECT id as task_id, opportunity_id, product_id, service_name, unit_key, status
FROM delivery_tasks WHERE opportunity_id IN (104, 185) ORDER BY opportunity_id, id;
