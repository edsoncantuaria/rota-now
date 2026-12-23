import { useCallback, useEffect, useState } from 'react';
import { MAX_BBOX_SPAN_DEG } from '../../../src/domain/region';
import { api } from '../lib/api';
import { useStoredFlag } from '../lib/prefs';
import type { Bounds } from '../map/MapView';
import type { RiskZone } from './types';

/** The optional map layer with every scored zone of the visible area. */
export function useRiskLayer(tick: number) {
  const [on, setOn] = useStoredFlag('rotanow.risk', false);
  const [box, setBox] = useState('');
  const [zones, setZones] = useState<RiskZone[]>([]);

  const onView = useCallback((view: Bounds) => {
    if (
      view.maxLng - view.minLng > MAX_BBOX_SPAN_DEG ||
      view.maxLat - view.minLat > MAX_BBOX_SPAN_DEG
    )
      return;
    setBox([view.minLng, view.minLat, view.maxLng, view.maxLat].map((v) => v.toFixed(3)).join(','));
  }, []);

  useEffect(() => {
    if (!on || !box) {
      setZones([]);
      return;
    }
    let alive = true;
    api<{ zones: RiskZone[] }>(`/api/risk/zones?bbox=${box}`).then(
      (res) => alive && setZones(res.zones),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [on, box, tick]);

  return { on, setOn, zones, onView };
}
