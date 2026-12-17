import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,admit,normalize,recoverEvents,cartItems,item,total,campaignFromParams,EVENT_LIMIT} from '../docs/model.mjs';
import {preview} from '../docs/adapters.mjs';

let n=0;
const e=(name,patch={})=>({id:`ev-${++n}`,session:'visit-one',at:n,name,source:'telegram',items:name==='visit_start'?[]:[item('lamp')],...patch});
const stack=(...rows)=>rows.reduce((state,entry)=>admit(state,entry).events,[]);
test('URL tags use an allowlist; naked URL is direct, arbitrary values are unknown',()=>{
  assert.equal(campaignFromParams(new URLSearchParams()),'direct');
  assert.equal(campaignFromParams(new URLSearchParams('utm_source=telegram&utm_medium=social&utm_campaign=winter')),'telegram');
  assert.equal(campaignFromParams(new URLSearchParams('utm_source=customer-42&utm_campaign=do-not-store')),'unknown');
});
test('checkout arithmetic uses integer kopecks, rejects unknown SKU and caps item quantity',()=>{
  const cart={lamp:1,notebook:2,mug:10,other:1};
  assert.equal(total(cartItems(cart)),407000);
  assert.equal(normalize(e('purchase',{order:'order-1',items:[{sku:'lamp',quantity:1,price:1,contact:'not persisted'}]})).items[0].price,249000);
  assert.equal(normalize(e('purchase',{order:'order-1',items:[{sku:'bad',quantity:1}]})),null);
});
test('gate requires a recorded visit and strips unrelated metadata',()=>{
  assert.equal(admit([],e('view_item')).code,'no-visit');
  const logged=admit(stack(e('visit_start')),e('view_item',{email:'untracked',source:'newsletter'}));
  assert.equal(logged.code,'accepted');
  assert.equal(logged.event.source,'telegram');
  assert.ok(!Object.hasOwn(logged.event,'email'));
});
test('purchase dedup rejects retries with either existing event id or a fresh event id',()=>{
  const paid=e('purchase',{order:'order-1'});
  const logged=stack(e('visit_start'),paid);
  assert.equal(admit(logged,paid).code,'duplicate');
  assert.equal(admit(logged,e('purchase',{order:'order-1'})).code,'duplicate');
  assert.equal(analyze(logged).paid,1);
});
test('only one full refund, credits exact paid amount and original campaign regardless of current visit',()=>{
  const order='order-1';
  const base=stack(e('visit_start'),e('purchase',{order}),e('visit_start',{session:'visit-two',source:'search'}));
  assert.equal(admit(base,e('refund',{order:'missing'})).code,'no-order');
  const candidate=e('refund',{session:'visit-two',source:'search',items:[item('notebook')],order});
  const result=admit(base,candidate);
  assert.equal(result.event.source,'telegram');
  assert.equal(result.event.items[0].sku,'lamp');
  assert.equal(analyze(result.events,'telegram').net,0);
  assert.equal(analyze(result.events,'search').refunds,0);
  assert.equal(admit(result.events,{...candidate,id:'new-id'}).code,'duplicate');
});
test('only ordered stage transitions contribute to conversions; KPIs include all accepted purchases',()=>{
  const sessions=stack(e('visit_start'),e('begin_checkout'),e('view_item'),e('add_to_cart'),e('purchase',{order:'skipped-checkout'}),
    e('begin_checkout'),e('purchase',{order:'ordered'}),
    e('visit_start',{session:'visit-two'}),e('view_item',{session:'visit-two'}),e('purchase',{session:'visit-two',order:'not-ordered'}));
  const stats=analyze(sessions);
  assert.deepEqual(stats.funnel.map(f=>f.count),[2,2,1,1,1]);
  assert.equal(stats.conversion,.5);
  assert.equal(stats.paid,3);
  assert.equal(stats.gross,747000);
  assert.equal(stats.aov,249000);
});
test('event cap does not evict transactions or silently resume recording',()=>{
  const logged=stack(e('visit_start'),e('purchase',{order:'old-order'}),...Array.from({length:EVENT_LIMIT-2},()=>e('view_item')));
  assert.equal(logged.length,EVENT_LIMIT);
  assert.equal(admit(logged,e('view_item')).code,'full');
  assert.equal(admit(logged,e('purchase',{order:'old-order'})).code,'duplicate');
  assert.equal(analyze(logged).paid,1);
});
test('reload normalizes records, rejects duplicates, and ignores malformed data',()=>{
  const paid=e('purchase',{order:'recovered-order'});
  const clean=recoverEvents([false,e('visit_start'),e('view_item',{id:'<invalid>'}),paid,paid]);
  assert.equal(clean.length,2);
  assert.deepEqual(recoverEvents({}),[]);
});
test('pure mappings preserve transaction/currency and GTM explicitly resets ecommerce',()=>{
  const paid=normalize(e('purchase',{order:'order-1',items:[item('notebook',2)]}));
  const ga=preview(paid,'ga4').args;
  assert.equal(ga[1],'purchase');
  assert.equal(ga[2].transaction_id,paid.order);
  assert.equal(ga[2].currency,'RUB');
  assert.equal(ga[2].value,1580);
  assert.deepEqual(preview(paid,'gtm'),[{ecommerce:null},{event:'purchase',ecommerce:ga[2]}]);
  assert.equal(preview(paid,'metrica').push.ecommerce.purchase.actionField.revenue,1580);
  assert.equal(preview(paid,'metrica').push.ecommerce.purchase.actionField.id,paid.order);
  const refund=normalize(e('refund',{order:'order-1'}));
  assert.equal(preview(refund,'ga4').args[1],'refund');
  assert.equal(preview(refund,'metrica'),null);
  assert.deepEqual(preview(normalize(e('begin_checkout')),'metrica').args,['<COUNTER_ID>','reachGoal','demo_checkout_started']);
});
