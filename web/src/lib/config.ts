import { useEffect, useState } from 'react';
import { api } from './api';
import type { AppConfig } from './types';

let pending: Promise<AppConfig> | null = null;

export function useConfig(): AppConfig | null {
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => {
    let alive = true;
    pending ??= api<AppConfig>('/api/config');
    pending.then(
      (value) => alive && setConfig(value),
      () => {
        pending = null;
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  return config;
}
