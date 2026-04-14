// Collection mode is derived from product category (not per-product).
// - 签证类: per_unit (applicants-based, qty = number of applicants, separate docs per applicant)
// - 财税服务: periodic (monthly accounting/tax, qty = number of periods, one set of customer docs, N delivery cycles)
// - 企业服务 / 资质办理 / etc: single (one-time, 1 set of docs & delivery)

export type CollectionMode = 'single' | 'per_unit' | 'periodic';

export function categoryToCollectionMode(category?: string | null): CollectionMode {
  const c = (category || '').trim();
  if (c === '签证') return 'per_unit';
  if (c === '财税服务') return 'periodic';
  return 'single';
}

export const COLLECTION_MODE_LABEL: Record<CollectionMode, string> = {
  single: '单套资料',
  per_unit: '按申请人',
  periodic: '按周期',
};
