import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {makeBrowser,click,locate,buyLamp} from '../scripts/browser.mjs';
import {listen} from '../scripts/serve.mjs';
import {EVENT_LIMIT} from '../docs/model.mjs';
let browser,server,url;
before(async()=>{server=await listen(0);url=`http://127.0.0.1:${server.address().port}`;browser=await makeBrowser()});
after(async()=>{await browser?.close();await new Promise(r=>server?.close(r)??r())});
async function withPage(callback,viewport={width:1366,height:900}){
  const page=await browser.newPage({viewport,acceptDownloads:true});
  page.setDefaultTimeout(7500);
  try{await callback(page)}finally{await page.close()}
}
const stat=async(page,id)=>await page.getByTestId(id).textContent();

test('successful real data-layer journey: campaign, failure, purchase, payloads, duplicate, export and refund',{timeout:45000},async()=>{
  await withPage(async page=>{
    const external=[],errors=[];
    page.on('request',req=>{if(new URL(req.url()).origin!==url) external.push(req.url())});
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',message=>{if(message.type()==='error') errors.push(message.text())});
    await page.goto(url+'/?utm_source=telegram&utm_medium=social&utm_campaign=winter');
    await click(page,'Включить аналитику');
    await buyLamp(page,true);
    await click(page,'Посмотреть аналитику');
    assert.equal(await stat(page,'paid'),'1');
    assert.match(await stat(page,'revenue'),/2\s?490/);
    assert.match(await stat(page,'conversion'),/100/);
    assert.equal(await page.getByText('Сбои оплаты',{exact:true}).locator('..').getByRole('definition').textContent(),'1');
    await page.getByLabel('Срез по источнику').selectOption('search');
    assert.equal(await stat(page,'visits'),'0');
    await page.getByLabel('Срез по источнику').selectOption('telegram');
    assert.equal(await stat(page,'visits'),'1');
    await page.getByLabel('Тип события').selectOption('purchase');
    const read=()=>page.getByLabel('Просмотр структуры события').textContent();
    const ga=JSON.parse(await read());
    assert.equal(ga.args[2].value,2490);
    await page.getByLabel('Формат просмотра').selectOption('metrica');
    assert.equal(JSON.parse(await read()).push.ecommerce.purchase.actionField.id,ga.args[2].transaction_id);
    await page.getByLabel('Формат просмотра').selectOption('gtm');
    assert.deepEqual(JSON.parse(await read())[0],{ecommerce:null});
    await click(page,'Повторить событие покупки');
    assert.match(await page.getByText('Повтор покупки отклонён',{exact:false}).first().textContent(),/ID заказа/);
    assert.equal(await stat(page,'paid'),'1');
    const audit=page.waitForEvent('download');
    await click(page,'Скачать JSON');
    const {readFile}=await import('node:fs/promises');
    const file=JSON.parse(await readFile(await (await audit).path(),'utf8'));
    assert.deepEqual(file.events.map(e=>e.name),['visit_start','view_item','add_to_cart','begin_checkout','payment_failed','purchase']);
    await click(page,'Открыть последний демо-заказ');
    await click(page,'Полный демо-возврат');
    assert.ok(await locate(page,'button','Полный демо-возврат').isDisabled());
    await click(page,'Посмотреть аналитику');
    assert.equal(await stat(page,'paid'),'1');
    assert.match(await stat(page,'revenue'),/^0/);
    assert.match(await page.getByRole('row').filter({hasText:'Лампа Точка'}).textContent(),/1\s*1\s*0/);
    assert.deepEqual(external,[]);
    assert.deepEqual(errors,[]);
  });
});
test('default denial, checkout without analytics, unknown tags, revocation and reload',async()=>{
  await withPage(async page=>{
    await page.goto(url+'/?utm_source=unapproved-value&utm_medium=email&utm_campaign=private-value');
    assert.equal(await page.getByLabel('Источник нового визита').inputValue(),'unknown');
    await click(page,'Без аналитики');
    await buyLamp(page);
    await click(page,'Посмотреть аналитику');
    assert.equal(await stat(page,'visits'),'0');
    assert.equal(await stat(page,'paid'),'0');
    assert.ok(await locate(page,'button','Скачать JSON').isDisabled());
    await click(page,'Включить аналитику');
    assert.equal(await stat(page,'visits'),'1');
    const stored=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('metricstack-local-v1')));
    assert.equal(stored.events[0].source,'unknown');
    assert.doesNotMatch(JSON.stringify(stored),/private-value|unapproved-value/);
    await click(page,'Отключить и удалить события');
    assert.equal(await stat(page,'visits'),'0');
    await page.reload();
    await click(page,'Аналитика');
    assert.equal(await stat(page,'visits'),'0');
    const after=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('metricstack-local-v1')));
    assert.equal(after.consent,'denied');
    assert.ok(!Object.hasOwn(after,'events') && !Object.hasOwn(after,'campaign') && !Object.hasOwn(after.lastOrder,'session'));
  });
});
test('mobile tab focus, cart edits, isolated sessions and no viewport overflow at 320px',async()=>{
  await withPage(async page=>{
    await page.goto(url);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
    await page.getByRole('article').filter({hasText:'Лампа Точка'}).getByRole('button',{name:'Подробнее'}).focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Лампа Точка');
    await click(page,'Включить аналитику');
    await click(page,'В корзину');
    await click(page,'Корзина · 1');
    await click(page,'Добавить 1');
    await click(page,'Убрать 1');
    await click(page,'Аналитика');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
    assert.equal(await stat(page,'visits'),'1');
    await click(page,'Начать новый визит');
    await page.getByLabel('Источник нового визита').selectOption('newsletter');
    await click(page,'Корзина · 0');
    assert.ok(await page.getByText('Корзина пуста.',{exact:false}).isVisible());
    await click(page,'Аналитика');
    assert.equal(await stat(page,'visits'),'3');
    await page.getByLabel('Срез по источнику').selectOption('newsletter');
    assert.equal(await stat(page,'visits'),'1');
  },{width:320,height:780});
});
test('recorded transactions survive reload; hitting the cap is visible and clearing starts new capture',async()=>{
  await withPage(async page=>{
    await page.goto(url);
    await click(page,'Включить аналитику');
    await buyLamp(page);
    await page.reload();
    await click(page,'Аналитика');
    assert.equal(await stat(page,'paid'),'1');
    // White-box: prime the boundary to avoid 400 browser clicks; original order is produced via UI.
    await page.evaluate(limit=>{
      const key='metricstack-local-v1', data=JSON.parse(sessionStorage.getItem(key)), previous=data.events.find(x=>x.name==='view_item');
      while(data.events.length<limit) data.events.push({...previous,id:`boundary-${data.events.length}`});
      sessionStorage.setItem(key,JSON.stringify(data));
    },EVENT_LIMIT);
    await page.reload();
    assert.ok(await page.getByRole('alert').getByText(/Достигнут лимит/).isVisible());
    await buyLamp(page);
    await click(page,'Посмотреть аналитику');
    assert.equal(await stat(page,'paid'),'1');
    await click(page,'Очистить события');
    assert.equal(await stat(page,'paid'),'0');
    assert.equal(await stat(page,'visits'),'1');
    assert.equal(await page.getByRole('alert').count(),0);
  });
});
