<?php
/**
 * BantuCRM Database Configuration
 * Uses SQLite for easy deployment
 */

// 全系统统一时区 UTC+7（Asia/Jakarta）
// PHP date()/DateTime 用这个；SQLite 那边在 SQL 里硬编码 '+7 hours'（不依赖 TZ env）
@date_default_timezone_set('Asia/Jakarta');

class Database {
    private static $instance = null;
    private $pdo;

    private function __construct() {
        $dbDir = __DIR__ . '/../data';
        if (!is_dir($dbDir)) {
            mkdir($dbDir, 0755, true);
        }
        $dbPath = $dbDir . '/bantucrm.db';
        $this->pdo = new PDO('sqlite:' . $dbPath);
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        $this->pdo->exec('PRAGMA journal_mode=WAL');
        $this->pdo->exec('PRAGMA foreign_keys=ON');
        // 撞 SQLite 写锁时最多等 10 秒（10000 毫秒）再放弃，而不是立刻报 "database is locked"。
        // 大多数并发写冲突在几十毫秒内就过去了，这一行让 API 请求对短暂锁竞争透明。
        // 长跑脚本（sync_kbli.php / import_kbli_pdf.php）会再单独覆盖成 30 秒。
        $this->pdo->exec('PRAGMA busy_timeout = 10000');
        // 性能调优（WAL 下安全且收益高）：
        // - synchronous=NORMAL：WAL 下 fsync 频率减半，写入延迟约下降 50%，崩溃恢复仍由 WAL 保证（默认 FULL 过于保守）
        // - cache_size=-20000：page cache 设 ~20 MB（负值=KB），命中率显著提升
        // - temp_store=MEMORY：临时表/排序走内存，加速 GROUP BY / ORDER BY
        // - mmap_size=256 MB：读走 mmap，减少 read() syscall
        $this->pdo->exec('PRAGMA synchronous = NORMAL');
        $this->pdo->exec('PRAGMA cache_size = -20000');
        $this->pdo->exec('PRAGMA temp_store = MEMORY');
        $this->pdo->exec('PRAGMA mmap_size = 268435456');
    }

    public static function getInstance() {
        if (self::$instance === null) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    public function getConnection() {
        return $this->pdo;
    }

    /**
     * Initialize database tables and seed data
     */
    public function initialize() {
        $pdo = $this->pdo;

        // Products / Services
        $pdo->exec("CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT UNIQUE NOT NULL,
            name_zh TEXT NOT NULL,
            name_en TEXT NOT NULL,
            name_id TEXT NOT NULL,
            type TEXT NOT NULL,
            category TEXT DEFAULT '',
            price REAL DEFAULT 0,
            unit TEXT DEFAULT 'IDR',
            status TEXT DEFAULT 'active',
            description TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Add category column if it doesn't exist (migration for existing databases)
        try {
            $pdo->exec("ALTER TABLE products ADD COLUMN category TEXT DEFAULT ''");
        } catch (PDOException $e) {}
        // Migration: add price columns for cost/channel/direct pricing
        try {
            $pdo->exec("ALTER TABLE products ADD COLUMN cost_price REAL DEFAULT 0");
        } catch (PDOException $e) {}
        try {
            $pdo->exec("ALTER TABLE products ADD COLUMN channel_price_idr REAL DEFAULT 0");
        } catch (PDOException $e) {}
        try {
            $pdo->exec("ALTER TABLE products ADD COLUMN channel_price_cny REAL DEFAULT 0");
        } catch (PDOException $e) {}
        try {
            $pdo->exec("ALTER TABLE products ADD COLUMN price_idr REAL DEFAULT 0");
        } catch (PDOException $e) {}
        try {
            $pdo->exec("ALTER TABLE products ADD COLUMN price_cny REAL DEFAULT 0");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }
        try { $pdo->exec("ALTER TABLE products ADD COLUMN subcategory TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN delivery_time TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN required_documents TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN delivery_documents TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN sla TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN commission_rate REAL DEFAULT 0"); } catch (PDOException $e) {}
        // 是否计提执行绩效：1=是（默认），0=否（例如代缴类无利润、无绩效）
        try { $pdo->exec("ALTER TABLE products ADD COLUMN has_executor_commission INTEGER DEFAULT 1"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN channel_delivery_time TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN delivery_steps TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 服务排序编号：值越大越排前面；同值回退 code 字典序。默认 0 表示无优先级（排末尾）
        try { $pdo->exec("ALTER TABLE products ADD COLUMN sort_order INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // 文档 schema：仓库 config/doc_schemas/{code}.json 的文件名（不含扩展），空 = 不启用 schema 走老的 required_documents 列表
        try { $pdo->exec("ALTER TABLE products ADD COLUMN document_schema_code TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 财税服务专用：周期单位 month/quarter/year；是否允许补报历史期；提交窗口提示文案
        try { $pdo->exec("ALTER TABLE products ADD COLUMN period_unit TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN allow_backfill INTEGER DEFAULT 1"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE products ADD COLUMN period_window_hint TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 客户尾款门户：token 仅一个，不带 password（客户体验最少摩擦）
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN tail_payment_token TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // 资料变更日志（商机办理资料 / 任务交付件 / 申请人文件 / 付款凭证 统一）
        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS document_change_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                opportunity_id INTEGER DEFAULT 0,
                delivery_task_id INTEGER DEFAULT 0,
                applicant_idx INTEGER DEFAULT 0,
                scope TEXT DEFAULT '',          -- opportunity_doc / delivery_file / applicant_file / payment_proof
                doc_name TEXT DEFAULT '',
                action TEXT DEFAULT '',         -- upload / replace / delete
                file_name TEXT DEFAULT '',
                file_path TEXT DEFAULT '',
                user_id INTEGER DEFAULT 0,
                user_name TEXT DEFAULT '',      -- 'customer' = 客户 portal 上传
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )");
            $pdo->exec("CREATE INDEX IF NOT EXISTS idx_doc_log_opp ON document_change_logs (opportunity_id)");
            $pdo->exec("CREATE INDEX IF NOT EXISTS idx_doc_log_task ON document_change_logs (delivery_task_id)");
        } catch (PDOException $e) {}
        // 资料变更日志加 服务名 + unit_key（资料名前展示「服务内容 #序号」）
        try { $pdo->exec("ALTER TABLE document_change_logs ADD COLUMN service_name TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE document_change_logs ADD COLUMN unit_key TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // KBLI 缓存：从 OSS / 第三方源拉取后落库，7 天过期重新取
        $pdo->exec("CREATE TABLE IF NOT EXISTS kbli_cache (
            code TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            title_zh TEXT DEFAULT '',
            description TEXT DEFAULT '',
            description_zh TEXT DEFAULT '',
            risk_level TEXT DEFAULT '',
            risk_detail TEXT DEFAULT '',
            oss_detail_id TEXT DEFAULT '',
            min_capital INTEGER DEFAULT 0,
            source TEXT DEFAULT '',
            fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_kbli_cache_title ON kbli_cache(title)"); } catch (PDOException $e) {}
        // risk_detail：按经营规模(微/小/中/大)分的风险等级+许可类型 JSON，从 OSS 详情页抓
        try { $pdo->exec("ALTER TABLE kbli_cache ADD COLUMN risk_detail TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // oss_detail_id：OSS 详情页的 UUID，用来拼 https://oss.go.id/en/kbli/detail/{id} 链接
        try { $pdo->exec("ALTER TABLE kbli_cache ADD COLUMN oss_detail_id TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // description_zh：业务描述的中文翻译（OpenAI）；description 是印尼文原文
        try { $pdo->exec("ALTER TABLE kbli_cache ADD COLUMN description_zh TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // 商机表单数据（schema 模式下结构化字段值，每商机+服务条目+申请单位 一行）
        // 文件字段不在这里，仍写到 opportunity_documents（doc_name 用 schema field key 或 subject.{id}.{key}）
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_form_data (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            quotation_item_id INTEGER NOT NULL,
            unit_key TEXT DEFAULT '',
            schema_code TEXT NOT NULL,
            schema_version TEXT DEFAULT '',
            data_json TEXT NOT NULL DEFAULT '{}',
            legacy_migrated INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(opportunity_id, quotation_item_id, unit_key)
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_opportunity_form_data_opp ON opportunity_form_data(opportunity_id)"); } catch (PDOException $e) {}
        // Quotation items: per-line unit config (applicants list for per_unit, start_month+period_count for periodic)
        try { $pdo->exec("ALTER TABLE quotation_items ADD COLUMN unit_config TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 商标类报价：每个商标注册的类目数（仅商标类产品填，其它默认 1）
        try { $pdo->exec("ALTER TABLE quotation_items ADD COLUMN category_count INTEGER DEFAULT 1"); } catch (PDOException $e) {}
        // Opportunity documents: group key for per_unit (applicant name/index)
        try { $pdo->exec("ALTER TABLE opportunity_documents ADD COLUMN unit_key TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 把客户资料行 upsert 锁到报价项粒度（解决同一产品选两次互相覆盖 bug），
        // 并引入 unit_key 区分同一项数量>1 时的第 N 份资料
        try { $pdo->exec("ALTER TABLE opportunity_documents ADD COLUMN quotation_item_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}

        // Google Translate 缓存表（避免反复调用同一条翻译消耗配额）
        $pdo->exec("CREATE TABLE IF NOT EXISTS translations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source_text TEXT NOT NULL,
            target_lang TEXT NOT NULL,
            translated TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(source_text, target_lang)
        )");
        // Delivery tasks expansion
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN delivery_steps TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN step_progress TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN delivery_files TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN required_delivery_documents TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN started_at DATETIME"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN completed_at DATETIME"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN assigned_at DATETIME"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN rejection_reason TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN customer_notes TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // Collection-mode aware fields
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN collection_mode TEXT DEFAULT 'single'"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN unit_key TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN unit_label TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN period_index INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN period_label TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN period_start DATE"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN period_end DATE"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN scheduled_activate_at DATE"); } catch (PDOException $e) {}

        // 回填：已存在的 periodic 任务从 service_name 前缀【服务周期 YYYY-MM-DD ~ YYYY-MM-DD】解析到独立列
        try {
            $rows = $pdo->query("SELECT id, service_name FROM delivery_tasks
                                 WHERE (period_start IS NULL OR period_start = '')
                                   AND service_name LIKE '【服务周期%'")->fetchAll(PDO::FETCH_ASSOC);
            $upd = $pdo->prepare("UPDATE delivery_tasks SET period_start=?, period_end=?, period_label=? WHERE id=?");
            foreach ($rows as $r) {
                if (preg_match('/^【服务周期\s*(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})】/u', (string)$r['service_name'], $m)) {
                    $upd->execute([$m[1], $m[2], $m[1].' ~ '.$m[2], (int)$r['id']]);
                }
            }
        } catch (PDOException $e) { /* 容错：列还不存在或表为空时跳过 */ }

        // 回填 pass 2：service_name 没有前缀的老任务，从 quotation_items.unit_config 计算
        try {
            $rows2 = $pdo->query("
                SELECT dt.id, qi.unit_config, qi.quantity, p.period_unit
                FROM delivery_tasks dt
                LEFT JOIN quotation_items qi ON qi.opportunity_id = dt.opportunity_id AND qi.product_id = dt.product_id
                LEFT JOIN products p ON p.id = dt.product_id
                WHERE (dt.period_start IS NULL OR dt.period_start = '')
                  AND qi.unit_config IS NOT NULL AND qi.unit_config LIKE '%service_period%'
            ")->fetchAll(PDO::FETCH_ASSOC);
            $upd2 = $pdo->prepare("UPDATE delivery_tasks SET period_start=?, period_end=?, period_label=? WHERE id=?");
            foreach ($rows2 as $r) {
                $uc = json_decode((string)($r['unit_config'] ?? ''), true);
                if (!is_array($uc)) continue;
                $sp = $uc['service_period'] ?? null;
                if (empty($sp['start_date'])) continue;
                try {
                    $start = new DateTime((string)$sp['start_date']);
                    $qty = max(1, (int)($r['quantity'] ?? 1));
                    $unit = strtolower((string)($r['period_unit'] ?? 'month'));
                    $monthsPerUnit = $unit === 'year' ? 12 : ($unit === 'quarter' ? 3 : 1);
                    $totalMonths = $qty * $monthsPerUnit;
                    $end = (clone $start)->modify("+{$totalMonths} months")->modify('-1 day');
                    $upd2->execute([
                        $start->format('Y-m-d'),
                        $end->format('Y-m-d'),
                        $start->format('Y-m-d') . ' ~ ' . $end->format('Y-m-d'),
                        (int)$r['id'],
                    ]);
                } catch (Exception $e) {}
            }
        } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN daily_reports TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 多申请人支持：per_unit 场景下一条任务承载 N 个申请人，每人独立护照/护照号/文件
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN applicants TEXT DEFAULT '[]'"); } catch (PDOException $e) {}
        // 供应商门户
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN vendor_portal_token TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN vendor_portal_password TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN vendor_portal_enabled INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN vendor_instructions TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // 供应商门户：待审核上传
        $pdo->exec("CREATE TABLE IF NOT EXISTS vendor_portal_uploads (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER NOT NULL,
            doc_name TEXT DEFAULT '',
            file_name TEXT NOT NULL,
            file_path TEXT NOT NULL,
            file_size INTEGER DEFAULT 0,
            uploader_note TEXT DEFAULT '',
            status TEXT DEFAULT 'pending',
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            reviewed_by INTEGER DEFAULT 0,
            reviewed_at DATETIME,
            review_notes TEXT DEFAULT ''
        )");

        // Customers
        $pdo->exec("CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            short_name TEXT DEFAULT '',
            contact_person TEXT,
            email TEXT,
            phone TEXT,
            wechat TEXT DEFAULT '',
            type TEXT DEFAULT 'corporate',
            industry TEXT DEFAULT '',
            country TEXT,
            address TEXT,
            level TEXT DEFAULT 'L5',
            group_id TEXT DEFAULT '',
            group_name TEXT DEFAULT '',
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Migration: add new columns to customers if they don't exist
        try {
            $pdo->exec("ALTER TABLE customers ADD COLUMN short_name TEXT DEFAULT ''");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }
        try {
            $pdo->exec("ALTER TABLE customers ADD COLUMN wechat TEXT DEFAULT ''");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }
        try {
            $pdo->exec("ALTER TABLE customers ADD COLUMN group_id TEXT DEFAULT ''");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }
        try {
            $pdo->exec("ALTER TABLE customers ADD COLUMN group_name TEXT DEFAULT ''");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }
        // 群编号唯一索引（仅约束非空，允许多个空串 —— 历史数据兼容）
        try {
            $pdo->exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_group_id_unique ON customers(group_id) WHERE group_id != ''");
        } catch (PDOException $e) { /* 历史重复数据会让索引创建失败，忽略 */ }
        try {
            $pdo->exec("ALTER TABLE customers ADD COLUMN level TEXT DEFAULT 'L5'");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }

        // Leads
        $pdo->exec("CREATE TABLE IF NOT EXISTS leads (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            contact_person TEXT,
            email TEXT,
            phone TEXT,
            source TEXT DEFAULT 'website',
            status TEXT DEFAULT 'new',
            expected_amount REAL DEFAULT 0,
            service_type TEXT,
            owner TEXT,
            notes TEXT,
            customer_id INTEGER,
            requirement TEXT DEFAULT '',
            pool_type TEXT DEFAULT 'private',
            released_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id)
        )");

        // Migration: add new columns to leads if they don't exist
        try {
            $pdo->exec("ALTER TABLE leads ADD COLUMN requirement TEXT DEFAULT ''");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }
        try {
            $pdo->exec("ALTER TABLE leads ADD COLUMN pool_type TEXT DEFAULT 'private'");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }
        try {
            $pdo->exec("ALTER TABLE leads ADD COLUMN released_at DATETIME");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }

        // Lead Follow-ups
        $pdo->exec("CREATE TABLE IF NOT EXISTS lead_followups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            lead_id INTEGER NOT NULL,
            user_id INTEGER,
            user_name TEXT,
            content TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (lead_id) REFERENCES leads(id)
        )");

        // Opportunities
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            lead_id INTEGER,
            customer_id INTEGER,
            name TEXT NOT NULL,
            contact_person TEXT,
            phone TEXT,
            requirement TEXT,
            status TEXT DEFAULT 'quoting',
            currency TEXT DEFAULT 'IDR',
            total_amount REAL DEFAULT 0,
            owner TEXT,
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (lead_id) REFERENCES leads(id),
            FOREIGN KEY (customer_id) REFERENCES customers(id)
        )");

        // 工作计划（每人自己的待办，按四象限分类，可关联商机/客户）
        $pdo->exec("CREATE TABLE IF NOT EXISTS work_plans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            plan_date TEXT NOT NULL,
            quadrant INTEGER NOT NULL DEFAULT 2,
            opportunity_id INTEGER DEFAULT 0,
            customer_id INTEGER DEFAULT 0,
            status TEXT DEFAULT 'pending',
            remark TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        try {
            $pdo->exec("CREATE INDEX IF NOT EXISTS idx_work_plans_user_date ON work_plans(user_id, plan_date)");
        } catch (PDOException $e) { /* ignore */ }
        try {
            $pdo->exec("ALTER TABLE work_plans ADD COLUMN pomodoro_count INTEGER DEFAULT 0");
        } catch (PDOException $e) { /* 列已存在，忽略 */ }

        // 节假日缓存（中国/印尼，按年从公开数据源拉取后落库；type: holiday 放假 / workday 调休补班）
        $pdo->exec("CREATE TABLE IF NOT EXISTS holiday_cache (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            year INTEGER NOT NULL,
            country TEXT NOT NULL,
            holiday_date TEXT NOT NULL,
            name TEXT NOT NULL,
            type TEXT NOT NULL DEFAULT 'holiday',
            fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        try {
            $pdo->exec("CREATE INDEX IF NOT EXISTS idx_holiday_cache_year ON holiday_cache(year, country)");
        } catch (PDOException $e) { /* ignore */ }

        // Quotation Items
        $pdo->exec("CREATE TABLE IF NOT EXISTS quotation_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            product_id INTEGER,
            service_name TEXT NOT NULL,
            quantity INTEGER DEFAULT 1,
            unit_price REAL DEFAULT 0,
            amount REAL DEFAULT 0,
            notes TEXT,
            FOREIGN KEY (opportunity_id) REFERENCES opportunities(id),
            FOREIGN KEY (product_id) REFERENCES products(id)
        )");

        // Contracts
        $pdo->exec("CREATE TABLE IF NOT EXISTS contracts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            contract_no TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            customer_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            amount REAL DEFAULT 0,
            sign_date DATE,
            start_date DATE,
            end_date DATE,
            status TEXT DEFAULT 'draft',
            progress INTEGER DEFAULT 0,
            steps TEXT,
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id)
        )");

        // Invoices
        $pdo->exec("CREATE TABLE IF NOT EXISTS invoices (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            invoice_no TEXT UNIQUE NOT NULL,
            contract_id INTEGER,
            customer_id INTEGER NOT NULL,
            amount REAL DEFAULT 0,
            invoice_date DATE,
            due_date DATE,
            status TEXT DEFAULT 'unpaid',
            description TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (contract_id) REFERENCES contracts(id),
            FOREIGN KEY (customer_id) REFERENCES customers(id)
        )");

        // Finance Records
        $pdo->exec("CREATE TABLE IF NOT EXISTS finance (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL,
            category TEXT NOT NULL,
            amount REAL DEFAULT 0,
            record_date DATE,
            description TEXT,
            contract_id INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (contract_id) REFERENCES contracts(id)
        )");

        // Users
        $pdo->exec("CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            name TEXT NOT NULL,
            role TEXT DEFAULT 'staff',
            email TEXT,
            lang TEXT DEFAULT 'zh',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Activity Log
        $pdo->exec("CREATE TABLE IF NOT EXISTS activities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            content_zh TEXT,
            content_en TEXT,
            content_id TEXT,
            user_id INTEGER,
            related_type TEXT,
            related_id INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Migration: add stage column to opportunities
        try {
            $pdo->exec("ALTER TABLE opportunities ADD COLUMN stage TEXT DEFAULT 'quotation'");
        } catch (PDOException $e) {
            // Column already exists, ignore
        }

        // Payment account settings
        $pdo->exec("CREATE TABLE IF NOT EXISTS payment_accounts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL,
            company_name TEXT NOT NULL,
            bank_name TEXT NOT NULL,
            account_number TEXT NOT NULL,
            account_name TEXT NOT NULL,
            branch TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // 银行明细：每个收款账户的逐笔流水（手动录入 / AI 识别对账单 / 企微 API）
        // dedup_hash 防重，account_id+dedup_hash UNIQUE
        $pdo->exec("CREATE TABLE IF NOT EXISTS bank_transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            account_id INTEGER NOT NULL,
            txn_date TEXT NOT NULL,           -- 'YYYY-MM-DD HH:MM:SS' 或 'YYYY-MM-DD'
            amount REAL NOT NULL,             -- 正=入账，负=出账
            currency TEXT NOT NULL,           -- CNY / IDR
            counterparty TEXT DEFAULT '',     -- 对方户名 / 摘要主体
            reference TEXT DEFAULT '',        -- 摘要 / 备注 / 用途
            bank_ref TEXT DEFAULT '',         -- 银行流水号（若有，去重首选）
            dedup_hash TEXT NOT NULL,         -- md5(account_id|txn_date|amount|counterparty|bank_ref)
            source TEXT DEFAULT 'manual',     -- manual / import_bca / import_icbc / import_cmb / wecom_api / ai_parse
            raw_json TEXT DEFAULT '',         -- AI 解析的原始片段，便于追溯
            notes TEXT DEFAULT '',
            matched_payment_id INTEGER DEFAULT 0,  -- 对账到的 opportunity_payments.id
            imported_by INTEGER DEFAULT 0,
            imported_by_name TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(account_id, dedup_hash)
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_bank_txn_account_date ON bank_transactions(account_id, txn_date DESC)"); } catch (PDOException $e) {}

        // 企微外部联系人（客户）名称缓存：external_userid → name/微信昵称
        // 调企微 externalcontact/get 拿到的，避免每次同步都重复调（费 API 配额）
        $pdo->exec("CREATE TABLE IF NOT EXISTS wecom_contact_cache (
            external_userid TEXT PRIMARY KEY,
            name TEXT DEFAULT '',          -- 微信昵称 / 备注名
            corp_name TEXT DEFAULT '',     -- 客户所在企业名（非企业用户为空）
            avatar TEXT DEFAULT '',
            type INTEGER DEFAULT 0,        -- 1=微信用户 2=企业微信用户
            fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Opportunity files (contracts, payment proofs)
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            file_type TEXT NOT NULL,
            file_name TEXT NOT NULL,
            file_path TEXT NOT NULL,
            amount REAL DEFAULT 0,
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (opportunity_id) REFERENCES opportunities(id)
        )");

        // Opportunity payment/invoice records
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            payment_method TEXT NOT NULL,
            payment_ratio TEXT DEFAULT '100%',
            account_id INTEGER,
            amount REAL DEFAULT 0,
            billing_company TEXT DEFAULT '',
            billing_tax_number TEXT DEFAULT '',
            billing_address TEXT DEFAULT '',
            billing_phone TEXT DEFAULT '',
            billing_bank_info TEXT DEFAULT '',
            status TEXT DEFAULT 'pending',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (opportunity_id) REFERENCES opportunities(id),
            FOREIGN KEY (account_id) REFERENCES payment_accounts(id)
        )");

        // Migration: add required_documents to products
        try {
            $pdo->exec("ALTER TABLE products ADD COLUMN required_documents TEXT DEFAULT '[]'");
        } catch (PDOException $e) {}

        // Opportunity documents (customer submitted materials per service)
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            product_id INTEGER,
            doc_name TEXT NOT NULL,
            doc_type TEXT DEFAULT 'file',
            file_path TEXT DEFAULT '',
            file_name TEXT DEFAULT '',
            text_value TEXT DEFAULT '',
            status TEXT DEFAULT 'pending',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (opportunity_id) REFERENCES opportunities(id),
            FOREIGN KEY (product_id) REFERENCES products(id)
        )");

        // Customer Sources (客户来源设置)
        $pdo->exec("CREATE TABLE IF NOT EXISTS customer_sources (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            code TEXT DEFAULT '',
            input_type TEXT DEFAULT '',
            sort_order INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Seed default customer sources if empty
        try {
            $count = $pdo->query("SELECT COUNT(*) FROM customer_sources")->fetchColumn();
            if ($count == 0) {
                $sources = [
                    ['官网', 'website', ''],
                    ['外部投放扫码', 'ads_scan', ''],
                    ['客户转介绍', 'referral', ''],
                    ['渠道推荐', 'channel', 'channel'],
                    ['其他', 'other', 'text'],
                ];
                $stmt = $pdo->prepare("INSERT INTO customer_sources (name, code, input_type, sort_order, status) VALUES (?, ?, ?, ?, 'active')");
                foreach ($sources as $i => $s) { $stmt->execute([$s[0], $s[1], $s[2], $i + 1]); }
            }
        } catch (PDOException $e) {}

        // Migration: add phone and status to users
        try { $pdo->exec("ALTER TABLE users ADD COLUMN phone TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'active'"); } catch (PDOException $e) {}

        // Migration: add tax fields to opportunity_payments
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN tax_type TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN tax_rate REAL DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN tax_amount REAL DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN untaxed_amount REAL DEFAULT 0"); } catch (PDOException $e) {}

        // Migration: 内部财务确认到账字段
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN confirmed_by INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN confirmed_at DATETIME DEFAULT NULL"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN actual_amount REAL DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN confirmation_notes TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // Migration: opportunity_files 关联 payment_id（凭证绑定到具体 payment 行；uploaded_by 记录上传者）
        try { $pdo->exec("ALTER TABLE opportunity_files ADD COLUMN payment_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_files ADD COLUMN uploaded_by INTEGER DEFAULT 0"); } catch (PDOException $e) {}

        // Migration: opportunities 加 signed_at（首张收据生成时盖戳；UI 在 developing 阶段显示"已签约"子状态）
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN signed_at DATETIME"); } catch (PDOException $e) {}
        // 回填历史商机：有任何 payment 的 → signed_at 取该商机最早 payment.created_at
        try {
            $pdo->exec("UPDATE opportunities
                        SET signed_at = (SELECT MIN(created_at) FROM opportunity_payments op WHERE op.opportunity_id = opportunities.id)
                        WHERE signed_at IS NULL
                          AND EXISTS (SELECT 1 FROM opportunity_payments op WHERE op.opportunity_id = opportunities.id)");
        } catch (PDOException $e) {}

        // Migration: opportunities 加 流失原因/流失时间（标记为已流失时填写）
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN lost_reason TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN lost_at DATETIME"); } catch (PDOException $e) {}

        // Migration: add pool field to opportunities (公海/私海)
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN pool TEXT DEFAULT 'private'"); } catch (PDOException $e) {}

        // Migration: quotation discount fields
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN quotation_discount_type TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN quotation_discount_value REAL DEFAULT 0"); } catch (PDOException $e) {}
        // 客户属性：'direct' (直客) / 'channel' (渠道) — 决定取直客价/渠道价
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN customer_type TEXT DEFAULT 'direct'"); } catch (PDOException $e) {}

        // 报价价格变更日志（审计）
        $pdo->exec("CREATE TABLE IF NOT EXISTS quotation_price_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            product_id INTEGER DEFAULT 0,
            service_name TEXT DEFAULT '',
            old_price REAL DEFAULT 0,
            new_price REAL DEFAULT 0,
            old_quantity INTEGER DEFAULT 0,
            new_quantity INTEGER DEFAULT 0,
            currency TEXT DEFAULT 'IDR',
            customer_type TEXT DEFAULT 'direct',
            change_kind TEXT DEFAULT 'update',
            changed_by_user_id INTEGER DEFAULT 0,
            changed_by_name TEXT DEFAULT '',
            changed_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_qpl_opp ON quotation_price_logs(opportunity_id, changed_at DESC)"); } catch (PDOException $e) {}

        // Migration: customer self-service portal for document submission
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN customer_portal_token TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN customer_portal_password TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN customer_portal_enabled INTEGER DEFAULT 0"); } catch (PDOException $e) {}

        // Migration: tail payment tracking (交付完成时间 + 上次提醒时间)
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN delivery_completed_at DATETIME DEFAULT NULL"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN tail_payment_last_notified_at DATETIME DEFAULT NULL"); } catch (PDOException $e) {}

        // 内部财务：供应商 + 服务↔供应商 N:N
        $pdo->exec("CREATE TABLE IF NOT EXISTS vendors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            code TEXT DEFAULT '',
            contact_person TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            email TEXT DEFAULT '',
            address TEXT DEFAULT '',
            currency TEXT DEFAULT 'IDR',
            settlement_bank_name TEXT DEFAULT '',
            settlement_account_name TEXT DEFAULT '',
            settlement_account_number TEXT DEFAULT '',
            settlement_bank_branch TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        $pdo->exec("CREATE TABLE IF NOT EXISTS product_vendors (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER NOT NULL,
            vendor_id INTEGER NOT NULL,
            default_cost REAL DEFAULT 0,
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(product_id, vendor_id)
        )");

        // 供应商覆盖的服务分类（替代 product_vendors 的粒度）
        $pdo->exec("CREATE TABLE IF NOT EXISTS vendor_categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            vendor_id INTEGER NOT NULL,
            category TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(vendor_id, category)
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_vendor_categories_cat ON vendor_categories(category)"); } catch (PDOException $e) {}

        // 任务成本登记（执行人在完成任务时提交；一个任务可多条）
        $pdo->exec("CREATE TABLE IF NOT EXISTS task_costs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER NOT NULL,
            opportunity_id INTEGER NOT NULL,
            product_id INTEGER DEFAULT 0,
            vendor_id INTEGER DEFAULT 0,
            amount REAL NOT NULL DEFAULT 0,
            currency TEXT DEFAULT 'IDR',
            status TEXT DEFAULT 'pending',
            settlement_batch_id INTEGER DEFAULT 0,
            proof_files TEXT DEFAULT '[]',
            notes TEXT DEFAULT '',
            submitted_by INTEGER DEFAULT 0,
            submitted_by_name TEXT DEFAULT '',
            submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            cancelled_reason TEXT DEFAULT '',
            cancelled_by INTEGER DEFAULT 0,
            cancelled_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // 商机跟进记录
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_followups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            content TEXT NOT NULL,
            author_id INTEGER DEFAULT 0,
            author_name TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_opp_followups_opp ON opportunity_followups(opportunity_id, created_at)"); } catch (PDOException $e) {}

        // 付款凭证提醒节流
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN last_proof_reminder_at DATETIME"); } catch (PDOException $e) {}
        // 发票申请（对公人民币且 billing_company 非空时自动置为 pending）
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN invoice_status TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN invoice_files TEXT DEFAULT '[]'"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN invoice_issued_at DATETIME"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN invoice_issued_by INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN invoice_issued_by_name TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN invoice_notes TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 商机办理资料每日提醒节流
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN docs_reminder_last_at DATETIME"); } catch (PDOException $e) {}

        // === 商机中途终止 + 部分退款 ===
        // opportunity_payments 增加 payment_type：'receipt'（正向收款）/ 'refund'（退款，金额为负）
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN payment_type TEXT DEFAULT 'receipt'"); } catch (PDOException $e) {}
        // opportunity_payments 关联终止单（退款记录的来源）
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN termination_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // opportunities 加终止字段
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN terminated_at DATETIME"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunities ADD COLUMN termination_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // 终止单表
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_terminations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            status TEXT DEFAULT 'pending',
            reason TEXT DEFAULT '',
            requested_refund REAL DEFAULT 0,
            actual_refund REAL DEFAULT 0,
            currency TEXT DEFAULT 'IDR',
            requested_by INTEGER DEFAULT 0,
            requested_by_name TEXT DEFAULT '',
            requested_at DATETIME,
            approved_by INTEGER DEFAULT 0,
            approved_by_name TEXT DEFAULT '',
            approved_at DATETIME,
            refunded_by INTEGER DEFAULT 0,
            refunded_by_name TEXT DEFAULT '',
            refunded_at DATETIME,
            rejected_reason TEXT DEFAULT '',
            refund_proof_files TEXT DEFAULT '[]',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // 商机毛利快照 + 提成发放记录
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_profits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL UNIQUE,
            owner TEXT DEFAULT '',
            currency TEXT DEFAULT 'IDR',
            revenue REAL DEFAULT 0,
            vendor_cost REAL DEFAULT 0,
            channel_cost REAL DEFAULT 0,
            gross_profit REAL DEFAULT 0,
            commission_rate REAL DEFAULT 0,
            commission REAL DEFAULT 0,
            notes TEXT DEFAULT '',
            locked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            released_at DATETIME,
            released_by INTEGER DEFAULT 0,
            released_by_name TEXT DEFAULT '',
            released_notes TEXT DEFAULT ''
        )");

        // 执行人员提成（商机结清时按任务数均分到各执行人）
        $pdo->exec("CREATE TABLE IF NOT EXISTS executor_commissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            task_id INTEGER NOT NULL,
            executor_id INTEGER NOT NULL,
            executor_name TEXT DEFAULT '',
            currency TEXT DEFAULT 'IDR',
            gross_profit_share REAL DEFAULT 0,
            commission_rate REAL DEFAULT 0,
            commission REAL DEFAULT 0,
            notes TEXT DEFAULT '',
            locked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            released_at DATETIME,
            released_by INTEGER DEFAULT 0,
            released_by_name TEXT DEFAULT '',
            released_notes TEXT DEFAULT '',
            UNIQUE(task_id)
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_exec_comm_executor ON executor_commissions(executor_id, released_at)"); } catch (PDOException $e) {}

        // 供应商结算批次
        $pdo->exec("CREATE TABLE IF NOT EXISTS vendor_settlements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            vendor_id INTEGER NOT NULL,
            currency TEXT DEFAULT 'IDR',
            total_amount REAL NOT NULL DEFAULT 0,
            cost_count INTEGER DEFAULT 0,
            proof_files TEXT DEFAULT '[]',
            notes TEXT DEFAULT '',
            settled_by INTEGER DEFAULT 0,
            settled_by_name TEXT DEFAULT '',
            settled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        // 二次结算模式：迁移 vendor_settlements 加 status（老数据按 settled 计，不影响历史视图）
        try { $pdo->exec("ALTER TABLE vendor_settlements ADD COLUMN status TEXT DEFAULT 'settled'"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE vendor_settlements ADD COLUMN batch_no TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE vendor_settlements ADD COLUMN created_by INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE vendor_settlements ADD COLUMN created_by_name TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // 销售提成结算批次
        $pdo->exec("CREATE TABLE IF NOT EXISTS commission_settlements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            batch_no TEXT DEFAULT '',
            owner_name TEXT NOT NULL,
            currency TEXT DEFAULT 'IDR',
            total_amount REAL NOT NULL DEFAULT 0,
            item_count INTEGER DEFAULT 0,
            status TEXT DEFAULT 'pending_proof',
            proof_files TEXT DEFAULT '[]',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_by INTEGER DEFAULT 0,
            created_by_name TEXT DEFAULT '',
            settled_at DATETIME,
            settled_by INTEGER DEFAULT 0,
            settled_by_name TEXT DEFAULT ''
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_comm_settle_status ON commission_settlements(status, created_at)"); } catch (PDOException $e) {}

        // 执行绩效结算批次
        $pdo->exec("CREATE TABLE IF NOT EXISTS executor_commission_settlements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            batch_no TEXT DEFAULT '',
            executor_id INTEGER NOT NULL,
            executor_name TEXT NOT NULL,
            currency TEXT DEFAULT 'IDR',
            total_amount REAL NOT NULL DEFAULT 0,
            item_count INTEGER DEFAULT 0,
            status TEXT DEFAULT 'pending_proof',
            proof_files TEXT DEFAULT '[]',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_by INTEGER DEFAULT 0,
            created_by_name TEXT DEFAULT '',
            settled_at DATETIME,
            settled_by INTEGER DEFAULT 0,
            settled_by_name TEXT DEFAULT ''
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_exec_settle_status ON executor_commission_settlements(status, created_at)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_exec_settle_executor ON executor_commission_settlements(executor_id)"); } catch (PDOException $e) {}

        // 明细表加批次关联字段（老行 batch_id=0 表示未进入任何批次）
        try { $pdo->exec("ALTER TABLE opportunity_profits ADD COLUMN settlement_batch_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE executor_commissions ADD COLUMN settlement_batch_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}

        // 渠道：commission_ratio = 渠道佣金比例（%，作用于净利润）
        try { $pdo->exec("ALTER TABLE channels ADD COLUMN commission_ratio REAL DEFAULT 0"); } catch (PDOException $e) {}
        // 客户：channel_id = 关联渠道（新客户起启用）
        try { $pdo->exec("ALTER TABLE customers ADD COLUMN channel_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // 客户：passport_number = 护照号（ITK/ITAS 自动关联键，新客户起启用）
        try { $pdo->exec("ALTER TABLE customers ADD COLUMN passport_number TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_customers_passport ON customers(passport_number)"); } catch (PDOException $e) {}

        // 邮件收件箱 - 记录 IMAP 同步回来的 eVISA / ITK/ITAS 邮件
        $pdo->exec("CREATE TABLE IF NOT EXISTS mailbox_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            imap_uid INTEGER,
            message_id TEXT DEFAULT '',
            subject TEXT DEFAULT '',
            from_addr TEXT DEFAULT '',
            received_at DATETIME,
            kind TEXT DEFAULT '',
            processed_at DATETIME,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(imap_uid)
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_mbox_messages_received ON mailbox_messages(received_at DESC)"); } catch (PDOException $e) {}

        $pdo->exec("CREATE TABLE IF NOT EXISTS mailbox_attachments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            message_id INTEGER NOT NULL,
            filename TEXT DEFAULT '',
            file_path TEXT DEFAULT '',
            size INTEGER DEFAULT 0,
            kind TEXT DEFAULT '',
            passport_number TEXT DEFAULT '',
            permit_number TEXT DEFAULT '',
            stay_expiry DATE,
            matched_customer_id INTEGER DEFAULT 0,
            matched_opportunity_id INTEGER DEFAULT 0,
            linked_doc_id INTEGER DEFAULT 0,
            status TEXT DEFAULT 'pending',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_mbox_att_status ON mailbox_attachments(status)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_mbox_att_passport ON mailbox_attachments(passport_number)"); } catch (PDOException $e) {}
        // 多申请人匹配：命中哪条 delivery_tasks 的哪个申请人（idx）
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN matched_task_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN matched_applicant_idx INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // eVISA 签证类型 index（B1/C1/C2/D2/E31A...）+ Visa No.
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN visa_index TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN visa_no TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // ITK/ITAS 到期提醒去重：记录上次推送企微群的时间
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN expiry_reminded_at DATETIME DEFAULT NULL"); } catch (PDOException $e) {}
        // 已推送的到期里程碑（逗号分隔，如 "7" / "7,5"）
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN expiry_reminded_milestones TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 到期提醒已处理：标记后不再出现在「到期提醒」Tab
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN expiry_handled_at DATETIME DEFAULT NULL"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN expiry_handled_by TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // ITK/eVISA 文档里识别出的申请人姓名（即使没匹配到商机也能用于到期提醒）
        try { $pdo->exec("ALTER TABLE mailbox_attachments ADD COLUMN applicant_name TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // 渠道应付佣金明细（一商机一条，商机完成/结清时生成）
        $pdo->exec("CREATE TABLE IF NOT EXISTS channel_commissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL UNIQUE,
            channel_id INTEGER NOT NULL,
            channel_name TEXT DEFAULT '',
            currency TEXT DEFAULT 'IDR',
            revenue REAL DEFAULT 0,
            vendor_cost REAL DEFAULT 0,
            channel_cost REAL DEFAULT 0,
            sales_commission REAL DEFAULT 0,
            executor_commission REAL DEFAULT 0,
            net_profit REAL DEFAULT 0,
            ratio REAL DEFAULT 0,
            commission REAL DEFAULT 0,
            notes TEXT DEFAULT '',
            locked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            settlement_batch_id INTEGER DEFAULT 0,
            released_at DATETIME,
            released_by INTEGER DEFAULT 0,
            released_by_name TEXT DEFAULT ''
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_ch_comm_channel ON channel_commissions(channel_id, released_at)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_ch_comm_batch ON channel_commissions(settlement_batch_id)"); } catch (PDOException $e) {}

        // 渠道结算批次（同 commission_settlements 结构）
        $pdo->exec("CREATE TABLE IF NOT EXISTS channel_settlements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            batch_no TEXT DEFAULT '',
            channel_id INTEGER NOT NULL,
            channel_name TEXT NOT NULL,
            currency TEXT DEFAULT 'IDR',
            total_amount REAL NOT NULL DEFAULT 0,
            item_count INTEGER DEFAULT 0,
            status TEXT DEFAULT 'pending_proof',
            proof_files TEXT DEFAULT '[]',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_by INTEGER DEFAULT 0,
            created_by_name TEXT DEFAULT '',
            settled_at DATETIME,
            settled_by INTEGER DEFAULT 0,
            settled_by_name TEXT DEFAULT ''
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_ch_settle_status ON channel_settlements(status, created_at)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_ch_settle_channel ON channel_settlements(channel_id)"); } catch (PDOException $e) {}

        // Opportunity transfer logs (商机流转记录)
        $pdo->exec("CREATE TABLE IF NOT EXISTS opportunity_transfers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            action TEXT NOT NULL,
            from_owner TEXT DEFAULT '',
            to_owner TEXT DEFAULT '',
            from_pool TEXT DEFAULT '',
            to_pool TEXT DEFAULT '',
            operator TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (opportunity_id) REFERENCES opportunities(id)
        )");

        // Migration: add exchange_rate and quotation_currency to opportunity_payments
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN exchange_rate REAL DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN quotation_currency TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE opportunity_payments ADD COLUMN receipt_customer_name TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // Migration: add qr_code_url to payment_accounts
        try { $pdo->exec("ALTER TABLE payment_accounts ADD COLUMN qr_code_url TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // Migration: add source fields to customers
        try { $pdo->exec("ALTER TABLE customers ADD COLUMN source TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE customers ADD COLUMN source_detail TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // Migration: customers 创建人（谁创建了该客户）
        try { $pdo->exec("ALTER TABLE customers ADD COLUMN created_by INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE customers ADD COLUMN created_by_name TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // 一次性回填：所有未登记创建人的老数据都归 Leion
        try {
            $leionId = (int)$pdo->query("SELECT id FROM users WHERE username='Leion' OR name='Leion' LIMIT 1")->fetchColumn();
            if ($leionId > 0) {
                $pdo->prepare("UPDATE customers SET created_by=?, created_by_name='Leion' WHERE (created_by IS NULL OR created_by=0) AND (created_by_name IS NULL OR created_by_name='')")
                    ->execute([$leionId]);
            }
        } catch (PDOException $e) {}

        // Channels (渠道管理)
        $pdo->exec("CREATE TABLE IF NOT EXISTS channels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            channel_no TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL,
            profit_ratio REAL DEFAULT 0,
            settlement_cycle TEXT DEFAULT 'monthly',
            contact_person TEXT DEFAULT '',
            contact_phone TEXT DEFAULT '',
            contact_email TEXT DEFAULT '',
            status TEXT DEFAULT 'active',
            notes TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Delivery Tasks (交付管理)
        $pdo->exec("CREATE TABLE IF NOT EXISTS delivery_tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            opportunity_id INTEGER NOT NULL,
            opportunity_name TEXT DEFAULT '',
            customer_name TEXT DEFAULT '',
            product_id INTEGER,
            service_name TEXT NOT NULL,
            service_code TEXT DEFAULT '',
            assigned_team TEXT DEFAULT '',
            assigned_to INTEGER DEFAULT 0,
            assigned_to_name TEXT DEFAULT '',
            status TEXT DEFAULT 'pending',
            priority TEXT DEFAULT 'normal',
            due_date TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            created_by INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Sales Teams (销售分组)
        $pdo->exec("CREATE TABLE IF NOT EXISTS sales_teams (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            manager_id INTEGER DEFAULT 0,
            notes TEXT DEFAULT '',
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Migration: add team_id to users
        try { $pdo->exec("ALTER TABLE users ADD COLUMN team_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // Migration: add wecom_userid to users (企业微信 UserID，用于推送站内信)
        try { $pdo->exec("ALTER TABLE users ADD COLUMN wecom_userid TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // Migration: add group_number_prefix to sales_teams
        try { $pdo->exec("ALTER TABLE sales_teams ADD COLUMN group_number_prefix TEXT DEFAULT ''"); } catch (PDOException $e) {}
        // Migration: add dispatcher_id to sales_teams（该销售组派单默认中台负责人）
        try { $pdo->exec("ALTER TABLE sales_teams ADD COLUMN dispatcher_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // Migration: 交付任务打上派给哪位中台负责人
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN assigned_dispatcher_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}

        // Migration: 交付任务关联到具体报价项（同一商机里同一产品可重复下单——给不同人办——
        // 每个报价项都应生成独立任务。分单去重据此从「按 product_id」改为「按 quotation_item_id」）。
        try { $pdo->exec("ALTER TABLE delivery_tasks ADD COLUMN quotation_item_id INTEGER DEFAULT 0"); } catch (PDOException $e) {}
        // 回填：把已存在、未打 quotation_item_id 的任务按 (商机, 产品) 分组，
        // 在组内按 id 顺序与报价项 1:1 对齐；任务多于报价项时多余的归到最后一个报价项。
        // 这样：报价项多于已有任务（如同产品下了两单只建了一单）时，未被覆盖的报价项保持空缺，
        // 重新「开始交付」即可补出缺失任务，且已覆盖的不会重复建。
        try {
            $todo = $pdo->query("SELECT id, opportunity_id, product_id FROM delivery_tasks
                                 WHERE (quotation_item_id IS NULL OR quotation_item_id = 0)
                                   AND product_id IS NOT NULL AND product_id <> 0
                                 ORDER BY opportunity_id, product_id, id")->fetchAll(PDO::FETCH_ASSOC);
            $groups = [];
            foreach ($todo as $r) {
                $groups[(int)$r['opportunity_id'] . '|' . (int)$r['product_id']][] = (int)$r['id'];
            }
            $qiStmt = $pdo->prepare("SELECT id FROM quotation_items WHERE opportunity_id=? AND product_id=? ORDER BY id");
            $upd = $pdo->prepare("UPDATE delivery_tasks SET quotation_item_id=? WHERE id=?");
            foreach ($groups as $key => $taskIds) {
                [$oppId, $prodId] = array_map('intval', explode('|', $key));
                $qiStmt->execute([$oppId, $prodId]);
                $qis = $qiStmt->fetchAll(PDO::FETCH_COLUMN);
                if (empty($qis)) continue;
                $lastIdx = count($qis) - 1;
                foreach ($taskIds as $i => $taskId) {
                    $qiId = (count($qis) === 1) ? $qis[0] : $qis[min($i, $lastIdx)];
                    $upd->execute([(int)$qiId, $taskId]);
                }
            }
        } catch (PDOException $e) { /* 列未就绪或表为空时跳过 */ }

        // System settings (系统配置)
        $pdo->exec("CREATE TABLE IF NOT EXISTS system_settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            setting_key TEXT NOT NULL UNIQUE,
            setting_value TEXT DEFAULT '',
            description TEXT DEFAULT '',
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        // Seed default settings if empty
        try {
            $count = $pdo->query("SELECT COUNT(*) FROM system_settings")->fetchColumn();
            if ($count == 0) {
                $defaults = [
                    ['opp_auto_recycle_days', '7', '商机自动流转回公海天数（仅开发中状态）'],
                    ['opp_auto_recycle_enabled', '1', '是否启用商机自动流转回公海'],
                ];
                $stmt = $pdo->prepare("INSERT INTO system_settings (setting_key, setting_value, description) VALUES (?, ?, ?)");
                foreach ($defaults as $d) { $stmt->execute($d); }
            }
        } catch (PDOException $e) {}

        // Role-based module permissions (角色模块权限)
        $pdo->exec("CREATE TABLE IF NOT EXISTS role_permissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            role TEXT NOT NULL UNIQUE,
            modules TEXT DEFAULT '[]',
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Seed default permissions for all roles if empty
        try {
            $count = $pdo->query("SELECT COUNT(*) FROM role_permissions")->fetchColumn();
            if ($count == 0) {
                $allModules = '["dashboard","customers","opportunities","dispatch","delivery_exec","pricing","channels","settings"]';
                $defaults = [
                    ['admin', $allModules],
                    ['sales_manager', '["dashboard","customers","opportunities","pricing","channels"]'],
                    ['sales', '["dashboard","customers","opportunities"]'],
                    ['dispatcher', '["dashboard","opportunities","dispatch"]'],
                    ['visa_team', '["dashboard","delivery_exec"]'],
                    ['legal_team', '["dashboard","delivery_exec"]'],
                    ['tax_team', '["dashboard","delivery_exec"]'],
                    ['finance_team', '["dashboard","opportunities","pricing"]'],
                ];
                $stmt = $pdo->prepare("INSERT INTO role_permissions (role, modules) VALUES (?, ?)");
                foreach ($defaults as $d) { $stmt->execute($d); }
            }
        } catch (PDOException $e) {}

        // Migration: rename 'delivery' module to 'dispatch' / 'delivery_exec' per role
        try {
            $rows = $pdo->query("SELECT id, role, modules FROM role_permissions")->fetchAll();
            foreach ($rows as $r) {
                $mods = json_decode($r['modules'], true) ?: [];
                if (!is_array($mods)) continue;
                if (!in_array('delivery', $mods, true)) continue;
                $role = $r['role'];
                // Filter old key
                $mods = array_values(array_filter($mods, function ($m) { return $m !== 'delivery'; }));
                // Add new keys based on role
                if (in_array($role, ['visa_team', 'legal_team', 'tax_team', 'finance_team'], true)) {
                    if (!in_array('delivery_exec', $mods, true)) $mods[] = 'delivery_exec';
                } elseif ($role === 'dispatcher') {
                    if (!in_array('dispatch', $mods, true)) $mods[] = 'dispatch';
                } elseif ($role === 'admin') {
                    foreach (['dispatch', 'delivery_exec'] as $k) {
                        if (!in_array($k, $mods, true)) $mods[] = $k;
                    }
                }
                $upd = $pdo->prepare("UPDATE role_permissions SET modules=? WHERE id=?");
                $upd->execute([json_encode($mods), $r['id']]);
            }
        } catch (PDOException $e) {}

        // Login Logs (登录日志)
        $pdo->exec("CREATE TABLE IF NOT EXISTS login_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 0,
            username TEXT DEFAULT '',
            ip TEXT DEFAULT '',
            user_agent TEXT DEFAULT '',
            status TEXT DEFAULT 'success',
            detail TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Operation Logs (操作日志)
        $pdo->exec("CREATE TABLE IF NOT EXISTS operation_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 0,
            username TEXT DEFAULT '',
            action TEXT NOT NULL,
            target_type TEXT DEFAULT '',
            target_id INTEGER DEFAULT 0,
            detail TEXT DEFAULT '',
            ip TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");

        // Notifications (站内信) — generic, reusable for multiple notification types
        // type 示例: delivery_task_completed / delivery_task_assigned / opp_assigned / opp_payment_received ...
        // link_url 前端点击跳转路径，例如 /opportunities?oppId=123&tab=delivery
        $pdo->exec("CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            title TEXT NOT NULL,
            content TEXT DEFAULT '',
            link_url TEXT DEFAULT '',
            ref_type TEXT DEFAULT '',
            ref_id INTEGER DEFAULT 0,
            is_read INTEGER DEFAULT 0,
            read_at DATETIME DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )");
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read, created_at)"); } catch (PDOException $e) {}
        // i18n: 模板 key + JSON 参数；前端按当前用户语言渲染，title/content 作为发送时已渲染的快照（fallback）
        try { $pdo->exec("ALTER TABLE notifications ADD COLUMN template_key TEXT DEFAULT ''"); } catch (PDOException $e) {}
        try { $pdo->exec("ALTER TABLE notifications ADD COLUMN template_params TEXT DEFAULT ''"); } catch (PDOException $e) {}

        // Migration: add status_changed_at to opportunities for auto-recycle tracking
        try {
            $pdo->exec("ALTER TABLE opportunities ADD COLUMN status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP");
            // Initialize status_changed_at for existing records
            $pdo->exec("UPDATE opportunities SET status_changed_at = updated_at WHERE status_changed_at IS NULL OR status_changed_at = ''");
        } catch (PDOException $e) {
            // Column already exists, try to initialize any NULL values
            try { $pdo->exec("UPDATE opportunities SET status_changed_at = updated_at WHERE status_changed_at IS NULL OR status_changed_at = ''"); } catch (PDOException $e2) {}
        }

        // ==================== 性能索引（按高频 WHERE / ORDER BY 加） ====================
        // opportunities：列表过滤主键是 pool+status+ORDER BY created_at；其它常见过滤是 customer_id / owner；
        // 自动流转扫描按 status_changed_at；virtual signed 用 signed_at
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_opp_pool_status_created ON opportunities(pool, status, created_at DESC)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_opp_customer ON opportunities(customer_id)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_opp_owner ON opportunities(owner)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_opp_status_changed ON opportunities(status_changed_at)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_opp_signed_at ON opportunities(signed_at)"); } catch (PDOException $e) {}
        // opportunity_payments：商机列表 + 财务 + 尾款几乎都按 opportunity_id 取，confirmed 收款是聚合主键
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_payments_opp_status ON opportunity_payments(opportunity_id, status)"); } catch (PDOException $e) {}
        // delivery_tasks：dispatch / mytasks / 商机详情统计全靠 (opp_id, status) 和 (assigned_to, status)
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_tasks_opp_status ON delivery_tasks(opportunity_id, status)"); } catch (PDOException $e) {}
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_tasks_assigned_status ON delivery_tasks(assigned_to, status)"); } catch (PDOException $e) {}
        // quotation_items：商机列表 N+1 子查询全按 opportunity_id
        try { $pdo->exec("CREATE INDEX IF NOT EXISTS idx_quot_items_opp ON quotation_items(opportunity_id)"); } catch (PDOException $e) {}

        // Check if data already seeded
        $count = $pdo->query("SELECT COUNT(*) FROM products")->fetchColumn();
        if ($count == 0) {
            $this->seedData();
        }
    }

    private function seedData() {
        $pdo = $this->pdo;

        // Seed Products (with category field)
        // category values: visa, enterprise, qualification, tax
        $products = [
            ['SRV-001', '印尼PT公司注册', 'Indonesia PT Company Registration', 'Pendaftaran PT Indonesia', 'companyRegistration', 'enterprise', 35000000, 'IDR'],
            ['SRV-002', 'PMA外资公司注册', 'PMA Foreign Company Registration', 'Pendaftaran PMA', 'companyRegistration', 'enterprise', 65000000, 'IDR'],
            ['SRV-003', '对公银行账户开设', 'Corporate Bank Account Opening', 'Pembukaan Rekening Perusahaan', 'bankAccount', 'enterprise', 15000000, 'IDR'],
            ['SRV-004', '月度财税代账', 'Monthly Tax & Accounting', 'Pajak & Akuntansi Bulanan', 'taxAccounting', 'tax', 8000000, 'IDR/月'],
            ['SRV-005', '年度财税代账', 'Annual Tax & Accounting', 'Pajak & Akuntansi Tahunan', 'taxAccounting', 'tax', 85000000, 'IDR/年'],
            ['SRV-006', 'KITAS工作签证', 'KITAS Work Visa', 'Visa Kerja KITAS', 'visaProcessing', 'visa', 25000000, 'IDR'],
            ['SRV-007', 'KITAP永居签证', 'KITAP Permanent Stay Visa', 'Visa Tinggal Tetap KITAP', 'visaProcessing', 'visa', 35000000, 'IDR'],
            ['SRV-008', 'SNI产品认证', 'SNI Product Certification', 'Sertifikasi Produk SNI', 'productCertification', 'qualification', 45000000, 'IDR'],
            ['SRV-009', 'BPOM食品药品认证', 'BPOM Food & Drug Certification', 'Sertifikasi BPOM', 'productCertification', 'qualification', 55000000, 'IDR'],
            ['SRV-010', 'Halal清真认证', 'Halal Certification', 'Sertifikasi Halal', 'productCertification', 'qualification', 40000000, 'IDR'],
        ];
        $stmt = $pdo->prepare("INSERT INTO products (code, name_zh, name_en, name_id, type, category, price, unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($products as $p) { $stmt->execute($p); }

        // Seed Customers
        $customers = [
            ['华盛国际贸易', '王芳', 'wang@huasheng.com', '+86-137-0003-0003', 'corporate', '国际贸易', 'China', '深圳市南山区科技园'],
            ['PT Berkah Abadi', 'Siti Rahayu', 'siti@berkah.co.id', '+62-812-1111-2222', 'corporate', 'Manufaktur', 'Indonesia', 'Jl. Sudirman No.123, Jakarta'],
            ['Orient Express Ltd', 'Michael Chen', 'michael@orient.hk', '+852-9876-5432', 'corporate', 'Logistics', 'Hong Kong', 'Central, Hong Kong'],
            ['大连海洋食品', '赵强', 'zhao@haishi.cn', '+86-136-0004-0004', 'corporate', '食品加工', 'China', '大连市开发区'],
            ['PT Nusantara Tech', 'Andi Wijaya', 'andi@nusatech.id', '+62-813-4444-5555', 'corporate', 'Teknologi', 'Indonesia', 'BSD City, Tangerang'],
        ];
        $stmt = $pdo->prepare("INSERT INTO customers (name, contact_person, email, phone, type, industry, country, address) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($customers as $c) { $stmt->execute($c); }

        // Seed Leads
        $leads = [
            ['张伟科技有限公司', '张伟', 'zhang@tech.com', '+86-138-0001-0001', 'website', 'new', 65000000, 'companyRegistration', 'Alice', '计划在雅加达设立分公司'],
            ['PT Maju Bersama', 'Budi Santoso', 'budi@maju.co.id', '+62-812-3456-7890', 'referral', 'contacted', 85000000, 'taxAccounting', 'Bob', 'Butuh jasa akuntansi tahunan'],
            ['Global Trade Co.', 'John Smith', 'john@globaltrade.com', '+1-555-0123', 'exhibition', 'qualified', 120000000, 'companyRegistration', 'Alice', 'PMA registration + bank account'],
            ['深圳创新电子', '李明', 'liming@chuangxin.cn', '+86-139-0002-0002', 'socialMedia', 'proposal', 45000000, 'productCertification', 'Carol', '需要SNI认证和BPOM认证'],
            ['CV Sukses Mandiri', 'Dewi Putri', 'dewi@sukses.id', '+62-813-9876-5432', 'coldCall', 'negotiation', 25000000, 'visaProcessing', 'Bob', 'KITAS untuk 3 tenaga kerja asing'],
            ['华盛国际贸易', '王芳', 'wang@huasheng.com', '+86-137-0003-0003', 'referral', 'won', 150000000, 'companyRegistration', 'Alice', 'PMA注册+银行开户+财税代账全套'],
            ['TechBridge Solutions', 'Sarah Lee', 'sarah@techbridge.sg', '+65-9123-4567', 'website', 'qualified', 95000000, 'companyRegistration', 'Carol', 'Singapore company expanding to Indonesia'],
            ['PT Indo Jaya', 'Ahmad Hidayat', 'ahmad@indojaya.id', '+62-811-2222-3333', 'referral', 'new', 35000000, 'visaProcessing', 'Bob', 'KITAP untuk direktur'],
        ];
        $stmt = $pdo->prepare("INSERT INTO leads (name, contact_person, email, phone, source, status, expected_amount, service_type, owner, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($leads as $l) { $stmt->execute($l); }

        // Seed Contracts
        $contracts = [
            ['CTR-2026-001', 'PMA注册服务', 1, 'companyRegistration', 65000000, '2026-03-28', '2026-04-01', '2026-06-30', 'executing', 40, '["资料收集","公证文件","投资局审批","NIB注册","银行开户"]'],
            ['CTR-2026-002', '年度财税代账', 2, 'taxAccounting', 85000000, '2026-02-15', '2026-03-01', '2027-02-28', 'executing', 15, '["系统对接","月度记账","季度报税","年度审计"]'],
            ['CTR-2026-003', 'KITAS Work Permit', 3, 'visaProcessing', 75000000, '2026-01-10', '2026-01-15', '2026-04-15', 'executing', 80, '["RPTKA申请","IMTA审批","Telex Visa","KITAS办理","完成"]'],
            ['CTR-2026-004', 'SNI认证服务', 4, 'productCertification', 45000000, '2025-12-20', '2026-01-01', '2026-05-30', 'executing', 60, '["样品送检","工厂审核","文件审查","证书颁发"]'],
            ['CTR-2026-005', 'PT公司注册', 5, 'companyRegistration', 35000000, '2026-03-05', '2026-03-10', '2026-05-10', 'signed', 0, '["资料准备","公证签字","AHU审批","NIB注册"]'],
            ['CTR-2025-012', 'BPOM食品认证', 4, 'productCertification', 55000000, '2025-11-10', '2025-11-15', '2026-03-15', 'completed', 100, '["产品检测","文件审查","现场审核","证书发放"]'],
        ];
        $stmt = $pdo->prepare("INSERT INTO contracts (contract_no, name, customer_id, type, amount, sign_date, start_date, end_date, status, progress, steps) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($contracts as $c) { $stmt->execute($c); }

        // Seed Invoices
        $invoices = [
            ['INV-2026-001', 1, 1, 32500000, '2026-04-01', '2026-04-30', 'unpaid', 'PMA注册首期款 50%'],
            ['INV-2026-002', 2, 2, 42500000, '2026-03-01', '2026-03-31', 'paid', '年度财税代账首付 50%'],
            ['INV-2026-003', 3, 3, 37500000, '2026-01-15', '2026-02-15', 'paid', 'KITAS Work Permit - 1st installment'],
            ['INV-2026-004', 3, 3, 37500000, '2026-03-15', '2026-04-15', 'unpaid', 'KITAS Work Permit - 2nd installment'],
            ['INV-2026-005', 4, 4, 22500000, '2026-01-01', '2026-01-31', 'paid', 'SNI认证首付 50%'],
            ['INV-2026-006', 6, 4, 27500000, '2026-03-15', '2026-04-15', 'overdue', 'BPOM认证尾款'],
            ['INV-2026-007', 4, 4, 22500000, '2026-04-01', '2026-04-30', 'unpaid', 'SNI认证尾款 50%'],
        ];
        $stmt = $pdo->prepare("INSERT INTO invoices (invoice_no, contract_id, customer_id, amount, invoice_date, due_date, status, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($invoices as $i) { $stmt->execute($i); }

        // Seed Finance
        $finance = [
            ['income', '服务收入', 42500000, '2026-03-01', '财税代账首付 - PT Berkah Abadi', 2],
            ['income', '服务收入', 37500000, '2026-01-15', 'KITAS首期 - Orient Express', 3],
            ['income', '服务收入', 22500000, '2026-01-01', 'SNI认证首付 - 大连海洋食品', 4],
            ['expense', '办公租金', 25000000, '2026-04-01', '4月份办公室租金', null],
            ['expense', '员工薪资', 120000000, '2026-04-05', '4月份员工工资', null],
            ['expense', '政府费用', 8000000, '2026-03-20', 'RPTKA申请费 - Orient Express', 3],
            ['income', '服务收入', 55000000, '2025-12-15', 'BPOM认证全款 - 大连海洋食品', 6],
            ['expense', '第三方费用', 15000000, '2026-02-10', 'SNI实验室检测费', 4],
        ];
        $stmt = $pdo->prepare("INSERT INTO finance (type, category, amount, record_date, description, contract_id) VALUES (?, ?, ?, ?, ?, ?)");
        foreach ($finance as $f) { $stmt->execute($f); }

        // Seed Activities
        $activities = [
            ['华盛国际贸易 - PMA注册投资局审批文件已提交', 'Huasheng International - PMA BKPM approval documents submitted', 'Huasheng International - Dokumen persetujuan BKPM PMA diajukan', '2026-04-10 09:30'],
            ['新线索: PT Indo Jaya 咨询KITAP签证', 'New lead: PT Indo Jaya inquiring about KITAP visa', 'Prospek baru: PT Indo Jaya menanyakan visa KITAP', '2026-04-09 16:00'],
            ['新线索: 张伟科技有限公司 需要在雅加达注册公司', 'New lead: Zhang Wei Tech needs company registration in Jakarta', 'Prospek baru: Zhang Wei Tech butuh pendaftaran perusahaan di Jakarta', '2026-04-08 14:20'],
            ['Orient Express - KITAS申请已获得Telex Visa', 'Orient Express - KITAS application received Telex Visa', 'Orient Express - Aplikasi KITAS mendapat Telex Visa', '2026-04-07 11:00'],
            ['大连海洋食品 - SNI认证工厂审核通过', 'Dalian Ocean Foods - SNI certification factory audit passed', 'Dalian Ocean Foods - Audit pabrik sertifikasi SNI lulus', '2026-04-05 10:15'],
            ['发票 INV-2026-006 已逾期，请跟进', 'Invoice INV-2026-006 is overdue, please follow up', 'Faktur INV-2026-006 jatuh tempo, harap ditindaklanjuti', '2026-04-03 09:00'],
        ];
        $stmt = $pdo->prepare("INSERT INTO activities (content_zh, content_en, content_id, created_at) VALUES (?, ?, ?, ?)");
        foreach ($activities as $a) { $stmt->execute($a); }

        // Seed default admin user
        $pdo->exec("INSERT INTO users (username, password, name, role, email) VALUES ('admin', '" . password_hash('admin123', PASSWORD_DEFAULT) . "', 'Admin', 'admin', 'admin@bantucrm.com')");
        $pdo->exec("INSERT INTO users (username, password, name, role, email) VALUES ('alice', '" . password_hash('alice123', PASSWORD_DEFAULT) . "', 'Alice', 'sales', 'alice@bantucrm.com')");
        $pdo->exec("INSERT INTO users (username, password, name, role, email) VALUES ('bob', '" . password_hash('bob123', PASSWORD_DEFAULT) . "', 'Bob', 'sales', 'bob@bantucrm.com')");
        $pdo->exec("INSERT INTO users (username, password, name, role, email) VALUES ('carol', '" . password_hash('carol123', PASSWORD_DEFAULT) . "', 'Carol', 'sales', 'carol@bantucrm.com')");
    }
}
