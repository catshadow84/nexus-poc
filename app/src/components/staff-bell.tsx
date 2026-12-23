import { useCallback, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { router, useFocusEffect, type Href } from 'expo-router';
import { api } from '@/lib/api';
import { brand, font } from '@/lib/brand';
import { getStaff, type StaffRole } from '@/lib/session';
import { ago } from '@/components/ui';

/** What GET /staff/notifications returns (server/notifications.py). */
type Alert = {
  id: string;
  kind: 'cleaning' | 'issue';
  room_id: string;
  title: string;
  body: string;
  created_at: string;
  unread: boolean;
};
type Alerts = { items: Alert[]; unread: number };

const COLOR = { cleaning: brand.danger, issue: brand.amber } as const;
const POLL_MS = 15000;

/** Housekeeping hears about rooms to clean, maintenance about issues, managers both. */
const HEARS: StaffRole[] = ['housekeeping', 'maintenance', 'manager'];

function where(a: Alert): Href {
  return (a.kind === 'cleaning' ? '/housekeeping' : '/maintenance') as Href;
}

/**
 * The bell on staff screens: a count of new alerts, the list when tapped, and a
 * short pop-up when a new one arrives while the app is open.
 */
export function StaffBell() {
  const [role, setRole] = useState<StaffRole | null>(null);
  const [data, setData] = useState<Alerts | null>(null);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<Alert | null>(null);
  const newest = useRef<string | null | undefined>(undefined); // undefined: not loaded yet
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api<Alerts>('/staff/notifications');
      setData(next);
      const top = next.items[0];
      // Pop up only for an alert that arrived since the last check, not on the first load.
      if (newest.current !== undefined && top && top.id !== newest.current && top.unread) {
        setToast(top);
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 5000);
      }
      newest.current = top?.id ?? null;
    } catch {
      // The bell stays quiet when the server can't be reached; the screen shows its own error.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setInterval> | undefined;
      getStaff().then((s) => {
        setRole(s?.role ?? null);
        if (s && HEARS.includes(s.role)) {
          load();
          timer = setInterval(load, POLL_MS);
        }
      });
      return () => {
        if (timer) clearInterval(timer);
        if (toastTimer.current) clearTimeout(toastTimer.current);
      };
    }, [load]),
  );

  async function show() {
    setToast(null);
    setOpen(true);
    if (data?.unread) {
      try {
        await api('/staff/notifications/seen', { method: 'POST' });
      } catch {
        // stays unread; nothing else to do
      }
    }
  }

  function close() {
    setOpen(false);
    load();
  }

  function go(a: Alert) {
    setOpen(false);
    setToast(null);
    router.push(where(a));
  }

  if (!role || !HEARS.includes(role)) return null;
  const unread = data?.unread ?? 0;

  return (
    <>
      <Pressable
        onPress={show}
        accessibilityRole="button"
        accessibilityLabel={unread ? `Alerts, ${unread} new` : 'Alerts'}
        style={styles.bell}
        hitSlop={8}
      >
        <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
          <Path
            d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z M10 19a2 2 0 0 0 4 0"
            stroke={brand.text}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
        {unread > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
          </View>
        )}
      </Pressable>

      <Modal visible={Boolean(toast)} transparent animationType="fade" onRequestClose={() => setToast(null)}>
        <Pressable style={styles.toastLayer} onPress={() => setToast(null)}>
          {toast && (
            <Pressable
              style={styles.toast}
              onPress={() => go(toast)}
              accessibilityRole="button"
              accessibilityLabel={`${toast.title}. ${toast.body}`}
            >
              <View style={[styles.dot, { backgroundColor: COLOR[toast.kind] }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.toastTitle}>{toast.title}</Text>
                {toast.body ? <Text style={styles.toastBody}>{toast.body}</Text> : null}
              </View>
              <Text style={styles.toastGo}>Open ›</Text>
            </Pressable>
          )}
        </Pressable>
      </Modal>

      <Modal visible={open} transparent animationType={web ? 'fade' : 'slide'} onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Alerts</Text>
              <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
                <Text style={styles.close}>×</Text>
              </Pressable>
            </View>
            <Text style={styles.sheetSub}>
              {role === 'manager'
                ? 'Rooms to clean and issues to fix, last 7 days'
                : role === 'housekeeping'
                  ? 'Rooms that need cleaning, last 7 days'
                  : 'Issues reported in rooms, last 7 days'}
            </Text>
            <ScrollView style={{ maxHeight: 420, marginTop: 8 }}>
              {(data?.items ?? []).length === 0 && <Text style={styles.empty}>No alerts yet.</Text>}
              {(data?.items ?? []).map((a) => (
                <Pressable
                  key={a.id}
                  onPress={() => go(a)}
                  accessibilityRole="button"
                  style={[styles.item, a.unread && styles.itemNew]}
                >
                  <View style={[styles.dot, { backgroundColor: COLOR[a.kind] }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{a.title}</Text>
                    <Text style={styles.itemBody}>
                      {a.body ? `${a.body} · ` : ''}
                      {ago(a.created_at)}
                    </Text>
                  </View>
                  {a.unread && <Text style={styles.newTag}>New</Text>}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

// In a browser window the sheet is a box in the middle instead of rising from the bottom edge.
const web = Platform.OS === 'web';

const styles = StyleSheet.create({
  bell: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: brand.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: brand.bg,
  },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontFamily: font.semibold },
  toastLayer: { flex: 1, alignItems: 'center', paddingTop: 52, paddingHorizontal: 16 },
  toast: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: brand.text,
    borderRadius: 16,
    padding: 14,
    boxShadow: '0 8px 24px rgba(15,35,56,0.25)',
  },
  toastTitle: { color: '#FFFFFF', fontSize: 15, fontFamily: font.semibold },
  toastBody: { color: '#C9D3DD', fontSize: 13, fontFamily: font.regular, marginTop: 2 },
  toastGo: { color: '#FFFFFF', fontSize: 13, fontFamily: font.semibold },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,35,56,0.45)',
    justifyContent: web ? 'center' : 'flex-end',
    padding: web ? 16 : 0,
  },
  sheet: {
    backgroundColor: brand.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomLeftRadius: web ? 20 : 0,
    borderBottomRightRadius: web ? 20 : 0,
    padding: 20,
    paddingBottom: web ? 20 : 32,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: brand.text, fontSize: 22, fontFamily: font.display },
  sheetSub: { color: brand.muted, fontSize: 13, fontFamily: font.regular, marginTop: 4 },
  close: { color: brand.muted, fontSize: 26, lineHeight: 28 },
  empty: { color: brand.muted, fontSize: 14, fontFamily: font.regular, paddingVertical: 16 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginTop: 4,
  },
  itemNew: { backgroundColor: brand.surfaceSoft },
  dot: { width: 10, height: 10, borderRadius: 5 },
  itemTitle: { color: brand.text, fontSize: 15, fontFamily: font.semibold },
  itemBody: { color: brand.muted, fontSize: 13, fontFamily: font.regular, marginTop: 2 },
  newTag: { color: brand.danger, fontSize: 12, fontFamily: font.semibold },
});
