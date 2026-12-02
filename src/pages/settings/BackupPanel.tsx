// 备份设置：WebDAV 连接、定时备份、内容范围、手动备份与恢复
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import { useI18n } from '../../i18n';
import { Icon } from '../../components/Icon';
import {
  Card,
  EmptyState,
  Field,
  InlineError,
  SettingRow,
  Spinner,
  Toggle,
} from '../../components/ui';
import { PanelHeader, type PanelProps } from './common';
import type { Account, RemoteBackupFile } from '../../types';
import { cx, formatBytes, formatFullDate } from '../../utils';

export function BackupPanel({ settings, updateSettings, flushSettings, showToast }: PanelProps) {
  const { t, lang } = useI18n();
  const backup = settings.backup;

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [password, setPassword] = useState('');
  const [hasPassword, setHasPassword] = useState(Boolean(backup.hasWebdavPassword));
  const [testing, setTesting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [files, setFiles] = useState<RemoteBackupFile[]>([]);
  const [filesLoaded, setFilesLoaded] = useState(false);
  const [selectedFile, setSelectedFile] = useState('');
  const [mode, setMode] = useState<'config' | 'full'>('config');
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');

  const patch = (value: Record<string, unknown>) => updateSettings({ backup: value });

  useEffect(() => {
    setHasPassword(Boolean(backup.hasWebdavPassword));
  }, [backup.hasWebdavPassword]);

  useEffect(() => {
    api.accounts
      .list()
      .then(setAccounts)
      .catch(() => undefined);
  }, []);

  /** 单独保存 WebDAV 密码（服务端加密存储，不会回传到前端） */
  const savePassword = async () => {
    if (!password) return;
    setError('');
    try {
      await flushSettings();
      const saved = await api.settings.save({ backup: { webdavPassword: password } });
      updateSettings(saved);
      setPassword('');
      setHasPassword(true);
      showToast(t('saved'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('networkError'));
    }
  };

  const test = async () => {
    setError('');
    if (!backup.webdavUrl.trim()) {
      setError(t('webdavRequired'));
      return;
    }
    setTesting(true);
    try {
      await flushSettings();
      const result = await api.backup.test({
        webdavUrl: backup.webdavUrl,
        webdavUsername: backup.webdavUsername,
        webdavPassword: password || undefined,
        remotePath: backup.remotePath,
      });
      showToast(t('webdavOk', { n: result.files }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('networkError'));
    } finally {
      setTesting(false);
    }
  };

  const run = async () => {
    setError('');
    if (!backup.webdavUrl.trim()) {
      setError(t('webdavRequired'));
      return;
    }
    setBackingUp(true);
    try {
      await flushSettings();
      const result = await api.backup.run();
      updateSettings({ backup: { lastBackupAt: Date.now() } });
      showToast(t('backupOk', { file: result.file }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('networkError'));
    } finally {
      setBackingUp(false);
    }
  };

  const loadFiles = async () => {
    setError('');
    setLoadingFiles(true);
    try {
      await flushSettings();
      const list = await api.backup.files();
      setFiles(list);
      setFilesLoaded(true);
      if (!list.some((file) => file.name === selectedFile)) setSelectedFile(list[0]?.name || '');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('networkError'));
    } finally {
      setLoadingFiles(false);
    }
  };

  const restore = async () => {
    setError('');
    if (!selectedFile) {
      setError(t('selectFile'));
      return;
    }
    if (!window.confirm(t('restoreConfirm'))) return;
    setRestoring(true);
    try {
      const result = await api.backup.restore(selectedFile, mode);
      const summary =
        mode === 'full'
          ? t('restoreOk', {
              accounts: result.accounts,
              messages: result.messages,
              attachments: result.attachments,
            })
          : t('restoreConfigOk', { accounts: result.accounts });
      showToast(`${summary} · ${t('safetyBackup', { file: result.safetyFile })}`);
      // 恢复后配置变化较大，重新拉取最新设置
      const fresh = await api.settings.get();
      updateSettings(fresh);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('networkError'));
    } finally {
      setRestoring(false);
    }
  };

  const toggleAccount = (id: number) => {
    const current = backup.accountIds;
    const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
    patch({ accountIds: next });
  };

  return (
    <>
      <PanelHeader title={t('backupTitle')} desc={t('backupDesc')} />

      <Card title={t('testWebdav')}>
        <div className="grid-2">
          <Field label={t('webdavUrl')}>
            <input
              className="input"
              placeholder="https://dav.jianguoyun.com/dav/"
              value={backup.webdavUrl}
              onChange={(event) => patch({ webdavUrl: event.target.value })}
            />
          </Field>
          <Field label={t('webdavUser')}>
            <input
              className="input"
              value={backup.webdavUsername}
              onChange={(event) => patch({ webdavUsername: event.target.value })}
            />
          </Field>
        </div>

        <div className="grid-2">
          <Field label={t('webdavPass')} hint={hasPassword ? t('webdavPassSaved') : t('webdavPassKeep')}>
            <div className="input-with-action">
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="btn btn-small"
                onClick={() => void savePassword()}
                disabled={!password}
              >
                {t('save')}
              </button>
            </div>
          </Field>
          <Field label={t('remotePath')} hint={t('remotePathHint')}>
            <input
              className="input"
              value={backup.remotePath}
              onChange={(event) => patch({ remotePath: event.target.value })}
            />
          </Field>
        </div>

        <div className="form-actions">
          <button type="button" className="btn" onClick={() => void test()} disabled={testing || backingUp}>
            {testing ? <Spinner size={14} /> : <Icon name="cloud" size={15} />}
            {testing ? t('testing') : t('testWebdav')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void run()}
            disabled={testing || backingUp}
          >
            {backingUp ? <Spinner size={14} /> : <Icon name="database" size={15} />}
            {backingUp ? t('backingUp') : t('backupNow')}
          </button>
          <div className="spacer" />
          <span className="field-hint inline-hint">
            {t('lastBackup', {
              time: backup.lastBackupAt ? formatFullDate(backup.lastBackupAt, lang) : t('never'),
            })}
          </span>
        </div>
      </Card>

      <Card title={t('autoBackup')}>
        <SettingRow label={t('autoBackup')}>
          <Toggle checked={backup.autoEnabled} onChange={(value) => patch({ autoEnabled: value })} />
        </SettingRow>
        <SettingRow label={t('backupInterval')}>
          <div className="number-row">
            <input
              className="input number-input"
              type="number"
              min={1}
              max={720}
              value={backup.intervalHours}
              onChange={(event) => patch({ intervalHours: Number(event.target.value) })}
            />
            <span className="number-unit">{t('hours')}</span>
          </div>
        </SettingRow>
      </Card>

      <Card title={t('backupRange')} desc={t('backupNote')}>
        <SettingRow label={t('includeBodies')}>
          <Toggle checked={backup.includeBodies} onChange={(value) => patch({ includeBodies: value })} />
        </SettingRow>
        <SettingRow label={t('includeAttachments')}>
          <Toggle
            checked={backup.includeAttachments}
            onChange={(value) => patch({ includeAttachments: value })}
          />
        </SettingRow>
        <SettingRow label={t('backupRange')}>
          <div className="number-row">
            <input
              className="input number-input"
              type="number"
              min={1}
              max={3650}
              value={backup.days}
              onChange={(event) => patch({ days: Number(event.target.value) })}
            />
            <span className="number-unit">{t('days')}</span>
          </div>
        </SettingRow>

        {accounts.length > 0 && (
          <div className="scope-block">
            <div className="scope-title">{t('accountScope')}</div>
            <div className="scope-list">
              <label className="scope-item">
                <input
                  type="checkbox"
                  checked={backup.accountIds.length === 0}
                  onChange={(event) => patch({ accountIds: event.target.checked ? [] : accounts.map((a) => a.id) })}
                />
                <span>{t('allAccounts')}</span>
              </label>
              {accounts.map((account) => (
                <label className="scope-item" key={account.id}>
                  <input
                    type="checkbox"
                    checked={backup.accountIds.length === 0 || backup.accountIds.includes(account.id)}
                    disabled={backup.accountIds.length === 0}
                    onChange={() => toggleAccount(account.id)}
                  />
                  <span>{account.name}</span>
                  <span className="scope-email">{account.email}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card title={t('restoreTitle')} desc={t('restoreDesc')}>
        <div className="form-actions">
          <button type="button" className="btn" onClick={() => void loadFiles()} disabled={loadingFiles || restoring}>
            {loadingFiles ? <Spinner size={14} /> : <Icon name="refresh" size={15} />}
            {t('loadFiles')}
          </button>
        </div>

        {files.length > 0 && (
          <>
            <div className="file-list">
              {files.map((file) => (
                <label key={file.name} className={cx('file-item', selectedFile === file.name && 'active')}>
                  <input
                    type="radio"
                    name="backup-file"
                    checked={selectedFile === file.name}
                    onChange={() => setSelectedFile(file.name)}
                  />
                  <Icon name="file" size={15} />
                  <span className="file-name">{file.name}</span>
                  <span className="file-meta">
                    {formatBytes(file.size)}
                    {file.lastModified ? ` · ${formatFullDate(file.lastModified, lang)}` : ''}
                  </span>
                </label>
              ))}
            </div>

            <div className="choice-grid restore-mode">
              <button
                type="button"
                className={cx('choice', mode === 'config' && 'active')}
                onClick={() => setMode('config')}
              >
                <strong>{t('restoreConfig')}</strong>
                <span className="choice-desc">{t('restoreConfigHint')}</span>
              </button>
              <button
                type="button"
                className={cx('choice', mode === 'full' && 'active')}
                onClick={() => setMode('full')}
              >
                <strong>{t('restoreFull')}</strong>
                <span className="choice-desc">{t('restoreFullHint')}</span>
              </button>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void restore()}
                disabled={restoring}
              >
                {restoring ? <Spinner size={14} /> : <Icon name="download" size={15} />}
                {t('restoreBtn')}
              </button>
            </div>
          </>
        )}

        {filesLoaded && files.length === 0 && (
          <EmptyState icon={<Icon name="file" size={24} />} title={t('noBackupFiles')} />
        )}

        <InlineError message={error} />
      </Card>
    </>
  );
}
