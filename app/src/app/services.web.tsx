import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import { api } from '@/lib/api';
import { money } from '@/lib/dates';
import { getTrip } from '@/lib/session';
import { A } from '@/site/link';

type MenuItem = { item: string; price_cents: number };
type Bill = {
  status: string;
  currency: string;
  orders: { id: string; item: string; quantity: number; line_total_cents: number }[];
  orders_total_cents: number;
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Food and drinks on the website: the menu, beside what is already ordered. */
export default function OrderPage() {
  const params = useLocalSearchParams<{ booking_id?: string }>(); // staff order for a guest
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [bill, setBill] = useState<Bill | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ item: string; ok: boolean; text: string } | null>(null);
  const sending = useRef(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const id = params.booking_id ?? (await getTrip())?.bookingId;
      if (!id) {
        router.replace('/bookings');
        return;
      }
      setBookingId(id);
      const [menu, current] = await Promise.all([
        api<{ items: MenuItem[] }>('/menu'),
        api<Bill>(`/bookings/${id}/summary`),
      ]);
      setItems(menu.items);
      setBill(current);
    } catch (e: any) {
      if (e.status === 401) router.replace('/bookings');
      else setLoadError(e.message ?? 'Could not load the menu.');
    }
  }, [params.booking_id]);

  useEffect(() => {
    load();
  }, [load]);

  async function order(item: string) {
    if (sending.current || !bookingId) return;
    const quantity = qty[item] ?? 1;
    sending.current = true;
    setBusy(item);
    setMessage(null);
    try {
      await api(`/bookings/${bookingId}/orders`, { method: 'POST', body: { item, quantity } });
      setMessage({ item, ok: true, text: `Ordered: ${quantity} × ${cap(item)}.` });
      setQty((q) => ({ ...q, [item]: 1 }));
      setBill(await api<Bill>(`/bookings/${bookingId}/summary`).catch(() => bill));
    } catch (e: any) {
      setMessage({ item, ok: false, text: e.message ?? 'Could not order. Please try again.' });
    } finally {
      sending.current = false;
      setBusy(null);
    }
  }

  const price = (cents: number) => money(cents / 100, bill?.currency ?? '');
  const staying = bill?.status === 'CHECKED_IN';

  return (
    <div className="home">
      <Head>
        <title>Food and drinks, NEXUS Beirut</title>
      </Head>
      <main className="site-wrap room-page">
        <button
          type="button"
          className="crumb"
          onClick={() => (router.canGoBack() ? router.back() : router.replace('/bookings'))}
        >
          ‹ Back
        </button>
        <h1>Food and drinks</h1>
        <p className="room-line">Everything you order goes on the bill of your stay.</p>
        {loadError && (
          <div className="note" role="alert">
            <p>{loadError}</p>
            <button type="button" className="pill" onClick={load}>
              Try again
            </button>
          </div>
        )}
        {!bill && !loadError && <p role="status">Loading the menu…</p>}
        {bill && !staying && <p className="note">You can order from check-in until you check out.</p>}
        {bill && (
          <div className="room-cols">
            <ul className="menu">
              {items.map((m) => {
                const n = qty[m.item] ?? 1;
                const change = (to: number) => setQty((q) => ({ ...q, [m.item]: to }));
                return (
                  <li key={m.item}>
                    <div className="menu-name">
                      <h2>{cap(m.item)}</h2>
                      <p className="room-line">{price(m.price_cents)}</p>
                    </div>
                    <div className="count" role="group" aria-label={`Number of ${m.item}`}>
                      <button
                        type="button"
                        className="round"
                        aria-label="One less"
                        disabled={n <= 1}
                        onClick={() => change(n - 1)}
                      >
                        −
                      </button>
                      <span aria-live="polite">{n}</span>
                      <button
                        type="button"
                        className="round"
                        aria-label="One more"
                        disabled={n >= 10}
                        onClick={() => change(n + 1)}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      aria-label={`Order ${n} ${m.item}, ${price(m.price_cents * n)}`}
                      disabled={!staying || busy !== null}
                      onClick={() => order(m.item)}
                    >
                      {busy === m.item ? 'Ordering…' : `Order, ${price(m.price_cents * n)}`}
                    </button>
                    {message?.item === m.item && (
                      <p
                        className={message.ok ? 'saved' : 'wrong'}
                        role={message.ok ? 'status' : 'alert'}
                      >
                        {message.text}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <aside className="book order-box" aria-label="Ordered so far">
              <h2>Ordered so far</h2>
              {bill.orders.length === 0 ? (
                <p className="room-line">Nothing yet.</p>
              ) : (
                <dl className="book-sum">
                  {bill.orders.map((o) => (
                    <div key={o.id}>
                      <dt>
                        {o.quantity} × {cap(o.item)}
                      </dt>
                      <dd>{price(o.line_total_cents)}</dd>
                    </div>
                  ))}
                  <div>
                    <dt>Orders</dt>
                    <dd>{price(bill.orders_total_cents)}</dd>
                  </div>
                </dl>
              )}
              <A href={`/summary?booking_id=${bookingId}`} className="text-link">
                See the full bill
              </A>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
