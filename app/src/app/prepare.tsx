import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { api } from '@/lib/api';
import { light } from '@/lib/brand';
import { getTrip } from '@/lib/session';
import {
  GBanner,
  GCard,
  GScreen,
  PrimaryButton,
  Stepper,
  TopBar,
} from '@/components/guest-ui';

type Prefs = {
  light: { power: 'on' | 'off'; brightness: number; color: 'warm' | 'neutral' | 'cool' };
  central_ac: { target_c: number; mode: 'cool' | 'eco' | 'auto' };
  curtain: { open_pct: number };
  bose: { power: 'on' | 'off'; volume: number; playing: boolean };
};

const DEFAULTS: Prefs = {
  light: { power: 'on', brightness: 60, color: 'warm' },
  central_ac: { target_c: 22, mode: 'cool' },
  curtain: { open_pct: 50 },
  bose: { power: 'off', volume: 20, playing: false },
};

// Choose how the room should feel. It is applied automatically when you check in.
export default function PrepareRoomScreen() {
  const [guestId, setGuestId] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const trip = await getTrip();
      if (!trip) {
        router.replace('/bookings');
        return;
      }
      setGuestId(trip.guestId);
      try {
        const g = await api<{ preferences: Partial<Prefs> }>(`/guests/${trip.guestId}`);
        const p = g.preferences ?? {};
        setPrefs({
          light: { ...DEFAULTS.light, ...(p.light ?? {}) },
          central_ac: { ...DEFAULTS.central_ac, ...(p.central_ac ?? {}) },
          curtain: { ...DEFAULTS.curtain, ...(p.curtain ?? {}) },
          bose: { ...DEFAULTS.bose, ...(p.bose ?? {}) },
        });
      } catch (e: any) {
        setError(e.message ?? 'Could not load your settings');
      }
    })();
  }, []);

  function change<K extends keyof Prefs>(key: K, patch: Partial<Prefs[K]>) {
    setPrefs((p) => ({ ...p, [key]: { ...p[key], ...patch } }));
    setSaved(false);
  }

  async function save() {
    if (!guestId) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/guests/${guestId}/preferences`, { method: 'PUT', body: { preferences: prefs } });
      setSaved(true);
    } catch (e: any) {
      setError(e.message ?? 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <GScreen>
      <TopBar onBack={() => router.back()} />
      <Text style={styles.title}>Prepare your room</Text>
      <Text style={styles.sub}>
        Set it up now and it will be ready when you check in. You can change everything again once you are in.
      </Text>

      <GCard>
        <Text style={styles.section}>Lights</Text>
        <Choice
          options={[['on', 'On'], ['off', 'Off']]}
          value={prefs.light.power}
          onPick={(v) => change('light', { power: v as 'on' | 'off' })}
        />
        {prefs.light.power === 'on' && (
          <>
            <Stepper
              label="Brightness (%)"
              value={prefs.light.brightness}
              min={10}
              max={100}
              onChange={(n) => change('light', { brightness: n })}
            />
            <Choice
              options={[['warm', 'Warm'], ['neutral', 'Neutral'], ['cool', 'Cool']]}
              value={prefs.light.color}
              onPick={(v) => change('light', { color: v as 'warm' | 'neutral' | 'cool' })}
            />
          </>
        )}
      </GCard>

      <GCard>
        <Text style={styles.section}>Air conditioning</Text>
        <Stepper
          label="Temperature (°C)"
          value={prefs.central_ac.target_c}
          min={16}
          max={28}
          onChange={(n) => change('central_ac', { target_c: n })}
        />
        <Choice
          options={[['cool', 'Cool'], ['auto', 'Auto'], ['eco', 'Eco']]}
          value={prefs.central_ac.mode}
          onPick={(v) => change('central_ac', { mode: v as 'cool' | 'eco' | 'auto' })}
        />
      </GCard>

      <GCard>
        <Text style={styles.section}>Curtain</Text>
        <Choice
          options={[['0', 'Closed'], ['50', 'Half'], ['100', 'Open']]}
          value={String(prefs.curtain.open_pct)}
          onPick={(v) => change('curtain', { open_pct: Number(v) })}
        />
      </GCard>

      <GCard>
        <Text style={styles.section}>Music (Bose)</Text>
        <Choice
          options={[['off', 'Off'], ['on', 'Play on arrival']]}
          value={prefs.bose.power}
          onPick={(v) => change('bose', { power: v as 'on' | 'off', playing: v === 'on' })}
        />
        {prefs.bose.power === 'on' && (
          <Stepper
            label="Volume"
            value={prefs.bose.volume}
            min={0}
            max={100}
            onChange={(n) => change('bose', { volume: n })}
          />
        )}
      </GCard>

      {error && <GBanner text={error} />}
      {saved && <Text style={styles.ok}>Saved. Your room will be set up when you check in.</Text>}

      <View style={{ marginTop: 16 }}>
        <PrimaryButton label={busy ? 'Saving…' : 'Save my room settings'} onPress={save} disabled={busy} />
      </View>
    </GScreen>
  );
}

function Choice({
  options,
  value,
  onPick,
}: {
  options: [string, string][];
  value: string;
  onPick: (v: string) => void;
}) {
  return (
    <View style={styles.choices}>
      {options.map(([v, label]) => {
        const on = v === value;
        return (
          <Pressable
            key={v}
            onPress={() => onPick(v)}
            accessibilityRole="button"
            style={[styles.choice, on && styles.choiceOn]}
          >
            <Text style={[styles.choiceText, on && { color: '#FFFFFF' }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: light.ink, fontSize: 30, fontWeight: '800' },
  sub: { color: light.muted, fontSize: 15, lineHeight: 22, marginTop: 6, marginBottom: 6 },
  section: { color: light.ink, fontSize: 17, fontWeight: '800', marginBottom: 10 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  choice: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: light.line,
    paddingVertical: 9,
    paddingHorizontal: 16,
    backgroundColor: '#FFFFFF',
  },
  choiceOn: { backgroundColor: light.navy, borderColor: light.navy },
  choiceText: { color: light.ink, fontSize: 14, fontWeight: '700' },
  ok: { color: light.ok, fontWeight: '700', marginTop: 14 },
});
