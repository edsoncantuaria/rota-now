import { type RegionId } from '../domain/city';

/** Demo people and places live in Rio de Janeiro; nobody here is a real customer. */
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
}

export const DEMO_COURIERS: DemoCourier[] = [
  { key: 'marta', name: 'Marta Quintela', vehicle: 'bike', battery: 71 },
  { key: 'davi', name: 'Davi Arantes', vehicle: 'moto', battery: 48 },
  { key: 'iara', name: 'Iara Monteclaro', vehicle: 'bike', battery: 33 },
  { key: 'tiago', name: 'Tiago Bellini', vehicle: 'moto', battery: 90, paused: true },
];

export type DemoState =
  | 'pending'
  | 'assigned'
  | 'en_route_pickup'
  | 'picked_up'
  | 'en_route_dropoff'
  | 'arrived'
  | 'delivered'
  | 'failed'
  | 'canceled';

export interface DemoOrder {
  customer: string;
  store: StoreName;
  address: string;
  region: RegionId;
  lat: number;
  lng: number;
  note: string;
  courier: string | null;
  state: DemoState;
  createdAgo: number;
  deliveredAgo?: number;
  progress?: number;
  failureReason?: string;
}

export const OPEN_ORDERS: DemoOrder[] = [
  {
    customer: 'Helena Moura',
    store: 'Padaria Vila Nova',
    address: 'R. do Ouvidor, 120, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9050,
    lng: -43.1755,
    note: 'Deixar com o porteiro.',
    courier: 'marta',
    state: 'en_route_dropoff',
    createdAgo: 18,
    progress: 0.7,
  },
  {
    customer: 'Otávio Brandão',
    store: 'Farmácia Beira-Rio',
    address: 'Av. Atlântica, 1500, Copacabana, Rio de Janeiro',
    region: 'beira',
    lat: -22.9670,
    lng: -43.1840,
    note: 'Medicamento refrigerado.',
    courier: 'davi',
    state: 'en_route_pickup',
    createdAgo: 4,
  },
  {
    customer: 'Luciana Ferraz',
    store: 'Mercado do Largo',
    address: 'R. do Catete, 200, Catete, Rio de Janeiro',
    region: 'largo',
    lat: -22.9260,
    lng: -43.1770,
    note: '',
    courier: 'iara',
    state: 'picked_up',
    createdAgo: 40,
    progress: 0.9,
  },
  {
    customer: 'Caio Resende',
    store: 'Floricultura Jasmim',
    address: 'R. São Clemente, 300, Botafogo, Rio de Janeiro',
    region: 'vila',
    lat: -22.9490,
    lng: -43.1860,
    note: 'Arranjo frágil, levar em pé.',
    courier: null,
    state: 'pending',
    createdAgo: 2,
  },
  {
    customer: 'Maria Aparecida de Albuquerque Nascimento',
    store: 'Ferragens Souza',
    address: 'R. Visconde de Pirajá, 550, Ipanema, Rio de Janeiro',
    region: 'beira',
    lat: -22.9830,
    lng: -43.2090,
    note: 'Duas caixas pesadas.',
    courier: null,
    state: 'pending',
    createdAgo: 1,
  },
  {
    customer: 'Rafael Menezes',
    store: 'Mercado do Largo',
    address: 'Av. Mem de Sá, 50, Lapa, Rio de Janeiro',
    region: 'largo',
    lat: -22.9125,
    lng: -43.1795,
    note: '',
    courier: 'marta',
    state: 'picked_up',
    createdAgo: 12,
    progress: 0.35,
  },
  {
    customer: 'Beatriz Campos',
    store: 'Padaria Vila Nova',
    address: 'Praça XV de Novembro, 10, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9035,
    lng: -43.1720,
    note: 'Ligar ao chegar.',
    courier: 'davi',
    state: 'arrived',
    createdAgo: 25,
    progress: 0.98,
  },
  {
    customer: 'Diego Farias',
    store: 'Mercado do Largo',
    address: 'R. da Lapa, 80, Lapa, Rio de Janeiro',
    region: 'largo',
    lat: -22.9110,
    lng: -43.1820,
    note: '',
    courier: 'iara',
    state: 'failed',
    createdAgo: 55,
    failureReason: 'Cliente ausente no endereço',
  },
  {
    customer: 'Patrícia Leal',
    store: 'Farmácia Beira-Rio',
    address: 'R. Siqueira Campos, 120, Copacabana, Rio de Janeiro',
    region: 'beira',
    lat: -22.9675,
    lng: -43.1835,
    note: '',
    courier: 'davi',
    state: 'assigned',
    createdAgo: 6,
  },
];

export const DELIVERED_TODAY: DemoOrder[] = [
  {
    customer: 'Bruna Tavares',
    store: 'Padaria Vila Nova',
    address: 'R. da Assembleia, 77, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9043,
    lng: -43.1740,
    note: '',
    courier: 'marta',
    state: 'delivered',
    createdAgo: 45,
    deliveredAgo: 28,
  },
  {
    customer: 'Samuel Pacheco',
    store: 'Mercado do Largo',
    address: 'Av. Rio Branco, 12, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9070,
    lng: -43.1760,
    note: '',
    courier: 'davi',
    state: 'delivered',
    createdAgo: 68,
    deliveredAgo: 49,
  },
  {
    customer: 'Rafael Guedes',
    store: 'Farmácia Beira-Rio',
    address: 'R. Barata Ribeiro, 590, Copacabana, Rio de Janeiro',
    region: 'beira',
    lat: -22.9660,
    lng: -43.1870,
    note: '',
    courier: 'iara',
    state: 'delivered',
    createdAgo: 92,
    deliveredAgo: 70,
  },
  {
    customer: 'Antônia Prado',
    store: 'Floricultura Jasmim',
    address: 'R. Mena Barreto, 18, Botafogo, Rio de Janeiro',
    region: 'vila',
    lat: -22.9535,
    lng: -43.1845,
    note: '',
    courier: 'marta',
    state: 'delivered',
    createdAgo: 108,
    deliveredAgo: 94,
  },
  {
    customer: 'Vinícius Lopes',
    store: 'Ferragens Souza',
    address: 'R. Teixeira de Melo, 301, Ipanema, Rio de Janeiro',
    region: 'beira',
    lat: -22.9820,
    lng: -43.2075,
    note: '',
    courier: 'davi',
    state: 'delivered',
    createdAgo: 130,
    deliveredAgo: 104,
  },
];

export interface DemoPast {
  customer: string;
  store: StoreName;
  address: string;
  region: RegionId;
  lat: number;
  lng: number;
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
    address: 'R. do Rezende, 77, Lapa, Rio de Janeiro',
    region: 'largo',
    lat: -22.9130,
    lng: -43.1780,
    courier: 'marta',
    daysAgo: 1,
    hour: 17,
    minute: 42,
    durationMin: 21,
  },
  {
    customer: 'Ivo Camargo',
    store: 'Ferragens Souza',
    address: 'R. Garcia de Ávila, 530, Leblon, Rio de Janeiro',
    region: 'beira',
    lat: -22.9845,
    lng: -43.2220,
    courier: 'davi',
    daysAgo: 1,
    hour: 16,
    minute: 15,
    durationMin: 25,
  },
  {
    customer: 'Nair Ribeiro',
    store: 'Padaria Vila Nova',
    address: 'R. Uruguaiana, 9, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9040,
    lng: -43.1768,
    courier: 'tiago',
    daysAgo: 1,
    hour: 12,
    minute: 50,
    durationMin: 15,
  },
  {
    customer: 'Cláudio Tavares',
    store: 'Farmácia Beira-Rio',
    address: 'Av. Pasteur, 402, Botafogo, Rio de Janeiro',
    region: 'vila',
    lat: -22.9510,
    lng: -43.1875,
    courier: 'iara',
    daysAgo: 2,
    hour: 18,
    minute: 5,
    durationMin: 19,
  },
  {
    customer: 'Rita Bastos',
    store: 'Floricultura Jasmim',
    address: 'R. da Alfândega, 61, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9048,
    lng: -43.1735,
    courier: 'marta',
    daysAgo: 2,
    hour: 11,
    minute: 33,
    durationMin: 17,
  },
  {
    customer: 'Orlando Meireles',
    store: 'Mercado do Largo',
    address: 'Av. Rodrigues Alves, 18, Centro, Rio de Janeiro',
    region: 'estacao',
    lat: -22.9010,
    lng: -43.1805,
    courier: 'davi',
    daysAgo: 5,
    hour: 15,
    minute: 20,
    durationMin: 23,
  },
];
