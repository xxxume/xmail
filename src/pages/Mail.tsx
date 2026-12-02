// 邮件主界面：文件夹 / 邮件列表 / 阅读区 三栏布局
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from 'react';
import { api, ApiError } from '../api';
import { Compose } from './Compose';
import { Icon, type IconName } from '../components/Icon';
import { EmptyState, Spinner } from '../components/ui';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';
import { accentOf } from '../theme';
import type {
  Account,
  AppSettings,
  DraftData,
  Folder,
  FolderCounts,
  MessageDetail,
  MessageSummary,
  SettingsSection,
  User,
} from '../types';
import {
  buildMailFrame,
  cx,
  displaySender,
  firstRecipient,
  formatBytes,
  formatDate,
  formatFullDate,
  initialOf,
} from '../utils';

const FOLDER_META: Record<Folder, { icon: IconName; labelKey: 'folderInbox' | 'folderSent' | 'folderDrafts' | 'folderTrash' }> = {
  inbox: { icon: 'inbox', labelKey: 'folderInbox' },
  sent: { icon: 'send', labelKey: 'folderSent' },
  drafts: { icon: 'drafts', labelKey: 'folderDrafts' },
  trash: { icon: 'trash', labelKey: 'folderTrash' },
};

const PAGE_SIZE = 30;

export function MailPage({
  user,
  settings,
  onOpenSettings,
  onLogout,
}: {
  user: User;
  settings: AppSettings;
  onOpenSettings: (section?: SettingsSection) => void;
  onLogout: () => void;
}) {
  const { t, lang } = useI18n();
  const { show, view: toastView } = useToast();

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [counts, setCounts] = useState<FolderCounts | null>(null);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [accountId, setAccountId] = useState(0);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [items, setItems] = useState<MessageSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<MessageDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [compose, setCompose] = useState<{ draft: DraftData | null } | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    message: MessageSummary;
  } | null>(null);
  const [syncIssues, setSyncIssues] = useState<Array<{ id: number; name: string; error: string }>>([]);
  const [syncBannerHidden, setSyncBannerHidden] = useState(false);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);

  const detailSeq = useRef(0);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const frameObserverRef = useRef<ResizeObserver | null>(null);

  const refreshAccounts = useCallback(async () => {
    try {
      setAccounts(await api.accounts.list());
    } catch {
      /* 忽略，界面保持已有数据 */
    }
  }, []);

  const refreshCounts = useCallback(async () => {
    try {
      setCounts(await api.messages.counts());
    } catch {
      /* 忽略 */
    }
  }, []);

  /** 读取各账号最近一次同步失败的原因，用于在界面上持续提示 */
  const refreshSyncIssues = useCallback(async () => {
    try {
      const status = await api.sync.status();
      setSyncIssues(
        status.accounts
          .filter((account) => Boolean(account.syncError))
          .map((account) => ({ id: account.id, name: account.name, error: account.syncError || '' }))
      );
    } catch {
      /* 忽略，保留已有提示 */
    }
  }, []);

  useEffect(() => {
    void refreshAccounts();
    void refreshCounts();
    void refreshSyncIssues();
  }, [refreshAccounts, refreshCounts, refreshSyncIssues]);

  // 右键菜单：点击其他区域、滚动或按 Esc 时关闭
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  // 切换邮件时重置正文高度并释放尺寸监听
  useEffect(() => {
    setFrameHeight(null);
    return () => {
      frameObserverRef.current?.disconnect();
      frameObserverRef.current = null;
    };
  }, [detail?.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    api.messages
      .list({ folder, accountId, q: debouncedQuery, unread: unreadOnly, page: 1, pageSize: PAGE_SIZE })
      .then((result) => {
        if (cancelled) return;
        setItems(result.items);
        setTotal(result.total);
        setPage(1);
      })
      .catch((err) => {
        if (!cancelled) show(err instanceof ApiError ? err.message : t('networkError'), 'error');
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [folder, accountId, debouncedQuery, unreadOnly, refreshKey]);

  // 切换文件夹 / 账号 / 筛选条件时清空已选邮件
  useEffect(() => {
    setSelectedIds([]);
  }, [folder, accountId, unreadOnly, debouncedQuery]);

  const bumpRefresh = () => setRefreshKey((value) => value + 1);

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const result = await api.messages.list({
        folder,
        accountId,
        q: debouncedQuery,
        unread: unreadOnly,
        page: next,
        pageSize: PAGE_SIZE,
      });
      setItems((prev) => [...prev, ...result.items]);
      setPage(next);
      setTotal(result.total);
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const openMessage = async (id: number) => {
    const seq = ++detailSeq.current;
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    try {
      const message = await api.messages.get(id);
      if (seq !== detailSeq.current) return;
      setDetail(message);
      // 后端在读取详情时已把邮件标为已读，这里同步更新列表与侧栏未读状态
      const wasUnread = items.some((item) => item.id === id && !item.seen);
      if (wasUnread) {
        // 先本地扣减，保证未读计数即时变化，再由接口校准
        setCounts((prev) => {
          if (!prev) return prev;
          const current = prev[message.folder] || { total: 0, unread: 0 };
          return {
            ...prev,
            [message.folder]: { ...current, unread: Math.max(0, current.unread - 1) },
          };
        });
        setAccounts((prev) =>
          prev.map((account) =>
            account.id === message.accountId
              ? { ...account, unread: Math.max(0, (account.unread || 0) - 1) }
              : account
          )
        );
      }
      if (unreadOnly) {
        setItems((prev) => prev.filter((item) => item.id !== id));
        setTotal((value) => Math.max(0, value - 1));
      } else {
        setItems((prev) => prev.map((item) => (item.id === id ? { ...item, seen: true } : item)));
      }
      void refreshCounts();
      void refreshAccounts();
    } catch (err) {
      if (seq === detailSeq.current) {
        show(err instanceof ApiError ? err.message : t('networkError'), 'error');
      }
    } finally {
      if (seq === detailSeq.current) setDetailLoading(false);
    }
  };

  const openDraft = async (id: number) => {
    try {
      const message = await api.messages.get(id);
      setCompose({
        draft: {
          id: message.id,
          accountId: message.accountId,
          subject: message.subject,
          to: message.toAddrs,
          cc: message.ccAddrs,
          bcc: message.bccAddrs,
          bodyText: message.bodyText,
          attachments: message.attachments,
        },
      });
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  const handleItemClick = (message: MessageSummary) => {
    if (message.folder === 'drafts') {
      void openDraft(message.id);
    } else {
      void openMessage(message.id);
    }
  };

  const openCompose = () => {
    setSidebarOpen(false);
    if (!accounts.length) {
      onOpenSettings('accounts');
      return;
    }
    setCompose({ draft: null });
  };

  const handleSync = async () => {
    if (syncing) return;
    if (!accounts.length) {
      onOpenSettings('accounts');
      return;
    }
    setSyncing(true);
    try {
      const result = await api.sync.run();
      const added = result.results.reduce((sum, item) => sum + (item.count || 0), 0);
      const failed = result.results.filter((item) => !item.ok);
      if (failed.length) {
        setSyncIssues(
          failed.map((item) => ({ id: item.id, name: item.name, error: item.error || t('unknown') }))
        );
        setSyncBannerHidden(false);
        show(`${t('syncFailed')}: ${failed.map((f) => `${f.name}: ${f.error || ''}`).join('; ')}`, 'error');
      } else {
        setSyncIssues([]);
        show(t('syncDone', { n: added }));
      }
      bumpRefresh();
      void refreshAccounts();
      void refreshCounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const closeDetail = () => {
    detailSeq.current += 1;
    setSelectedId(null);
    setDetail(null);
  };

  const trashMessage = async () => {
    if (!detail) return;
    try {
      await api.messages.patch(detail.id, { action: 'trash' });
      show(t('deletedToTrash'));
      closeDetail();
      bumpRefresh();
      void refreshCounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  const restoreMessage = async () => {
    if (!detail) return;
    try {
      await api.messages.patch(detail.id, { action: 'restore' });
      show(t('restored'));
      closeDetail();
      bumpRefresh();
      void refreshCounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  const deleteForever = async () => {
    if (!detail) return;
    if (!window.confirm(t('deleteMailConfirm'))) return;
    try {
      await api.messages.remove(detail.id);
      show(t('permanentlyDeleted'));
      closeDetail();
      bumpRefresh();
      void refreshCounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  const toggleUnread = async () => {
    if (!detail) return;
    try {
      const nextSeen = !detail.seen;
      await api.messages.patch(detail.id, { seen: nextSeen });
      setDetail({ ...detail, seen: nextSeen });
      setItems((prev) => prev.map((item) => (item.id === detail.id ? { ...item, seen: nextSeen } : item)));
      bumpRefresh();
      void refreshCounts();
      void refreshAccounts();
      show(t(nextSeen ? 'markRead' : 'markUnread'));
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  /** 从当前列表移除一封邮件（移入垃圾箱 / 恢复 / 永久删除后） */
  const removeItemFromList = (id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    setTotal((value) => Math.max(0, value - 1));
    if (selectedId === id) closeDetail();
  };

  /** 右键菜单：标记单封邮件已读 / 未读 */
  const setMessageSeen = async (message: MessageSummary, seen: boolean) => {
    try {
      await api.messages.patch(message.id, { seen });
      if (seen && unreadOnly) {
        removeItemFromList(message.id);
      } else {
        setItems((prev) => prev.map((item) => (item.id === message.id ? { ...item, seen } : item)));
      }
      if (detail?.id === message.id) setDetail({ ...detail, seen });
      show(t(seen ? 'markRead' : 'markUnread'));
      void refreshCounts();
      void refreshAccounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  /** 右键菜单：移到垃圾箱 */
  const moveMessageToTrash = async (message: MessageSummary) => {
    try {
      await api.messages.patch(message.id, { action: 'trash' });
      removeItemFromList(message.id);
      show(t('deletedToTrash'));
      void refreshCounts();
      void refreshAccounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  /** 右键菜单：从垃圾箱恢复 */
  const restoreMessageFromList = async (message: MessageSummary) => {
    try {
      await api.messages.patch(message.id, { action: 'restore' });
      removeItemFromList(message.id);
      show(t('restored'));
      void refreshCounts();
      void refreshAccounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  /** 右键菜单：永久删除 */
  const deleteMessageFromList = async (message: MessageSummary) => {
    if (!window.confirm(t('deleteMailConfirm'))) return;
    try {
      await api.messages.remove(message.id);
      removeItemFromList(message.id);
      show(t('permanentlyDeleted'));
      void refreshCounts();
      void refreshAccounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    }
  };

  /** 在鼠标位置打开邮件操作菜单，并保证不超出窗口 */
  const openContextMenu = (event: ReactMouseEvent<HTMLButtonElement>, message: MessageSummary) => {
    event.preventDefault();
    const menuWidth = 196;
    const menuHeight = 252;
    setContextMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
      message,
    });
  };

  /** 按正文实际高度撑开 iframe，避免阅读区出现内部滚动与内容裁切 */
  const handleFrameLoad = (event: SyntheticEvent<HTMLIFrameElement>) => {
    frameObserverRef.current?.disconnect();
    const frame = event.currentTarget;
    const measure = () => {
      try {
        const doc = frame.contentDocument;
        if (!doc) return;
        const body = doc.body;
        const height = Math.max(
          doc.documentElement?.scrollHeight || 0,
          body?.scrollHeight || 0,
          body?.offsetHeight || 0
        );
        if (height > 0) setFrameHeight(Math.ceil(height) + 2);
      } catch {
        /* 内容被重定向到跨域页面时忽略 */
      }
    };
    measure();
    window.setTimeout(measure, 150);
    window.setTimeout(measure, 700);
    try {
      const doc = frame.contentDocument;
      if (doc?.body && typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(doc.body);
        frameObserverRef.current = observer;
      }
    } catch {
      /* 忽略 */
    }
  };

  const selectAllLoaded = () => {
    setSelectedIds((prev) => (prev.length === items.length ? [] : items.map((item) => item.id)));
  };

  const exitSelection = () => {
    setSelecting(false);
    setSelectedIds([]);
  };

  /** 批量标记已读 / 未读 */
  const markSelected = async (seen: boolean) => {
    if (!selectedIds.length || batchBusy) return;
    setBatchBusy(true);
    try {
      const result = await api.messages.batch(selectedIds, seen);
      const idSet = new Set(selectedIds);
      if (seen && unreadOnly) {
        // 未读筛选中批量标记已读后，这些邮件应从列表移除
        setItems((prev) => prev.filter((item) => !idSet.has(item.id)));
        setTotal((value) => Math.max(0, value - result.updated));
      } else {
        setItems((prev) => prev.map((item) => (idSet.has(item.id) ? { ...item, seen } : item)));
      }
      if (detail && idSet.has(detail.id)) setDetail({ ...detail, seen });
      show(t('batchUpdated', { n: result.updated }));
      exitSelection();
      void refreshCounts();
      void refreshAccounts();
    } catch (err) {
      show(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      setBatchBusy(false);
    }
  };

  const activeAccount = accounts.find((account) => account.id === accountId);
  const detailAccount = detail ? accounts.find((account) => account.id === detail.accountId) : undefined;
  const detailAccent = accentOf(detailAccount?.color || 'blue');
  const folderCount = (value: Folder) => counts?.[value] || { total: 0, unread: 0 };
  const contextMessage = contextMenu?.message;
  const contextIsDraft = contextMessage?.folder === 'drafts';

  return (
    <div className="mail-app">
      <div
        className={cx('sidebar-backdrop', sidebarOpen && 'open')}
        onClick={() => setSidebarOpen(false)}
      />
      <aside className={cx('sidebar', sidebarOpen && 'open')}>
        <div className="brand">
          <div className="brand-logo">
            <Icon name="mail" size={17} />
          </div>
          <div className="brand-text">
            <div className="brand-name">xmail</div>
            <div className="brand-sub">{t('brandTagline')}</div>
          </div>
        </div>

        <button type="button" className="btn btn-primary compose-btn" onClick={openCompose}>
          <Icon name="compose" size={16} />
          {t('compose')}
        </button>

        <nav className="folder-list">
          {(Object.keys(FOLDER_META) as Folder[]).map((key) => {
            const meta = FOLDER_META[key];
            const stat = folderCount(key);
            const badge = key === 'inbox' ? stat.unread : stat.total;
            return (
              <button
                type="button"
                key={key}
                className={cx('folder-item', folder === key && 'active')}
                onClick={() => {
                  setFolder(key);
                  setSidebarOpen(false);
                  exitSelection();
                  closeDetail();
                }}
              >
                <Icon name={meta.icon} size={17} />
                <span>{t(meta.labelKey)}</span>
                {badge > 0 && <span className="badge">{badge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-section-title">{t('allAccounts')}</div>
        <div className="account-list">
          {accounts.map((account) => (
            <button
              type="button"
              key={account.id}
              className={cx('account-item', accountId === account.id && 'active')}
              onClick={() => {
                setAccountId(accountId === account.id ? 0 : account.id);
                setSidebarOpen(false);
                exitSelection();
                closeDetail();
              }}
              title={account.email}
            >
              <span className="account-dot" style={{ background: accentOf(account.color).color }} />
              <span className="account-name">{account.name}</span>
              {account.unread > 0 && <span className="badge">{account.unread}</span>}
            </button>
          ))}
          {accounts.length === 0 && (
            <button type="button" className="account-item add-account" onClick={() => onOpenSettings('accounts')}>
              <Icon name="plus" size={15} />
              <span>{t('addAccount')}</span>
            </button>
          )}
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-action"
            onClick={() => {
              setSidebarOpen(false);
              onOpenSettings();
            }}
          >
            <Icon name="settings" size={16} />
            {t('settings')}
          </button>
          <button
            type="button"
            className="sidebar-action"
            onClick={() => {
              setSidebarOpen(false);
              void onLogout();
            }}
          >
            <Icon name="logout" size={16} />
            {t('logout')}
          </button>
          <div className="sidebar-user">
            <span className="sidebar-user-avatar">{initialOf(user.username)}</span>
            <span className="sidebar-user-name">{user.username}</span>
          </div>
        </div>
      </aside>

      <section className="list-pane">
        <div className="list-head">
          <div className="list-title-row">
            <div className="list-title-main">
              <button
                type="button"
                className="btn btn-icon btn-ghost mobile-menu-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label={t('menu')}
              >
                <Icon name="menu" size={18} />
              </button>
              <div>
                <div className="list-title">
                  {t(FOLDER_META[folder].labelKey)}
                  <span className="list-count">{total}</span>
                </div>
                <div className="list-sub">
                  {activeAccount ? activeAccount.name : t('allAccounts')} · {t('messageCount', { n: total })}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-icon btn-ghost"
              onClick={() => void handleSync()}
              disabled={syncing}
              title={t('syncNow')}
            >
              {syncing ? <Spinner size={15} /> : <Icon name="refresh" size={17} />}
            </button>
          </div>
          <div className="search-box">
            <Icon name="search" size={15} />
            <input
              value={query}
              placeholder={t('searchPlaceholder')}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label={t('clearFilter')}>
                <Icon name="close" size={13} />
              </button>
            )}
          </div>
          <div className="list-filters">
            <div className="filter-tabs">
              <button
                type="button"
                className={cx('filter-tab', !unreadOnly && 'active')}
                onClick={() => {
                  setUnreadOnly(false);
                  exitSelection();
                }}
              >
                {t('all')}
              </button>
              <button
                type="button"
                className={cx('filter-tab', unreadOnly && 'active')}
                onClick={() => {
                  setUnreadOnly(true);
                  exitSelection();
                }}
              >
                {t('unread')}
                {folderCount(folder).unread > 0 && (
                  <span className="filter-count">{folderCount(folder).unread}</span>
                )}
              </button>
            </div>
            <div className="spacer" />
            {selecting ? (
              <button type="button" className="btn btn-small btn-ghost" onClick={exitSelection}>
                <Icon name="close" size={13} />
                {t('cancel')}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-small btn-ghost select-mode-btn"
                onClick={() => setSelecting(true)}
                disabled={!items.length}
              >
                <Icon name="check" size={14} />
                {t('selectMode')}
              </button>
            )}
          </div>
          {selecting && (
            <div className="batch-bar">
              <button type="button" className="btn btn-small btn-ghost" onClick={selectAllLoaded}>
                {t('selectAll')}
              </button>
              <span className="batch-count">{t('selectedCount', { n: selectedIds.length })}</span>
              <div className="spacer" />
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void markSelected(true)}
                disabled={!selectedIds.length || batchBusy}
              >
                {batchBusy ? <Spinner size={13} /> : <Icon name="check" size={13} />}
                {t('markRead')}
              </button>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void markSelected(false)}
                disabled={!selectedIds.length || batchBusy}
              >
                {batchBusy ? <Spinner size={13} /> : <Icon name="mail" size={13} />}
                {t('markUnread')}
              </button>
            </div>
          )}
          {activeAccount && (
            <div className="filter-chip">
              <span>{t('accountFilter', { name: activeAccount.name })}</span>
              <button type="button" onClick={() => setAccountId(0)} aria-label={t('clearFilter')}>
                <Icon name="close" size={12} />
              </button>
            </div>
          )}
        </div>

        {syncIssues.length > 0 && !syncBannerHidden && (
          <div className="sync-error-banner" role="alert">
            <div className="sync-error-head">
              <Icon name="alert" size={15} />
              <strong>{t('folderSyncErrorTitle')}</strong>
              <button
                type="button"
                className="sync-error-close"
                aria-label={t('close')}
                onClick={() => setSyncBannerHidden(true)}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
            <ul className="sync-error-list">
              {syncIssues.map((issue) => (
                <li key={issue.id}>
                  <span className="sync-error-name">{issue.name}</span>
                  <span className="sync-error-message">{issue.error}</span>
                </li>
              ))}
            </ul>
            <div className="sync-error-actions">
              <span className="sync-error-hint">{t('folderSyncErrorHint')}</span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void handleSync()}
                disabled={syncing}
              >
                {syncing ? <Spinner size={13} /> : <Icon name="refresh" size={13} />}
                {t('retry')}
              </button>
            </div>
          </div>
        )}

        <div className="message-list">
          {accounts.length === 0 ? (
            <EmptyState icon={<Icon name="server" size={26} />} title={t('noAccountsTitle')} desc={t('noAccountsHint')}>
              <button type="button" className="btn btn-primary" onClick={() => onOpenSettings('accounts')}>
                {t('goToAccounts')}
              </button>
            </EmptyState>
          ) : listLoading ? (
            <div className="list-loading">
              <Spinner size={18} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={
                <Icon
                  name={unreadOnly ? 'mail' : debouncedQuery ? 'search' : FOLDER_META[folder].icon}
                  size={26}
                />
              }
              title={
                unreadOnly
                  ? t('noUnreadMessages')
                  : debouncedQuery
                    ? t('noSearchResults')
                    : t('noMessages')
              }
              desc={
                unreadOnly
                  ? t('noUnreadHint')
                  : debouncedQuery
                    ? t('searchInFolder', { folder: t(FOLDER_META[folder].labelKey) })
                    : undefined
              }
            />
          ) : (
            <>
              {items.map((message) => {
                const isDraft = message.folder === 'drafts';
                const unread = !message.seen && !isDraft;
                const who = isDraft
                  ? message.toAddrs
                    ? firstRecipient(message.toAddrs)
                    : t('noRecipientError')
                  : displaySender(message.fromName, message.fromAddr);
                const account = accounts.find((item) => item.id === message.accountId);
                const accent = accentOf(account?.color || 'blue');

                return (
                  <button
                    type="button"
                    key={message.id}
                    className={cx(
                      'message-item',
                      unread && 'unread',
                      !selecting && selectedId === message.id && 'active',
                      selecting && 'selecting',
                      selecting && selectedIds.includes(message.id) && 'selected'
                    )}
                    onClick={() => (selecting ? toggleSelect(message.id) : handleItemClick(message))}
                    onContextMenu={(event) => openContextMenu(event, message)}
                    title={account ? `${account.name} · ${account.email}` : undefined}
                  >
                    {selecting && (
                      <span
                        className={cx('msg-check', selectedIds.includes(message.id) && 'checked')}
                      >
                        {selectedIds.includes(message.id) && <Icon name="check" size={11} />}
                      </span>
                    )}
                    <span
                      className="msg-avatar"
                      style={{ background: accent.soft, color: accent.strong }}
                    >
                      {initialOf(who)}
                    </span>
                    <span className="msg-main">
                      <span className="msg-top">
                        <span className="msg-from-wrap">
                          <span className="msg-account-dot" style={{ background: accent.color }} />
                          <span className="msg-from">
                            {isDraft && message.toAddrs ? `${t('to')}: ${who}` : who}
                          </span>
                        </span>
                        <span className="msg-date">{formatDate(message.date, lang)}</span>
                      </span>
                      <span className="msg-subject-row">
                        <span className="msg-subject">{message.subject || t('noSubject')}</span>
                        {message.hasAttachments && (
                          <Icon name="paperclip" size={13} className="msg-clip" />
                        )}
                      </span>
                      <span className="msg-snippet">{message.snippet}</span>
                    </span>
                  </button>
                );
              })}
              {items.length < total && (
                <div className="load-more-wrap">
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void loadMore()} disabled={loadingMore}>
                    {loadingMore ? <Spinner size={14} /> : null}
                    {loadingMore ? t('loadingMore') : t('loadMore')}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section className={cx('reader', (detail || detailLoading) && 'reader-open')}>
        {detailLoading ? (
          <div className="reader-empty">
            <Spinner size={22} />
          </div>
        ) : !detail ? (
          <div className="reader-empty">
            <div className="reader-empty-icon">
              <Icon name="mail" size={30} />
            </div>
            <div className="reader-empty-title">{t('selectMail')}</div>
            <div className="reader-empty-desc">{t('selectMailHint')}</div>
          </div>
        ) : (
          <>
            <div className="reader-toolbar">
              <button type="button" className="btn btn-icon btn-ghost" onClick={closeDetail} title={t('back')}>
                <Icon name="chevronLeft" size={18} />
              </button>
              {detail.folder === 'trash' ? (
                <>
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void restoreMessage()}>
                    <Icon name="refresh" size={15} />
                    {t('restore')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-small danger-text" onClick={() => void deleteForever()}>
                    <Icon name="trash" size={15} />
                    {t('deleteForever')}
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => void trashMessage()}>
                  <Icon name="trash" size={15} />
                  {t('moveToTrash')}
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-small" onClick={() => void toggleUnread()}>
                <Icon name="mail" size={15} />
                {detail.seen ? t('markUnread') : t('markRead')}
              </button>
              <div className="spacer" />
              <span className="reader-toolbar-date">{formatFullDate(detail.date, lang)}</span>
            </div>

            <div className="reader-scroll">
              <div className="reader-inner">
                <h1 className="reader-subject">{detail.subject || t('noSubject')}</h1>
                <div className="reader-meta">
                  <div
                    className="avatar"
                    style={{ background: detailAccent.soft, color: detailAccent.strong }}
                  >
                    {initialOf(displaySender(detail.fromName, detail.fromAddr))}
                  </div>
                  <div className="reader-meta-main">
                    <div className="reader-from">
                      <strong>{displaySender(detail.fromName, detail.fromAddr)}</strong>
                      {detail.fromAddr && <span className="reader-addr">&lt;{detail.fromAddr}&gt;</span>}
                      {detailAccount && (
                        <span
                          className="reader-account-tag"
                          style={{ color: detailAccent.strong, background: detailAccent.soft }}
                        >
                          <span className="reader-account-dot" style={{ background: detailAccent.color }} />
                          {detailAccount.name}
                        </span>
                      )}
                    </div>
                    <div className="reader-recipients">
                      {t('to')}: {detail.toAddrs || '-'}
                      {detail.ccAddrs ? ` · ${t('cc')}: ${detail.ccAddrs}` : ''}
                    </div>
                  </div>
                </div>

                {detail.attachments.length > 0 && (
                  <div className="attachment-bar">
                    {detail.attachments.map((att) => (
                      <a
                        key={att.id}
                        className="attachment-chip"
                        href={`/api/attachments/${att.id}`}
                        title={t('download')}
                      >
                        <Icon name="file" size={14} />
                        <span className="attachment-name">{att.filename}</span>
                        <span className="attachment-size">{formatBytes(att.size)}</span>
                        <Icon name="download" size={13} />
                      </a>
                    ))}
                  </div>
                )}

                {detail.bodyHtml ? (
                  <iframe
                    key={detail.id}
                    ref={frameRef}
                    className="mail-frame"
                    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                    srcDoc={buildMailFrame(detail.bodyHtml)}
                    title={detail.subject}
                    style={frameHeight ? { height: `${frameHeight}px` } : undefined}
                    onLoad={handleFrameLoad}
                  />
                ) : (
                  <pre className="reader-text">{detail.bodyText || detail.snippet || ''}</pre>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {compose && (
        <Compose
          accounts={accounts}
          settings={settings}
          draft={compose.draft}
          onClose={() => setCompose(null)}
          onSent={() => {
            bumpRefresh();
            void refreshCounts();
            void refreshAccounts();
          }}
          onDraftSaved={() => {
            bumpRefresh();
            void refreshCounts();
          }}
          onError={(message) => show(message, 'error')}
          onInfo={(message) => show(message)}
        />
      )}

      {contextMenu && contextMessage && (
        <div
          className="context-menu"
          role="menu"
          aria-label={t('mailActions')}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="context-menu-item"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              if (contextIsDraft) void openDraft(contextMessage.id);
              else void openMessage(contextMessage.id);
            }}
          >
            <Icon name={contextIsDraft ? 'compose' : 'mail'} size={15} />
            {t(contextIsDraft ? 'editDraft' : 'openMail')}
          </button>
          {!contextIsDraft && (
            <button
              type="button"
              className="context-menu-item"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                void setMessageSeen(contextMessage, !contextMessage.seen);
              }}
            >
              <Icon name="check" size={15} />
              {t(contextMessage.seen ? 'markUnread' : 'markRead')}
            </button>
          )}
          <div className="context-menu-sep" />
          {contextMessage.folder === 'trash' ? (
            <button
              type="button"
              className="context-menu-item"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                void restoreMessageFromList(contextMessage);
              }}
            >
              <Icon name="refresh" size={15} />
              {t('restore')}
            </button>
          ) : contextIsDraft ? null : (
            <button
              type="button"
              className="context-menu-item"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                void moveMessageToTrash(contextMessage);
              }}
            >
              <Icon name="trash" size={15} />
              {t('moveToTrash')}
            </button>
          )}
          {(contextMessage.folder === 'trash' || contextIsDraft) && (
            <button
              type="button"
              className="context-menu-item danger-text"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                void deleteMessageFromList(contextMessage);
              }}
            >
              <Icon name="trash" size={15} />
              {t(contextIsDraft ? 'delete' : 'deleteForever')}
            </button>
          )}
        </div>
      )}

      {toastView}
    </div>
  );
}
