import { useId, useState, type FormEvent } from 'react';
import { router } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { clearStaff, setStaff, setToken, type StaffRole } from '@/lib/session';

export default function SignInPage() {
  const id = useId();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ token: string; role: StaffRole; name: string; username: string }>(
        '/staff/login',
        { method: 'POST', body: { username: username.trim(), password } },
      );
      await setToken(res.token);
      await setStaff({ role: res.role, name: res.name, username: res.username });
      router.replace('/staff-home');
    } catch (err: any) {
      setError(err.message ?? 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  async function useKey(e: FormEvent) {
    e.preventDefault();
    if (!key.trim()) return;
    await clearStaff();
    await setToken(key.trim());
    router.replace('/');
  }

  return (
    <div className="home">
      <Head>
        <title>Staff sign in, NEXUS Beirut</title>
      </Head>
      <main className="site-wrap room-page narrow">
        <h1>Staff sign in</h1>
        <p className="room-line">Use the account your manager created for you.</p>
        <form className="find" onSubmit={signIn}>
          <div className="field">
            <label htmlFor={`${id}-u`}>Username</label>
            <input
              id={`${id}-u`}
              autoComplete="username"
              autoCapitalize="none"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${id}-p`}>Password</label>
            <input
              id={`${id}-p`}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && (
            <p className="wrong" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <details className="sign-key">
          <summary>Use a staff key or guest token</summary>
          <form className="find" onSubmit={useKey}>
            <div className="field">
              <label htmlFor={`${id}-k`}>Key or token</label>
              <input
                id={`${id}-k`}
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </div>
            <button type="submit" className="btn">
              Continue
            </button>
          </form>
        </details>
      </main>
    </div>
  );
}
