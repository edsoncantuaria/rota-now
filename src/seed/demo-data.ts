import { type RegionId } from '../domain/city';

/** Fictional demo people and places (nobody here exists). Minutes are relative to "now". */
export type StoreName =
  | 'Padaria Vila Nova'
  | 'Farmácia Beira-Rio'
  | 'Mercado do Largo'
  | 'Floricultura Jasmim'
  | 'Ferragens Souza';

export interface DemoCourier {
  key: string;
  name: string;
  vehicle: 'bike' | 'moto';
  battery: number;
  paused?: boolean;
  /** Base64 JPEG portrait of the fictional courier, when the demo shows a photo. */
  photo?: string;
}

const MARTA_PHOTO =
  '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';
const DAVI_PHOTO =
  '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';

export const DEMO_COURIERS: DemoCourier[] = [
  { key: 'marta', name: 'Marta Quintela', vehicle: 'bike', battery: 71, photo: MARTA_PHOTO },
  { key: 'davi', name: 'Davi Arantes', vehicle: 'moto', battery: 48, photo: DAVI_PHOTO },
  { key: 'iara', name: 'Iara Monteclaro', vehicle: 'bike', battery: 33 },
  { key: 'tiago', name: 'Tiago Bellini', vehicle: 'moto', battery: 90, paused: true },
];

export interface DemoOrder {
  customer: string;
  store: StoreName;
  address: string;
  region: RegionId;
  note: string;
  courier: string | null;
  state: 'pending' | 'assigned' | 'picked_up' | 'delivered';
  /** Minutes before now the order was created. */
  createdAgo: number;
  /** Minutes before now the order was delivered (delivered only). */
  deliveredAgo?: number;
  /** Share of the route already covered (picked_up only). */
  progress?: number;
}

export const OPEN_ORDERS: DemoOrder[] = [
  {
    customer: 'Helena Moura',
    store: 'Padaria Vila Nova',
    address: 'R. das Acácias, 120',
    region: 'centro',
    note: 'Deixar com o porteiro.',
    courier: 'marta',
    state: 'picked_up',
    createdAgo: 18,
    progress: 0.75,
  },
  {
    customer: 'Otávio Brandão',
    store: 'Farmácia Beira-Rio',
    address: 'Av. Horizonte, 880',
    region: 'largo',
    note: 'Medicamento refrigerado.',
    courier: 'davi',
    state: 'assigned',
    createdAgo: 4,
  },
  {
    customer: 'Luciana Ferraz',
    store: 'Mercado do Largo',
    address: 'R. do Largo, 45, bloco B',
    region: 'centro',
    note: '',
    courier: 'iara',
    state: 'picked_up',
    createdAgo: 40,
    progress: 0.93,
  },
  {
    customer: 'Caio Resende',
    store: 'Floricultura Jasmim',
    address: 'R. Beira-Rio, 310',
    region: 'beira',
    note: 'Arranjo frágil, levar em pé.',
    courier: null,
    state: 'pending',
    createdAgo: 2,
  },
  {
    customer: 'Maria Aparecida de Albuquerque Nascimento',
    store: 'Ferragens Souza',
    address: 'Rua Professor Doutor Francisco Xavier de Sousa Lima, 1.204, apto 302',
    region: 'estacao',
    note: 'Duas caixas pesadas.',
    courier: null,
    state: 'pending',
    createdAgo: 1,
  },
];

/** Delivered earlier today (minutes ago) and on previous days (days ago + hour of the day). */
export const DELIVERED_TODAY: DemoOrder[] = [
  {
    customer: 'Bruna Tavares',
    store: 'Padaria Vila Nova',
    address: 'R. dos Ipês, 77',
    region: 'vila',
    note: '',
    courier: 'marta',
    state: 'delivered',
    createdAgo: 45,
    deliveredAgo: 28,
  },
  {
    customer: 'Samuel Pacheco',
    store: 'Mercado do Largo',
    address: 'Av. Horizonte, 12',
    region: 'estacao',
    note: '',
    courier: 'davi',
    state: 'delivered',
    createdAgo: 68,
    deliveredAgo: 49,
  },
  {
    customer: 'Rafael Guedes',
    store: 'Farmácia Beira-Rio',
    address: 'R. do Mercado, 590',
    region: 'centro',
    note: '',
    courier: 'iara',
    state: 'delivered',
    createdAgo: 92,
    deliveredAgo: 70,
  },
  {
    customer: 'Antônia Prado',
    store: 'Floricultura Jasmim',
    address: 'R. Jasmim, 18',
    region: 'vila',
    note: '',
    courier: 'marta',
    state: 'delivered',
    createdAgo: 108,
    deliveredAgo: 94,
  },
  {
    customer: 'Vinícius Lopes',
    store: 'Ferragens Souza',
    address: 'Av. Horizonte, 301',
    region: 'largo',
    note: '',
    courier: 'davi',
    state: 'delivered',
    createdAgo: 130,
    deliveredAgo: 104,
  },
  {
    customer: 'Débora Sampaio',
    store: 'Mercado do Largo',
    address: 'R. do Largo, 210',
    region: 'centro',
    note: '',
    courier: 'iara',
    state: 'delivered',
    createdAgo: 150,
    deliveredAgo: 132,
  },
  {
    customer: 'Eduardo Nunes',
    store: 'Padaria Vila Nova',
    address: 'R. das Acácias, 402',
    region: 'vila',
    note: '',
    courier: 'tiago',
    state: 'delivered',
    createdAgo: 162,
    deliveredAgo: 150,
  },
  {
    customer: 'Joana Carvalhal',
    store: 'Farmácia Beira-Rio',
    address: 'R. Beira-Rio, 95',
    region: 'beira',
    note: '',
    courier: 'tiago',
    state: 'delivered',
    createdAgo: 180,
    deliveredAgo: 160,
  },
];

export interface DemoPast {
  customer: string;
  store: StoreName;
  address: string;
  region: RegionId;
  courier: string;
  daysAgo: number;
  hour: number;
  minute: number;
  durationMin: number;
}

export const DELIVERED_PAST: DemoPast[] = [
  {
    customer: 'Tereza Lacerda',
    store: 'Mercado do Largo',
    address: 'R. do Pomar, 77',
    region: 'centro',
    courier: 'marta',
    daysAgo: 1,
    hour: 17,
    minute: 42,
    durationMin: 21,
  },
  {
    customer: 'Ivo Camargo',
    store: 'Ferragens Souza',
    address: 'R. do Largo, 530',
    region: 'beira',
    courier: 'davi',
    daysAgo: 1,
    hour: 16,
    minute: 15,
    durationMin: 25,
  },
  {
    customer: 'Nair Ribeiro',
    store: 'Padaria Vila Nova',
    address: 'R. Souza, 9',
    region: 'vila',
    courier: 'tiago',
    daysAgo: 1,
    hour: 12,
    minute: 50,
    durationMin: 15,
  },
  {
    customer: 'Cláudio Tavares',
    store: 'Farmácia Beira-Rio',
    address: 'R. Tamoio, 402',
    region: 'largo',
    courier: 'iara',
    daysAgo: 2,
    hour: 18,
    minute: 5,
    durationMin: 19,
  },
  {
    customer: 'Rita Bastos',
    store: 'Floricultura Jasmim',
    address: 'R. Aurora, 61',
    region: 'centro',
    courier: 'marta',
    daysAgo: 2,
    hour: 11,
    minute: 33,
    durationMin: 17,
  },
  {
    customer: 'Orlando Meireles',
    store: 'Mercado do Largo',
    address: 'R. do Cais, 18',
    region: 'estacao',
    courier: 'davi',
    daysAgo: 5,
    hour: 15,
    minute: 20,
    durationMin: 23,
  },
];
