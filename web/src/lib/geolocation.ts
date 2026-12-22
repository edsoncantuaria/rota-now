/* The browser's own position, asked for only when a view needs it. */
import { useSyncExternalStore } from 'react';
import type { LatLng } from './types';

export interface MyLocation {
  point: LatLng | null;
  status: 'idle' | 'asking' | 'ready' | 'denied' | 'unavailable';
}

let current: MyLocation = { point: null, status: 'idle' };
const listeners = new Set<() => void>();
let watching = false;

function set(next: MyLocation): void {
  current = next;
  listeners.forEach((listener) => listener());
}

/** Resolves with the position, or null when it is denied or cannot be read. */
export function requestLocation(): Promise<MyLocation> {
  if (!navigator.geolocation) {
    set({ point: null, status: 'unavailable' });
    return Promise.resolve(current);
  }
  if (current.point) return Promise.resolve(current);
  set({ point: null, status: 'asking' });
  return new Promise((resolve) => {
    const read = (position: GeolocationPosition) => {
      set({
        point: { lat: position.coords.latitude, lng: position.coords.longitude },
        status: 'ready',
      });
      resolve(current);
    };
    const fail = (error: GeolocationPositionError) => {
      set({
        point: null,
        status: error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable',
      });
      resolve(current);
    };
    navigator.geolocation.getCurrentPosition(
      (position) => {
        read(position);
        if (watching) return;
        watching = true;
        navigator.geolocation.watchPosition(read, () => undefined, { enableHighAccuracy: true });
      },
      fail,
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  });
}

export function useMyLocation(): MyLocation {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
