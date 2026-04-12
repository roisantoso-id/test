declare namespace API {
  interface CurrentUser {
    id: number;
    username: string;
    name: string;
    role: string;
    email?: string;
    lang?: string;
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
    created_at: string;
    updated_at: string;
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
    category: string;
    price: number;
    unit: string;
    status: string;
  }
}
