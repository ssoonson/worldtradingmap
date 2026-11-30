import fs from 'fs';
import * as topo from 'topojson-client';
import * as d3 from 'd3-geo';
import { geoMiller } from 'd3-geo-projection';
import countries from 'i18n-iso-countries';
const DN = new Intl.DisplayNames(['ko'], { type: 'region' });
const t110 = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-110m.json'));
const t50 = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-50m.json'));
const f110 = topo.feature(t110, t110.objects.countries).features;
const f50 = topo.feature(t50, t50.objects.countries).features;

const W = 1000, TOP = 84, BOT = -57, CENTER = 150;
const proj = geoMiller().rotate([-CENTER, 0]).scale(W / (2 * Math.PI)).translate([W / 2, 0]);
const yTop = proj([CENTER, TOP])[1];
proj.translate([W / 2, -yTop]);
const H = Math.round(proj([CENTER, BOT])[1]);
proj.clipExtent([[0, 0], [W, H]]);
const path = d3.geoPath(proj).digits(1);

const keyOf = f => {
  const n = f.properties.name;
  if (n === 'Kosovo') return 'XK';
  if (n === 'Somaliland') return 'SO';
  if (n === 'N. Cyprus') return 'CY';
  if (!f.id) return null;
  return countries.numericToAlpha2(f.id) || null;
};
const SKIP = new Set(['AQ', 'TF', 'HM', 'GS', 'IO', 'UM']);
const NAME_FIX = { HK: '홍콩', MO: '마카오', CD: '콩고민주공화국', CG: '콩고', ZA: '남아프리카공화국', PS: '팔레스타인', VA: '바티칸', XK: '코소보', AU: '호주', CF: '중앙아프리카공화국', GQ: '적도기니' };
const ALIAS = { KR: ['한국', '남한', '코리아'], KP: ['조선'], US: ['미합중국', '아메리카', 'USA'], GB: ['잉글랜드', '영국', 'UK'], TR: ['터키'], ZA: ['남아공'], AE: ['UAE', '두바이'], CN: ['중화인민공화국'], JP: ['니혼'], VN: ['월남'], NL: ['홀란드'], DE: ['도이칠란트'], RU: ['러시아연방'], CD: ['콩고-킨샤사'], CG: ['콩고-브라자빌'], CZ: ['체코공화국'], TW: ['타이완'], TH: ['타이'], IN: ['인디아'], AU: ['오스트레일리아', '호주'], SA: ['사우디'], NZ: ['뉴질랜드'], PH: ['필리핀'], MM: ['버마'], CI: ['아이보리코스트'], SZ: ['스와질란드'], MK: ['마케도니아'] };
const POINT_FIX = { US: [-98, 39], RU: [92, 62], ID: [113, -1], CA: [-103, 57], NO: [9, 61], FR: [2.5, 46.6], NZ: [173, -41.5], CL: [-71, -33], MY: [102, 4], JP: [138.5, 36.5], GB: [-1.8, 52.8], IT: [12.5, 42.8], HR: [16, 45.4], VN: [106, 15], PH: [122, 12.5], DK: [9.2, 56], GR: [22, 39.5], KR: [127.8, 36.4], CN: [104, 34], IN: [79, 22], BR: [-51, -10], AR: [-64, -34], MX: [-102, 23.5], AU: [134, -25], ES: [-3.6, 40.2], PT: [-8, 39.6], SE: [15, 61], FI: [26, 63], EG: [30, 26.5], TR: [34, 39] };

const R = n => Math.round(n * 10) / 10;
const shapes = [];
const shapeKeys = new Set();
for (const f of f110) {
  const k = keyOf(f);
  if (!k || SKIP.has(k)) continue;
  const d = path(f);
  if (!d) continue;
  shapes.push([k, d]);
  shapeKeys.add(k);
}
const info = {};
const seen = new Set();
for (const f of f50) {
  const k = keyOf(f);
  if (!k || SKIP.has(k) || seen.has(k)) continue;
  if (['Somaliland', 'N. Cyprus', 'Ashmore and Cartier Is.'].includes(f.properties.name)) continue;
  seen.add(k);
  let ll = POINT_FIX[k];
  if (!ll) {
    let best = null, ba = -1;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const p of polys) { const g = { type: 'Polygon', coordinates: p }; const a = d3.geoArea(g); if (a > ba) { ba = a; best = g; } }
    ll = d3.geoCentroid(best);
  }
  const p = proj(ll);
  if (!p) continue;
  info[k] = { n: NAME_FIX[k] || DN.of(k), e: f.properties.name, x: R(p[0]), y: R(p[1]), ...(shapeKeys.has(k) ? {} : { dot: 1 }), ...(ALIAS[k] ? { a: ALIAS[k] } : {}) };
}
const out = { w: W, h: H, center: CENTER, eq: R(proj([CENTER, 0])[1]), shapes, info };
fs.writeFileSync(new URL('./world.json', import.meta.url), JSON.stringify(out));
console.log('H', H, 'shapes', shapes.length, 'info', Object.keys(info).length, 'bytes', fs.statSync('world.json').size);
console.log(['KR','US','RU','SG','HK','DE','BR','ID','FR'].map(k=>k+JSON.stringify(info[k])).join('\n'));
