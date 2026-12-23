import { useEffect, useRef } from 'react';

/** A question with two answers. Esc keeps things as they are. */
export function Confirm(p: {
  title: string;
  text: string;
  keep: string;
  go: string;
  onKeep: () => void;
  onGo: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} className="ask" aria-labelledby="ask-title" onClose={p.onKeep}>
      <h2 id="ask-title">{p.title}</h2>
      <p>{p.text}</p>
      <div>
        <button type="button" className="pill" onClick={p.onKeep}>
          {p.keep}
        </button>
        <button type="button" className="btn btn-danger" onClick={p.onGo}>
          {p.go}
        </button>
      </div>
    </dialog>
  );
}
