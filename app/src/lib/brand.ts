// NEXUS brand colors. Navy and amber come from the logo. Light mode everywhere (staff and guests).
export const brand = {
  bg: '#F4F7FA',
  surface: '#FFFFFF',
  surfaceSoft: '#EEF3F8',
  border: '#DDE5EC',
  text: '#0F2338',
  muted: '#5C6E80',
  amber: '#F3991E',
  amberText: '#B86E00', // amber that stays readable as text on white
  navy: '#123150',
  onAmber: '#1A1200',
  ok: '#12805C',
  warn: '#B86E00',
  danger: '#C0392B',
  info: '#1D6FB8',
};

// Light theme for the guest booking flow (search, checkout). The staff app and
// the in-stay room screen keep the dark navy theme above.
export const light = {
  bg: '#F4F7FA',
  card: '#FFFFFF',
  ink: '#0F2338',
  navy: '#123150',
  muted: '#5C6E80',
  line: '#DDE5EC',
  soft: '#EAF0F5',
  range: '#FCE7C8',
  amber: '#F3991E',
  onAmber: '#1A1200',
  ok: '#12805C',
  danger: '#C0392B',
  dangerSoft: '#FDECEA',
};

export const ROLE_LABEL = {
  front_desk: 'Front desk',
  housekeeping: 'Housekeeping',
  maintenance: 'Maintenance',
  manager: 'Manager',
} as const;
