import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { font, light } from '@/lib/brand';
import { BASIC_AMENITIES, amenityLabel, viewLabel } from '@/lib/rooms';

// Filters and sorting for the room types a search found (/rooms/types).
export type Sort = 'price_asc' | 'price_desc' | 'size_desc';

export type Filters = {
  views: string[];
  amenities: string[];
};

export type FilterOptions = {
  views: string[];
  amenities: string[];
};

export const NO_FILTERS: Filters = { views: [], amenities: [] };

const SORTS: { key: Sort; label: string }[] = [
  { key: 'price_asc', label: 'Lowest price' },
  { key: 'price_desc', label: 'Highest price' },
  { key: 'size_desc', label: 'Largest' },
];

export function activeFilterCount(f: Filters): number {
  return f.views.length + f.amenities.length;
}

/** Query string for /rooms/types: list filters are comma separated. */
export function filterQuery(f: Filters, sort: Sort): string {
  const parts = [`sort=${sort}`];
  if (f.views.length) parts.push(`view=${encodeURIComponent(f.views.join(','))}`);
  if (f.amenities.length) parts.push(`amenity=${encodeURIComponent(f.amenities.join(','))}`);
  return parts.join('&');
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={[styles.chip, on && styles.chipOn]}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Section<T extends string | number>({
  title,
  values,
  selected,
  label,
  onToggle,
}: {
  title: string;
  values: T[];
  selected: T[];
  label: (v: T) => string;
  onToggle: (v: T) => void;
}) {
  if (values.length < 2 && selected.length === 0) return null; // nothing to choose between
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.chipWrap}>
        {values.map((v) => (
          <Chip key={String(v)} label={label(v)} on={selected.includes(v)} onPress={() => onToggle(v)} />
        ))}
      </View>
    </View>
  );
}

export function RoomFilters({
  options,
  filters,
  sort,
  onChange,
}: {
  options: FilterOptions;
  filters: Filters;
  sort: Sort;
  onChange: (filters: Filters, sort: Sort) => void;
}) {
  const [open, setOpen] = useState(false);
  const count = activeFilterCount(filters);
  const amenities = options.amenities.filter((a) => !BASIC_AMENITIES.has(a));

  return (
    <View style={styles.box}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortRow}>
        {SORTS.map((s) => (
          <Chip key={s.key} label={s.label} on={sort === s.key} onPress={() => onChange(filters, s.key)} />
        ))}
      </ScrollView>

      <View style={styles.headerRow}>
        <Pressable
          onPress={() => setOpen(!open)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          style={styles.toggle}
        >
          <Text style={styles.toggleText}>
            Filters{count ? ` (${count})` : ''} {open ? '▴' : '▾'}
          </Text>
        </Pressable>
        {count > 0 && (
          <Pressable onPress={() => onChange(NO_FILTERS, sort)} accessibilityRole="button">
            <Text style={styles.clear}>Clear all</Text>
          </Pressable>
        )}
      </View>

      {open && (
        <View>
          <Section
            title="VIEW"
            values={options.views}
            selected={filters.views}
            label={viewLabel}
            onToggle={(v) => onChange({ ...filters, views: toggle(filters.views, v) }, sort)}
          />
          <Section
            title="MUST HAVE"
            values={amenities}
            selected={filters.amenities}
            label={amenityLabel}
            onToggle={(v) => onChange({ ...filters, amenities: toggle(filters.amenities, v) }, sort)}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 14, padding: 14, borderRadius: 16, backgroundColor: light.grey },
  sortRow: { gap: 8, paddingVertical: 2 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  toggle: { paddingVertical: 6 },
  toggleText: { color: light.navy, fontSize: 15, fontFamily: font.semibold },
  clear: { color: light.muted, fontSize: 14, fontFamily: font.medium, paddingVertical: 6 },
  sectionTitle: { color: light.muted, fontSize: 11, fontFamily: font.bold, letterSpacing: 1 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: {
    borderWidth: 1,
    borderColor: light.line,
    backgroundColor: light.card,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  chipOn: { backgroundColor: light.navy, borderColor: light.navy },
  chipText: { color: light.ink, fontSize: 13, fontFamily: font.semibold },
  chipTextOn: { color: '#fff' },
});
