import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { WS_URL } from '@/config';
import { api } from '@/lib/api';
import { clearToken, getStaff, getToken, getTrip } from '@/lib/session';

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

/**
 * One room, live: who is in it, what its devices report, and the commands to change them.
 * Guests get the room of their own checked-in stay; staff (controls) the room they picked.
 */
export function useRoom({ controls, room }: { controls?: string; room?: string }) {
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

  return {
    isGuest,
    guestName,
    state,
    connected,
    bookingId,
    roomId,
    setRoomId,
    notice,
    doorPin,
    doorPinUntil,
    signOut,
    sendCommand,
    runScene,
    doCheckOut,
    goBack,
  };
}
