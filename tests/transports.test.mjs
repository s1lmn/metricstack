import test from 'node:test';
import assert from 'node:assert/strict';
import disabledConfig from '../docs/transport-config.mjs';
import {validateConfig,taggedUrl,createTransport} from '../docs/transports.mjs';
import {fromEnv,stagingPolicy} from '../scripts/build-staging.mjs';

const origin='http://127.0.0.1:4173';
test('disabled default; staging validates exact safe origin and exclusive GA4 / GTM routes',()=>{
  assert.equal(disabledConfig,null);
  assert.equal(validateConfig({origin,ga4:'G-TEST1234',gtm:'GTM-TEST12'}),null);
  assert.equal(validateConfig({origin:'http://example.test',ga4:'G-TEST1234'}),null);
  assert.equal(validateConfig({origin:'https://example.test/page',ga4:'G-TEST1234'}),null);
  assert.equal(validateConfig({origin,ga4:'G-TEST1234?evil=true'}),null);
  assert.equal(fromEnv({METRICSTACK_TEST_ORIGIN:origin,METRICSTACK_METRICA_ID:'123xyz'}),null);
  assert.equal(validateConfig({origin,ga4:'G-TEST1234',token:'not-supported'}),null);
  assert.deepEqual(validateConfig({origin,metrica:12345}),{origin,metrica:12345});
  const policy=stagingPolicy({origin,metrica:12345});
  assert.match(policy,/script-src 'self' https:\/\/mc\.yandex\.ru https:\/\/yastatic\.net/);
  assert.doesNotMatch(policy,/google|unsafe-inline|unsafe-eval/);
});
test('staging removes unrelated parameters, fragments and unrecognized UTM before vendor code runs',()=>{
  const withPii=`${origin}/test/?email=unpublished&some=other#private`;
  assert.equal(taggedUrl(withPii,'unknown'),`${origin}/test/`);
  assert.equal(taggedUrl(withPii,'telegram'),`${origin}/test/?utm_source=telegram&utm_medium=social&utm_campaign=winter`);
});
test('one transport start per document, no-op before start, revocation disables new queue entries',()=>{
  let location=new URL(origin);
  const added=[];
  const browser={history:{replaceState(_state,_title,href){location=new URL(href)}},get location(){return location}};
  const doc={createElement(){return {events:{},addEventListener(key,fn){this.events[key]=fn},remove(){this.removed=true}}},head:{append(el){added.push(el)}}};
  const exec=createTransport({origin,ga4:'G-TEST1234',metrica:12345},{browser,doc});
  assert.deepEqual(exec.vendors,['ga4','metrica']);
  assert.equal(added.length,0);
  assert.equal(exec.start('telegram'),true);
  assert.equal(exec.start('telegram'),false);
  assert.equal(added.length,2);
  assert.equal(exec.stop(),true);
  assert.ok(added.every(x=>x.removed));
  assert.equal(browser['ga-disable-G-TEST1234'],true);
  exec.send({name:'begin_checkout',items:[{sku:'test',name:'test',price:100,quantity:1}]});
  assert.equal(browser.dataLayer.length,0);
  assert.equal(browser.ym.a.length,0);
  assert.equal(exec.start('telegram'),false);
});
