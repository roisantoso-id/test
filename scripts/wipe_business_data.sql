-- ============================================================================
-- 清空业务测试数据：商机 + 任务 + 财务
-- ============================================================================
-- ⚠️ 危险操作！仅在测试/上线前使用。执行前先备份：
--     cp /path/to/bantucrm.db /path/to/bantucrm.db.bak_$(date +%F_%H%M)
--
-- 保留：users / role_permissions / sales_teams / customers / leads /
--       lead_followups / products / vendors / product_vendors /
--       vendor_categories / payment_accounts / channels / customer_sources /
--       system_settings / login_logs / operation_logs / activities
--
-- 清空：opportunities 及其所有关联（报价项、合同、付款、利润快照、流转、跟进、文档、文件）、
--       delivery_tasks 及其成本、notifications（避免孤儿链接）、
--       财务相关：finance、executor_commissions、vendor_settlements
--
-- 用法：
--     sqlite3 /path/to/bantucrm.db < scripts/wipe_business_data.sql
-- ============================================================================

BEGIN TRANSACTION;

-- ---- 任务侧 ----
DELETE FROM task_costs;
DELETE FROM delivery_tasks;

-- ---- 商机关联子表 ----
DELETE FROM opportunity_payments;
DELETE FROM opportunity_profits;
DELETE FROM opportunity_transfers;
DELETE FROM opportunity_followups;
DELETE FROM opportunity_documents;
DELETE FROM opportunity_files;
DELETE FROM quotation_items;
DELETE FROM contracts;

-- ---- 商机主表 ----
DELETE FROM opportunities;

-- ---- 财务侧 ----
DELETE FROM finance;
DELETE FROM invoices;
DELETE FROM executor_commissions;
DELETE FROM vendor_settlements;
-- 新版结算批次（表可能不存在，失败也无所谓，放在单独事务外另行执行）

-- ---- 通知（大多挂在 opp/task 上，全清避免死链）----
DELETE FROM notifications;

-- ---- 重置自增 ID（让新数据从 1 开始）----
DELETE FROM sqlite_sequence WHERE name IN (
  'opportunities',
  'opportunity_payments',
  'opportunity_profits',
  'opportunity_transfers',
  'opportunity_followups',
  'opportunity_documents',
  'opportunity_files',
  'quotation_items',
  'contracts',
  'delivery_tasks',
  'task_costs',
  'finance',
  'invoices',
  'executor_commissions',
  'vendor_settlements',
  'notifications'
);

COMMIT;

-- 清理空间
VACUUM;

-- 验证
SELECT '商机' AS 表, COUNT(*) AS 剩余 FROM opportunities
UNION ALL SELECT '报价项', COUNT(*) FROM quotation_items
UNION ALL SELECT '合同', COUNT(*) FROM contracts
UNION ALL SELECT '回款', COUNT(*) FROM opportunity_payments
UNION ALL SELECT '交付任务', COUNT(*) FROM delivery_tasks
UNION ALL SELECT '任务成本', COUNT(*) FROM task_costs
UNION ALL SELECT '财务', COUNT(*) FROM finance
UNION ALL SELECT '发票', COUNT(*) FROM invoices
UNION ALL SELECT '执行人提成', COUNT(*) FROM executor_commissions
UNION ALL SELECT '供应商结算', COUNT(*) FROM vendor_settlements
UNION ALL SELECT '通知', COUNT(*) FROM notifications;
