import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { money, prettyDate } from '@/lib/dates';
import {
  BEFORE_STAY,
  DURING_STAY,
  HELLO_BEFORE,
  actionLines,
  placeLists,
  roomOptions,
  type Action,
  type Message,
  type Place,
  type RoomOptions,
} from '@/lib/nora';
import { catalogPhoto, sizeRange, wishParams, wishQuery } from '@/lib/rooms';
import { getTrip } from '@/lib/session';
import { A } from '@/site/link';
import { photoUrl, plural } from '@/site/photo';

type Who = { bookingId: string; name: string | null; staying: boolean };

// The conversation outlives the page, so it is still here after looking at a room. It has its own
// id, so people behind the same connection never share one.
const newChat = () => ({
  session: `web-${Math.random().toString(36).slice(2)}${Date.now()}`,
  bookingId: null as string | null,
  messages: [] as Message[],
});
let chat = newChat();

/** NORA on the website: the conversation in one column, with the rooms she finds under it. */
export default function NoraPage() {
  const { room_id, from } = useLocalSearchParams<{ room_id?: string; from?: string }>();
  const focused = useIsFocused();
  const [who, setWho] = useState<Who | null>(null);
  const [messages, setMessages] = useState<Message[]>(chat.messages);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setMessages(chat.messages);
      function know(next: Who | null) {
        if (!alive) return;
        const id = next?.bookingId ?? null;
        // Signed out, or another booking: the last guest's conversation must not stay on screen.
        if (chat.bookingId && chat.bookingId !== id) chat = newChat();
        chat.bookingId = id;
        setMessages(chat.messages);
        setWho(next);
      }
      (async () => {
        type B = { id?: string; guest_id?: string; status?: string } | null;
        try {
          // A guest: their own trip. Staff opening NORA from a room: whoever is in it.
          const trip = await getTrip();
          const b: B = trip
            ? await api<B>(`/bookings/${trip.bookingId}`)
            : room_id
              ? await api<B>(`/bookings/active?room_id=${room_id}`)
              : null;
          if (!b?.id) {
            know(null);
            return;
          }
          const name = await api<{ name: string }>(`/guests/${b.guest_id}`)
            .then((g) => g.name)
            .catch(() => null);
          know({ bookingId: b.id, name, staying: b.status === 'CHECKED_IN' });
        } catch {
          know(null); // NORA still helps without knowing the guest
        }
      })();
      return () => {
        alive = false;
      };
    }, [room_id]),
  );

  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ block: 'end' });
  }, [messages, busy]);

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy) return;
    const mine = chat; // an answer that comes back after signing out is dropped with its chat
    const say = (m: Message) => {
      mine.messages = [...mine.messages, m];
      if (chat === mine) setMessages(mine.messages);
    };
    setInput('');
    say({ role: 'user', text });
    setBusy(true);
    try {
      const data = await api<{ reply?: string; actions?: Action[]; booking_id?: string | null }>(
        '/nora/chat',
        {
          method: 'POST',
          timeoutMs: 60000, // NORA may check live prices more than once
          body: {
            session_id: mine.session,
            message: text,
            booking_id: who?.bookingId ?? null,
            room_id: room_id ?? 'room1',
          },
        },
      );
      say({
        role: 'nora',
        text: data.reply ?? 'Sorry, I have no answer for that.',
        actions: data.actions,
      });
      if (data.actions?.some((a) => a.tool === 'checkout')) {
        const id = data.booking_id ?? who?.bookingId;
        if (id) setTimeout(() => router.push(`/summary?booking_id=${id}`), 1500);
      }
    } catch (e: any) {
      say({ role: 'nora', text: e.message ?? 'I could not reach the hotel. Please try again.' });
    } finally {
      setBusy(false);
      box.current?.focus();
    }
  }

  const first = who?.name?.trim().split(/\s+/)[0];
  const hello = !who
    ? HELLO_BEFORE
    : who.staying
      ? `Hi${first ? ` ${first}` : ''}, welcome back. Ask me to change the room, order something, show your bill or check you out.`
      : `Hi${first ? ` ${first}` : ''}, I'm NORA. Your room is booked. Ask me about the hotel, or about another stay.`;
  const last = messages[messages.length - 1];
  const chips =
    last?.role === 'nora' && /yes, check me out/i.test(last.text)
      ? ['Yes, check me out', 'No, I will stay']
      : who?.staying
        ? DURING_STAY
        : BEFORE_STAY;

  return (
    <div className="home chat">
      {focused && (
        <Head>
          <title>Ask NORA, NEXUS Beirut</title>
        </Head>
      )}
      <main className="site-wrap chat-page">
        {from === 'room' && (
          <A href="/" className="crumb">
            ‹ Back to the room
          </A>
        )}
        <h1>Ask NORA</h1>
        <div className="chat-log" role="log" aria-label="Conversation with NORA" aria-busy={busy}>
          <p className="said nora">{hello}</p>
          {messages.map((m, i) => (
            <div key={i}>
              <p className={`said ${m.role}`}>{m.text}</p>
              {actionLines(m.actions).map((l) => (
                <p className="did" key={l}>
                  {l}
                </p>
              ))}
              {roomOptions(m.actions).map((o, j) => (
                <Rooms key={j} options={o} />
              ))}
              {placeLists(m.actions).map((p, j) => (
                <Places key={j} places={p} />
              ))}
            </div>
          ))}
          {busy && <p className="said nora waiting">NORA is answering…</p>}
          <div ref={end} />
        </div>
      </main>
      <div className="chat-bar">
        <div className="site-wrap">
          <div className="chat-chips">
            {chips.map((c) => (
              <button key={c} type="button" className="pill" disabled={busy} onClick={() => send(c)}>
                {c}
              </button>
            ))}
          </div>
          <form
            className="field"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              send(input);
            }}
          >
            <input
              ref={box}
              aria-label="Message to NORA"
              placeholder={who?.staying ? 'Ask about your room or stay' : 'A room for two in March'}
              maxLength={1000}
              autoComplete="off"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button type="submit" className="btn" disabled={busy || !input.trim()}>
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function Rooms({ options: o }: { options: RoomOptions }) {
  return (
    <section className="found" aria-label="Rooms NORA found">
      <p className="room-line">
        {prettyDate(o.arrival)} to {prettyDate(o.departure)}, {plural(o.adults, 'adult')}
      </p>
      <div className="found-grid">
        {o.types.map((t) => (
          <A
            key={t.room_type}
            className="room"
            href={`/room?room_type=${encodeURIComponent(t.room_type)}&arrival=${o.arrival}&departure=${o.departure}&adults=${o.adults}${wishQuery(wishParams(o))}`}
          >
            <div className="room-photo">
              <img src={photoUrl(catalogPhoto(t.photo_key, t.room_type))} alt="" />
              {t.rooms_left <= 3 && <em>Only {t.rooms_left} left</em>}
            </div>
            <h3>{t.room_type}</h3>
            <p>
              {sizeRange(t.size_m2[0], t.size_m2[1])}, sleeps {t.sleeps}
            </p>
            <p className="room-price">
              <strong>{money(t.per_night, t.currency)}</strong> a night
              <span>{money(t.total, t.currency)} total</span>
            </p>
          </A>
        ))}
      </div>
    </section>
  );
}

/** Places from Google Maps. Google requires the "Google Maps" credit. */
function Places({ places }: { places: Place[] }) {
  return (
    <section className="found" aria-label="Places NORA found">
      <div className="found-grid">
        {places.map((p, i) => (
          <div className="place" key={`${p.name}-${i}`}>
            <h3>{p.name ?? 'Place'}</h3>
            <p>
              {[p.type, p.distance_km != null && `${p.distance_km} km away`].filter(Boolean).join(', ')}
            </p>
            <p>
              {[
                p.rating != null && `★ ${p.rating.toFixed(1)}${p.ratings ? ` (${p.ratings})` : ''}`,
                p.open_now != null && (p.open_now ? 'Open now' : 'Closed now'),
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
            {p.address && <p>{p.address}</p>}
            {p.maps_url && (
              <a className="text-link" href={p.maps_url} target="_blank" rel="noreferrer">
                Directions
              </a>
            )}{' '}
            {p.phone && (
              <a className="text-link" href={`tel:${p.phone.replace(/[^+\d]/g, '')}`}>
                {p.phone}
              </a>
            )}
          </div>
        ))}
      </div>
      <p className="credit">Google Maps</p>
    </section>
  );
}
