// What NORA's chat sends back and the words around it, shared by the phone app and the website.

export type Action = { tool: string; result?: any };

export type Message = {
  role: 'user' | 'nora';
  text: string;
  actions?: Action[];
};

/** One room type NORA found (see _card in server/nora_concierge.py). */
export type RoomCard = {
  room_type: string;
  rooms_left: number;
  beds: string;
  sleeps: number;
  size_m2: [number, number];
  photo_key: string | null;
  currency: string;
  total: number;
  per_night: number;
  rate: { rate_plan_id: string; name: string | null; total: number } | null;
};

export type RoomOptions = {
  arrival: string;
  departure: string;
  nights: number;
  adults: number;
  views?: string[]; // what the guest asked for (missing in older replies)
  amenities?: string[];
  types: RoomCard[];
};

/** One place NORA found on Google Maps (see simplify in server/places.py). */
export type Place = {
  name: string | null;
  type: string | null;
  address: string | null;
  rating: number | null;
  ratings: number | null;
  open_now: boolean | null;
  phone: string | null;
  maps_url: string | null;
  distance_km: number | null;
};

// Before or without a stay: finding a room and questions about the hotel.
export const BEFORE_STAY = [
  'A room for two this weekend',
  'Sea view, 3 nights next month',
  'Is breakfast included?',
  'Seafood near the hotel',
  'Airport transfer?',
  'Can I park at the hotel?',
];

// Checked in: the room, orders, bill and checkout.
export const DURING_STAY = [
  "I'm cold",
  'Goodnight',
  'Order a coffee',
  'Menu',
  "What's my bill?",
  'Check me out',
];

const ACTION_LABEL: Record<string, string> = {
  set_light: 'Light updated',
  set_central_ac: 'Air conditioning updated',
  set_thermostat: 'Air conditioning updated',
  set_bose: 'Music updated',
  set_curtain: 'Curtain updated',
  create_service_order: 'Order placed',
  checkout: 'Checked out',
};

export function actionLines(actions?: Action[]): string[] {
  const seen = new Set<string>();
  for (const a of actions ?? []) {
    if (a.tool === 'room_options' || a.tool === 'place_options') continue; // shown as cards
    seen.add(ACTION_LABEL[a.tool] ?? a.tool);
  }
  return [...seen];
}

export function roomOptions(actions?: Action[]): RoomOptions[] {
  return (actions ?? [])
    .filter((a) => a.tool === 'room_options' && a.result?.types?.length)
    .map((a) => a.result as RoomOptions);
}

export function placeLists(actions?: Action[]): Place[][] {
  return (actions ?? [])
    .filter((a) => a.tool === 'place_options' && a.result?.places?.length)
    .map((a) => a.result.places as Place[]);
}

export const HELLO_BEFORE =
  "Hi, I'm NORA, the concierge at NEXUS Beirut. Tell me your dates and who's coming, and I'll find you a room with live prices. I can also answer questions about the hotel.";
