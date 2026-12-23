import { prettyDate } from '@/lib/dates';
import type { ImageSourcePropType } from 'react-native';

// Demo photos (free Pexels images). Replace the files in assets/rooms with the
// hotel's own photos when they exist; keep the same names.
const PHOTOS: ImageSourcePropType[] = [
  require('@/assets/rooms/room-1.jpg'),
  require('@/assets/rooms/room-2.jpg'),
  require('@/assets/rooms/room-3.jpg'),
];

export const allPhotos = PHOTOS;
// A wide crop of the best room photo, made for the search screen header.
export const heroPhoto: ImageSourcePropType = require('@/assets/rooms/hero.jpg');

/** The same room type always gets the same photo. */
export function roomPhoto(roomType: string | null | undefined): ImageSourcePropType {
  const key = (roomType ?? '').toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return PHOTOS[hash % PHOTOS.length];
}

const PHOTO_BY_KEY: Record<string, ImageSourcePropType> = {
  'room-1': PHOTOS[0],
  'room-2': PHOTOS[1],
  'room-3': PHOTOS[2],
};

/** The photo a catalog room names (photo_key), or one picked by its type. */
export function catalogPhoto(photoKey: string | null | undefined, roomType: string) {
  return (photoKey && PHOTO_BY_KEY[photoKey]) || roomPhoto(roomType);
}

const AMENITY_LABELS: Record<string, string> = {
  wifi: 'Wi-Fi',
  air_conditioning: 'Air conditioning',
  smart_tv: 'Smart TV',
  safe: 'Safe',
  minibar: 'Minibar',
  balcony: 'Balcony',
  bathtub: 'Bathtub',
  coffee_machine: 'Coffee machine',
  work_desk: 'Work desk',
  living_room: 'Living room',
  smart_controls: 'Smart room controls',
};

export function amenityLabel(key: string): string {
  return AMENITY_LABELS[key] ?? key.replace(/_/g, ' ');
}

const VIEW_LABELS: Record<string, string> = { sea: 'Sea view', city: 'City view', garden: 'Garden view' };

export function viewLabel(view: string): string {
  return VIEW_LABELS[view] ?? `${view} view`;
}

// Basics every room has: not worth a chip on the card.
export const BASIC_AMENITIES = new Set([
  'wifi',
  'air_conditioning',
  'smart_tv',
  'safe',
  'smart_controls', // every room is a smart room
]);

// ---------- what the guest asked for ----------

/**
 * The view and extras a guest filtered on. They travel from the search to the booking as the
 * same `view` and `amenity` lists /rooms/types takes, so the hotel gives a room that has them.
 */
export type Wish = { views: string[]; amenities: string[] };
export type WishParams = { view?: string; amenity?: string }; // comma separated

export function wishParams(w: Partial<Wish>): WishParams {
  return {
    ...(w.views?.length ? { view: w.views.join(',') } : {}),
    ...(w.amenities?.length ? { amenity: w.amenities.join(',') } : {}),
  };
}

export function wishFrom(p: WishParams): Wish {
  const list = (s?: string) => (s ?? '').split(',').filter(Boolean);
  return { views: list(p.view), amenities: list(p.amenity) };
}

/** "&view=sea&amenity=balcony", or "" without a wish. */
export function wishQuery(p: WishParams): string {
  const q = new URLSearchParams(wishParams(wishFrom(p))).toString();
  return q && `&${q}`;
}

/** "Sea view, Balcony", or "" without a wish. */
export function wishLabel(p: WishParams): string {
  const w = wishFrom(p);
  return [...(w.views.length ? [viewsLabel(w.views)] : []), ...w.amenities.map(amenityLabel)].join(', ');
}

// ---------- what /rooms/catalog returns ----------

export type Offer = {
  rate_plan_id: string;
  room_type: string | null;
  rate_plan: string | null;
  total_amount: number;
  currency: string;
  guarantee: string | null;
  available_units: number | null;
  bookable: boolean;
  cancellation?: string | null; // the rate's rule, in Apaleo's words
  cancellation_fee_from?: string | null; // when the fee starts, e.g. 2027-01-14T05:00:00+01:00
};

/** What GET /hotel returns: the hotel's public facts (unknown fields are left out). */
export type Hotel = {
  name: string;
  city?: string;
  check_in_from?: string;
  check_out_by?: string;
  facts: Record<string, string>;
};

export type CatalogRoom = {
  id: string;
  number: string;
  floor: number;
  room_type: string;
  beds: string;
  max_guests: number;
  size_m2: number;
  view: string;
  amenities: string[];
  photo_key: string | null;
  has_devices: boolean;
  price: number;
  currency: string;
  offers: Offer[]; // cheapest bookable first
};

// ---------- what /rooms/types returns ----------

/** One bookable room type for a stay. The hotel picks the room at booking. */
export type RoomType = {
  room_type: string;
  rooms_left: number;
  beds: string;
  max_guests: number;
  size_min: number;
  size_max: number;
  views: string[];
  amenities: string[]; // in every room of this type
  some_rooms_have: string[];
  photo_key: string | null;
  price: number; // cheapest bookable rate, whole stay
  currency: string;
  offers: Offer[]; // cheapest bookable first
};

/** "22 m²" or "22–26 m²". */
export function sizeRange(min: number, max: number): string {
  return min === max ? `${min} m²` : `${min}–${max} m²`;
}

/** "Sea view", "Sea or city view", "Sea, city or garden view". */
export function viewsLabel(views: string[]): string {
  if (views.length <= 1) return viewLabel(views[0] ?? '');
  const names = views.map((v) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase());
  const list = names
    .map((n, i) => (i === 0 ? n : n.toLowerCase()))
    .slice(0, -1)
    .join(', ');
  return `${list} or ${names[names.length - 1].toLowerCase()} view`;
}

/**
 * A rate's cancellation rule for people: "Free cancellation until Thu 14 Jan, 05:00" when the
 * rate has a free period, otherwise Apaleo's own words ("No free cancellation.").
 * The time is the hotel's clock time, as Apaleo gives it.
 */
export function cancellationLine(
  rule: string | null | undefined,
  feeFrom: string | null | undefined,
): { free: boolean; text: string } {
  const free = !!rule && /^free cancellation/i.test(rule.trim()); // not "No free …"
  if (free && feeFrom) {
    return { free, text: `Free cancellation until ${prettyDate(feeFrom.slice(0, 10))}, ${feeFrom.slice(11, 16)}` };
  }
  return { free, text: rule || 'The cancellation rules are in your confirmation email.' };
}
