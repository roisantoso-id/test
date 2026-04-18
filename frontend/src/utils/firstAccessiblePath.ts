// 按优先级顺序列出所有模块对应的落地路径与准入规则
// 用于：1) 登录后默认跳转；2) 访问 /dashboard 无权限时自动转向；3) 任何需要"首页兜底"的场景
// 规则必须与 src/access.ts、.umirc.ts 保持一致。

type User = {
  role?: string;
  modules?: string[];
};

type Rule = { path: string; check: (u: User, mods: Set<string>, isAdmin: boolean) => boolean };

const RULES: Rule[] = [
  { path: '/dashboard',         check: (_u, m, a) => a || m.has('dashboard') },
  { path: '/analytics',         check: (u, _m, a) => a || u.role === 'sales_manager' || u.role === 'finance_team' },
  { path: '/dispatch',          check: (_u, m, a) => a || m.has('dispatch') },
  { path: '/delivery-exec',     check: (_u, m, a) => a || m.has('delivery_exec') },
  { path: '/opportunities',     check: (_u, m, a) => a || m.has('opportunities') },
  { path: '/customers/list',    check: (_u, m, a) => a || m.has('customers') },
  { path: '/finance/payment-confirm', check: (u, m, a) => a || m.has('finance') || u.role === 'finance_team' },
  { path: '/vendors',           check: (u, m, a) => a || m.has('vendors') || u.role === 'finance_team' },
  { path: '/pricing',           check: (_u, m, a) => a || m.has('pricing') },
  { path: '/channels',          check: (_u, m, a) => a || m.has('channels') },
  { path: '/settings',          check: (_u, m, a) => a || m.has('settings') },
];

/**
 * 返回用户第一个能访问的页面路径。
 * 如果一个都匹配不上（正常不会），兜底回 /user/login。
 */
export function firstAccessiblePath(user?: User | null): string {
  if (!user) return '/user/login';
  const isAdmin = user.role === 'admin';
  const mods = new Set(user.modules || []);
  const hit = RULES.find((r) => r.check(user, mods, isAdmin));
  return hit ? hit.path : '/user/login';
}
