import {preview} from './adapters.mjs';
import {SOURCES,validSource} from './model.mjs';

const deny = Object.freeze({analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
const allowAnalytics = Object.freeze({...deny,analytics_storage:'granted'});
const googleIds={ga4:/^G-[A-Z0-9]{6,20}$/,gtm:/^GTM-[A-Z0-9]{4,16}$/};

export function validateConfig(input) {
  if(!input || typeof input!=='object' || Array.isArray(input) ||
    Object.keys(input).some(k=>!['origin','ga4','gtm','metrica'].includes(k))) return null;
  let origin;
  try {
    origin=new URL(input.origin);
    if(origin.origin!==input.origin || (origin.protocol!=='https:' &&
      (origin.protocol!=='http:' || !['localhost','127.0.0.1','[::1]'].includes(origin.hostname)))) return null;
  } catch {return null}
  const {ga4,gtm,metrica}=input;
  if((!ga4 && !gtm && !metrica) || (ga4 && gtm)) return null;
  if((ga4 && (typeof ga4!=='string' || !googleIds.ga4.test(ga4))) ||
    (gtm && (typeof gtm!=='string'|| !googleIds.gtm.test(gtm))) ||
    (metrica && (!Number.isSafeInteger(metrica) || metrica<=0))) return null;
  return Object.freeze({origin:origin.origin,...(ga4?{ga4}:{}),...(gtm?{gtm}:{}),...(metrica?{metrica}:{})});
}

export function taggedUrl(url, campaign) {
  const clean=new URL(url);
  clean.search=''; clean.hash='';
  const source=validSource(campaign);
  if(source!=='direct' && source!=='unknown'){
    const selected=SOURCES[source];
    for(const key of ['source','medium','campaign']) clean.searchParams.set(`utm_${key}`,selected[key]);
  }
  return clean.href;
}

export function createTransport(config, {browser=window, doc=document, onStatus=()=>{}}={}) {
  config=validateConfig(config);
  const statuses={};
  if(config?.origin!==browser.location.origin) config=null;
  const vendors=config?['ga4','gtm','metrica'].filter(v=>config[v]):[];
  let active=false, started=false, googleSend, ymStub;
  const tags=new Map();
  const status=()=>Object.freeze({...statuses});
  const update=(vendor,state)=>{statuses[vendor]=state;onStatus(status())};
  function insert(vendor,src) {
    const tag=doc.createElement('script');
    tag.async=true;tag.referrerPolicy='no-referrer';tag.src=src;
    tags.set(vendor,tag);
    tag.addEventListener('load',()=>{if(active) update(vendor,'loaded')},{once:true});
    tag.addEventListener('error',()=>{
      if(!active) return;
      if(vendor==='metrica'){
        if(browser.ym===ymStub) ymStub.a.length=0;
        if(Array.isArray(browser.metricaDataLayer)) browser.metricaDataLayer.length=0;
      } else if(Array.isArray(browser.dataLayer)) browser.dataLayer.length=0;
      update(vendor,'failed');
    },{once:true});
    update(vendor,'loading');
    doc.head.append(tag);
  }
  function start(campaign){
    if(!config || started) return false;
    // Refuse to coexist with unowned counters; the staging build must be dedicated.
    if(['gtag','dataLayer','ym','metricaDataLayer','google_tag_manager','Ya'].some(key=>key in browser)) return false;
    // Providers can read the current URL. Never allow them to see free-text parameters.
    try{browser.history.replaceState(null,'',taggedUrl(browser.location.href,campaign))}catch{return false}
    active=true;started=true;
    if(config.ga4 || config.gtm){
      browser.dataLayer=[];
      googleSend=function(){browser.dataLayer.push(arguments)};
      browser.gtag=googleSend;
      googleSend('consent','default',deny);
      googleSend('consent','update',allowAnalytics);
    }
    if(config.ga4){
      googleSend('js',new Date());
      googleSend('config',config.ga4,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,ignore_referrer:true});
      const src=new URL('https://www.googletagmanager.com/gtag/js');src.searchParams.set('id',config.ga4);insert('ga4',src.href);
    }
    if(config.gtm){
      browser.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});
      const src=new URL('https://www.googletagmanager.com/gtm.js');src.searchParams.set('id',config.gtm);insert('gtm',src.href);
    }
    if(config.metrica){
      browser.metricaDataLayer=[];
      ymStub=function(){ymStub.a.push(arguments)};
      ymStub.a=[];ymStub.l=Date.now();browser.ym=ymStub;
      browser.ym(config.metrica,'init',{defer:true,ecommerce:'metricaDataLayer',webvisor:false,clickmap:false,trackLinks:false,accurateTrackBounce:false,trackHash:false,sendTitle:false});
      browser.ym(config.metrica,'hit',browser.location.href,{referer:''});
      insert('metrica','https://mc.yandex.ru/metrika/tag.js');
    }
    return true;
  }
  function send(event){
    if(!active) return;
    for(const vendor of vendors){
      if(statuses[vendor]==='failed') continue;
      const payload=preview(event,vendor);
      if(!payload) continue;
      try{
        if(vendor==='ga4'){
          const [,name,params]=payload.args;
          browser.gtag('event',name,{...params,send_to:config.ga4});
        }
        else if(vendor==='gtm') for(const row of payload) browser.dataLayer.push(row);
        else if(payload.call) browser.ym(config.metrica,payload.args[1],payload.args[2]);
        else browser.metricaDataLayer.push(payload.push);
      }catch{update(vendor,'failed')}
    }
  }
  function stop(){
    if(!active) return false;
    active=false;
    for(const tag of tags.values()) tag.remove();
    try{
      if(config.ga4) browser[`ga-disable-${config.ga4}`]=true;
      if(config.ga4||config.gtm) googleSend('consent','update',deny);
    }catch{}
    try{if(config.metrica && browser.ym!==ymStub) browser.ym(config.metrica,'destruct')}catch{}
    // If initialization was still pending, drop its queue rather than letting it replay it.
    if(config.metrica && browser.ym===ymStub) ymStub.a.length=0;
    for(const key of ['dataLayer','metricaDataLayer']) if(Array.isArray(browser[key])) browser[key].length=0;
    return true;
  }
  return Object.freeze({vendors:Object.freeze(vendors),start,send,stop,status,get active(){return active}});
}
