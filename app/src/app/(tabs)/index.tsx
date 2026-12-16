import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { WS_URL } from '@/config';
import { api } from '@/lib/api';
import { font, light } from '@/lib/brand';
import { groupPin, prettyMoment } from '@/lib/dates';
import { clearToken, getStaff, getToken, getTrip } from '@/lib/session';
import { roomLabel } from '@/components/ui';
import { GBanner, GScreen } from '@/components/guest-ui';
import { Icon } from '@/components/icons';

type DeviceState = {
  desired?: Record<string, any> | null;
  reported?: Record<string, any> | null;
  last_command_id?: string;
  last_updated?: string;
};

type RoomState = {
  room_id: string;
  devices: Record<string, DeviceState>;
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * A labelled slider that sends its value when the finger is lifted. The number on the right
 * follows the finger while it moves ("Brightness 65%").
 */
function Tune({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onDone,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onDone: (v: number) => void;
}) {
  const [live, setLive] = useState(value);
  // When the room reports a new value (or another phone changes it), show that.
  useEffect(() => setLive(value), [value]);
  return (
    <View style={{ marginTop: 14 }}>
      <View style={styles.sliderHead}>
        <Text style={styles.sliderLabel}>{label}</Text>
        <Text style={styles.sliderValue}>
          {Math.round(live)}
          {unit}
        </Text>
      </View>
      <Slider
        style={styles.slider}
        minimumValue={min}
        maximumValue={max}
        step={step}
        value={value}
        minimumTrackTintColor={light.accent}
        maximumTrackTintColor={light.line}
        thumbTintColor={light.accent}
        onValueChange={setLive}
        onSlidingComplete={onDone}
        accessibilityLabel={label}
      />
    </View>
  );
}

export default function HomeScreen() {
  const { controls, room } = useLocalSearchParams<{ controls?: string; room?: string }>();
  const [isGuest, setIsGuest] = useState(false);
  const [guestName, setGuestName] = useState<string | null>(null);
  const [state, setState] = useState<RoomState | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string>(room || 'room1');
  // Opening controls for another room (from the room grid) while this screen is mounted.
  useEffect(() => {
    if (room) setRoomId(room);
  }, [room]);
  const [notice, setNotice] = useState<string | null>(null);
  const [doorPin, setDoorPin] = useState<string | null>(null);
  const [doorPinUntil, setDoorPinUntil] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setConnected(false);
    setState(null);
    setGuestName(null);
    setBookingId(null);

    let ws: WebSocket | null = null;

    // Only once we know this is a room the caller may see: a guest's own room
    // (which may not be roomId yet), or the room staff picked.
    function connect() {
      api<RoomState>(`/rooms/${roomId}/state`)
        .then((s) => {
          if (!cancelled) setState(s);
        })
        .catch((e) => {
          console.warn('initial fetch failed', e.message);
          if (e.status === 401) router.replace('/search');
        });

      const socket = new WebSocket(`${WS_URL}?room_id=${roomId}`);
      ws = socket;
      wsRef.current = socket;
      socket.onopen = () => {
        setConnected(true);
        getToken().then((t) => socket.send(JSON.stringify({ type: 'auth', token: t ?? '' })));
      };
      socket.onclose = () => setConnected(false);
      socket.onerror = () => setConnected(false);
      socket.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === 'state') setState(msg.data);
        } catch (err) {
          console.warn('bad ws message', err);
        }
      };
    }

    (async () => {
      const token = await getToken();
      if (!token) {
        router.replace('/search');
        return;
      }
      const staffSession = await getStaff();
      if (staffSession && !controls) {
        router.replace('/staff-home');
        return;
      }
      const trip = await getTrip();
      try {
        if (trip) {
          // a guest: their own booking only, and only once checked in
          setIsGuest(true);
          const b = await api(`/bookings/${trip.bookingId}`);
          if (cancelled) return;
          if (b.status !== 'CHECKED_IN') {
            router.replace('/bookings');
            return;
          }
          if (b.room_id !== roomId) {
            setRoomId(b.room_id); // this effect runs again for the right room
            return;
          }
          connect();
          setBookingId(b.id);
          setDoorPin(b.door_pin ?? null);
          setDoorPinUntil(b.door_pin_expires ?? null);
          const g = await api(`/guests/${b.guest_id}`);
          if (!cancelled) setGuestName(g.name);
        } else {
          // staff: look up whoever is in this room
          setIsGuest(false);
          connect();
          const b = await api(`/bookings/active?room_id=${roomId}`);
          if (b && b.id && !cancelled) {
            setBookingId(b.id);
            const g = await api(`/guests/${b.guest_id}`);
            if (!cancelled) setGuestName(g.name);
          }
        }
      } catch (e: any) {
        if (e?.status === 401) router.replace('/search');
      }
    })();

    return () => {
      cancelled = true;
      ws?.close();
    };
  }, [roomId]);

  // When the screen comes back into view (for example after the summary),
  // a guest whose stay is over goes back to "My trip".
  useFocusEffect(
    useCallback(() => {
      let live = true;
      (async () => {
        const trip = await getTrip();
        if (!trip) return;
        try {
          const b = await api(`/bookings/${trip.bookingId}`);
          if (live && b.status !== 'CHECKED_IN') router.replace('/bookings');
        } catch {
          // a 401 is handled by the main effect
        }
      })();
      return () => {
        live = false;
      };
    }, []),
  );

  async function signOut() {
    await clearToken();
    router.replace('/search');
  }

  async function sendCommand(device: string, value: Record<string, any>) {
    try {
      await api(`/rooms/${roomId}/device/${device}/command`, { method: 'POST', body: value });
      setNotice(null);
    } catch (e: any) {
      setNotice(e.message ?? 'The room did not accept that. Is the server running?');
    }
  }

  async function runScene(name: string) {
    try {
      await api(`/rooms/${roomId}/scenes/${name}`, { method: 'POST' });
      setNotice(null);
    } catch (e: any) {
      setNotice(e.message ?? 'The scene did not run. Is the server running?');
    }
  }

  function askCheckOut() {
    if (!bookingId) return;
    Alert.alert('Check out now?', 'This ends your stay and takes you to your receipt.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Check out', style: 'destructive', onPress: doCheckOut },
    ]);
  }

  async function doCheckOut() {
    if (!bookingId) return;
    try {
      await api(`/bookings/${bookingId}/checkout`, { method: 'POST' });
      router.push(`/summary?booking_id=${bookingId}`);
    } catch (e: any) {
      setNotice(e.message ?? 'Check-out failed. Is the server running?');
    }
  }

  // Guests go back to their bookings (and the tab bar: Explore, NORA, Profile);
  // staff to their home screen.
  async function goBack() {
    if (isGuest || (await getTrip())) {
      router.replace('/bookings');
      return;
    }
    router.replace((await getStaff()) ? '/staff-home' : '/staff');
  }

  if (!state || !state.devices) {
    return (
      <GScreen grey>
        <TopRow onBack={goBack} backLabel={isGuest ? 'Trips' : 'Rooms'} />
        <View style={st.keyCard}>
          <Text style={st.keySmall}>Reaching your room…</Text>
          <Text style={st.keyRoom}>{roomLabel(roomId)}</Text>
        </View>
      </GScreen>
    );
  }

  const lamp = state.devices.light?.reported ?? {};
  const ac = state.devices.central_ac?.reported ?? {};
  const bose = state.devices.bose?.reported ?? {};
  const door = state.devices.door?.reported ?? {};
  const curtain = state.devices.curtain?.reported ?? {};

  const lampOn = lamp.power === 'on';
  const boseOn = bose.power === 'on';
  const acOn = !!ac.mode && ac.mode !== 'off';
  const curtainPct = curtain.open_pct ?? 0;
  const unlocked = door.locked === false;
  const first = guestName ? guestName.split(' ')[0] : null;
  const target = ac.target_c ?? 22;

  function setTarget(t: number) {
    const v = Math.min(30, Math.max(16, Math.round(t * 2) / 2));
    sendCommand('central_ac', { target_c: v, mode: acOn ? ac.mode : 'cool' });
  }

  return (
    <GScreen grey>
      <TopRow
        onBack={goBack}
        backLabel={isGuest ? 'Trips' : 'Rooms'}
        right={
          <View style={st.live}>
            <View
              style={[st.liveDot, { backgroundColor: connected ? light.accent : light.danger }]}
            />
            <Text style={st.liveText}>{connected ? 'Live' : 'Offline'}</Text>
          </View>
        }
      />

      {!isGuest && (
        <View style={st.chipRow}>
          {Array.from(new Set(['room1', 'room2', ...(room ? [room] : [])])).map((r) => (
            <Seg key={r} label={roomLabel(r)} on={roomId === r} onPress={() => setRoomId(r)} />
          ))}
          {guestName && <Text style={st.muted}>Guest: {guestName}</Text>}
        </View>
      )}

      {notice && <GBanner text={notice} />}

      {/* ---- KEY ---- */}
      <View style={st.keyCard}>
        <Text style={st.keySmall}>
          {isGuest ? (first ? `Welcome, ${first}` : 'Your room') : 'Room controls'}
        </Text>
        <Text style={st.keyRoom}>{roomLabel(roomId)}</Text>
        {isGuest && doorPin && (
          <Text style={st.keySmall}>
            Door code <Text style={st.keyPin}>{groupPin(doorPin)}</Text>
            {doorPinUntil ? ` · until ${prettyMoment(doorPinUntil)}` : ''}
          </Text>
        )}
        <Pressable
          onPress={() => sendCommand('door', { locked: false })}
          disabled={unlocked}
          accessibilityRole="button"
          accessibilityLabel={unlocked ? 'Door unlocked' : 'Unlock door'}
          style={[st.unlock, unlocked && { backgroundColor: light.accentSoft }]}
        >
          <Icon.Lock open={unlocked} size={20} color={unlocked ? light.accentInk : light.ink} />
          <Text style={[st.unlockText, unlocked && { color: light.accentInk }]}>
            {unlocked ? 'Unlocked · locks again by itself' : 'Unlock door'}
          </Text>
        </Pressable>
      </View>

      {/* ---- SCENES ---- */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={st.scenes}
      >
        <Scene label="Good morning" onPress={() => runScene('good_morning')}>
          <Icon.Sun size={18} />
        </Scene>
        <Scene label="Focus" onPress={() => runScene('focus')}>
          <Icon.Target size={18} />
        </Scene>
        <Scene label="Goodnight" onPress={() => runScene('goodnight')}>
          <Icon.Moon size={18} />
        </Scene>
      </ScrollView>

      {/* ---- TILES ---- */}
      <Text style={st.h2}>Your room</Text>
      <View style={st.tiles}>
        <Tile
          name="Lights"
          status={lampOn ? `On · ${lamp.brightness ?? 0}%` : 'Off'}
          on={lampOn}
          icon={(c) => <Icon.Bulb color={c} size={26} />}
          onPress={() =>
            sendCommand('light', {
              power: lampOn ? 'off' : 'on',
              brightness: lamp.brightness || 80,
              color: lamp.color || 'warm',
            })
          }
        />
        <Tile
          name="Curtains"
          status={curtainPct > 0 ? `Open · ${curtainPct}%` : 'Closed'}
          on={curtainPct > 0}
          icon={(c) => <Icon.Curtain color={c} size={26} />}
          onPress={() => sendCommand('curtain', { open_pct: curtainPct > 0 ? 0 : 100 })}
        />
        <Tile
          name="Speaker"
          status={boseOn ? (bose.playing ? 'Playing' : 'On · paused') : 'Off'}
          on={boseOn}
          icon={(c) => <Icon.Speaker color={c} size={26} />}
          onPress={() =>
            sendCommand('bose', {
              power: boseOn ? 'off' : 'on',
              volume: bose.volume ?? 25,
              playing: false,
            })
          }
        />
        <Tile
          name="Air conditioning"
          status={acOn ? `${cap(ac.mode)} · ${target}°C` : 'Off'}
          on={acOn}
          icon={(c) => <Icon.Snow color={c} size={26} />}
          onPress={() =>
            sendCommand('central_ac', { target_c: target, mode: acOn ? 'off' : 'cool' })
          }
        />
      </View>

      {/* ---- TEMPERATURE ---- */}
      <View style={st.card}>
        <View style={st.spread}>
          <View>
            <Text style={st.cardTitle}>Temperature</Text>
            <Text style={st.muted}>
              Now {ac.current_c ?? '—'}°C
              {ac.power_kw != null ? ` · ${ac.power_kw} kW` : ''}
            </Text>
          </View>
          <Text style={st.bigNum}>{target}°C</Text>
        </View>
        <View style={[st.row, { marginTop: 14 }]}>
          <Pressable
            onPress={() => setTarget(target - 0.5)}
            accessibilityRole="button"
            accessibilityLabel="Cooler"
            style={st.plusMinus}
          >
            <Text style={st.plusMinusText}>−</Text>
          </Pressable>
          <Pressable
            onPress={() => setTarget(target + 0.5)}
            accessibilityRole="button"
            accessibilityLabel="Warmer"
            style={st.plusMinus}
          >
            <Text style={st.plusMinusText}>+</Text>
          </Pressable>
        </View>
        <View style={[st.chipRow, { marginTop: 12 }]}>
          {(['cool', 'heat', 'eco', 'off'] as const).map((m) => (
            <Seg
              key={m}
              label={cap(m)}
              on={ac.mode === m}
              onPress={() =>
                sendCommand('central_ac', { target_c: m === 'eco' ? 26 : target, mode: m })
              }
            />
          ))}
        </View>
        {ac.mode === 'eco' && (
          <Text style={[st.muted, { marginTop: 8 }]}>
            Eco saves energy by keeping the room at 26°C.
          </Text>
        )}
      </View>

      {/* ---- LIGHT ---- */}
      <View style={st.card}>
        <Text style={st.cardTitle}>Light</Text>
        <Tune
          label="Brightness"
          unit="%"
          min={0}
          max={100}
          step={5}
          value={lamp.brightness ?? 0}
          onDone={(v) =>
            sendCommand('light', { power: 'on', brightness: Math.round(v), color: lamp.color || 'warm' })
          }
        />
        <View style={st.chipRow}>
          {(['warm', 'neutral', 'cool'] as const).map((c) => (
            <Seg
              key={c}
              label={cap(c)}
              on={lamp.color === c}
              onPress={() =>
                sendCommand('light', {
                  power: lamp.power || 'on',
                  brightness: lamp.brightness || 80,
                  color: c,
                })
              }
            />
          ))}
        </View>
      </View>

      {/* ---- SPEAKER ---- */}
      {boseOn && (
        <View style={st.card}>
          <View style={st.spread}>
            <Text style={st.cardTitle}>Speaker</Text>
            <Seg
              label={bose.playing ? 'Pause' : 'Play'}
              on={!!bose.playing}
              onPress={() =>
                sendCommand('bose', { power: 'on', volume: bose.volume ?? 25, playing: !bose.playing })
              }
            />
          </View>
          <Tune
            label="Volume"
            min={0}
            max={100}
            step={5}
            value={bose.volume ?? 20}
            onDone={(v) =>
              sendCommand('bose', { power: 'on', volume: Math.round(v), playing: !!bose.playing })
            }
          />
        </View>
      )}

      {/* ---- CURTAIN ---- */}
      <View style={st.card}>
        <Text style={st.cardTitle}>Curtains</Text>
        <Tune
          label="Open"
          unit="%"
          min={0}
          max={100}
          step={5}
          value={curtainPct}
          onDone={(v) => sendCommand('curtain', { open_pct: Math.round(v) })}
        />
      </View>

      {/* ---- NORA ---- */}
      <Pressable
        onPress={() => router.push(`/nora?room_id=${roomId}&from=room`)}
        accessibilityRole="button"
        style={[st.card, st.noraRow]}
      >
        <View style={st.noraBadge}>
          <Icon.Sparkle color="#FFFFFF" size={20} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={st.cardTitle}>Ask NORA</Text>
          <Text style={st.muted}>"I'm cold" · "Two coffees, please" · "Late checkout?"</Text>
        </View>
        <Icon.Forward size={16} color={light.muted} />
      </Pressable>

      {/* ---- DURING YOUR STAY ---- */}
      {isGuest && (
        <>
          <Text style={st.h2}>During your stay</Text>
          <View style={[st.card, { paddingVertical: 0, marginTop: 0 }]}>
            <ListRow label="Order food and drinks" onPress={() => router.push('/services')}>
              <Icon.Coffee size={20} />
            </ListRow>
            <ListRow
              label="Your bill"
              onPress={() =>
                router.push(bookingId ? `/summary?booking_id=${bookingId}` : '/bookings')
              }
            >
              <Icon.Receipt size={20} />
            </ListRow>
            <ListRow label="Check out" danger last onPress={askCheckOut}>
              <Icon.Exit size={20} color={light.danger} />
            </ListRow>
          </View>
          <Pressable onPress={signOut} accessibilityRole="button" style={st.signOut}>
            <Text style={st.signOutText}>Sign out</Text>
          </Pressable>
        </>
      )}
      <View style={{ height: 24 }} />
    </GScreen>
  );
}

function TopRow({
  onBack,
  backLabel,
  right,
}: {
  onBack: () => void;
  backLabel: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={st.top}>
      <Pressable onPress={onBack} accessibilityRole="button" hitSlop={8} style={st.backRow}>
        <Icon.Back size={16} />
        <Text style={st.backText}>{backLabel}</Text>
      </Pressable>
      {right}
    </View>
  );
}

function Seg({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[st.seg, on && { backgroundColor: light.ink, borderColor: light.ink }]}
    >
      <Text style={[st.segText, on && { color: '#FFFFFF' }]}>{label}</Text>
    </Pressable>
  );
}

function Scene({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={st.scene}>
      {children}
      <Text style={st.sceneText}>{label}</Text>
    </Pressable>
  );
}

function Tile({
  name,
  status,
  on,
  icon,
  onPress,
}: {
  name: string;
  status: string;
  on: boolean;
  icon: (color: string) => React.ReactNode;
  onPress: () => void;
}) {
  const fg = on ? '#FFFFFF' : light.ink;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${name}, ${status}`}
      style={[st.tile, on && { backgroundColor: light.accent }]}
    >
      {icon(fg)}
      <View>
        <Text style={[st.tileName, { color: fg }]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[st.tileStatus, { color: on ? '#D5EBE9' : light.muted }]} numberOfLines={1}>
          {status}
        </Text>
      </View>
    </Pressable>
  );
}

function ListRow({
  label,
  onPress,
  danger = false,
  last = false,
  children,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[st.listRow, !last && { borderBottomWidth: 1, borderBottomColor: light.hairline }]}
    >
      {children}
      <Text style={[st.listText, danger && { color: light.danger }]}>{label}</Text>
      <Icon.Forward size={16} color={light.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sliderHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  sliderLabel: { color: light.muted, fontSize: 13, fontFamily: font.medium },
  sliderValue: { color: light.ink, fontSize: 15, fontFamily: font.semibold },
  slider: { width: '100%', height: 36 },
});

const st = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 },
  backText: { color: light.ink, fontSize: 15, fontFamily: font.semibold },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  liveText: { color: light.muted, fontSize: 13, fontFamily: font.medium },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 },
  row: { flexDirection: 'row', gap: 10 },
  spread: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  muted: { color: light.muted, fontSize: 13, fontFamily: font.regular, marginTop: 2 },
  keyCard: {
    marginTop: 8,
    backgroundColor: light.ink,
    borderRadius: 24,
    padding: 20,
    paddingTop: 22,
  },
  keySmall: { color: '#A9B4B6', fontSize: 13, fontFamily: font.medium, marginTop: 2 },
  keyPin: { color: '#FFFFFF', fontFamily: font.semibold, letterSpacing: 2 },
  keyRoom: {
    color: '#FFFFFF',
    fontSize: 34,
    fontFamily: font.display,
    letterSpacing: -0.5,
    marginTop: 4,
  },
  unlock: {
    marginTop: 18,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  unlockText: { color: light.ink, fontSize: 16, fontFamily: font.semibold },
  scenes: { gap: 8, paddingVertical: 14 },
  scene: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: light.line,
  },
  sceneText: { color: light.ink, fontSize: 14, fontFamily: font.semibold },
  h2: {
    color: light.ink,
    fontSize: 18,
    fontFamily: font.heading,
    marginTop: 10,
    marginBottom: 10,
    marginLeft: 4,
  },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    height: 112,
    borderRadius: 20,
    padding: 14,
    backgroundColor: '#FFFFFF',
    justifyContent: 'space-between',
  },
  tileName: { fontSize: 15, fontFamily: font.semibold },
  tileStatus: { fontSize: 13, fontFamily: font.regular, marginTop: 2 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16, marginTop: 10 },
  cardTitle: { color: light.ink, fontSize: 15, fontFamily: font.semibold },
  bigNum: { color: light.ink, fontSize: 26, fontFamily: font.display },
  plusMinus: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: light.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusMinusText: { color: light.ink, fontSize: 20, fontFamily: font.semibold },
  seg: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: light.line,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
  },
  segText: { color: light.ink, fontSize: 13, fontFamily: font.semibold },
  noraRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  noraBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: light.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  listText: { flex: 1, color: light.ink, fontSize: 15, fontFamily: font.medium },
  signOut: { alignItems: 'center', paddingVertical: 16, marginTop: 6 },
  signOutText: {
    color: light.ink,
    fontSize: 15,
    fontFamily: font.semibold,
    textDecorationLine: 'underline',
  },
});
