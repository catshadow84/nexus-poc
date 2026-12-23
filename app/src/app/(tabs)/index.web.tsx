import { useEffect, useState, type ReactNode } from 'react';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { groupPin, prettyMoment } from '@/lib/dates';
import { useRoom } from '@/lib/use-room';
import type { Grid } from '@/components/room-map';
import { roomLabel } from '@/components/ui';
import { Confirm } from '@/site/confirm';
import { Choice, Range, Switch } from '@/site/controls';
import { A } from '@/site/link';

const SCENES = [
  ['good_morning', 'Good morning'],
  ['focus', 'Focus'],
  ['goodnight', 'Goodnight'],
] as const;

/** The room on the website: every device on the left, the door and the stay on the right. */
export default function RoomControlsPage() {
  const params = useLocalSearchParams<{ controls?: string; room?: string }>();
  const focused = usePathname() === '/';
  const r = useRoom(params);
  const [asking, setAsking] = useState(false);
  const devices = r.state?.devices;
  const [rooms, setRooms] = useState<{ room_id: string; number: string }[]>([]);
  const staff = !!params.controls;

  useEffect(() => {
    if (!staff) return;
    api<Grid>('/staff/rooms')
      .then((g) => setRooms(g.floors.flatMap((f) => f.rooms)))
      .catch(() => {}); // the room itself still works without the list
  }, [staff]);

  const title = focused && (
    <Head>
      <title>{`${devices ? roomLabel(r.roomId) : 'Your room'}, NEXUS Beirut`}</title>
    </Head>
  );
  const back = (
    <button type="button" className="crumb" onClick={r.goBack}>
      ‹ {r.isGuest ? 'My trips' : 'Staff home'}
    </button>
  );

  if (!devices) {
    // Someone without a stay is sent to the rooms page, so say nothing until we know.
    const known = r.isGuest || !!params.controls;
    return (
      <div className="home">
        {title}
        <main className="site-wrap room-page">
          {known && (
            <>
              {back}
              <p role="status">Connecting to the room…</p>
            </>
          )}
        </main>
      </div>
    );
  }

  const lamp = devices.light?.reported ?? {};
  const ac = devices.central_ac?.reported ?? {};
  const bose = devices.bose?.reported ?? {};
  const unlocked = devices.door?.reported?.locked === false;
  const open = devices.curtain?.reported?.open_pct ?? 0;
  const lampOn = lamp.power === 'on';
  const boseOn = bose.power === 'on';
  const acOn = !!ac.mode && ac.mode !== 'off';
  const target = ac.target_c ?? 22;
  const first = r.guestName?.trim().split(/\s+/)[0];

  const light = (change: Record<string, any>) =>
    r.sendCommand('light', {
      power: 'on',
      brightness: lamp.brightness || 80,
      color: lamp.color || 'warm',
      ...change,
    });
  const music = (change: Record<string, any>) =>
    r.sendCommand('bose', {
      power: 'on',
      volume: bose.volume ?? 25,
      playing: !!bose.playing,
      ...change,
    });
  const warmer = (by: number) =>
    r.sendCommand('central_ac', {
      target_c: Math.min(30, Math.max(16, Math.round((target + by) * 2) / 2)),
      mode: acOn ? ac.mode : 'cool',
    });

  return (
    <div className="home">
      {title}
      <main className="site-wrap room-page">
        {back}
        <h1>{r.isGuest && first ? `Welcome, ${first}` : roomLabel(r.roomId)}</h1>
        <p className="room-line">
          {r.isGuest ? `${roomLabel(r.roomId)} at NEXUS Beirut` : `Guest: ${r.guestName ?? 'none checked in'}`}
        </p>
        {rooms.length > 0 && (
          <label className="desk-pick room-pick">
            Go to room
            <select value={r.roomId} onChange={(e) => router.setParams({ room: e.target.value })}>
              {rooms.map((c) => (
                <option key={c.room_id} value={c.room_id}>
                  {c.number}
                </option>
              ))}
            </select>
          </label>
        )}
        {!r.connected && (
          <p className="note" role="status">
            The live connection to the room was lost, so what you see may be out of date. Reload the page to
            connect again.
          </p>
        )}
        {r.notice && (
          <p className="note" role="alert">
            {r.notice}
          </p>
        )}

        <div className="room-cols">
          <div className="room-main devices">
            <section>
              <h2>Scenes</h2>
              <div className="choice">
                {SCENES.map(([id, label]) => (
                  <button key={id} type="button" className="pill" onClick={() => r.runScene(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </section>

            <Device
              name="Lights"
              status={lampOn ? `On at ${lamp.brightness ?? 0}%` : 'Off'}
              action={
                <Switch label="Lights" on={lampOn} onChange={(on) => light({ power: on ? 'on' : 'off' })} />
              }
            >
              <Range
                label="Brightness"
                unit="%"
                value={lamp.brightness ?? 0}
                onDone={(v) => light({ brightness: v })}
              />
              <Choice
                label="Light colour"
                options={[
                  ['warm', 'Warm'],
                  ['neutral', 'Neutral'],
                  ['cool', 'Cool'],
                ]}
                value={lamp.color}
                onPick={(color) => light({ color, power: lamp.power || 'on' })}
              />
            </Device>

            <Device
              name="Air conditioning"
              status={`${acOn ? 'On' : 'Off'}${ac.current_c != null ? `, the room is ${ac.current_c}°C` : ''}`}
              action={
                <Switch
                  label="Air conditioning"
                  on={acOn}
                  onChange={(on) =>
                    r.sendCommand('central_ac', { target_c: target, mode: on ? 'cool' : 'off' })
                  }
                />
              }
            >
              <div className="degrees">
                <button type="button" className="round" aria-label="Cooler" onClick={() => warmer(-0.5)}>
                  −
                </button>
                <strong aria-live="polite">{target}°C</strong>
                <button type="button" className="round" aria-label="Warmer" onClick={() => warmer(0.5)}>
                  +
                </button>
              </div>
              <Choice
                label="Air conditioning mode"
                options={[
                  ['cool', 'Cool'],
                  ['heat', 'Heat'],
                  ['eco', 'Eco'],
                ]}
                value={ac.mode}
                onPick={(mode) =>
                  r.sendCommand('central_ac', { target_c: mode === 'eco' ? 26 : target, mode })
                }
              />
              {ac.mode === 'eco' && (
                <p className="room-line">Eco saves energy by keeping the room at 26°C.</p>
              )}
            </Device>

            <Device
              name="Curtains"
              status={open > 0 ? `Open to ${open}%` : 'Closed'}
              action={
                <Switch
                  label="Curtains open"
                  on={open > 0}
                  onChange={(on) => r.sendCommand('curtain', { open_pct: on ? 100 : 0 })}
                />
              }
            >
              <Range
                label="Open"
                unit="%"
                value={open}
                onDone={(v) => r.sendCommand('curtain', { open_pct: v })}
              />
            </Device>

            <Device
              name="Speaker"
              status={boseOn ? (bose.playing ? 'Playing' : 'On, paused') : 'Off'}
              action={
                <Switch
                  label="Speaker"
                  on={boseOn}
                  onChange={(on) => music({ power: on ? 'on' : 'off', playing: false })}
                />
              }
            >
              {boseOn && (
                <>
                  <Range label="Volume" value={bose.volume ?? 20} onDone={(v) => music({ volume: v })} />
                  <div className="choice">
                    <button type="button" className="pill" onClick={() => music({ playing: !bose.playing })}>
                      {bose.playing ? 'Pause' : 'Play'}
                    </button>
                  </div>
                </>
              )}
            </Device>
          </div>

          <aside className="book trip-do" aria-label="Your door and stay">
            {r.isGuest && r.doorPin && (
              <div className="door-code">
                <h2>Your door code</h2>
                <p>{groupPin(r.doorPin)}</p>
                {r.doorPinUntil && <small>It works until {prettyMoment(r.doorPinUntil)}.</small>}
              </div>
            )}
            <button
              type="button"
              className="btn"
              disabled={unlocked}
              onClick={() => r.sendCommand('door', { locked: false })}
            >
              {unlocked ? 'Door unlocked' : 'Unlock door'}
            </button>
            {unlocked && (
              <p className="book-note" role="status">
                It locks again by itself.
              </p>
            )}
            <A href={`/nora?room_id=${r.roomId}&from=room`} className="pill">
              Ask NORA
            </A>
            {r.isGuest && (
              <>
                <A href="/services" className="pill">
                  Order food and drinks
                </A>
                <A href={`/summary?booking_id=${r.bookingId}`} className="pill">
                  Your bill
                </A>
                <button type="button" className="pill" onClick={() => setAsking(true)}>
                  Check out
                </button>
              </>
            )}
          </aside>
        </div>
      </main>
      {asking && (
        <Confirm
          title="Check out now?"
          text="This ends your stay, stops your door code and takes you to your receipt."
          keep="Stay"
          go="Check out"
          onKeep={() => setAsking(false)}
          onGo={() => {
            setAsking(false);
            r.doCheckOut();
          }}
        />
      )}
    </div>
  );
}

function Device(p: { name: string; status: string; action: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label={p.name}>
      <div className="device-head">
        <div>
          <h2>{p.name}</h2>
          <p className="room-line">{p.status}</p>
        </div>
        {p.action}
      </div>
      {p.children}
    </section>
  );
}
