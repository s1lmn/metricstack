export const EVENTS = Object.freeze(['visit_start','view_item','add_to_cart','remove_from_cart','begin_checkout','payment_failed','purchase','refund']);
export const STEPS = Object.freeze(['visit_start','view_item','add_to_cart','begin_checkout','purchase']);
export const SOURCES = Object.freeze({
  direct: Object.freeze({label:'Прямой вход', source:'(direct)', medium:'(none)', campaign:'(none)'}),
  telegram: Object.freeze({label:'Telegram', source:'telegram', medium:'social', campaign:'winter'}),
  search: Object.freeze({label:'Яндекс Поиск', source:'yandex', medium:'cpc', campaign:'desk'}),
  newsletter: Object.freeze({label:'Рассылка', source:'newsletter', medium:'email', campaign:'studio'}),
  unknown: Object.freeze({label:'Неизвестная метка', source:'(unknown)', medium:'(unknown)', campaign:'(unknown)'}),
});
export const PRODUCTS = Object.freeze({
  lamp: Object.freeze({name:'Лампа Точка', category:'Свет', price: 249000}),
  notebook: Object.freeze({name:'Блокнот Поля', category:'Бумага', price: 79000}),
  mug: Object.freeze({name:'Кружка Контур', category:'Керамика', price: 119000}),
});
export const EVENT_LIMIT = 400;
const cartLine = ({sku, quantity}) => ({sku, quantity, ...PRODUCTS[sku]});
export const item = (sku, quantity=1) => cartLine({sku, quantity});
export const total = lines => lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
export const validSource = source => Object.hasOwn(SOURCES, source) ? source : 'direct';
export const CAMPAIGNS=Object.freeze(['direct','telegram','search','newsletter']);
export const campaignFromParams = params => CAMPAIGNS.filter(s=>s!=='direct').find(s=>{
  const c=SOURCES[s];
  return params.get('utm_source')===c.source && params.get('utm_medium')===c.medium && params.get('utm_campaign')===c.campaign;
}) || (['utm_source','utm_medium','utm_campaign'].some(key=>params.has(key)) ? 'unknown' : 'direct');
const validId = x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x);
export const cartItems = cart => Object.entries(cart ?? {}).filter(([sku,q]) =>
  Object.hasOwn(PRODUCTS,sku) && Number.isInteger(q) && q > 0 && q <= 9
).map(([sku, quantity]) => item(sku, quantity));
export const transactionEvents = ['purchase','refund'];
export function normalize(raw) {
  if (!raw || !EVENTS.includes(raw.name) || !validId(raw.id) || !validId(raw.session) ||
      !Number.isSafeInteger(raw.at) || raw.at < 0 || raw.at > 8640000000000000) return null;
  const name=raw.name;
  const candidates = Array.isArray(raw.items) ? raw.items : [];
  if (candidates.length > Object.keys(PRODUCTS).length ||
      candidates.some(line => !line || !Object.hasOwn(PRODUCTS,line.sku) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 9) ||
      new Set(candidates.map(line=>line.sku)).size!==candidates.length) return null;
  const items = name==='visit_start' ? [] : candidates.map(cartLine);
  if (name!=='visit_start' && !items.length) return null;
  if (transactionEvents.includes(name) && !validId(raw.order)) return null;
  return {id:raw.id, name, at:raw.at, session:raw.session, source:validSource(raw.source), items,
    ...(transactionEvents.includes(name) ? {order:raw.order} : {})};
}
export function admit(events, candidate) {
  let event=normalize(candidate);
  if (!event) return {events, code:'invalid'};
  if (events.some(e=>e.id===event.id)) return {events,code:'duplicate'};
  const visit=events.find(e=>e.name==='visit_start' && e.session===event.session);
  if (event.name==='visit_start' && visit) return {events,code:'duplicate'};
  if (event.name!=='visit_start' && !visit) return {events,code:'no-visit'};
  if (visit) event={...event,source:visit.source};
  if (transactionEvents.includes(event.name) && events.some(e=>e.name===event.name && e.order===event.order))
    return {events,code:'duplicate'};
  if (event.name==='refund') {
    const paid=events.find(e=>e.name==='purchase' && e.order===event.order);
    if (!paid) return {events,code:'no-order'};
    event={...event,items:paid.items,source:paid.source};
  }
  if (events.length>=EVENT_LIMIT) return {events,code:'full'};
  return {events:[...events,event],code:'accepted',event};
}
export function recoverEvents(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0,EVENT_LIMIT).reduce((events,e)=>admit(events,e).events,[]);
}
export function analyze(events, source='all') {
  const view=source==='all' ? events : events.filter(e=>e.source===source);
  const sessions=new Map(), paid=[], itemRows=new Map();
  let gross=0, refunds=0, refundAmount=0, checkoutGoals=0, failures=0;
  for (const e of view) {
    if (e.name==='begin_checkout') checkoutGoals++;
    if (e.name==='payment_failed') failures++;
    if (e.name==='purchase') { gross+=total(e.items); paid.push(e); }
    if (e.name==='refund') { refundAmount+=total(e.items); refunds++; }
    if (e.name==='purchase' || e.name==='refund') {
      for (const line of e.items) {
        const row=itemRows.get(line.sku)||{sku:line.sku,name:line.name,purchased:0,returned:0,net:0};
        row[e.name==='purchase'?'purchased':'returned']+=line.quantity;
        row.net+=line.price*line.quantity*(e.name==='purchase'?1:-1);
        itemRows.set(line.sku,row);
      }
    }
    const index=sessions.get(e.session)??0;
    if (e.name===STEPS[index]) sessions.set(e.session,index+1);
  }
  const funnel=STEPS.map((name,i)=>({name, count:[...sessions.values()].filter(n=>n>i).length}));
  return {count:view.length, visits:funnel[0].count, paid:paid.length, gross, refunds, refundAmount,
    net:gross-refundAmount, aov:paid.length ? gross/paid.length : null, checkoutGoals, failures, funnel,
    conversion:funnel[0].count?funnel.at(-1).count/funnel[0].count:null,
    items:[...itemRows.values()].sort((a,b)=>b.net-a.net || a.sku.localeCompare(b.sku))};
}
