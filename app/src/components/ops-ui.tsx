import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { brand, font } from '@/lib/brand';
import { tint } from '@/components/room-map';

/** Shared pieces of the staff work screens (housekeeping, maintenance). */

/** A number tile that also works as a filter: "4 · Dirty". */
export function StatTile({
  n,
  label,
  color,
  selected,
  onPress,
}: {
  n: number;
  label: string;
  color: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${n} ${label}`}
      style={[
        styles.stat,
        { borderColor: selected ? color : brand.border },
        selected && { backgroundColor: tint(color) },
      ]}
    >
      <View style={[styles.statBar, { backgroundColor: color }]} />
      <Text style={styles.statN}>{n}</Text>
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

export function StatRow({ children }: { children: ReactNode }) {
  return <View style={styles.statRow}>{children}</View>;
}

/** A section heading with an optional note on the right. */
export function Section({ title, note }: { title: string; note?: string }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {note ? <Text style={styles.sectionNote}>{note}</Text> : null}
    </View>
  );
}

/** A white card with a coloured edge on the left: one room or one issue. */
export function WorkRow({
  color,
  children,
  onPress,
  label,
}: {
  color: string;
  children: ReactNode;
  onPress?: () => void;
  label?: string;
}) {
  const body = (
    <View style={styles.row}>
      <View style={[styles.edge, { backgroundColor: color }]} />
      <View style={styles.rowBody}>{children}</View>
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

export const ops = StyleSheet.create({
  title: { color: brand.text, fontSize: 16, fontFamily: font.heading },
  sub: { color: brand.muted, fontSize: 13, fontFamily: font.regular, marginTop: 3, lineHeight: 18 },
  note: { color: brand.text, fontSize: 13, fontFamily: font.semibold, marginTop: 4 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  panel: {
    backgroundColor: brand.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: brand.border,
    padding: 14,
    marginTop: 12,
  },
});

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  stat: {
    flex: 1,
    minWidth: 0,
    backgroundColor: brand.surface,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingVertical: 10,
    paddingHorizontal: 10,
    overflow: 'hidden',
  },
  statBar: { position: 'absolute', left: 0, right: 0, top: 0, height: 3 },
  statN: { color: brand.text, fontSize: 22, fontFamily: font.display, marginTop: 2 },
  statLabel: { color: brand.muted, fontSize: 12, lineHeight: 15, fontFamily: font.semibold, marginTop: 1 },
  section: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 2,
  },
  sectionTitle: { color: brand.text, fontSize: 18, fontFamily: font.heading },
  sectionNote: { color: brand.muted, fontSize: 13, fontFamily: font.regular },
  row: {
    flexDirection: 'row',
    backgroundColor: brand.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: brand.border,
    marginTop: 10,
    overflow: 'hidden',
  },
  edge: { width: 5 },
  rowBody: { flex: 1, padding: 12 },
  empty: {
    marginTop: 10,
    padding: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: brand.border,
    alignItems: 'center',
  },
  emptyText: { color: brand.muted, fontSize: 14, fontFamily: font.regular },
});
