/* Migrations compiled as text modules by Wrangler (rules in wrangler.toml); applied by the
 * SQLite Durable Object on first use, each file once, recorded in _rotanow_migrations. */
import m0000 from '../../migrations/0000_dear_phil_sheldon.sql';
import m0001 from '../../migrations/0001_brief_satana.sql';
import m0002 from '../../migrations/0002_courier_photo.sql';
import m0003 from '../../migrations/0003_rotanow.sql';
import m0004 from '../../migrations/0004_recipient_code.sql';
import m0005 from '../../migrations/0005_risk.sql';
import m0006 from '../../migrations/0006_company_logo.sql';
import m0007 from '../../migrations/0007_demo_state.sql';
import m0008 from '../../migrations/0007_gps_antifraud.sql';
import m0009 from '../../migrations/0008_courier_credentials.sql';
import m0010 from '../../migrations/0009_motion_operations.sql';
import m0011 from '../../migrations/0010_route_proposals.sql';
import m0012 from '../../migrations/0011_capacity.sql';
import m0013 from '../../migrations/0012_address_fields.sql';
import m0014 from '../../migrations/0013_risk_transparency.sql';
import m0015 from '../../migrations/0014_chat_audio_history.sql';
import m0016 from '../../migrations/0015_geocode_cache.sql';

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  { name: '0000_dear_phil_sheldon.sql', sql: m0000 },
  { name: '0001_brief_satana.sql', sql: m0001 },
  { name: '0002_courier_photo.sql', sql: m0002 },
  { name: '0003_rotanow.sql', sql: m0003 },
  { name: '0004_recipient_code.sql', sql: m0004 },
  { name: '0005_risk.sql', sql: m0005 },
  { name: '0006_company_logo.sql', sql: m0006 },
  { name: '0007_demo_state.sql', sql: m0007 },
  { name: '0007_gps_antifraud.sql', sql: m0008 },
  { name: '0008_courier_credentials.sql', sql: m0009 },
  { name: '0009_motion_operations.sql', sql: m0010 },
  { name: '0010_route_proposals.sql', sql: m0011 },
  { name: '0011_capacity.sql', sql: m0012 },
  { name: '0012_address_fields.sql', sql: m0013 },
  { name: '0013_risk_transparency.sql', sql: m0014 },
  { name: '0014_chat_audio_history.sql', sql: m0015 },
  { name: '0015_geocode_cache.sql', sql: m0016 },
];
