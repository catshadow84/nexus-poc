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

// The guest app's look (see the "NEXUS app redesign" canvas): white ground, near-black ink,
// one accent (Mediterranean teal). The staff app and the in-stay room screen keep `brand`.
// The old key names stay so every guest screen picks up the new look: `navy` is now the ink
// used for text links and selected states, `amber` is the accent used for main buttons.
export const light = {
  bg: '#FFFFFF',
  card: '#FFFFFF',
  grey: '#F2F4F4', // page ground behind cards (checkout, stay)
  ink: '#15191C',
  navy: '#15191C',
  muted: '#5E676D',
  faint: '#B9C0C0',
  line: '#DDE1E1',
  hairline: '#ECEEEE',
  soft: '#F2F4F4',
  range: '#E9F3F2',
  accent: '#0B6E6E',
  accentSoft: '#E9F3F2',
  accentInk: '#0A4F4F',
  amber: '#0B6E6E',
  onAmber: '#FFFFFF',
  ok: '#0B6E6E',
  warnSoft: '#FFF4E5',
  warnInk: '#7A4A00',
  danger: '#B3261E',
  dangerSoft: '#FDECEA',
};

/** Font family names, loaded in app/_layout.tsx. On SDK 57 each weight is its own family. */
export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  heading: 'PlusJakartaSans_700Bold',
  display: 'PlusJakartaSans_800ExtraBold',
};

export const ROLE_LABEL = {
  front_desk: 'Front desk',
  housekeeping: 'Housekeeping',
  maintenance: 'Maintenance',
  manager: 'Manager',
} as const;
