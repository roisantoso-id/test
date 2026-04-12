import { request } from '@umijs/max';

export async function login(params: API.LoginParams) {
  return request<API.LoginResult>('', {
    method: 'POST',
    params: { action: 'login' },
    data: params,
  });
}

export async function getCurrentUser() {
  return request<{ success: boolean; data: API.CurrentUser }>('', {
    params: { action: 'currentUser' },
  });
}

export async function getLeads(params?: any) {
  return request<{ success: boolean; data: API.Lead[]; total: number }>('', {
    params: { action: 'getLeads', ...params },
  });
}

export async function saveLead(data: Partial<API.Lead>) {
  return request('', {
    method: 'POST',
    params: { action: data.id ? 'updateLead' : 'createLead' },
    data,
  });
}

export async function deleteLead(id: number) {
  return request('', {
    method: 'POST',
    params: { action: 'deleteLead' },
    data: { id },
  });
}

export async function getContracts(params?: any) {
  return request<{ success: boolean; data: API.Contract[]; total: number }>('', {
    params: { action: 'getContracts', ...params },
  });
}

export async function saveContract(data: Partial<API.Contract>) {
  return request('', {
    method: 'POST',
    params: { action: data.id ? 'updateContract' : 'createContract' },
    data,
  });
}

export async function getProducts(params?: any) {
  return request<{ success: boolean; data: API.Product[]; total: number }>('', {
    params: { action: 'getProducts', ...params },
  });
}

export async function saveProduct(data: Partial<API.Product>) {
  return request('', {
    method: 'POST',
    params: { action: data.id ? 'updateProduct' : 'createProduct' },
    data,
  });
}

export async function getDashboardStats() {
  return request<{ success: boolean; data: any }>('', {
    params: { action: 'getDashboard' },
  });
}
