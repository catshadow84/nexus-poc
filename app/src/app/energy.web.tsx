import { useCallback } from 'react';
import { api } from '@/lib/api';
import { money } from '@/lib/dates';
import { roomLabel } from '@/components/ui';
import { DeskPage, Problem, Table, useDeskData } from '@/site/desk';

type Saved = {
  checkouts: number;
  vacant_hours: number;
  kwh_saved: number;
  money_saved: number;
  co2_kg_saved: number;
};
type Report = {
  currency: string;
  assumptions: {
    occupied_kw: number;
    eco_kw: number;
    price_per_kwh: number;
    kg_co2_per_kwh: number;
    cap_hours: number;
  };
  totals: Saved;
  rooms: (Saved & { room_id: string; live_mode: string | null; live_kw: number | null })[];
};

export default function EnergyPage() {
  const get = useCallback(() => api<Report>('/energy'), []);
  const { data, error } = useDeskData(get);
  const a = data?.assumptions;
  const rooms = (data?.rooms ?? []).filter((r) => r.checkouts > 0 || r.live_mode);

  return (
    <DeskPage title="Energy savings" sub="Air conditioning goes to eco after check-out.">
      <Problem text={error} />
      {!data && !error && <p role="status">Loading the report…</p>}
      {data && a && (
        <>
          <ul className="numbers">
            {(
              [
                ['Estimated saving', money(data.totals.money_saved, data.currency)],
                ['Energy', `${data.totals.kwh_saved.toFixed(1)} kWh`],
                ['CO₂ avoided', `${data.totals.co2_kg_saved.toFixed(1)} kg`],
                ['Check-outs', data.totals.checkouts],
              ] as const
            ).map(([label, value]) => (
              <li key={label}>
                <span>{label}</span>
                <strong>{value}</strong>
              </li>
            ))}
          </ul>
          <section>
            <h2>By room</h2>
            {rooms.length === 0 ? (
              <p className="room-line">No stays have ended yet. The saving appears after a check-out.</p>
            ) : (
              <Table
                label="Savings by room"
                heads={['Room', 'Check-outs', 'Hours empty', 'Energy', 'Saving', 'CO₂', 'Air conditioning now']}
              >
                {rooms.map((r) => (
                  <tr key={r.room_id}>
                    <td>
                      <strong>{roomLabel(r.room_id)}</strong>
                    </td>
                    <td>{r.checkouts}</td>
                    <td>{r.vacant_hours.toFixed(1)}</td>
                    <td>{r.kwh_saved.toFixed(1)} kWh</td>
                    <td>{money(r.money_saved, data.currency)}</td>
                    <td>{r.co2_kg_saved.toFixed(1)} kg</td>
                    <td>
                      {r.live_mode ?? 'Not known'}
                      {r.live_kw != null && <small>{r.live_kw.toFixed(1)} kW</small>}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </section>
          <section>
            <h2>How this is estimated</h2>
            <p className="desk-text">
              After each check-out the air conditioning runs in eco mode ({a.eco_kw.toFixed(1)} kW) instead of its
              normal {a.occupied_kw.toFixed(1)} kW until the next guest arrives. The saving is the empty hours times
              the difference, at {money(a.price_per_kwh, data.currency)} and {a.kg_co2_per_kwh.toFixed(1)} kg CO₂ per
              kWh. One empty stretch counts for at most {a.cap_hours} hours. These are estimates, not meter readings.
            </p>
          </section>
        </>
      )}
    </DeskPage>
  );
}
