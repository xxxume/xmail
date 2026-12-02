// 登录页
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { useI18n } from '../i18n';
import { Icon } from '../components/Icon';
import { Spinner } from '../components/ui';
import type { AppSettings, User } from '../types';

export function Login({
  onSuccess,
}: {
  onSuccess: (user: User, settings: AppSettings) => void;
}) {
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!username.trim() || !password) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.auth.login(username.trim(), password);
      onSuccess(result.user, result.settings);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('networkError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <div className="brand-logo large">
            <Icon name="mail" size={22} />
          </div>
          <div>
            <div className="login-name">xmail</div>
            <div className="login-tagline">{t('brandTagline')}</div>
          </div>
        </div>

        <h1 className="login-title">{t('loginTitle')}</h1>
        <p className="login-subtitle">{t('loginSubtitle')}</p>

        <div className="field">
          <label htmlFor="login-username">{t('username')}</label>
          <input
            id="login-username"
            className="input"
            autoComplete="username"
            autoFocus
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="login-password">{t('password')}</label>
          <input
            id="login-password"
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        {error && <div className="form-error">{error}</div>}

        <button type="submit" className="btn btn-primary login-submit" disabled={busy}>
          {busy ? <Spinner /> : <Icon name="lock" size={16} />}
          {busy ? t('signingIn') : t('signIn')}
        </button>

        <div className="login-tip">{t('loginTip')}</div>
      </form>
    </div>
  );
}
