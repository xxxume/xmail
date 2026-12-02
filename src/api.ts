// 前端 API 封装
import type {
  Account,
  AccountInput,
  AppSettings,
  Folder,
  FolderCounts,
  MessageDetail,
  MessageSummary,
  RemoteBackupFile,
  SyncAccountStatus,
  SyncSettings,
  User,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error || `请求失败 (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export interface MessageListResult {
  items: MessageSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TestConnectionResult {
  imap: { ok: boolean; error: string };
  smtp: { ok: boolean; error: string };
}

export interface SyncStatus {
  running: boolean;
  settings: SyncSettings;
  accounts: SyncAccountStatus[];
}

export const api = {
  auth: {
    me: () => request<{ user: User; settings: AppSettings }>('GET', '/auth/me'),
    login: (username: string, password: string) =>
      request<{ user: User; settings: AppSettings }>('POST', '/auth/login', { username, password }),
    logout: () => request<{ ok: boolean }>('POST', '/auth/logout'),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: boolean }>('POST', '/auth/password', { currentPassword, newPassword }),
  },
  settings: {
    get: () => request<AppSettings>('GET', '/settings'),
    save: (patch: unknown) => request<AppSettings>('PUT', '/settings', patch),
  },
  accounts: {
    list: () => request<Account[]>('GET', '/accounts'),
    create: (input: AccountInput) => request<Account>('POST', '/accounts', input),
    update: (id: number, input: AccountInput) => request<Account>('PUT', `/accounts/${id}`, input),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/accounts/${id}`),
    test: (input: AccountInput) =>
      request<TestConnectionResult>('POST', '/accounts/test', input),
    sync: (id: number) => request<{ ok: boolean; count: number }>('POST', `/accounts/${id}/sync`),
  },
  notifications: {
    test: (payload: { botToken?: string; chatId?: string }) =>
      request<{ ok: boolean }>('POST', '/notifications/test', payload),
  },
  messages: {
    counts: () => request<FolderCounts>('GET', '/messages/counts'),
    list: (params: {
      folder?: Folder | 'all';
      accountId?: number;
      q?: string;
      unread?: boolean;
      page?: number;
      pageSize?: number;
    }) => {
      const search = new URLSearchParams();
      if (params.folder) search.set('folder', params.folder);
      if (params.accountId) search.set('accountId', String(params.accountId));
      if (params.q) search.set('q', params.q);
      if (params.unread) search.set('unread', '1');
      if (params.page) search.set('page', String(params.page));
      if (params.pageSize) search.set('pageSize', String(params.pageSize));
      return request<MessageListResult>('GET', `/messages?${search.toString()}`);
    },
    get: (id: number) => request<MessageDetail>('GET', `/messages/${id}`),
    patch: (id: number, payload: { seen?: boolean; action?: 'trash' | 'restore' }) =>
      request<MessageDetail>('PATCH', `/messages/${id}`, payload),
    batch: (ids: number[], seen: boolean) =>
      request<{ ok: boolean; updated: number }>('PATCH', '/messages/batch', { ids, seen }),
    remove: (id: number) => request<{ ok: boolean }>('DELETE', `/messages/${id}`),
  },
  drafts: {
    save: (payload: {
      id?: number;
      accountId: number;
      to: string;
      cc: string;
      bcc: string;
      subject: string;
      bodyText: string;
      attachments: Array<{ filename: string; mime: string; data: string }>;
      keepAttachmentIds?: number[];
    }) => request<{ id: number }>('POST', '/drafts', payload),
  },
  send: (payload: {
    accountId: number;
    to: string;
    cc: string;
    bcc: string;
    subject: string;
    text: string;
    attachments: Array<{ filename: string; mime: string; data: string }>;
    draftId?: number;
    keepAttachmentIds?: number[];
  }) => request<{ ok: boolean; id: number }>('POST', '/send', payload),
  sync: {
    run: () =>
      request<{ ok: boolean; results: Array<{ id: number; name: string; ok: boolean; count?: number; error?: string }> }>(
        'POST',
        '/sync'
      ),
    status: () => request<SyncStatus>('GET', '/sync/status'),
  },
  backup: {
    test: (payload: {
      webdavUrl?: string;
      webdavUsername?: string;
      webdavPassword?: string;
      remotePath?: string;
    }) => request<{ ok: boolean; files: number }>('POST', '/backup/test', payload),
    run: () =>
      request<{ ok: boolean; file: string; size: number; accounts: number; messages: number }>(
        'POST',
        '/backup/run'
      ),
    files: () => request<RemoteBackupFile[]>('GET', '/backup/files'),
    restore: (file: string, mode: 'config' | 'full') =>
      request<{
        ok: boolean;
        mode: string;
        safetyFile: string;
        accounts: number;
        messages: number;
        attachments: number;
      }>('POST', '/backup/restore', { file, mode }),
  },
  admin: {
    users: () => request<User[]>('GET', '/admin/users'),
    createUser: (username: string, password: string, role: 'admin' | 'user') =>
      request<User[]>('POST', '/admin/users', { username, password, role }),
    updateUser: (id: number, patch: { disabled?: boolean; role?: 'admin' | 'user' }) =>
      request<User[]>('PATCH', `/admin/users/${id}`, patch),
    resetPassword: (id: number, password: string) =>
      request<{ ok: boolean }>('POST', `/admin/users/${id}/password`, { password }),
  },
};
