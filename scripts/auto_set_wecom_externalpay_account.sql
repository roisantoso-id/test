-- 自动把 rmb_public_qr 类型的第一个收款账户绑定为企微对外收款入账账户
-- 用法：
--   cd /www/wwwroot/os.bantuqifu.com
--   sqlite3 data/bantucrm.db < scripts/auto_set_wecom_externalpay_account.sql

.mode column
.headers on

-- 1. 看一下当前所有 rmb_public_qr 账户
SELECT '== 候选账户（rmb_public_qr 类型） ==' as info;
SELECT id, company_name, bank_name, account_number, account_name FROM payment_accounts
 WHERE type='rmb_public_qr' AND status='active' ORDER BY id;

-- 2. 写入 system_settings（取 id 最小的那个）
INSERT INTO system_settings (setting_key, setting_value, updated_at)
VALUES ('wecom_externalpay_account_id',
        (SELECT id FROM payment_accounts WHERE type='rmb_public_qr' AND status='active' ORDER BY id LIMIT 1),
        (datetime('now','+7 hours')))
ON CONFLICT(setting_key) DO UPDATE SET
  setting_value = (SELECT id FROM payment_accounts WHERE type='rmb_public_qr' AND status='active' ORDER BY id LIMIT 1),
  updated_at = (datetime('now','+7 hours'));

-- 3. 核对
SELECT '== 现在配置 ==' as info;
SELECT setting_key, setting_value FROM system_settings
 WHERE setting_key IN ('wecom_externalpay_corpid', 'wecom_externalpay_secret', 'wecom_externalpay_account_id', 'wecom_corpid', 'wecom_secret');
