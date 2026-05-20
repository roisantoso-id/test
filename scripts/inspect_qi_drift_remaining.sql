-- 查那 10 条无法自动归一化的 qi 漂移 doc（同产品有多个报价行）
-- 用法：sqlite3 data/bantucrm.db < scripts/inspect_qi_drift_remaining.sql
.mode column
.headers on

SELECT '== 漂移 doc 明细 + 该商机该产品当前所有报价行 ==' as info;
SELECT od.id as doc_id, od.opportunity_id, o.name as opp_name,
       od.product_id, od.doc_name, od.unit_key,
       od.quotation_item_id as doc_qi,
       od.file_name,
       (SELECT GROUP_CONCAT(qi.id || '(qty' || COALESCE(qi.quantity,1) || ')', ', ')
        FROM quotation_items qi
        WHERE qi.opportunity_id=od.opportunity_id AND qi.product_id=od.product_id) as current_qi_options
FROM opportunity_documents od
LEFT JOIN opportunities o ON o.id = od.opportunity_id
WHERE od.quotation_item_id > 0
  AND od.quotation_item_id NOT IN (
    SELECT id FROM quotation_items
    WHERE opportunity_id=od.opportunity_id AND product_id=od.product_id
  )
ORDER BY od.opportunity_id, od.product_id;

-- 看完后，手工把每条改到正确的报价行，例如：
--   UPDATE opportunity_documents SET quotation_item_id = <正确的qi> WHERE id = <doc_id>;
