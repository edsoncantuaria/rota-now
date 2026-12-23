/* One address being given: its free fields, the composed text and the pin. */
import { parseAddress } from '../../../src/domain/address';
import {
  composeAddress,
  emptyParts,
  partsOf,
  type AddressParts,
} from '../../../src/domain/address-fields';
import type { GeoResult } from '../lib/geocode';
import type { LatLng, StoreRef } from '../lib/types';

export interface AddressValue extends AddressParts {
  lat: number | null;
  lng: number | null;
  /** The composed address, or the name of what was picked. */
  text: string;
  /** Only the street was found; the number is as typed. */
  approximate?: boolean | undefined;
  /** The pin was placed by hand (map or device): it stays while the fields change. */
  fromMap?: boolean | undefined;
  /** The fields were read from a map point, so another point may replace them. */
  auto?: boolean | undefined;
}

export const emptyAddress = (): AddressValue => ({
  ...emptyParts(),
  lat: null,
  lng: null,
  text: '',
});

export const coordinates = ({ lat, lng }: LatLng): string => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

const pinned = (value: AddressValue): boolean => value.lat !== null && value.lng !== null;

/** Changing one of these makes a searched pin point somewhere else. */
const MOVING = ['street', 'city', 'uf', 'cep'] as const;

/** Fields typed or filled: the composed text follows and a searched pin that no longer fits goes. */
export function edit<T extends AddressValue>(value: T, patch: Partial<AddressParts>): T {
  const next: T = { ...value, ...patch, auto: false };
  // Number, district and CEP read from a map point belong to the street read with them.
  if (value.auto && next.street !== value.street)
    Object.assign(next, { houseNumber: '', district: '', cep: '' });
  const moved =
    MOVING.some((key) => next[key] !== value[key]) ||
    (next.houseNumber !== value.houseNumber && !value.approximate);
  if (moved && !value.fromMap) Object.assign(next, { lat: null, lng: null, approximate: false });
  // Without a street the pieces do not make an address: what is shown stays.
  next.text =
    next.street || value.street ? composeAddress(next) : value.text || composeAddress(next);
  return next;
}

/** A point placed by hand; typed fields stay, fields read from the previous point go. */
export function atPoint<T extends AddressValue>(value: T, point: LatLng): T {
  const next: T = {
    ...value,
    ...(value.auto
      ? { cep: '', street: '', houseNumber: '', district: '', city: '', uf: '', auto: false }
      : {}),
    lat: point.lat,
    lng: point.lng,
    approximate: false,
    fromMap: true,
  };
  next.text = next.street ? composeAddress(next) : coordinates(point);
  return next;
}

/** What the map knows about a point only fills what is empty. */
export function withPointAddress<T extends AddressValue>(value: T, found: GeoResult): T {
  const next: T = { ...value };
  if (!value.street) {
    const parsed = parseAddress(found.label);
    next.street = found.street ?? parsed.street;
    next.houseNumber ||= found.number ?? parsed.number;
    next.district ||= found.district ?? '';
    next.city ||= found.city ?? parsed.city;
    next.uf ||= found.uf ?? '';
    next.cep ||= found.cep ?? '';
    next.auto = !(value.district || value.city || value.cep);
  } else {
    next.city ||= found.city ?? parseAddress(found.label).city;
    next.uf ||= found.uf ?? '';
  }
  if (next.street) next.text = composeAddress(next);
  return next;
}

/** A suggestion chosen by the user: its street and place, the number and notes they typed. */
export function withSuggestion<T extends AddressValue>(value: T, found: GeoResult): T {
  const parsed = parseAddress(found.label);
  const typed = parseAddress(value.street);
  const next: T = {
    ...value,
    street: found.street ?? parsed.street,
    houseNumber: value.houseNumber || typed.number || found.number || parsed.number,
    district: found.district ?? value.district,
    city: found.city ?? (parsed.city || value.city),
    uf: found.uf ?? value.uf,
    cep: found.cep ?? value.cep,
    lat: found.lat,
    lng: found.lng,
    approximate: !!found.approximate,
    fromMap: false,
    auto: false,
  };
  next.text = composeAddress(next);
  return next;
}

/** A registered place picked for a stop: every field it has, under its own name. */
export function withPlace<T extends AddressValue>(value: T, place: StoreRef): T {
  const parts = partsOf(place);
  if (!parts.street && place.address) {
    const parsed = parseAddress(place.address);
    Object.assign(parts, {
      street: parsed.street,
      houseNumber: parsed.number,
      city: parsed.city,
      cep: parsed.cep,
    });
  }
  return {
    ...value,
    ...parts,
    lat: place.lat,
    lng: place.lng,
    text: place.name,
    approximate: false,
    fromMap: false,
    auto: false,
  };
}

/** A saved record opened for editing: nothing is guessed out of its old free text. */
export function fromRecord(
  record: Partial<AddressParts> & { address: string } & LatLng,
): AddressValue {
  return {
    ...emptyAddress(),
    ...partsOf(record),
    lat: record.lat,
    lng: record.lng,
    text: record.address,
  };
}

export const isPinned = pinned;
