/* Shared state of the courier app and tiny selectors. */
export const $ = (s) => document.querySelector(s);

export const A = {
  me: null,
  view: 'enroll',
  digits: '',
  wrong: false,
  left: 3,
  arrived: null,
  result: null,
  pos: null,
  city: null,
  map: null,
  error: '',
  collapsed: false,
};

export const order = () => A.me?.orders[0] ?? null;
export const xy = (p) => A.city.xy(p);
export const isOffline = () => !navigator.onLine;
