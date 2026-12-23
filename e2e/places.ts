/** Addresses the geocoding double knows. */
export const PLACES: { name: string; lat: number; lng: number; near?: string }[] = [
  { name: 'Praça XV de Novembro, Centro', lat: -22.9035, lng: -43.1736 },
  { name: 'Av. Rio Branco, 156, Centro', lat: -22.9058, lng: -43.1781 },
  { name: 'Rua do Catete, 310, Catete', lat: -22.9312, lng: -43.1779 },
  { name: 'Rua das Laranjeiras, 90, Laranjeiras', lat: -22.9337, lng: -43.1869 },
  { name: 'Praia de Botafogo, 340, Botafogo', lat: -22.9421, lng: -43.1819 },
  // As in the map data: the street is known, its house numbers are not.
  { name: 'Rua Cleudes da Silva, Vila Militar, Rio de Janeiro', lat: -22.88161, lng: -43.40538 },
  // As seen live: asked about that street, the search also returns others that have number 111.
  {
    name: 'Rua Zacarias da Silva, 111, Rio de Janeiro',
    near: 'cleudes',
    lat: -22.9,
    lng: -43.4,
  },
  { name: 'Rua Abel da Silva, 111, Rio de Janeiro', near: 'cleudes', lat: -22.91, lng: -43.41 },
];

/** Postal codes the ViaCEP double knows. */
export const CEPS: Record<string, Record<string, string>> = {
  '21745680': {
    logradouro: 'Rua Cleudes da Silva',
    bairro: 'Jardim Sulacap',
    localidade: 'Rio de Janeiro',
    uf: 'RJ',
  },
};
