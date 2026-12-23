// Deep links to search engines and airline websites so every price can be checked / booked by hand.

export const AIRLINES = {
  LO: { name: 'LOT', url: 'https://www.lot.com/' },
  LY: { name: 'El Al', url: 'https://www.elal.com/he-il/' },
  IZ: { name: 'Arkia', url: 'https://www.arkia.co.il/' },
  '6H': { name: 'Israir', url: 'https://www.israir.co.il/' },
  TK: { name: 'Turkish Airlines', url: 'https://www.turkishairlines.com/' },
  PC: { name: 'Pegasus', url: 'https://www.flypgs.com/en' },
  EK: { name: 'Emirates', url: 'https://www.emirates.com/il/english/' },
  FZ: { name: 'flydubai', url: 'https://www.flydubai.com/en/' },
  EY: { name: 'Etihad', url: 'https://www.etihad.com/en-il/' },
  GF: { name: 'Gulf Air', url: 'https://www.gulfair.com/' },
  AI: { name: 'Air India', url: 'https://www.airindia.com/' },
  ET: { name: 'Ethiopian', url: 'https://www.ethiopianairlines.com/' },
  HY: { name: 'Uzbekistan Airways', url: 'https://www.uzairways.com/en' },
  KC: { name: 'Air Astana', url: 'https://airastana.com/' },
  VN: { name: 'Vietnam Airlines', url: 'https://www.vietnamairlines.com/' },
  VJ: { name: 'VietJet', url: 'https://www.vietjetair.com/' },
  TG: { name: 'Thai Airways', url: 'https://www.thaiairways.com/' },
  CX: { name: 'Cathay Pacific', url: 'https://www.cathaypacific.com/' },
  SQ: { name: 'Singapore Airlines', url: 'https://www.singaporeair.com/' },
  QR: { name: 'Qatar Airways', url: 'https://www.qatarairways.com/' },
  LH: { name: 'Lufthansa', url: 'https://www.lufthansa.com/' },
  KE: { name: 'Korean Air', url: 'https://www.koreanair.com/' },
  UL: { name: 'SriLankan', url: 'https://www.srilankan.com/' },
  PR: { name: 'Philippine Airlines', url: 'https://www.philippineairlines.com/' },
  MU: { name: 'China Eastern', url: 'https://us.ceair.com/' },
  CA: { name: 'Air China', url: 'https://www.airchina.com/' },
  HU: { name: 'Hainan Airlines', url: 'https://www.hainanairlines.com/' },
  WY: { name: 'Oman Air', url: 'https://www.omanair.com/' },
  W6: { name: 'Wizz Air', url: 'https://wizzair.com/' },
  FD: { name: 'Thai AirAsia', url: 'https://www.airasia.com/' },
  AK: { name: 'AirAsia', url: 'https://www.airasia.com/' },
};

// names of airlines that are not in the list above, as reported by the price sources
const learned = {};
export function learnAirlines(offers) {
  for (const o of offers) for (const s of [...(o.outbound?.segments || []), ...(o.inbound?.segments || [])]) if (s.carrier && s.airlineName && !AIRLINES[s.carrier]) learned[s.carrier] = { name: s.airlineName };
}
export const allAirlines = () => ({ ...AIRLINES, ...learned });

export function airlineName(code) {
  return AIRLINES[code]?.name || learned[code]?.name || code;
}

const yymmdd = (iso) => iso.slice(2).replaceAll('-', '');

export function searchLinks({ origin, destination, depart, ret, adults = 1 }) {
  const o = origin.toUpperCase();
  const d = destination.toUpperCase();
  return [
    { label: 'Google Flights', url: `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from ${o} to ${d} on ${depart} returning ${ret} ${adults} adults one stop or fewer`)}&curr=ILS&hl=he` },
    { label: 'Skyscanner', url: `https://www.skyscanner.co.il/transport/flights/${o.toLowerCase()}/${d.toLowerCase()}/${yymmdd(depart)}/${yymmdd(ret)}/?adultsv2=${adults}&cabinclass=economy&stops=!twoPlusStops&currency=ILS` },
    { label: 'Kayak', url: `https://www.kayak.com/flights/${o}-${d}/${depart}/${ret}/${adults}adults?sort=price_a&fs=stops=-2` },
    { label: 'Momondo', url: `https://www.momondo.com/flight-search/${o}-${d}/${depart}/${ret}/${adults}adults?sort=price_a&fs=stops=-2` },
    { label: 'Aviasales', url: `https://www.aviasales.com/search/${o}${depart.slice(8, 10)}${depart.slice(5, 7)}${d}${ret.slice(8, 10)}${ret.slice(5, 7)}${adults}` },
  ];
}

export function airlineLinks(codes) {
  return [...new Set(codes)].filter((c) => AIRLINES[c]).map((c) => ({ label: `אתר ${AIRLINES[c].name}`, url: AIRLINES[c].url, airline: c }));
}
