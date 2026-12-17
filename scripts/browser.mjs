import {chromium,firefox,webkit} from 'playwright';
export async function makeBrowser() {
  const name=process.env.PW_BROWSER||'chromium';
  const engine={chromium,firefox,webkit}[name];
  if(!engine) throw new Error(`Unknown browser: ${name}`);
  const executablePath=process.env.CHROMIUM_PATH;
  return engine.launch(executablePath&&name==='chromium'?{executablePath,args:['--no-sandbox','--disable-dev-shm-usage']}:undefined);
}
export const locate=(page,role,name)=>page.getByRole(role,{name,exact:true});
export const click=(page,name)=>locate(page,'button',name).click();
export async function buyLamp(page,failed=false) {
  await page.getByRole('article').filter({hasText:'Лампа Точка'}).getByRole('button',{name:'Подробнее'}).click();
  await click(page,'В корзину');
  await click(page,'Корзина · 1');
  await click(page,'К оформлению');
  if(failed) await click(page,'Имитировать сбой оплаты');
  await click(page,'Оплатить в демо');
}
