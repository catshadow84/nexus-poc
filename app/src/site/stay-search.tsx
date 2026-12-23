import { useEffect, useRef, useState } from 'react';
import { MONTHS, addDays, nightsBetween, prettyDate, toIso } from '@/lib/dates';
import type { Stay } from '@/components/search-sheet';

const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MAX_NIGHTS = 14;
const MAX_ADULTS = 6;

function monthOf(iso: string) {
  const [y, m] = iso.split('-').map(Number);
  return { y, m: m - 1 };
}

function Month({
  y,
  m,
  start,
  end,
  onPick,
}: {
  y: number;
  m: number;
  start: string | null;
  end: string | null;
  onPick: (iso: string) => void;
}) {
  const today = toIso(new Date());
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7; // weeks start on Monday
  const days = new Date(y, m + 1, 0).getDate();
  return (
    <div className="cal-month">
      <h3>
        {MONTHS[first.getMonth()]} {first.getFullYear()}
      </h3>
      <div className="cal-grid">
        {DOW.map((d) => (
          <span key={d} className="cal-dow">
            {d}
          </span>
        ))}
        {Array.from({ length: days }, (_, i) => {
          const iso = toIso(new Date(y, m, i + 1));
          const edge = iso === start || iso === end;
          const inside = !!start && !!end && iso > start && iso < end;
          return (
            <button
              key={iso}
              type="button"
              disabled={iso < today}
              aria-label={prettyDate(iso)}
              aria-pressed={edge}
              className={edge ? 'edge' : inside ? 'inside' : undefined}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              onClick={() => onPick(iso)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Check-in, checkout and guests on the website, with a calendar that drops down. The home page
 * has a Search button; with `auto` (the room page's booking box) each full choice counts at once.
 */
export function StaySearch({
  stay,
  onSearch,
  auto = false,
}: {
  stay: Stay;
  onSearch: (s: Stay) => void;
  auto?: boolean;
}) {
  const [start, setStart] = useState<string | null>(stay.start);
  const [end, setEnd] = useState<string | null>(stay.end);
  const [adults, setAdults] = useState(stay.adults);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => monthOf(stay.start));
  const box = useRef<HTMLFormElement>(null);

  // In the booking box, leaving with only a check-in day picked goes back to the shown stay.
  useEffect(() => {
    if (open || !auto) return;
    setStart(stay.start);
    setEnd(stay.end);
    setAdults(stay.adults);
  }, [open, auto, stay.start, stay.end, stay.adults]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  // First click is check-in, the second checkout; a click when both are set starts over.
  function pick(iso: string) {
    const nights = start && !end ? nightsBetween(start, iso) : 0;
    if (nights >= 1 && nights <= MAX_NIGHTS) {
      setEnd(iso);
      setOpen(false);
      if (auto && start) onSearch({ start, end: iso, adults });
    } else {
      setStart(iso);
      setEnd(null);
    }
  }

  function step(delta: number) {
    const d = new Date(cursor.y, cursor.m + delta, 1);
    setCursor({ y: d.getFullYear(), m: d.getMonth() });
  }

  function pickAdults(n: number) {
    setAdults(n);
    if (auto) onSearch({ start: stay.start, end: stay.end, adults: n });
  }

  function toggle() {
    if (!open && start) setCursor(monthOf(start));
    setOpen(!open);
  }

  const now = monthOf(toIso(new Date()));
  const atStart = cursor.y === now.y && cursor.m === now.m;

  return (
    <form
      ref={box}
      className={auto ? 'stay stay-box' : 'stay'}
      onSubmit={(e) => {
        e.preventDefault();
        if (!start) return setOpen(true);
        // Only a check-in day picked: one night.
        const out = end ?? addDays(start, 1);
        setEnd(out);
        setOpen(false);
        onSearch({ start, end: out, adults });
      }}
    >
      <button type="button" className="stay-field" aria-expanded={open} onClick={toggle}>
        <span>Check-in</span>
        <strong>{start ? prettyDate(start) : 'Add date'}</strong>
      </button>
      <button type="button" className="stay-field" aria-expanded={open} onClick={toggle}>
        <span>Checkout</span>
        <strong>{end ? prettyDate(end) : 'Add date'}</strong>
      </button>
      <label className="stay-field">
        <span>Guests</span>
        <select id="stay-adults" value={adults} onChange={(e) => pickAdults(Number(e.target.value))}>
          {Array.from({ length: MAX_ADULTS }, (_, i) => (
            <option key={i} value={i + 1}>
              {i === 0 ? '1 adult' : `${i + 1} adults`}
            </option>
          ))}
        </select>
      </label>
      {!auto && (
        <button type="submit" className="btn">
          Search
        </button>
      )}

      {open && (
        <div className="cal" role="group" aria-label="Choose your dates">
          <div className="cal-head">
            <button type="button" aria-label="Previous month" disabled={atStart} onClick={() => step(-1)}>
              ‹
            </button>
            <p>{start && !end ? 'Now pick your checkout day' : 'Pick your check-in day'}</p>
            <button type="button" aria-label="Next month" onClick={() => step(1)}>
              ›
            </button>
          </div>
          <div className="cal-months">
            <Month y={cursor.y} m={cursor.m} start={start} end={end} onPick={pick} />
            <Month y={cursor.y} m={cursor.m + 1} start={start} end={end} onPick={pick} />
          </div>
        </div>
      )}
    </form>
  );
}
