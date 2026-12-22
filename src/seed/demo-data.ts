import { type RegionId } from '../domain/city';
import type { Vehicle } from '../domain/orders';

/** Demo people and places live in Rio de Janeiro; nobody here is a real customer. */
export type StoreName =
  'Filial Centro' | 'CD Botafogo' | 'Depósito Barra' | 'Filial Copacabana' | 'Filial Lapa';

/** Registered places of the demo operation (Rio de Janeiro street addresses). */
export const DEMO_PLACES: readonly {
  name: StoreName;
  kind: 'store' | 'depot';
  address: string;
  lat: number;
  lng: number;
}[] = [
  {
    name: 'Filial Centro',
    kind: 'store',
    address: 'R. da Carioca, 45, Centro, Rio de Janeiro',
    lat: -22.9062,
    lng: -43.1784,
  },
  {
    name: 'CD Botafogo',
    kind: 'depot',
    address: 'R. Voluntários da Pátria, 180, Botafogo, Rio de Janeiro',
    lat: -22.9522,
    lng: -43.1831,
  },
  {
    name: 'Filial Copacabana',
    kind: 'store',
    address: 'Av. Nossa Senhora de Copacabana, 680, Copacabana, Rio de Janeiro',
    lat: -22.9689,
    lng: -43.1865,
  },
  {
    name: 'Filial Lapa',
    kind: 'store',
    address: 'R. do Lavradio, 120, Lapa, Rio de Janeiro',
    lat: -22.9132,
    lng: -43.1802,
  },
  {
    name: 'Depósito Barra',
    kind: 'depot',
    address: 'Av. Ayrton Senna, 3000, Barra da Tijuca, Rio de Janeiro',
    lat: -22.9689,
    lng: -43.3575,
  },
];

export interface DemoCourier {
  key: string;
  name: string;
  vehicle: Vehicle;
  battery: number;
  paused?: boolean;
}

export const DEMO_COURIERS: DemoCourier[] = [
  { key: 'marta', name: 'Marta Quintela', vehicle: 'van', battery: 71 },
  { key: 'davi', name: 'Davi Arantes', vehicle: 'moto', battery: 48 },
  { key: 'iara', name: 'Iara Monteclaro', vehicle: 'car', battery: 33 },
  { key: 'tiago', name: 'Tiago Bellini', vehicle: 'truck', battery: 90, paused: true },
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
    store: 'Filial Centro',
    address: 'R. do Ouvidor, 120, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.905,
    lng: -43.1755,
    note: 'Enviar para a doca de recebimento do cliente.',
    courier: 'marta',
    state: 'en_route_dropoff',
    createdAgo: 18,
    progress: 0.7,
  },
  {
    customer: 'Otávio Brandão',
    store: 'Filial Copacabana',
    address: 'Av. Atlântica, 1500, Copacabana, Rio de Janeiro',
    region: 'beira',
    lat: -22.967,
    lng: -43.184,
    note: 'Carga refrigerada: janela crítica.',
    courier: 'davi',
    state: 'en_route_pickup',
    createdAgo: 4,
  },
  {
    customer: 'Luciana Ferraz',
    store: 'Filial Lapa',
    address: 'R. do Catete, 200, Catete, Rio de Janeiro',
    region: 'largo',
    lat: -22.926,
    lng: -43.177,
    note: '',
    courier: 'iara',
    state: 'picked_up',
    createdAgo: 40,
    progress: 0.9,
  },
  {
    customer: 'Caio Resende',
    store: 'CD Botafogo',
    address: 'R. São Clemente, 300, Botafogo, Rio de Janeiro',
    region: 'vila',
    lat: -22.949,
    lng: -43.186,
    note: 'Carga frágil: manter em pé no baú.',
    courier: null,
    state: 'pending',
    createdAgo: 2,
  },
  {
    customer: 'Maria Aparecida de Albuquerque Nascimento',
    store: 'Filial Copacabana',
    address: 'R. Visconde de Pirajá, 550, Ipanema, Rio de Janeiro',
    region: 'beira',
    lat: -22.983,
    lng: -43.209,
    note: 'Duas caixas pesadas: usar carrinho.',
    courier: null,
    state: 'pending',
    createdAgo: 1,
  },
  {
    customer: 'Rafael Menezes',
    store: 'Filial Lapa',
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
    store: 'Filial Centro',
    address: 'Praça XV de Novembro, 10, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9035,
    lng: -43.172,
    note: 'Ligar ao chegar.',
    courier: 'davi',
    state: 'arrived',
    createdAgo: 25,
    progress: 0.98,
  },
  {
    customer: 'Diego Farias',
    store: 'Filial Lapa',
    address: 'R. da Lapa, 80, Lapa, Rio de Janeiro',
    region: 'largo',
    lat: -22.911,
    lng: -43.182,
    note: '',
    courier: 'iara',
    state: 'failed',
    createdAgo: 55,
    failureReason: 'Recebedor ausente na janela de entrega',
  },
  {
    customer: 'Patrícia Leal',
    store: 'Filial Copacabana',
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
    store: 'Filial Centro',
    address: 'R. da Assembleia, 77, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.9043,
    lng: -43.174,
    note: '',
    courier: 'marta',
    state: 'delivered',
    createdAgo: 45,
    deliveredAgo: 28,
  },
  {
    customer: 'Samuel Pacheco',
    store: 'Filial Lapa',
    address: 'Av. Rio Branco, 12, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.907,
    lng: -43.176,
    note: '',
    courier: 'davi',
    state: 'delivered',
    createdAgo: 68,
    deliveredAgo: 49,
  },
  {
    customer: 'Rafael Guedes',
    store: 'Filial Copacabana',
    address: 'R. Barata Ribeiro, 590, Copacabana, Rio de Janeiro',
    region: 'beira',
    lat: -22.966,
    lng: -43.187,
    note: '',
    courier: 'iara',
    state: 'delivered',
    createdAgo: 92,
    deliveredAgo: 70,
  },
  {
    customer: 'Antônia Prado',
    store: 'CD Botafogo',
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
    store: 'Filial Copacabana',
    address: 'R. Teixeira de Melo, 301, Ipanema, Rio de Janeiro',
    region: 'beira',
    lat: -22.982,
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
    store: 'Filial Lapa',
    address: 'R. do Rezende, 77, Lapa, Rio de Janeiro',
    region: 'largo',
    lat: -22.913,
    lng: -43.178,
    courier: 'marta',
    daysAgo: 1,
    hour: 17,
    minute: 42,
    durationMin: 21,
  },
  {
    customer: 'Ivo Camargo',
    store: 'Depósito Barra',
    address: 'R. Garcia de Ávila, 530, Leblon, Rio de Janeiro',
    region: 'beira',
    lat: -22.9845,
    lng: -43.222,
    courier: 'davi',
    daysAgo: 1,
    hour: 16,
    minute: 15,
    durationMin: 25,
  },
  {
    customer: 'Nair Ribeiro',
    store: 'Filial Centro',
    address: 'R. Uruguaiana, 9, Centro, Rio de Janeiro',
    region: 'centro',
    lat: -22.904,
    lng: -43.1768,
    courier: 'tiago',
    daysAgo: 1,
    hour: 12,
    minute: 50,
    durationMin: 15,
  },
  {
    customer: 'Cláudio Tavares',
    store: 'Filial Copacabana',
    address: 'Av. Pasteur, 402, Botafogo, Rio de Janeiro',
    region: 'vila',
    lat: -22.951,
    lng: -43.1875,
    courier: 'iara',
    daysAgo: 2,
    hour: 18,
    minute: 5,
    durationMin: 19,
  },
  {
    customer: 'Rita Bastos',
    store: 'CD Botafogo',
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
    store: 'Filial Lapa',
    address: 'Av. Rodrigues Alves, 18, Centro, Rio de Janeiro',
    region: 'estacao',
    lat: -22.901,
    lng: -43.1805,
    courier: 'davi',
    daysAgo: 5,
    hour: 15,
    minute: 20,
    durationMin: 23,
  },
];
