declare namespace API {
  interface CurrentUser {
    id: number;
    username: string;
    name: string;
    role: string;
    email?: string;
    lang?: string;
    modules?: string[]; // accessible module keys
    team_id?: number;
    team_name?: string;
    watermark_enabled?: number; // 1=开，0=关；系统设置控制
  }

  interface LoginParams {
    username: string;
    password: string;
  }

  interface LoginResult {
    success: boolean;
    token?: string;
    user?: CurrentUser;
    message?: string;
  }

  interface Lead {
    id: number;
    name: string;
    contact_person?: string;
    email?: string;
    phone?: string;
    source: string;
    status: string;
    expected_amount: number;
    service_type?: string;
    owner?: string;
    notes?: string;
    requirement?: string;
    pool_type?: string;
    released_at?: string;
    created_at: string;
    updated_at: string;
  }

  interface Customer {
    id: number;
    name: string;
    short_name: string;
    contact_person?: string;
    email?: string;
    phone?: string;
    wechat?: string;
    type: string;
    industry: string;
    country?: string;
    address?: string;
    level: string;
    group_id: string;
    group_name: string;
    source: string;
    source_detail: string;
    notes?: string;
    created_at: string;
    updated_at: string;
  }

  interface LeadFollowup {
    id: number;
    lead_id: number;
    user_id?: number;
    user_name?: string;
    content: string;
    created_at: string;
  }

  interface Opportunity {
    id: number;
    lead_id?: number;
    customer_id?: number;
    customer_name?: string;
    name: string;
    contact_person?: string;
    phone?: string;
    requirement?: string;
    status: string;
    currency: string;
    total_amount: number;
    owner?: string;
    notes?: string;
    pool?: string; // 'private' | 'public'
    status_changed_at?: string;
    created_at: string;
    updated_at: string;
  }

  interface QuotationItem {
    id?: number;
    opportunity_id?: number;
    product_id?: number;
    service_name: string;
    quantity: number;
    unit_price: number;
    amount: number;
    notes?: string;
    // 商标类产品：每个商标注册的类目数（默认 1，仅商标类用）
    category_count?: number;
  }

  interface Contract {
    id: number;
    contract_no: string;
    name: string;
    customer_id: number;
    customer_name?: string;
    type: string;
    amount: number;
    sign_date?: string;
    start_date?: string;
    end_date?: string;
    status: string;
    progress: number;
    steps?: string;
    notes?: string;
    created_at: string;
  }

  interface Product {
    id: number;
    code: string;
    name_zh: string;
    name_en: string;
    name_id: string;
    type: string;
    category: string;
    cost_price: number;
    channel_price_idr: number;
    channel_price_cny: number;
    price_idr: number;
    price_cny: number;
    price: number;
    unit: string;
    status: string;
    description: string;
    required_documents: string; // JSON array string
    subcategory?: string;
    delivery_time?: string;
    channel_delivery_time?: string;
    sla?: string;
    document_schema_code?: string; // 'pt_company_v1' 等，空 = 不启用 schema
  }

  interface OpportunityDocument {
    id: number;
    opportunity_id: number;
    product_id: number;
    doc_name: string;
    doc_type: string; // file, text
    file_path: string;
    file_name: string;
    text_value: string;
    status: string; // pending, submitted
    notes: string;
    created_at: string;
  }

  interface Channel {
    id: number;
    channel_no: string;
    name: string;
    profit_ratio: number;
    settlement_cycle: string;
    contact_person: string;
    contact_phone: string;
    contact_email: string;
    status: string;
    notes: string;
    created_at: string;
    updated_at: string;
  }

  interface PaymentAccount {
    id: number;
    type: string; // rmb_public, rmb_private, idr_public, idr_private, rmb_qr, idr_qr
    company_name: string;
    bank_name: string;
    account_number: string;
    account_name: string;
    branch: string;
    qr_code_url: string;
    notes: string;
    status: string;
    created_at: string;
  }

  interface OpportunityFile {
    id: number;
    opportunity_id: number;
    file_type: string; // contract, payment_proof
    file_name: string;
    file_path: string;
    amount: number;
    notes: string;
    created_at: string;
  }

  interface SalesTeam {
    id: number;
    name: string;
    manager_id: number;
    manager_name?: string;
    member_count?: number;
    members?: { id: number; name: string; role: string; username: string }[];
    notes: string;
    status: string;
    created_at: string;
  }

  interface OpportunityPayment {
    id: number;
    opportunity_id: number;
    payment_method: string;
    payment_ratio: string;
    account_id: number;
    amount: number;
    tax_type: string;
    tax_rate: number;
    tax_amount: number;
    untaxed_amount: number;
    billing_company: string;
    billing_tax_number: string;
    billing_address: string;
    billing_phone: string;
    billing_bank_info: string;
    status: string;
    notes: string;
    created_at: string;
    // 内部财务确认
    confirmed_by?: number;
    confirmed_by_name?: string;
    confirmed_at?: string | null;
    actual_amount?: number;
    confirmation_notes?: string;
    // joined fields
    account_company?: string;
    account_bank?: string;
    account_number?: string;
    account_name?: string;
    account_qr_code_url?: string;
  }
}
