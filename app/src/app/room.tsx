import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { APALEO_TIMEOUT_MS, ApiError, api } from '@/lib/api';
import { light } from '@/lib/brand';
import { money, prettyDate } from '@/lib/dates';
import { CatalogRoom, Offer, amenityLabel, catalogPhoto, viewLabel } from '@/lib/rooms';
import { GBanner, GCard, GScreen, GhostButton, PrimaryButton, TopBar } from '@/components/guest-ui';

/** One room for one stay: what it is, its rates from Apaleo, and Reserve. */
export default function RoomScreen() {
  const p = useLocalSearchParams<{
    room_id: string;
    arrival: string;
    departure: string;
    adults: string;
    nights: string;
  }>();
  const nights = Math.max(Number(p.nights) || 1, 1);
  const adults = Number(p.adults) || 1;

  const [room, setRoom] = useState<CatalogRoom | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false); // taken or no longer sold for these dates

  useEffect(() => {
    let alive = true;
    api<CatalogRoom>(
      `/rooms/catalog/${encodeURIComponent(p.room_id)}?arrival=${p.arrival}&departure=${p.departure}&adults=${adults}`,
      { timeoutMs: APALEO_TIMEOUT_MS },
    )
      .then((r) => {
        if (!alive) return;
        setRoom(r);
        setPicked(r.offers.find((o) => o.bookable)?.rate_plan_id ?? null);
      })
      .catch((e: any) => {
        if (!alive) return;
        if (e instanceof ApiError && (e.status === 409 || e.status === 404)) setGone(true);
        setError(e.message ?? 'Could not load this room.');
      });
    return () => {
      alive = false;
    };
  }, [p.room_id, p.arrival, p.departure, adults]);

  const chosen: Offer | undefined = room?.offers.find((o) => o.rate_plan_id === picked);

  function reserve() {
    if (!room || !chosen) return;
    router.push({
      pathname: '/reserve',
      params: {
        arrival: p.arrival,
        departure: p.departure,
        nights: String(nights),
        adults: String(adults),
        rate_plan_id: chosen.rate_plan_id,
        room_type: room.room_type,
        room_id: room.id,
        room_number: room.number,
        rate_plan: chosen.rate_plan ?? '',
        total: String(chosen.total_amount),
        currency: chosen.currency,
      },
    });
  }

  return (
    <GScreen>
      <TopBar onBack={() => router.back()} />

      {!room && !error && <ActivityIndicator style={{ marginTop: 40 }} color={light.navy} />}

      {error && (
        <>
          <GBanner text={gone ? `${error}. Please pick another room.` : error} />
          <View style={{ marginTop: 12 }}>
            <GhostButton label="Back to rooms" onPress={() => router.back()} />
          </View>
        </>
      )}

      {room && (
        <>
          <View style={styles.photoBox}>
            <Image
              source={catalogPhoto(room.photo_key, room.room_type)}
              style={styles.photo}
              resizeMode="cover"
            />
          </View>

          <View style={styles.titleRow}>
            <Text style={styles.title}>{room.room_type}</Text>
            <Text style={styles.number}>
              Room {room.number} · Floor {room.floor}
            </Text>
          </View>
          <Text style={styles.stay}>
            {prettyDate(p.arrival)} → {prettyDate(p.departure)} · {nights} night
            {nights === 1 ? '' : 's'}
            {' · '}
            {adults} adult{adults === 1 ? '' : 's'}
          </Text>

          <GCard>
            <View style={styles.facts}>
              <Fact label="Beds" value={room.beds} />
              <Fact label="Size" value={`${room.size_m2} m²`} />
              <Fact label="View" value={viewLabel(room.view)} />
              <Fact label="Sleeps" value={`Up to ${room.max_guests}`} />
            </View>
          </GCard>

          <GCard>
            <Text style={styles.section}>IN THE ROOM</Text>
            <View style={styles.amenities}>
              {room.amenities.map((a) => (
                <Text key={a} style={styles.amenity}>
                  ✓ {amenityLabel(a)}
                </Text>
              ))}
            </View>
            {room.has_devices && (
              <Text style={styles.note}>
                Lights, AC and curtains can be controlled from the app during your stay.
              </Text>
            )}
          </GCard>

          <GCard>
            <Text style={styles.section}>CHOOSE A RATE</Text>
            <View style={{ marginTop: 10, gap: 8 }}>
              {room.offers.map((o) => {
                const on = o.rate_plan_id === picked;
                return (
                  <Pressable
                    key={o.rate_plan_id}
                    disabled={!o.bookable}
                    onPress={() => setPicked(o.rate_plan_id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, disabled: !o.bookable }}
                    style={[styles.rate, on && styles.rateOn, !o.bookable && { opacity: 0.5 }]}
                  >
                    <View style={[styles.radio, on && styles.radioOn]}>
                      {on && <View style={styles.radioDot} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rateName}>{o.rate_plan ?? 'Standard rate'}</Text>
                      {!o.bookable && (
                        <Text style={styles.rateNote}>Needs a card. Real payments come later.</Text>
                      )}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.rateTotal}>{money(o.total_amount, o.currency)}</Text>
                      <Text style={styles.rateNote}>
                        {money(o.total_amount / nights, o.currency)} / night
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ marginTop: 14 }}>
              <PrimaryButton
                label={
                  chosen
                    ? `Reserve · ${money(chosen.total_amount, chosen.currency)}`
                    : 'No rate can be booked yet'
                }
                onPress={reserve}
                disabled={!chosen}
              />
            </View>
          </GCard>
        </>
      )}
    </GScreen>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photoBox: { height: 230, borderRadius: 20, overflow: 'hidden' },
  photo: { width: '100%', height: 230 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 16,
  },
  title: { color: light.ink, fontSize: 26, fontWeight: '800' },
  number: { color: light.muted, fontSize: 14, fontWeight: '700' },
  stay: { color: light.muted, fontSize: 14, marginTop: 4 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  fact: { width: '50%' },
  factLabel: {
    color: light.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  factValue: {
    color: light.ink,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 3,
  },
  section: {
    color: light.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  amenities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
    rowGap: 6,
  },
  amenity: { width: '50%', color: light.ink, fontSize: 14 },
  note: { color: light.muted, fontSize: 13, marginTop: 10 },
  rate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: light.line,
    borderRadius: 14,
    padding: 12,
    backgroundColor: '#fff',
  },
  rateOn: { borderColor: light.navy, backgroundColor: light.soft },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: light.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: light.navy },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: light.navy,
  },
  rateName: { color: light.ink, fontSize: 15, fontWeight: '700' },
  rateTotal: { color: light.ink, fontSize: 16, fontWeight: '800' },
  rateNote: { color: light.muted, fontSize: 12, marginTop: 2 },
});
