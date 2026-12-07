import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {sharedPasswordDecision,sharedPasswordExempt} from '../packages/runtime-api/src/shared-password';

const SERVER=join(__dirname,'../packages/runtime-api/src/project-gateway.js');
const basic=(password:string,user='cmeng')=>({authorization:'Basic '+Buffer.from(user+':'+password).toString('base64')});
const request=(headers:Record<string,string>={})=>({headers} as any);

test('shared password: off when not set, closed when required but not set, exact match only',()=>{
  assert.equal(sharedPasswordDecision(request(),{}),'open');
  assert.equal(sharedPasswordDecision(request(),{CMENG_REQUIRE_ACCESS_PASSWORD:'1'}),'not_set');
  const env={CMENG_ACCESS_PASSWORD:'correct horse'};
  assert.equal(sharedPasswordDecision(request(),env),'required');
  assert.equal(sharedPasswordDecision(request(basic('wrong')),env),'required');
  assert.equal(sharedPasswordDecision(request(basic('correct horse ')),env),'required');
  assert.equal(sharedPasswordDecision(request(basic('correct horse')),env),'accepted');
  assert.equal(sharedPasswordDecision(request(basic('correct horse','any name')),env),'accepted','the user name is not checked');
  assert.equal(sharedPasswordDecision(request({authorization:'Bearer x'}),env),'required');
  for(const path of ['/health','/external-ai/mcp','/.well-known/oauth-authorization-server'])assert.ok(sharedPasswordExempt(path),path);
  for(const path of ['/','/api/portfolio','/settings/ask-ai','/api/projects/P/evidence/uploads'])assert.ok(!sharedPasswordExempt(path),path);
});

async function freePort(){return await new Promise<number>((resolve,reject)=>{const s=createServer();s.listen(0,'127.0.0.1',()=>{const p=(s.address() as any).port;s.close(()=>resolve(p));});s.on('error',reject);});}

test('shared password: the gateway asks for it on every page and API, and lets the right one through',async()=>{
  const root=mkdtempSync(join(tmpdir(),'cmeng-password-')),port=await freePort(),base='http://127.0.0.1:'+port;
  const env:NodeJS.ProcessEnv={...process.env,CMENG_DATA_DIR:join(root,'data'),PORT:String(port),HOST:'127.0.0.1',CMENG_STANDBY_WORKERS:'0',
    CMENG_BACKGROUND_WARMUP:'0',CMENG_ACCESS_PASSWORD:'site-password-for-test'};
  const server:ChildProcess=spawn(process.execPath,[SERVER],{env,stdio:'ignore'});
  try{
    for(let i=0;i<150;i++){try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(2000)});if(r.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
    assert.equal((await fetch(base+'/health')).status,200,'health stays open for monitoring');
    for(const path of ['/','/api/portfolio','/settings/ask-ai']){
      const closed=await fetch(base+path);
      assert.equal(closed.status,401,path);assert.match(closed.headers.get('www-authenticate')??'',/^Basic realm="CMeng"/);
      assert.ok(!(await closed.text()).includes('<html'),'nothing of the app is sent without the password');
      assert.equal((await fetch(base+path,{headers:basic('wrong')})).status,401,path);
    }
    const open=await fetch(base+'/',{headers:basic('site-password-for-test')});
    assert.equal(open.status,200);assert.match(await open.text(),/<html/i);
    assert.equal((await fetch(base+'/api/portfolio',{headers:basic('site-password-for-test')})).status,200);
  }finally{server.kill('SIGTERM');await new Promise(r=>setTimeout(r,300));rmSync(root,{recursive:true,force:true});}
});
