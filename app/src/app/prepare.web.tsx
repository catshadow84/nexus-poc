import { useEffect, useState, type FormEvent } from 'react';
import { router } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { DEFAULTS, withDefaults, type Prefs } from '@/lib/prefs';
import { getTrip } from '@/lib/session';
import { Choice, Range, Switch } from '@/site/controls';
import { A } from '@/site/link';

/** How the guest wants the room. The server applies it when they check in. */
export default function PreparePage() {
  const [guestId, setGuestId] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      const trip = await getTrip();
      if (!trip) {
        router.replace('/bookings');
        return;
      }
      try {
        const g = await api<{ preferences?: Partial<Prefs> }>(`/guests/${trip.guestId}`);
        setPrefs(withDefaults(g.preferences ?? {}));
        setGuestId(trip.guestId); // only now: saving before this would overwrite their settings
      } catch (e: any) {
        if (e.status === 401) router.replace('/bookings');
        else setMessage({ ok: false, text: e.message ?? 'Could not load your settings.' });
      }
    })();
  }, []);

  function change<K extends keyof Prefs>(key: K, patch: Partial<Prefs[K]>) {
    setPrefs((p) => ({ ...p, [key]: { ...p[key], ...patch } }));
    setMessage(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!guestId || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await api(`/guests/${guestId}/preferences`, { method: 'PUT', body: { preferences: prefs } });
      setMessage({ ok: true, text: 'Saved. Your room is set up this way when you check in.' });
    } catch (err: any) {
      setMessage({ ok: false, text: err.message ?? 'Could not save. Please try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home">
      <Head>
        <title>Prepare your room, NEXUS Beirut</title>
      </Head>
      <main className="site-wrap room-page bill">
        <A href="/trips" className="crumb">
          ‹ Your stay
        </A>
        <h1>Prepare your room</h1>
        <p className="room-line">
          Your room is set up this way when you check in. You can change everything once you are in.
        </p>
        {message && !message.ok && !guestId && (
          <p className="note" role="alert">
            {message.text}
          </p>
        )}
        {guestId && (
          <form className="room-main devices" onSubmit={save}>
            <section>
              <div className="device-head">
                <h2>Lights</h2>
                <Switch
                  label="Lights"
                  on={prefs.light.power === 'on'}
                  onChange={(on) => change('light', { power: on ? 'on' : 'off' })}
                />
              </div>
              {prefs.light.power === 'on' && (
                <>
                  <Range
                    label="Brightness"
                    unit="%"
                    min={10}
                    value={prefs.light.brightness}
                    onDone={(v) => change('light', { brightness: v })}
                  />
                  <Choice
                    label="Light colour"
                    options={[
                      ['warm', 'Warm'],
                      ['neutral', 'Neutral'],
                      ['cool', 'Cool'],
                    ]}
                    value={prefs.light.color}
                    onPick={(color) => change('light', { color })}
                  />
                </>
              )}
            </section>
            <section>
              <h2>Air conditioning</h2>
              <Range
                label="Temperature"
                unit="°C"
                min={16}
                max={28}
                step={1}
                value={prefs.central_ac.target_c}
                onDone={(v) => change('central_ac', { target_c: v })}
              />
              <Choice
                label="Air conditioning mode"
                options={[
                  ['cool', 'Cool'],
                  ['auto', 'Auto'],
                  ['eco', 'Eco'],
                ]}
                value={prefs.central_ac.mode}
                onPick={(mode) => change('central_ac', { mode })}
              />
            </section>
            <section>
              <h2>Curtains</h2>
              <Range
                label="Open"
                unit="%"
                value={prefs.curtain.open_pct}
                onDone={(v) => change('curtain', { open_pct: v })}
              />
            </section>
            <section>
              <div className="device-head">
                <h2>Music on arrival</h2>
                <Switch
                  label="Music on arrival"
                  on={prefs.bose.power === 'on'}
                  onChange={(on) => change('bose', { power: on ? 'on' : 'off', playing: on })}
                />
              </div>
              {prefs.bose.power === 'on' && (
                <Range
                  label="Volume"
                  value={prefs.bose.volume}
                  onDone={(v) => change('bose', { volume: v })}
                />
              )}
            </section>
            <section>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? 'Saving…' : 'Save my room settings'}
              </button>
              {message && (
                <p className={message.ok ? 'saved' : 'wrong'} role={message.ok ? 'status' : 'alert'}>
                  {message.text}
                </p>
              )}
            </section>
          </form>
        )}
      </main>
    </div>
  );
}
