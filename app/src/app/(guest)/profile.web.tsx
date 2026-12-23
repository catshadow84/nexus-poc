import { useCallback, useId, useState, type FormEvent } from 'react';
import { useFocusEffect, useIsFocused } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { clearToken, getTrip } from '@/lib/session';
import { A } from '@/site/link';

/** The guest's name and email on the website, taken from the trip opened last. */
export default function ProfilePage() {
  const focused = useIsFocused();
  const id = useId();
  const [guestId, setGuestId] = useState<string | null | undefined>(undefined); // undefined = loading
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const trip = await getTrip();
        if (!alive) return;
        setMessage(null);
        if (!trip) {
          setGuestId(null);
          return;
        }
        try {
          const g = await api<{ name: string; email: string }>(`/guests/${trip.guestId}`);
          if (!alive) return;
          setName(g.name);
          setEmail(g.email);
          setGuestId(trip.guestId);
        } catch (e: any) {
          if (!alive) return;
          setGuestId(null);
          if (e.status !== 401) {
            setMessage({ ok: false, text: e.message ?? 'Could not load your profile.' });
          }
        }
      })();
      return () => {
        alive = false;
      };
    }, []),
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!guestId || busy) return;
    if (!name.trim()) {
      setMessage({ ok: false, text: 'Enter your name.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const g = await api<{ name: string }>(`/guests/${guestId}`, {
        method: 'PATCH',
        body: { name: name.trim() },
      });
      setName(g.name);
      setMessage({ ok: true, text: 'Saved.' });
    } catch (err: any) {
      setMessage({ ok: false, text: err.message ?? 'Could not save. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await clearToken();
    setGuestId(null);
    setName('');
    setEmail('');
    setMessage(null);
  }

  return (
    <div className="home">
      {focused && (
        <Head>
          <title>Profile, NEXUS Beirut</title>
        </Head>
      )}
      <main className="site-wrap room-page narrow">
        <h1>Profile</h1>
        {guestId === undefined && <p role="status">Loading…</p>}
        {guestId === null && (
          <section>
            {message && (
              <p className="wrong" role="alert">
                {message.text}
              </p>
            )}
            <p className="room-line">
              Your details come from your bookings, and none is open in this browser. Book a room, or open
              a booking you already have.
            </p>
            <div className="done-actions">
              <A href="/search" className="btn">
                See rooms
              </A>
              <A href="/bookings" className="pill">
                Find my booking
              </A>
            </div>
          </section>
        )}
        {guestId && (
          <>
            <form onSubmit={save} noValidate>
              <div className="field">
                <label htmlFor={id}>Full name</label>
                <input
                  id={id}
                  autoComplete="name"
                  maxLength={120}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setMessage(null);
                  }}
                />
              </div>
              <dl>
                <dt>Email</dt>
                <dd>{email}</dd>
              </dl>
              {message && (
                <p className={message.ok ? 'saved' : 'wrong'} role={message.ok ? 'status' : 'alert'}>
                  {message.text}
                </p>
              )}
              <button type="submit" className="btn" disabled={busy}>
                {busy ? 'Saving…' : 'Save name'}
              </button>
            </form>
            <section className="sign-out">
              <h2>Sign out</h2>
              <p className="room-line">
                This removes your trips from this browser, and your bookings stay as they are. You can open
                them again with your booking number and email.
              </p>
              <button type="button" className="pill" onClick={signOut}>
                Sign out
              </button>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
