import {total} from './model.mjs';
const gaEvents = ['view_item','add_to_cart','remove_from_cart','begin_checkout','purchase','refund'];
const metricaActions = {view_item:'detail',add_to_cart:'add',remove_from_cart:'remove',purchase:'purchase'};
const goalMap={begin_checkout:'demo_checkout_started',payment_failed:'demo_payment_failed'};
/** Pure payload builders. They never install tags, call vendors, enqueue payloads, or read credentials. */
export function preview(event, target) {
  if (!event) return null;
  if (target==='metrica') {
    const action=metricaActions[event.name];
    if (action) {
      const products=event.items.map(({sku,name,price,quantity,category})=>({id:sku,name,price:price/100,quantity,category}));
      const actionField=action==='purchase' ? {id:event.order,revenue:total(event.items)/100} : null;
      return {container:'metricaDataLayer',push:{ecommerce:{currencyCode:'RUB',[action]:{products,...(actionField?{actionField}:{})}}}};
    }
    if (goalMap[event.name]) return {call:'ym', args:['<COUNTER_ID>','reachGoal',goalMap[event.name]]};
    return null;
  }
  if (!gaEvents.includes(event.name)) return null;
  const items=event.items.map(({sku,name,price,quantity,category})=>({item_id:sku,item_name:name,price:price/100,quantity,item_category:category}));
  const params={currency:'RUB',value:total(event.items)/100,items,...(event.order?{transaction_id:event.order}:{})};
  if (target==='gtm') return [{ecommerce:null},{event:event.name,ecommerce:params}];
  if (target==='ga4') return {call:'gtag',args:['event',event.name,params]};
  return null;
}
