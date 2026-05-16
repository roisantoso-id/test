import React, { useEffect, useState, useCallback } from 'react';
import { Badge, Popover, List, Button, Empty, Spin, Tag, message } from 'antd';
import { BellOutlined, CheckOutlined } from '@ant-design/icons';
import { history, useIntl } from '@umijs/max';
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  type NotificationItem,
} from '@/services/api';
import { renderNotification } from '@/utils/renderNotification';

// 轮询间隔（毫秒）。MVP 阶段用轮询；后续可替换为 SSE / WebSocket。
const POLL_INTERVAL = 60 * 1000;

const typeLabels: Record<string, { label: string; color: string }> = {
  delivery_task_completed: { label: '交付完成', color: 'green' },
};

function timeAgo(iso: string): string {
  if (!iso) return '';
  // SQLite CURRENT_TIMESTAMP returns 'YYYY-MM-DD HH:MM:SS' in UTC
  const t = new Date(iso.replace(' ', 'T') + 'Z').getTime();
  if (Number.isNaN(t)) return iso;
  const diff = Date.now() - t;
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`;
  return iso.slice(0, 10);
}

const NotificationBell: React.FC = () => {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const res: any = await getNotifications({ limit: 20 });
      // umi useRequest 会自动解包，但这里是手动调用，保守处理两种形态
      const payload = res?.data ? res : res;
      setItems(payload?.data || []);
      setUnread(payload?.unreadCount ?? 0);
    } catch (e) {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  // 初次加载 + 轮询
  useEffect(() => {
    fetchList();
    const t = setInterval(fetchList, POLL_INTERVAL);
    return () => clearInterval(t);
  }, [fetchList]);

  // 打开时刷新
  useEffect(() => {
    if (open) fetchList();
  }, [open, fetchList]);

  const handleItemClick = async (n: NotificationItem) => {
    setOpen(false);
    if (!n.is_read) {
      try {
        await markNotificationRead(n.id);
        setUnread((u) => Math.max(0, u - 1));
        setItems((list) => list.map((x) => (x.id === n.id ? { ...x, is_read: 1 } : x)));
      } catch {}
    }
    if (n.link_url) {
      // 内部路径用 history；外链用 window
      if (n.link_url.startsWith('http')) window.open(n.link_url, '_blank');
      else history.push(n.link_url);
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead();
      setItems((list) => list.map((x) => ({ ...x, is_read: 1 })));
      setUnread(0);
      message.success('全部已读');
    } catch {
      message.error('操作失败');
    }
  };

  const content = (
    <div style={{ width: 360 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 4px 8px',
          borderBottom: '1px solid #f0f0f0',
        }}
      >
        <span style={{ fontWeight: 600 }}>通知{unread > 0 ? `（${unread} 条未读）` : ''}</span>
        <Button
          type="link"
          size="small"
          icon={<CheckOutlined />}
          disabled={unread === 0}
          onClick={handleMarkAll}
        >
          全部已读
        </Button>
      </div>
      <Spin spinning={loading}>
        {items.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无通知" style={{ padding: '24px 0' }} />
        ) : (
          <List
            size="small"
            dataSource={items}
            style={{ maxHeight: 420, overflow: 'auto' }}
            renderItem={(n) => {
              const t = typeLabels[n.type];
              const { title, content } = renderNotification(n, intl);
              return (
                <List.Item
                  onClick={() => handleItemClick(n)}
                  style={{
                    cursor: 'pointer',
                    background: n.is_read ? undefined : '#f0f7ff',
                    padding: '10px 12px',
                    borderRadius: 4,
                  }}
                >
                  <div style={{ width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      {t && <Tag color={t.color} style={{ margin: 0, fontSize: 11 }}>{t.label}</Tag>}
                      <span style={{ fontWeight: n.is_read ? 400 : 600, fontSize: 13 }}>{title}</span>
                      {!n.is_read && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#1677ff' }} />}
                    </div>
                    {content && (
                      <div style={{ color: '#666', fontSize: 12, marginBottom: 4, lineHeight: 1.5, whiteSpace: 'pre-line' }}>{content}</div>
                    )}
                    <div style={{ color: '#aaa', fontSize: 11 }}>{timeAgo(n.created_at)}</div>
                  </div>
                </List.Item>
              );
            }}
          />
        )}
      </Spin>
    </div>
  );

  return (
    <Popover
      content={content}
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={setOpen}
      styles={{ body: { padding: 8 } }}
    >
      <span style={{ cursor: 'pointer', padding: '0 12px', display: 'inline-flex', alignItems: 'center' }}>
        <Badge count={unread} size="small" offset={[-2, 2]}>
          <BellOutlined style={{ fontSize: 16 }} />
        </Badge>
      </span>
    </Popover>
  );
};

export default NotificationBell;
