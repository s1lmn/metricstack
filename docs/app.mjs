import {EVENTS, SOURCES, CAMPAIGNS, PRODUCTS, EVENT_LIMIT, item, cartItems, total, validSource, normalize, recoverEvents, admit, analyze, campaignFromParams} from './model.mjs';
import {preview} from './adapters.mjs';
import transportConfig from './transport-config.mjs';
import {createTransport} from './transports.mjs';

const root=document.querySelector('#main');
const STATUS=document.querySelector('#live');
const storageKey='metricstack-local-v1';
const read=()=>{try{return JSON.parse(sessionStorage.getItem(storageKey))||{}}catch{return {}}};
let cache=read(), storageError=false;
const consentValues=['pending','granted','denied'];
let consent=consentValues.includes(cache.consent)?cache.consent:'pending';
let events=consent==='granted'?recoverEvents(cache.events):[];
let cart=Object.fromEntries(cartItems(cache.cart).map(e=>[e.sku,e.quantity]));
const storedOrder=normalize({name:'purchase',at:0,session:'receipt',id:'receipt',...cache.lastOrder});
let lastOrder=storedOrder?{order:storedOrder.order,items:storedOrder.items}:null;
let refunded=Boolean(lastOrder && cache.refunded===true);
let session=typeof cache.session==='string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(cache.session)?cache.session:uid();
const initialCampaign=campaignFromParams(new URLSearchParams(location.search));
let campaign=location.search?initialCampaign:validSource(cache.campaign);
let visit=events.find(e=>e.name==='visit_start' && e.session===session);
if(visit && visit.source!==campaign){ session=uid(); cart={}; visit=null; }
let page='store', choice='lamp', sourceFilter='all', eventFilter='all', activeEvent='', destination='ga4';
const captureLimit=`Достигнут лимит ${EVENT_LIMIT} событий. Магазин работает, но новые действия не попадают в аналитику. Очистите события для нового прогона.`;
let message='', payError=false, duplicateNotice='', captureStatus=events.length>=EVENT_LIMIT?captureLimit:'';
let purchaseDraft=null, externalMessage='';
const transport=createTransport(transportConfig,{onStatus:()=>queueMicrotask(()=>{
  const key=document.activeElement?.dataset?.key||document.activeElement?.id;
  render(key);
})});
if(transport.vendors.length) document.querySelector('.scope')?.lastChild?.replaceWith(' Тестовое окружение');
const externalVendors={ga4:'Google Analytics 4',gtm:'контейнер Google Tag Manager',metrica:'Яндекс Метрика'};
const sdkLabels={loading:'загружается',loaded:'скрипт загружен, приём не подтверждён',failed:'не загрузился или сбой вызова'};

const rubles=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const time=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const pct=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const currency=x=>x===null?'—':rubles.format(x/100);
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const labels={
 visit_start:'Вход',view_item:'Карточка товара',add_to_cart:'Добавление',remove_from_cart:'Удаление',begin_checkout:'Оформление',purchase:'Покупка',refund:'Возврат',payment_failed:'Сбой оплаты',
};
const descriptions={
 lamp:'Тёплый круг света на столе. Матовый плафон и стальное основание.',
 notebook:'Тетрадь A5 с разлиновкой для заметок и схем. 96 листов.',
 mug:'Керамическая кружка 280 мл с рельефным краем и матовой глазурью.',
};
function uid(){return typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')}
function save(){
  try {
    sessionStorage.setItem(storageKey,JSON.stringify({consent,
      ...(consent==='granted'?{events,session,campaign}:{}),
      cart,lastOrder,refunded}));
    storageError=false;
  }catch{storageError=true}
}
function eventDraft(name, items=[], order) {return {session,id:uid(),name,at:Date.now(),source:campaign,items,order}}
function addEvent(draft) {
  if (consent!=='granted') return 'untracked';
  const next=admit(events,draft);
  events=next.events;
  if (next.code==='accepted') transport.send(next.event);
  if (next.code==='full' || events.length>=EVENT_LIMIT) captureStatus=captureLimit;
  save();
  return next.code;
}
function ensureVisit(){if (consent==='granted' && !events.some(e=>e.session===session && e.name==='visit_start')) addEvent(eventDraft('visit_start'))}
function log(name,items,order){
  ensureVisit();
  return addEvent(eventDraft(name,items,order));
}
function changePage(next,scroll=true) {
  page=next;
  render();
  if (scroll) { window.scrollTo({top:0}); root.querySelector('h1')?.focus(); }
}
function say(value){STATUS.textContent=value}
function changeQty(sku,delta){
  if (!Object.hasOwn(PRODUCTS,sku)) return;
  const before=cart[sku]||0;
  if (before+delta<0 || before+delta>9) return;
  if(before+delta===0) delete cart[sku]; else cart[sku]=before+delta;
  purchaseDraft=null;
  log(delta>0?'add_to_cart':'remove_from_cart',[item(sku)]);
  message=delta>0?`В корзине: ${PRODUCTS[sku].name}, ${cart[sku]} шт.`:`Количество изменено: ${PRODUCTS[sku].name}.`;
  save();
}
function chooseConsent(value){
  const stopped=value==='denied' && transport.stop();
  if(value==='denied'){
    events=[]; session=uid(); captureStatus=''; duplicateNotice=''; activeEvent=''; sourceFilter='all'; eventFilter='all';
  }
  consent=value; ensureVisit(); save();
  say(value==='granted'?'Локальная аналитика включена.':'Локальная аналитика отключена, события удалены.');
  if(stopped) location.reload();
}
function newSession(newCampaign) {
  session=uid(); campaign=newCampaign; cart={}; purchaseDraft=null; payError=false;
  const nextUrl=new URL(location.href);
  for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id']) nextUrl.searchParams.delete(key);
  if(newCampaign!=='direct') {
    const s=SOURCES[newCampaign];
    ['source','medium','campaign'].forEach(key=>nextUrl.searchParams.set(`utm_${key}`,s[key]));
  }
  try{history.replaceState(null,'',nextUrl)}catch{}
  ensureVisit();
  save(); message=`Начат новый визит: ${SOURCES[campaign].label}.`;
}
function clearAnalytics() {
  events=[];session=uid();captureStatus='';duplicateNotice='';activeEvent='';sourceFilter='all';eventFilter='all';ensureVisit();save();
  say('Журнал очищен. Начат новый визит при включённой аналитике.');
}
function pay(){
  if(!purchaseDraft || lastOrder?.order===purchaseDraft.order) return;
  lastOrder={order:purchaseDraft.order,items:purchaseDraft.items}; refunded=false; payError=false;
  log('purchase',lastOrder.items,lastOrder.order); cart={}; save(); message='';
  changePage('receipt');
}
function refund(){
  if(!lastOrder || refunded) return;
  refunded=true; save();
  const result=log('refund',lastOrder.items,lastOrder.order);
  message=result==='no-order'?'Заказ возвращён в демо. В текущем журнале нет события этой покупки, поэтому аналитика не записала возврат.':'Демо-возврат выполнен полностью.';
  changePage('receipt',false); say(message);
}
function download() {
  if (!events.length) return;
  const blob=new Blob([JSON.stringify({schema:'metricstack-local-v1',currency:'RUB',centUnit:'kopeck',events},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download='metricstack-events.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function button(label, type, opts={}) {
  const {primary=false,tight=false,value,key,disabled=false,danger=false}=opts;
  return `<button type="button" class="btn${primary?' btn-primary':''}${tight?' btn-tight':''}${danger?' btn-danger':''}" data-do="${type}"${value!==undefined?` data-value="${esc(value)}"`:''}${key?` data-key="${key}"`:''}${disabled?' disabled':''}>${esc(label)}</button>`;
}
const pick=(label,id,opts,value)=>`<div class="field"><label for="${id}">${label}</label><select id="${id}">${opts.map(([key,text])=>`<option value="${esc(key)}"${key===value?' selected':''}>${esc(text)}</option>`).join('')}</select></div>`;
const statusBox=(m,error=false)=>m?`<p class="state${error?' error':''}" ${error?'role="alert"':''}>${esc(m)}</p>`:'';
const hero=(title,body)=>`<div class="section-top"><div><span class="eyebrow">Бюро Смена / тестовый заказ</span><h1 class="data-title" tabindex="-1">${title}</h1><p class="small">${body}</p></div></div>`;
function privacy() {
  const headline=consent==='granted'?'Запись событий включена':consent==='denied'?'Запись событий отключена':'Разрешить локальную аналитику?';
  return `<section class="notice" aria-label="Настройки приватности"><div><strong>${headline}</strong><p class="small">${consent==='granted'?'В этой вкладке. Отключение стирает локальную историю.':'Без записи тоже можно пройти покупку. Внешняя отправка по умолчанию выключена.'}</p></div><div class="actions">${consent==='granted'?button('Отключить и удалить события','deny',{tight:true,key:'privacy'}):button('Включить аналитику','grant',{primary:true,tight:true,key:'privacy'})}${consent==='pending'?button('Без аналитики','deny',{tight:true,key:'privacy-deny'}):''}</div></section>`;
}
function testTransmission(){
  if(!transport.vendors.length) return '';
  const vendors=transport.vendors.map(v=>externalVendors[v]).join(' и ');
  const info=transport.vendors.map(v=>transport.status()[v]).some(Boolean) ? transport.vendors.map(v=>externalVendors[v] + ': ' + (sdkLabels[transport.status()[v]]||'ожидание')).join(' · ') : '';
  return `<section class="notice" aria-label="Внешняя отправка для тестового окружения"><div>
    <strong>Тестовая отправка во внешние системы</strong>
    <p class="small">Получатели: ${vendors}. Только новые события после отдельного включения; скрипты могут использовать cookies. После перезагрузки отправка выключена.</p>
    ${info?`<p class="small" role="status">${esc(info)}</p>`:''}
    ${externalMessage?`<p class="small" role="alert">${esc(externalMessage)}</p>`:''}
  </div><div class="actions">
    ${transport.active?button('Остановить внешнюю отправку','external-stop',{tight:true,key:'external-consent'}):button('Разрешить внешнюю отправку','external-start',{tight:true,key:'external-consent',disabled:consent!=='granted'})}
  </div></section>`;
}
const cartQty=()=>Object.values(cart).reduce((a,b)=>a+b,0);
const cartButton=()=>button(`Корзина · ${cartQty()}`,'cart',{primary:true,key:'cart'});
const showImg=(sku)=>`<img src="./illustrations/${sku}.svg" alt="" width="640" height="410">`;
function store(){
  return `
    <section class="hero"><div class="hero-copy"><span class="eyebrow">Демо-магазин / Бюро Смена</span><h1 class="display" tabindex="-1">Место для работы и тишины</h1><p>Три вещи для рабочего стола и целая витрина для экспериментов с данными.</p><div class="actions">${button('Как считаются продажи →','dashboard',{key:'hero-dash'})}</div></div><img src="./illustrations/desk.svg" alt="" width="530" height="245"></section>
    <section class="program" aria-label="Тестирование источника трафика"><div><strong>Тестовая кампания</strong><p class="small">Смена источника начинает новый визит и очищает корзину. Журнал остаётся.</p></div>${pick('Источник нового визита','campaign',([...CAMPAIGNS,...(campaign==='unknown'?['unknown']:[])]).map(s=>[s,SOURCES[s].label]),campaign)}</section>
    <section aria-labelledby="catalog"><div class="section-top"><div><span class="eyebrow">Небольшая коллекция</span><h2 id="catalog">Рабочий стол</h2></div>${cartButton()}</div>
    ${statusBox(message)}
    <div class="cards">${Object.entries(PRODUCTS).map(([sku,p])=>`<article class="product">${showImg(sku)}<div class="product-body"><span class="eyebrow">${p.category}</span><h3>${p.name}</h3><div class="actions"><strong class="money">${currency(p.price)}</strong>${button('Подробнее','product',{value:sku,tight:true,key:`product-${sku}`})}</div></div></article>`).join('')}</div></section>`;
}
function product(){
  const p=PRODUCTS[choice];
  return `<div class="actions">${button('← В каталог','store')}${cartButton()}</div><article class="detail">${showImg(choice)}<div class="detail-copy"><span class="eyebrow">${p.category} / Бюро Смена</span><h1 tabindex="-1">${p.name}</h1><p>${descriptions[choice]}</p><strong class="money">${currency(p.price)}</strong><div class="actions">${button('В корзину','add',{value:choice,primary:true,disabled:cart[choice]===9,key:'add-product'})}</div>${statusBox(message)}</div></article>`;
}
function cartPage(){
  const lines=cartItems(cart);
  return `<div class="actions">${button('← В каталог','store')}</div><section class="panel commerce">${hero('Корзина','Это демонстрация. Реальные адреса и платежи не нужны.')}
  ${lines.length?`<div>${lines.map(e=>`<div class="commerce-row"><div><strong>${e.name}</strong><p class="small">${currency(e.price)} · за единицу</p></div><div class="actions"><span aria-label="Количество">${e.quantity} шт.</span>${button('Убрать 1','remove',{tight:true,value:e.sku,key:`remove-${e.sku}`})}${button('Добавить 1','add',{tight:true,value:e.sku,key:`add-${e.sku}`,disabled:e.quantity===9})}</div></div>`).join('')}</div><div class="commerce-total"><strong>К оплате: ${currency(total(lines))}</strong>${button('К оформлению','begin',{primary:true})}</div>`:'<div class="state">Корзина пуста. Добавьте товар из каталога.</div>'}</section>`;
}
function checkout(){
  return `<div class="actions">${button('← В корзину','cart')}</div><section class="panel commerce">
  ${hero('Оформление заказа','На этом шаге отправляется цель начала оформления. Оплата ниже тестовая.')}
  ${purchaseDraft.items.map(e=>`<div class="commerce-row"><strong>${e.name} × ${e.quantity}</strong><span class="money">${currency(e.price*e.quantity)}</span></div>`).join('')}
  <div class="commerce-total"><strong>Итого: ${currency(total(purchaseDraft.items))}</strong></div>
  ${statusBox(payError?'Тестовый сбой оплаты. Заказ ещё не оплачен. Можно повторить.':'',true)}
  <div class="actions">${button('Оплатить в демо','pay',{primary:true})}${button('Имитировать сбой оплаты','fail',{key:'test-fail'})}</div></section>`;
}
function receipt(){
  return lastOrder?`<div class="actions">${button('← В каталог','store')}</div><section class="panel commerce">
  ${hero(refunded?'Демо-заказ возвращён':'Демо-заказ оплачен',transport.active?'Деньги не списаны. Приём событий внешней системой не подтверждён.':'Деньги не списаны: это тестовый заказ.')}
  <div class="commerce-row"><div><strong>Сумма заказа</strong><p class="small mono">${esc(lastOrder.order)}</p></div><strong class="money">${currency(total(lastOrder.items))}</strong></div>
  ${statusBox(message)}
  <div class="actions">${button('Посмотреть аналитику','dashboard',{primary:true})}${button('Полный демо-возврат','refund',{disabled:refunded,key:'test-refund'})}</div></section>`:'';
}
function dashboard(){
  const a=analyze(events,sourceFilter);
  const list=events.filter(e=>(sourceFilter==='all'||e.source===sourceFilter) && (eventFilter==='all'||e.name===eventFilter)).toReversed();
  const chosen=list.find(e=>e.id===activeEvent)||list[0];
  const options=[['all','Все источники'],...Object.entries(SOURCES).map(([k,s])=>[k,s.label])];
  const selectedPayload=preview(chosen,destination);
  return `
  <div class="dash-head"><div><span class="eyebrow">MetricStack / рабочее пространство</span><h1 class="data-title" tabindex="-1">Аналитика магазина</h1><p class="small">Данные этой вкладки, сгенерированные вашими действиями. Нет начальной выборки.</p></div>${pick('Срез по источнику','source',options,sourceFilter)}</div>
  <div class="kpis">
    ${kpi('Визиты',a.visits,'Когда запись была включена','visits')}${kpi('Оплаченные заказы',a.paid,'Уникальные ID, до возвратов','paid')}${kpi('Выручка за вычетом возвратов',currency(a.net),'Демо, без налога и доставки','revenue')}${kpi('Конверсия полной воронки',a.conversion===null?'—':pct.format(a.conversion),'Визиты, прошедшие все 5 шагов','conversion')}
  </div>
  <div class="dash-grid">
    <section class="panel"><div class="section-top"><div><span class="eyebrow">Шаги по порядку</span><h2>Воронка визитов</h2></div></div>
    <ol class="funnel">${a.funnel.map(f=>`<li><span>${labels[f.name]}</span><meter aria-label="${labels[f.name]}" min="0" max="${a.visits||1}" value="${f.count}"></meter><span class="count">${f.count} · ${a.visits?pct.format(f.count/a.visits):'—'}</span></li>`).join('')}</ol></section>
    <section class="panel"><div><span class="eyebrow">Денежный след</span><h2>Покупки и цели</h2></div><dl class="metrics">
      <div><dt>Валовая выручка</dt><dd>${currency(a.gross)}</dd></div><div><dt>Средний чек до возвратов</dt><dd>${currency(a.aov)}</dd></div><div><dt>Возвраты · сумма</dt><dd>${a.refunds} · ${currency(a.refundAmount)}</dd></div><div><dt>Начала оформления</dt><dd>${a.checkoutGoals}</dd></div><div><dt>Сбои оплаты</dt><dd>${a.failures}</dd></div>
    </dl></section>
  </div>
  <section class="panel grid-panel"><span class="eyebrow">Номенклатура</span><h2>Товары в покупках</h2>
  ${a.items.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Показатели по товарам"><table><thead><tr><th scope="col">Товар</th><th scope="col">Куплено, шт.</th><th scope="col">Возвращено, шт.</th><th scope="col">После возвратов</th></tr></thead><tbody>${a.items.map(x=>`<tr><th scope="row">${x.name}</th><td>${x.purchased}</td><td>${x.returned}</td><td>${currency(x.net)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="small">Пока нет оплаченных товаров в выбранном срезе.</p>'}</section>
  <section class="panel"><div class="section-top"><div><span class="eyebrow">Отладка сбора</span><h2>Журнал и адаптеры</h2><p class="small">${events.length} / ${EVENT_LIMIT} записей в журнале. Здесь показан предварительный формат события. Приём внешними системами не подтверждается.</p></div>
  <div class="actions">${button('Скачать JSON','export',{tight:true,disabled:!events.length})}${button('Очистить события','clear',{tight:true,disabled:!events.length,danger:true,key:'clear-log'})}</div></div>
  ${statusBox(duplicateNotice)}${a.paid && consent==='granted'?button('Повторить событие покупки','replay',{tight:true,key:'replay'}):''}
  <div class="inspector"><div><div class="log-controls">${pick('Тип события','event-type',[['all','Все события'],...EVENTS.map(e=>[e,labels[e]])],eventFilter)}</div>
  ${list.length?`<div class="table-wrap" tabindex="0" role="region" aria-label="Журнал событий"><table><thead><tr><th scope="col">Время</th><th scope="col">Событие</th><th scope="col">Источник</th></tr></thead><tbody>${list.map(e=>`<tr><td class="mono">${time.format(e.at)}</td><td><button class="btn btn-tight" type="button" data-do="select-event" data-value="${esc(e.id)}" data-key="entry-${esc(e.id)}" aria-pressed="${e.id===chosen?.id?'true':'false'}">${labels[e.name]}</button></td><td>${SOURCES[e.source].label}</td></tr>`).join('')}</tbody></table></div>`:'<p class="state">Событий пока нет. Включите запись и пройдите витрину.</p>'}</div>
  <div>${pick('Формат просмотра','destination',[['ga4','Google Analytics 4'],['metrica','Яндекс Метрика'],['gtm','Google Tag Manager'],['local','Локальное событие']],destination)}
  <p class="small">${chosen?`Выбрано: <code>${chosen.name}</code>`:'Выберите запись из журнала.'}</p>
  <pre aria-label="Просмотр структуры события">${esc(chosen ? (destination==='local'?JSON.stringify(chosen,null,2):selectedPayload?JSON.stringify(selectedPayload,null,2):'Для этого события нет маппинга в выбранном адаптере.') : 'Нет записи для просмотра.')}</pre></div></div></section>
  <details class="method"><summary>Как считаются метрики и что хранится</summary><p>Визит начинается только после согласия, выбора тестовой кампании или нажатия «Начать новый визит». Воронка требует порядок: вход → просмотр → добавление → оформление → покупка. Оплаченных заказов может быть больше, чем визитов в последнем шаге. Возврат уменьшает выручку, но не удаляет факт покупки.</p><p>Распознаются только три предопределённые комбинации «источник / канал / кампания». Произвольные значения UTM не сохраняются. Журнал целиком живёт в пределах вкладки. Отправка новых событий возможна только в отдельной тестовой сборке после дополнительного согласия.</p></details>
  <div class="actions">${button('Начать новый визит','new-visit',{tight:true,key:'test-visit'})}${lastOrder?button('Открыть последний демо-заказ','receipt',{tight:true}):''}</div>`;
}
const kpi=(title,val,label,id)=>`<article class="kpi"><p>${title}</p><strong data-testid="${id}">${val}</strong><small>${label}</small></article>`;
function render(keep){
  document.querySelectorAll('nav button').forEach(el=>{
    if(el.id===(page==='dashboard'?'nav-dash':'nav-store')) el.setAttribute('aria-current','page');
    else el.removeAttribute('aria-current');
  });
  const result={store,product,cart:cartPage,checkout,receipt,dashboard}[page]();
  root.innerHTML=privacy()+testTransmission()+statusBox(captureStatus,true)+
    statusBox(storageError?'Хранилище вкладки недоступно. Демо работает до перезагрузки.':'',true)+result;
  if(keep){
    const restored=root.querySelector(`[data-key="${CSS.escape(keep)}"],#${CSS.escape(keep)}`);
    if(restored && !restored.disabled) restored.focus({preventScroll:true});
  }
}
document.addEventListener('click',e=>{
  const action=e.target.closest('button[data-do]');
  if(!action) return;
  const {do:name,value,key}=action.dataset;
  switch(name){
    case 'store': message='';changePage('store');break;
    case 'dashboard':changePage('dashboard');break;
    case 'grant':chooseConsent('granted');render('privacy');break;
    case 'deny':chooseConsent('denied');render('privacy');break;
    case 'external-start':
      if(consent!=='granted') break;
      externalMessage=transport.start(campaign)?'':'Не удалось начать: проверьте изолированное окружение и перезагрузите страницу.';
      render(key);break;
    case 'external-stop':
      if (transport.stop()) location.reload();
      break;
    case 'product':
      if (!Object.hasOwn(PRODUCTS,value)) return;
      choice=value;message='';log('view_item',[item(choice)]);changePage('product');break;
    case 'cart':changePage('cart');break;
    case 'add':changeQty(value,1);render(key);say(message);break;
    case 'remove':changeQty(value,-1);render(key);say(message);break;
    case 'begin':
      if(!cartItems(cart).length) return;
      purchaseDraft ??= eventDraft('purchase',cartItems(cart),uid());
      payError=false;log('begin_checkout',purchaseDraft.items);changePage('checkout');break;
    case 'fail':
      payError=true;log('payment_failed',purchaseDraft.items);render(key);break;
    case 'pay': pay();break;
    case 'refund':refund();break;
    case 'receipt':message='';changePage('receipt');break;
    case 'export':download();break;
    case 'clear':clearAnalytics();render();root.querySelector('h1')?.focus();break;
    case 'replay': {
      const paid=events.findLast(event=>event.name==='purchase'&&(sourceFilter==='all'||event.source===sourceFilter));
      if(!paid) return;
      const code=addEvent({...paid,id:uid()});
      duplicateNotice=code==='duplicate'?'Повтор покупки отклонён по ID заказа. Метрики не изменились.':'Повтор не записан.';
      render(key);say(duplicateNotice);break;
    }
    case 'select-event':activeEvent=value;render(key);break;
    case 'new-visit':newSession(campaign);changePage('store');say(message);break;
  }
});
root.addEventListener('change',e=>{
  const {id,value}=e.target;
  switch(id){
    case 'campaign':
      if(!CAMPAIGNS.includes(value)) return;
      newSession(value);render(id);say(message);return;
    case 'source':sourceFilter=value;break;
    case 'event-type':eventFilter=value;break;
    case 'destination':destination=value;break;
    default:return;
  }
  render(id);
});
ensureVisit();save();render();
