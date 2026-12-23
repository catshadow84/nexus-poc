// How a guest wants the room, applied at check-in.
export type Prefs = {
  light: { power: 'on' | 'off'; brightness: number; color: 'warm' | 'neutral' | 'cool' };
  central_ac: { target_c: number; mode: 'cool' | 'eco' | 'auto' };
  curtain: { open_pct: number };
  bose: { power: 'on' | 'off'; volume: number; playing: boolean };
};

export const DEFAULTS: Prefs = {
  light: { power: 'on', brightness: 60, color: 'warm' },
  central_ac: { target_c: 22, mode: 'cool' },
  curtain: { open_pct: 50 },
  bose: { power: 'off', volume: 20, playing: false },
};

export function withDefaults(p: Partial<Prefs>): Prefs {
  return {
    light: { ...DEFAULTS.light, ...p.light },
    central_ac: { ...DEFAULTS.central_ac, ...p.central_ac },
    curtain: { ...DEFAULTS.curtain, ...p.curtain },
    bose: { ...DEFAULTS.bose, ...p.bose },
  };
}
