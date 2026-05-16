import type { NotificationItem } from '@/services/api';
import type { IntlShape } from 'react-intl';

// 把通知的 template_key + template_params 按当前 locale 渲染。
// 没有 template_key 时（旧通知 / 历史数据）回落到已存的 title/content 快照。
export function renderNotification(
  n: Pick<NotificationItem, 'title' | 'content' | 'template_key' | 'template_params'>,
  intl: IntlShape,
): { title: string; content: string } {
  const key = n.template_key;
  if (!key) {
    return { title: n.title || '', content: n.content || '' };
  }
  let params: Record<string, any> = {};
  try {
    params = n.template_params ? JSON.parse(n.template_params) : {};
  } catch {
    params = {};
  }
  const titleId = `notif.tpl.${key}.title`;
  const contentId = `notif.tpl.${key}.content`;
  // defaultMessage 用 DB 快照兜底，避免 locale 缺词时显示 key
  const title = intl.formatMessage({ id: titleId, defaultMessage: n.title || titleId }, params);
  const content = intl.formatMessage({ id: contentId, defaultMessage: n.content || '' }, params);
  return { title: String(title), content: String(content) };
}
