import { useEffect, useId, useRef, useState } from 'react';

/** A slider that shows its number while it moves and sends it once, when it is let go. */
export function Range(p: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onDone: (v: number) => void;
}) {
  const id = useId();
  const [live, setLive] = useState(p.value);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(p.onDone);
  useEffect(() => {
    done.current = p.onDone;
  });
  // When the room reports a new value (or another phone changes it), show that.
  useEffect(() => setLive(p.value), [p.value]);
  // React's onChange fires on every move; the browser's own "change" fires once at the end.
  useEffect(() => {
    const el = input.current;
    const change = () => el && done.current(Number(el.value));
    el?.addEventListener('change', change);
    return () => el?.removeEventListener('change', change);
  }, []);
  return (
    <div className="range">
      <label htmlFor={id}>{p.label}</label>
      <output htmlFor={id}>
        {live}
        {p.unit}
      </output>
      <input
        ref={input}
        id={id}
        type="range"
        min={p.min ?? 0}
        max={p.max ?? 100}
        step={p.step ?? 5}
        value={live}
        aria-valuetext={`${live}${p.unit ?? ''}`}
        onChange={(e) => setLive(Number(e.target.value))}
      />
    </div>
  );
}

/** A few options, one of them on. */
export function Choice<T extends string>(p: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T | null | undefined;
  onPick: (v: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={p.label}>
      {p.options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          className="pill"
          aria-pressed={v === p.value}
          onClick={() => p.onPick(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Switch(p: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={p.on}
      aria-label={p.label}
      onClick={() => p.onChange(!p.on)}
    />
  );
}
