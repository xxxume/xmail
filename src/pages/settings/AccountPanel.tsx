// 账户设置：当前账号信息、修改密码，以及管理员用户管理
import { useEffect, useState } from 'react';
import { api, ApiError } from '../../api';
import { useI18n } from '../../i18n';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { Card, Field, InlineError, Segmented, Spinner } from '../../components/ui';
import { PanelHeader, type PanelProps } from './common';
import type { User } from '../../types';
import { cx, formatFullDate } from '../../utils';

export function AccountPanel({ user, showToast }: PanelProps) {
  const { t, lang } = useI18n();
  const isAdmin = user.role === 'admin';

  // 修改密码
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState('');

  // 管理员：用户管理
  const [users, setUsers] = useState<User[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'admin' | 'user'>('user');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetValue, setResetValue] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');

  const loadUsers = async () => {
    setLoadingUsers(true);
    try {
      setUsers(await api.admin.users());
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (isAdmin) void loadUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const changePassword = async () => {
    setError('');
    if (!current || !next) {
      setError(t('fillRequired'));
      return;
    }
    if (next !== confirm) {
      setError(t('passwordMismatch'));
      return;
    }
    setChanging(true);
    try {
      await api.auth.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      showToast(t('passwordChanged'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('networkError'));
    } finally {
      setChanging(false);
    }
  };

  const createUser = async () => {
    if (!newUsername.trim() || !newPassword) {
      showToast(t('fillRequired'), 'error');
      return;
    }
    setCreating(true);
    try {
      setUsers(await api.admin.createUser(newUsername.trim(), newPassword, newRole));
      setNewUsername('');
      setNewPassword('');
      setNewRole('user');
      showToast(t('userCreated'));
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      setCreating(false);
    }
  };

  const toggleDisabled = async (target: User) => {
    setBusyId(target.id);
    try {
      setUsers(await api.admin.updateUser(target.id, { disabled: !target.disabled }));
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : t('networkError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const resetPassword = async () => {
    if (!resetTarget || !resetValue) return;
    setResetError('');
    setResetting(true);
    try {
      await api.admin.resetPassword(resetTarget.id, resetValue);
      showToast(t('resetOk'));
      setResetTarget(null);
      setResetValue('');
    } catch (err) {
      setResetError(err instanceof ApiError ? err.message : t('networkError'));
    } finally {
      setResetting(false);
    }
  };

  return (
    <>
      <PanelHeader title={t('accountTitle')} desc={t('accountDesc')} />

      <Card
        title={t('accountInfo')}
        actions={
          <span className={cx('tag', isAdmin && 'tag-accent')}>
            {isAdmin ? t('adminTag') : t('userTag')}
          </span>
        }
      >
        <div className="info-grid">
          <div className="info-item">
            <span className="info-label">{t('usernameLabel')}</span>
            <span className="info-value">{user.username}</span>
          </div>
          <div className="info-item">
            <span className="info-label">{t('createdAt')}</span>
            <span className="info-value">{formatFullDate(user.createdAt, lang)}</span>
          </div>
        </div>
      </Card>

      <Card title={t('changePassword')}>
        <div className="grid-3">
          <Field label={t('currentPassword')}>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
          </Field>
          <Field label={t('newPassword')}>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
            />
          </Field>
          <Field label={t('confirmPassword')}>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </Field>
        </div>
        <InlineError message={error} />
        <div className="form-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void changePassword()}
            disabled={changing}
          >
            {changing ? <Spinner size={14} /> : <Icon name="lock" size={15} />}
            {t('changePassword')}
          </button>
        </div>
      </Card>

      {isAdmin && (
        <>
          <Card title={t('createUser')} desc={t('userManageDesc')}>
            <div className="grid-3">
              <Field label={t('newUsername')}>
                <input
                  className="input"
                  value={newUsername}
                  onChange={(event) => setNewUsername(event.target.value)}
                />
              </Field>
              <Field label={t('initialPassword')}>
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
              </Field>
              <Field label={t('role')}>
                <Segmented<'admin' | 'user'>
                  value={newRole}
                  options={[
                    { value: 'user', label: t('roleUser') },
                    { value: 'admin', label: t('roleAdmin') },
                  ]}
                  onChange={setNewRole}
                />
              </Field>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void createUser()}
                disabled={creating}
              >
                {creating ? <Spinner size={14} /> : <Icon name="plus" size={15} />}
                {t('createUser')}
              </button>
            </div>
          </Card>

          <Card title={t('userManageTitle')}>
            {loadingUsers ? (
              <div className="panel-loading">
                <Spinner size={18} />
              </div>
            ) : (
              <div className="user-list">
                {users.map((item) => (
                  <div className="user-row" key={item.id}>
                    <div className="user-row-main">
                      <span className="account-avatar">{item.username.slice(0, 1).toUpperCase()}</span>
                      <div className="user-info">
                        <div className="user-name">{item.username}</div>
                        <div className="user-meta">{formatFullDate(item.createdAt, lang)}</div>
                      </div>
                      <span className={cx('tag', item.role === 'admin' && 'tag-accent')}>
                        {item.role === 'admin' ? t('adminTag') : t('userTag')}
                      </span>
                      {item.disabled && <span className="tag tag-muted">{t('disabledTag')}</span>}
                    </div>
                    <div className="user-actions">
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => {
                          setResetTarget(item);
                          setResetValue('');
                          setResetError('');
                        }}
                      >
                        <Icon name="lock" size={14} />
                        {t('resetPassword')}
                      </button>
                      <button
                        type="button"
                        className={cx('btn btn-small', !item.disabled && 'danger-text')}
                        onClick={() => void toggleDisabled(item)}
                        disabled={busyId === item.id || item.id === user.id}
                      >
                        {busyId === item.id ? <Spinner size={13} /> : <Icon name="user" size={14} />}
                        {item.disabled ? t('enable') : t('disable')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}

      {resetTarget && (
        <Modal
          title={t('resetPasswordFor', { name: resetTarget.username })}
          onClose={() => setResetTarget(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setResetTarget(null)} disabled={resetting}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void resetPassword()}
                disabled={resetting || !resetValue}
              >
                {resetting ? <Spinner size={14} /> : null}
                {t('confirm')}
              </button>
            </>
          }
        >
          <Field label={t('newPassword')}>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              autoFocus
              value={resetValue}
              onChange={(event) => setResetValue(event.target.value)}
            />
          </Field>
          <InlineError message={resetError} />
        </Modal>
      )}
    </>
  );
}
