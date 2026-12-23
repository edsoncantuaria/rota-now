import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { searchAddress, type GeoResult } from '../lib/geocode';

const SUGGEST_DELAY_MS = 500;

export interface SearchState {
  busy: boolean;
  /** Suggestions while typing; null = nothing asked. */
  results: GeoResult[] | null;
  /** A full search that found nothing on that street. */
  missed: boolean;
  failure: string;
}

const IDLE: SearchState = { busy: false, results: null, missed: false, failure: '' };

/** Suggestions for the street being typed and the full search behind "locate on map". */
export function useAddressSearch(typedQuery: string | null) {
  const { errorText } = useI18n();
  const [state, setState] = useState<SearchState>(IDLE);
  // Only the latest request may answer: typing, choosing or searching again outdates the rest.
  const request = useRef(0);
  const delay = useRef<number>(undefined);

  const forget = () => {
    request.current += 1;
    window.clearTimeout(delay.current);
    setState(IDLE);
  };

  const run = async (query: string, suggest: boolean): Promise<GeoResult[] | null> => {
    const id = ++request.current;
    setState({ ...IDLE, busy: true });
    try {
      const found = await searchAddress(query, suggest);
      if (id !== request.current) return null;
      setState(suggest ? { ...IDLE, results: found } : { ...IDLE, missed: !found.length });
      return found;
    } catch (error) {
      if (id === request.current) setState({ ...IDLE, failure: errorText(error) });
      return null;
    }
  };

  useEffect(() => {
    if (!typedQuery || typedQuery.length < 4) return;
    delay.current = window.setTimeout(() => void run(typedQuery, true), SUGGEST_DELAY_MS);
    return () => window.clearTimeout(delay.current);
  }, [typedQuery]);

  return { ...state, forget, locate: (query: string) => run(query, false) };
}
