import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {validateConfig} from '../docs/transports.mjs';

const docs=path.resolve(fileURLToPath(new URL('../docs/',import.meta.url)));
const output=path.resolve(fileURLToPath(new URL('../staging-build/',import.meta.url)));
const disabledPolicy="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";

export function fromEnv(env){
  return validateConfig({origin:env.METRICSTACK_TEST_ORIGIN,
    ...(env.METRICSTACK_GA4_ID?{ga4:env.METRICSTACK_GA4_ID}:{}),
    ...(env.METRICSTACK_GTM_ID?{gtm:env.METRICSTACK_GTM_ID}:{}),
    ...(env.METRICSTACK_METRICA_ID?{metrica:/^\d+$/.test(env.METRICSTACK_METRICA_ID)?Number(env.METRICSTACK_METRICA_ID):-1}:{})});
}

export function stagingPolicy(config){
  const google=config.ga4||config.gtm;
  const scripts=["'self'"],images=["'self'"],connections=[];
  if(google){
    scripts.push('https://www.googletagmanager.com');
    images.push('https://www.googletagmanager.com','https://*.google-analytics.com','https://analytics.google.com');
    connections.push('https://www.googletagmanager.com','https://*.google-analytics.com','https://analytics.google.com','https://*.analytics.google.com');
  }
  if(config.metrica){
    scripts.push('https://mc.yandex.ru','https://yastatic.net');
    images.push('https://mc.yandex.ru');
    connections.push('https://mc.yandex.ru');
  }
  return disabledPolicy
    .replace("script-src 'self'",`script-src ${scripts.join(' ')}`)
    .replace("img-src 'self'",`img-src ${images.join(' ')}`)
    .replace("connect-src 'none'",`connect-src ${connections.join(' ')}`);
}

export async function buildStaging(config,directory=output){
  config=validateConfig(config);
  if(!config) throw new Error('Provide METRICSTACK_TEST_ORIGIN and at least one valid property; GA4 and GTM are mutually exclusive.');
  const html=await readFile(path.join(docs,'index.html'),'utf8');
  if(!html.includes(disabledPolicy)) throw new Error('Default CSP changed; review staging allowlist.');
  // Refuse overwrite; cannot silently change docs/ or a previously built deployment.
  await mkdir(directory);
  await cp(docs,directory,{recursive:true});
  await writeFile(path.join(directory,'transport-config.mjs'),`export default ${JSON.stringify(config)};\n`);
  await writeFile(path.join(directory,'index.html'),html.replace(disabledPolicy,stagingPolicy(config)));
  return directory;
}

if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try{
    await buildStaging(fromEnv(process.env));
    console.log(`Read only ${output}; serve it only on the configured test origin. Public docs/ was not changed.`);
  }catch(err){
    console.error(err.code==='EEXIST'?'staging-build/ already exists; move it away before rebuilding.':err.message);
    process.exitCode=1;
  }
}
