import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Bell, Heart, MessageCircle, ThumbsUp, UserPlus, Users } from 'lucide-react';
import { useLanguage } from './LanguageContext';

interface NotificationItem {
  id: string;
  type?: string;
  title?: string;
  body?: string;
  read?: boolean;
  isRead?: boolean;
  created_at?: string;
  senderId?: string;
  senderName?: string;
  senderAvatar?: string | null;
  link?: string;
}

interface NotificationsSectionProps {
  authToken: string;
  onShowToast: (message: string, type: 'success' | 'error') => void;
  onTabChange: (tab: 'friends' | 'groups' | 'messenger') => void;
  onViewProfile?: (userId: string) => void;
}

const isRead = (notification: NotificationItem) => notification.read ?? notification.isRead ?? false;

const shortAge = (dateValue?: string) => {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (!Number.isFinite(date.getTime())) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
};

export const NotificationsSection: React.FC<NotificationsSectionProps> = ({
  authToken,
  onShowToast,
  onTabChange,
  onViewProfile,
}) => {
  const { language } = useLanguage();
  const isSomali = language === 'so';
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const loadNotifications = useCallback(async (showLoading = true, showErrorToast = true) => {
    if (!authToken) {
      setLoading(false);
      setNotifications([]);
      return;
    }
    if (showLoading) {
      setLoading(true);
      setLoadError(false);
    }
    try {
      const response = await axios.get<NotificationItem[]>('/api/notifications', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const list = Array.isArray(response.data)
        ? response.data.filter((notification): notification is NotificationItem => Boolean(notification && typeof notification === 'object' && notification.id))
        : [];
      setLoadError(false);
      setNotifications(list.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()));
    } catch (error) {
      console.error('Error loading notifications page:', error);
      if (showLoading) {
        setLoadError(true);
        if (showErrorToast) {
          onShowToast(isSomali ? 'Ogeysiisyada lama soo rari karin.' : 'Could not load notifications.', 'error');
        }
      }
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [authToken, isSomali, onShowToast]);

  useEffect(() => {
    void loadNotifications();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadNotifications(false, false);
    }, 15000);
    const onNotificationsChanged = () => void loadNotifications(false, false);
    window.addEventListener('somluul:notifications-changed', onNotificationsChanged);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('somluul:notifications-changed', onNotificationsChanged);
    };
  }, [loadNotifications]);

  const markRead = async (notification: NotificationItem) => {
    if (isRead(notification)) return;
    await axios.post(`/api/notifications/${notification.id}/read`, {}, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    setNotifications(previous => previous.map(item => item.id === notification.id ? { ...item, read: true, isRead: true } : item));
    window.dispatchEvent(new Event('somluul:notifications-changed'));
  };

  const markAllRead = async () => {
    setIsUpdating(true);
    try {
      await axios.post('/api/notifications/read-all', {}, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setNotifications(previous => previous.map(item => ({ ...item, read: true, isRead: true })));
      window.dispatchEvent(new Event('somluul:notifications-changed'));
    } catch (error) {
      console.error('Error marking notifications as read:', error);
      onShowToast(isSomali ? 'Ogeysiisyada lama calaamadin.' : 'Could not mark notifications as read.', 'error');
    } finally {
      setIsUpdating(false);
    }
  };

  const clearAll = async () => {
    if (!window.confirm(isSomali ? 'Ma tirtiraysaa dhammaan ogeysiisyada?' : 'Clear all notifications?')) return;
    setIsUpdating(true);
    try {
      await axios.post('/api/notifications/clear-all', {}, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setNotifications([]);
      window.dispatchEvent(new Event('somluul:notifications-changed'));
    } catch (error) {
      console.error('Error clearing notifications:', error);
      onShowToast(isSomali ? 'Ogeysiisyada lama tirtiri karin.' : 'Could not clear notifications.', 'error');
    } finally {
      setIsUpdating(false);
    }
  };

  const openNotification = async (notification: NotificationItem) => {
    try {
      await markRead(notification);
    } catch (error) {
      console.error('Error marking notification as read:', error);
      onShowToast(isSomali ? 'Ogeysiiska lama cusboonaysiin.' : 'Could not update notification.', 'error');
    }

    if (
      notification.type?.startsWith('group_') ||
      notification.link?.includes('tab=groups')
    ) {
      onTabChange('groups');
    } else if (
      notification.type?.startsWith('friend_') ||
      notification.link?.includes('tab=friends')
    ) {
      onTabChange('friends');
    } else if (
      notification.type === 'message' ||
      notification.type === 'chat' ||
      notification.link?.includes('tab=messenger')
    ) {
      onTabChange('messenger');
    } else if (notification.senderId) {
      onViewProfile?.(notification.senderId);
    }
  };

  const badgeIcon = (type?: string) => {
    if (type?.includes('friend') || type === 'follow') return { Icon: UserPlus, color: 'bg-green-500' };
    if (type?.includes('group')) return { Icon: Users, color: 'bg-blue-500' };
    if (type === 'like' || type === 'reaction') return { Icon: type === 'like' ? ThumbsUp : Heart, color: type === 'like' ? 'bg-blue-500' : 'bg-rose-500' };
    if (type === 'comment' || type === 'mention') return { Icon: MessageCircle, color: 'bg-emerald-500' };
    return { Icon: Bell, color: 'bg-sky-500' };
  };

  const unreadNotifications = notifications.filter(notification => !isRead(notification));
  const earlierNotifications = notifications.filter(isRead);

  const notificationRow = (notification: NotificationItem) => {
    const { Icon, color } = badgeIcon(notification.type);
    return (
      <button
        key={notification.id}
        type="button"
        onClick={() => void openNotification(notification)}
        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
          isRead(notification)
            ? 'bg-[var(--sl-bg-card)] hover:bg-[var(--sl-bg-hover)]'
            : 'bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/30 dark:hover:bg-blue-950/50'
        }`}
      >
        <span className="relative shrink-0">
          {notification.senderAvatar ? (
            <img src={notification.senderAvatar} alt="" className="h-14 w-14 rounded-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--sl-bg-muted)] text-[var(--sl-text-secondary)]">
              <Bell size={23} />
            </span>
          )}
          <span className={`absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--sl-bg-card)] text-white ${color}`}>
            <Icon size={14} fill={notification.type === 'like' ? 'currentColor' : 'none'} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-5 text-[var(--sl-text)]">
            {notification.title && <strong>{notification.title} </strong>}
            {notification.body || (isSomali ? 'Ogeysiis cusub' : 'New notification')}
          </span>
          <span className="mt-1 block text-xs text-[var(--sl-text-muted)]">
            {shortAge(notification.created_at)}
          </span>
        </span>
        {!isRead(notification) && <span className="h-3 w-3 shrink-0 rounded-full bg-blue-600" />}
      </button>
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl pb-24">
      <div className="sticky top-12 z-20 flex items-center justify-end gap-3 border-b border-[var(--sl-border)] bg-[var(--sl-bg)]/95 px-4 py-3 backdrop-blur md:top-14">
        <button type="button" disabled={isUpdating || unreadNotifications.length === 0} onClick={() => void markAllRead()} className="text-sm font-semibold text-blue-600 disabled:opacity-50">
          {isSomali ? 'Dhammaan akhri' : 'Mark all read'}
        </button>
        <button type="button" disabled={isUpdating || notifications.length === 0} onClick={() => void clearAll()} className="text-sm font-semibold text-[var(--sl-text-secondary)] disabled:opacity-50">
          {isSomali ? 'Nadiifi' : 'Clear'}
        </button>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2" aria-label={isSomali ? 'Ogeysiisyada waa la soo rarayaa' : 'Loading notifications'}>
          {[0, 1, 2, 3].map(item => <div key={item} className="h-20 animate-pulse bg-[var(--sl-bg-muted)]" />)}
        </div>
      ) : loadError ? (
        <div className="p-8 text-center">
          <p className="text-sm text-[var(--sl-text-secondary)]">{isSomali ? 'Ogeysiisyada lama soo rari karin.' : 'Notifications could not be loaded.'}</p>
          <button type="button" onClick={() => void loadNotifications()} className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
            {isSomali ? 'Isku day mar kale' : 'Try again'}
          </button>
        </div>
      ) : notifications.length === 0 ? (
        <div className="p-10 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--sl-bg-muted)] text-[var(--sl-text-muted)]"><Bell size={28} /></div>
          <p className="mt-4 text-base font-semibold text-[var(--sl-text)]">{isSomali ? 'Ogeysiis ma jiro' : 'No notifications yet'}</p>
        </div>
      ) : (
        <div className="mt-2 overflow-hidden border-y border-[var(--sl-border-subtle)]">
          {unreadNotifications.length > 0 && (
            <section>
              <h2 className="px-4 py-3 text-base font-bold text-[var(--sl-text)]">{isSomali ? 'Cusub' : 'New'}</h2>
              {unreadNotifications.map(notificationRow)}
            </section>
          )}
          {earlierNotifications.length > 0 && (
            <section className={unreadNotifications.length ? 'border-t border-[var(--sl-border-subtle)]' : ''}>
              <h2 className="px-4 py-3 text-base font-bold text-[var(--sl-text)]">{isSomali ? 'Hore' : 'Earlier'}</h2>
              {earlierNotifications.map(notificationRow)}
            </section>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationsSection;
