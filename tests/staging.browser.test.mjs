import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildStaging} from '../scripts/build-staging.mjs';
import {makeBrowser,click,locate,buyLamp} from '../scripts/browser.mjs';
import {listen} from '../scripts/serve.mjs';
let browser;
before(async()=>{browser=await makeBrowser()});
after(async()=>{await browser?.close()});

async function scenario(config,callback,{abortSdk=false,mismatched=false}={}){
  const folder=await mkdtemp(path.join(tmpdir(),'metricstack-staging-'));
  const directory=path.join(folder,'build');
  const app=await listen(0,{directory});
  const origin=`http://127.0.0.1:${app.address().port}`;
  let context;
  try{
    await buildStaging({origin:mismatched?'https://dedicated.example.test':origin,...config},directory);
    context=await browser.newContext({serviceWorkers:'block'});
    const requested=[];
    const denials=[];
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin) return route.continue();
      requested.push(url.href);
      if(!['https://www.googletagmanager.com/gtag/js','https://www.googletagmanager.com/gtm.js','https://mc.yandex.ru/metrika/tag.js'].includes(url.origin+url.pathname)){
        denials.push(url.href);return route.abort();
      }
      if(abortSdk) return route.abort();
      return route.fulfill({contentType:'text/javascript',body:'/* Consent test: network intercepted, no vendor delivery. */'});
    });
    const page=await context.newPage();page.setDefaultTimeout(7500);
    await callback({page,origin,requested});
    assert.deepEqual(denials,[]);
  }finally{await context?.close();await new Promise(r=>app.close(r));await rm(folder,{recursive:true,force:true})}
}

test('GA4 + Metrica: separate consent, approved SDK URLs and exactly-once calls; no backfill or sends after revoke',async()=>{
  await scenario({ga4:'G-TEST1234',metrica:12345},async({page,origin,requested})=>{
    await page.goto(origin+'/?utm_source=telegram&utm_medium=social&utm_campaign=winter&email=not-collected#private');
    assert.ok(await locate(page,'button','Разрешить внешнюю отправку').isDisabled());
    await click(page,'Включить аналитику');
    await buyLamp(page);
    assert.deepEqual(requested,[]);
    await click(page,'Разрешить внешнюю отправку');
    await page.getByText(/Google Analytics 4: скрипт загружен.*Яндекс Метрика: скрипт загружен/).waitFor();
    assert.deepEqual(requested.sort(),[
      'https://mc.yandex.ru/metrika/tag.js','https://www.googletagmanager.com/gtag/js?id=G-TEST1234',
    ]);
    assert.doesNotMatch(page.url(),/email|private/);
    const queues=async()=>await page.evaluate(()=>({
      google:dataLayer.map(args=>Array.from(args)),
      yandex:ym.a.map(args=>Array.from(args)),
      metrica:metricaDataLayer,
    }));
    const first=await queues();
    assert.equal(first.google[0][0],'consent');
    assert.equal(first.google[0][2].analytics_storage,'denied');
    assert.equal(first.google[1][2].analytics_storage,'granted');
    assert.equal(first.google[1][2].ad_storage,'denied');
    assert.equal(first.google[3][2].send_page_view,false);
    assert.ok(!first.google.some(e=>e[0]==='event'));
    assert.equal(first.yandex[0][2].webvisor,false);
    assert.equal(first.yandex[0][2].ecommerce,'metricaDataLayer');
    assert.equal(first.yandex[1][2],origin+'/?utm_source=telegram&utm_medium=social&utm_campaign=winter');
    await click(page,'← В каталог');
    await buyLamp(page,true);
    await click(page,'Посмотреть аналитику');
    await click(page,'Повторить событие покупки');
    const before=await queues();
    const ga=before.google.filter(e=>e[0]==='event');
    const paid=ga.filter(e=>e[1]==='purchase');
    assert.deepEqual(ga.map(e=>e[1]),['view_item','add_to_cart','begin_checkout','purchase']);
    assert.equal(paid[0][2].value,2490);
    assert.equal(paid[0][2].send_to,'G-TEST1234');
    const met=before.metrica.filter(e=>e.ecommerce.purchase);
    assert.equal(met.length,1);
    assert.equal(met[0].ecommerce.purchase.actionField.id,paid[0][2].transaction_id);
    assert.deepEqual(before.yandex.filter(e=>e[1]==='reachGoal').map(e=>e[2]),['demo_checkout_started','demo_payment_failed']);

    await Promise.all([page.waitForNavigation(),click(page,'Остановить внешнюю отправку')]);
    await locate(page,'button','Разрешить внешнюю отправку').waitFor();
    await buyLamp(page);
    assert.equal(requested.length,2);
    assert.equal(await page.evaluate(()=>('gtag' in window)||('ym' in window)),false);
    await click(page,'Посмотреть аналитику');
    assert.equal(await page.getByTestId('paid').textContent(),'3');
  });
});
test('GTM: no direct GA4 tag, ecommerce reset and one event; revoking local consent erases log and stops transport',async()=>{
  await scenario({gtm:'GTM-TEST12'},async({page,origin,requested})=>{
    await page.goto(origin);
    await click(page,'Включить аналитику');
    await click(page,'Разрешить внешнюю отправку');
    await page.getByText(/контейнер Google Tag Manager: скрипт загружен/).waitFor();
    await buyLamp(page);
    await click(page,'Посмотреть аналитику');
    await click(page,'Повторить событие покупки');
    const items=await page.evaluate(()=>dataLayer.slice(2));
    assert.equal(items[0].event,'gtm.js');
    assert.equal(items.filter(x=>x.event==='purchase').length,1);
    assert.deepEqual(items.at(-2),{ecommerce:null});
    assert.equal(items.at(-1).ecommerce.value,2490);
    assert.deepEqual(requested,['https://www.googletagmanager.com/gtm.js?id=GTM-TEST12']);
    await Promise.all([page.waitForNavigation(),click(page,'Отключить и удалить события')]);
    await locate(page,'button','Разрешить внешнюю отправку').waitFor();
    assert.ok(await locate(page,'button','Разрешить внешнюю отправку').isDisabled());
    await click(page,'Аналитика');
    assert.equal(await page.getByTestId('paid').textContent(),'0');
    assert.equal(requested.length,1);
  });
});
test('mismatched staging origin has no opt-in or external requests',async()=>{
  await scenario({gtm:'GTM-TEST12'},async({page,origin,requested})=>{
    await page.goto(origin+'/?ga4=G-OTHER123&external=1');
    await click(page,'Включить аналитику');
    await buyLamp(page);
    assert.equal(await locate(page,'button','Разрешить внешнюю отправку').count(),0);
    assert.deepEqual(requested,[]);
  },{mismatched:true});
});
test('vendor SDK load failure is visible without blocking local purchases',async()=>{
  await scenario({ga4:'G-TEST1234'},async({page,origin,requested})=>{
    await page.goto(origin);
    await click(page,'Включить аналитику');
    await click(page,'Разрешить внешнюю отправку');
    await page.getByText(/Google Analytics 4: не загрузился или сбой вызова/).waitFor();
    await buyLamp(page);
    await click(page,'Посмотреть аналитику');
    assert.equal(await page.getByTestId('paid').textContent(),'1');
    assert.equal(await page.evaluate(()=>dataLayer.length),0);
    assert.equal(requested.length,1);
  },{abortSdk:true});
});
