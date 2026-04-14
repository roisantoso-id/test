export default function access(initialState: { currentUser?: API.CurrentUser } | undefined) {
  const { currentUser } = initialState ?? {};
  const modules = currentUser?.modules || [];
  const isAdmin = currentUser?.role === 'admin';

  return {
    canAccessDashboard: isAdmin || modules.includes('dashboard'),
    canAccessCustomers: isAdmin || modules.includes('customers'),
    canAccessOpportunities: isAdmin || modules.includes('opportunities'),
    canAccessDelivery: isAdmin || modules.includes('delivery'),
    canAccessPricing: isAdmin || modules.includes('pricing'),
    canAccessChannels: isAdmin || modules.includes('channels'),
    canAccessSettings: isAdmin || modules.includes('settings'),
  };
}
