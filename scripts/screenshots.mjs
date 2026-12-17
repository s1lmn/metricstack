import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {makeBrowser,click,buyLamp} from './browser.mjs';
import {listen} from './serve.mjs';
const directory=fileURLToPath(new URL('../docs/evidence/',import.meta.url));
await mkdir(directory,{recursive:true});
const server=await listen(0);
const url=`http://127.0.0.1:${server.address().port}`;
const browser=await makeBrowser();
try {
  const panel=await browser.newPage({viewport:{width:1440,height:1010},deviceScaleFactor:1});
  await panel.goto(url+'/?utm_source=telegram&utm_medium=social&utm_campaign=winter');
  await click(panel,'Включить аналитику');
  await panel.screenshot({path:directory+'store-desktop.png',fullPage:true,animations:'disabled'});
  await buyLamp(panel,true);
  await click(panel,'Посмотреть аналитику');
  await click(panel,'Начать новый визит');
  await panel.getByLabel('Источник нового визита').selectOption('search');
  await panel.getByRole('article').filter({hasText:'Блокнот Поля'}).getByRole('button',{name:'Подробнее'}).click();
  await click(panel,'В корзину');
  await click(panel,'Аналитика');
  await panel.getByLabel('Тип события').selectOption('purchase');
  await panel.screenshot({path:directory+'dashboard-desktop.png',fullPage:true,animations:'disabled'});
  const phone=await browser.newPage({viewport:{width:375,height:812},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await phone.goto(url);
  await click(phone,'Включить аналитику');
  await buyLamp(phone);
  await click(phone,'Посмотреть аналитику');
  await phone.screenshot({path:directory+'dashboard-mobile.png',fullPage:true,animations:'disabled'});
} finally {
  await browser.close(); await new Promise(resolve=>server.close(resolve));
}
