import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

function compile(relative){return ts.transpileModule(fs.readFileSync(new URL(relative,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;}
function run(code,require,globals={}){const module={exports:{}};const sandbox={module,exports:module.exports,require,URL,AbortController,DOMException,setTimeout,clearTimeout,console,...globals};vm.createContext(sandbox);new vm.Script(code).runInContext(sandbox);return module.exports;}
function decision(status){return{status,forceUpdate:status==='FORCE_UPDATE',release:null,manifest:null,maintenance:status==='MAINTENANCE'?{message:'维护中',loginBlocked:true}:null,featureFlags:[],directory:{selectedServerId:1,servers:[]}};}

function harness(handler){
  const requests=[];
  const api=run(compile('../../assets/Common/Code/Runtime/bootstrap/BootstrapGateway.ts'),id=>{
    if(id==='cc')return{sys:{os:'web',OS:{ANDROID:'android',IOS:'ios'}}};
    if(id.includes('GatewayEntryPolicy'))return{API_VERSION:'1',API_VERSION_HEADER:'X-Aoo-Api-Version',httpGatewayUrl:(path,base)=>new URL(path,base).toString()};
    if(id.includes('ProtocolHttpClient'))return{ProtocolHttpClient:{fetch:async(url,init)=>{requests.push({url,init});return handler(url,init);}}};
    return{};
  });
  return{gateway:new api.BootstrapGateway({apiBaseUrl:'https://test.example',bootstrapToken:'preview-token',deviceId:'device-9',clientChannel:'stable',clientVersion:'1.2.3',resourceVersion:'resource-4'}),requests,api};
}

test('version check sends the proven raw HTTP JSON contract exactly once',async()=>{
  const h=harness(async()=>({ok:true,status:200,json:async()=>({code:'OK',data:decision('CURRENT'),traceId:'server-trace'})}));
  const result=await h.gateway.resolve(7);
  assert.equal(result.status,'CURRENT');
  assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].url,'https://test.example/api/v2/version/check');
  assert.deepEqual({...JSON.parse(h.requests[0].init.body)},{platform:'web',channel:'stable',currentVersion:'1.2.3',resourceVersion:'resource-4',deviceId:'device-9',preferredServerId:7});
  assert.equal(h.requests[0].init.headers['X-Aoo-Api-Version'],'1');
  assert.equal(h.requests[0].init.headers['X-Device-Id'],'device-9');
  assert.equal(h.requests[0].init.headers.Authorization,'Bearer preview-token');
});

for(const status of ['CURRENT','UPDATE_AVAILABLE','FORCE_UPDATE','MAINTENANCE']){
  test(`version check accepts ${status} in the HTTP envelope`,async()=>{
    const h=harness(async()=>({ok:true,status:200,json:async()=>({code:0,msg:'success',data:decision(status)})}));
    assert.equal((await h.gateway.resolve(null)).status,status);
  });
}

test('version check preserves 400 code, status, msg and server traceId',async()=>{
  const h=harness(async()=>({ok:false,status:400,json:async()=>({code:1001,msg:'invalid request envelope',data:{},traceId:'server-trace'})}));
  await assert.rejects(h.gateway.resolve(null),error=>{
    assert.equal(error.name,'BootstrapHttpError');
    assert.equal(error.message,'invalid request envelope');
    assert.equal(error.code,1001);
    assert.equal(error.status,400);
    assert.equal(error.traceId,'server-trace');
    return true;
  });
});

test('version check rejects unknown status and incomplete success bodies',async()=>{
  for(const data of [decision('UNKNOWN'),{status:'CURRENT',forceUpdate:false,featureFlags:[]}]){
    const h=harness(async()=>({ok:true,status:200,json:async()=>({code:'OK',data})}));
    await assert.rejects(h.gateway.resolve(null),/未知版本状态|缺少功能开关或服务器目录/);
  }
});

test('version check maps network and timeout failures without retrying',async()=>{
  for(const [failure,expected] of [
    [new TypeError('Failed to fetch'),/暂时无法连接启动服务/],
    [new DOMException('The operation was aborted','AbortError'),/启动服务响应超时/],
  ]){
    const h=harness(async()=>{throw failure;});
    await assert.rejects(h.gateway.resolve(null),expected);
    assert.equal(h.requests.length,1);
  }
});
