// 同步设置：同步范围、频率、文件夹上限与实时同步状态
import { useEffect, useState } from 'react';
import { api, ApiError, type SyncStatus } from '../../api';
import { useI18n } from '../../i18n';
import { Icon } from '../../components/Icon';
import { Card, SettingRow, Spinner, Toggle } from '../../components/ui';
import { PanelHeader, type PanelProps } from './common';
import { formatFullDate } from '../../utils';

export function SyncPanel({ settings, updateSettings, flushSettings, showToast }: PanelProps) {
  const { t, lang } = useI18n();
  const sync = settings.sync;
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const patch = (value: Record<string, unknown>) => updateSettings({ sync: value });

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setStatus(await api.sync.status());
    } catch (err) {
      if (!silent) showToast(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // 每 15 秒刷新一次同步状态
    const timer = window.setInterval(() => void load(true), 15000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runAll = async () => {
    if (running || status?.running) {
      showToast(t('syncAlreadyRunning'), 'error');
      return;
    }
    setRunning(true);
    try {
      await flushSettings();
      const result = await api.sync.run();
      const added = result.results.reduce((sum, item) => sum + (item.count || 0), 0);
      const failed = result.results.filter((item) => !item.ok);
      if (failed.length) {
        showToast(
          `${t('syncFailed')}: ${failed.map((item) => `${item.name}: ${item.error || ''}`).join('; ')}`,
          'error'
        );
      } else {
        showToast(t('syncDoneCount', { n: added }));
      }
      await load(true);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      setRunning(false);
    }
  };

  const busy = running || Boolean(status?.running);

  return (
    <>
      <PanelHeader title={t('syncTitle')} desc={t('syncDesc')} />

      <Card>
        <SettingRow label={t('autoSync')}>
          <Toggle checked={sync.autoEnabled} onChange={(value) => patch({ autoEnabled: value })} />
        </SettingRow>
        <SettingRow label={t('syncInterval')}>
          <div className="number-row">
            <input
              className="input number-input"
              type="number"
              min={1}
              max={1440}
              value={sync.intervalMinutes}
              onChange={(event) => patch({ intervalMinutes: Number(event.target.value) })}
            />
            <span className="number-unit">{t('minutes')}</span>
          </div>
        </SettingRow>
        <SettingRow label={t('syncRange')} hint={t('syncRangeHint')}>
          <div className="number-row">
            <input
              className="input number-input"
              type="number"
              min={1}
              max={365}
              value={sync.rangeDays}
              onChange={(event) => patch({ rangeDays: Number(event.target.value) })}
            />
            <span className="number-unit">{t('days')}</span>
          </div>
        </SettingRow>
        <SettingRow label={t('folderLimit')} hint={t('folderLimitHint')}>
          <div className="number-row">
            <input
              className="input number-input wide"
              type="number"
              min={20}
              max={2000}
              step={10}
              value={sync.folderLimit}
              onChange={(event) => patch({ folderLimit: Number(event.target.value) })}
            />
          </div>
        </SettingRow>
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={() => void runAll()} disabled={busy}>
            {busy ? <Spinner size={14} /> : <Icon name="refresh" size={15} />}
            {busy ? t('syncing') : t('syncAllBtn')}
          </button>
        </div>
      </Card>

      <Card title={t('syncStatusTitle')}>
        {busy && (
          <div className="sync-banner">
            <Spinner size={14} />
            {t('syncRunning')}
          </div>
        )}

        {loading ? (
          <div className="panel-loading">
            <Spinner size={18} />
          </div>
        ) : !status || status.accounts.length === 0 ? (
          <div className="settings-empty">{t('noSyncAccounts')}</div>
        ) : (
          <div className="status-list">
            {status.accounts.map((account) => (
              <div className="status-row" key={account.id}>
                <div className="status-main">
                  <span className="status-name">{account.name}</span>
                  <span className="status-email">{account.email}</span>
                </div>
                <div className="status-meta">
                  {account.syncError ? (
                    <span className="status-error">{account.syncError}</span>
                  ) : (
                    <span>
                      {account.lastSyncAt
                        ? t('lastSync', { time: formatFullDate(account.lastSyncAt, lang) })
                        : t('neverSynced')}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
