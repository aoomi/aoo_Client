import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const ts=require(process.env.AOO_TEST_TYPESCRIPT || 'typescript');
function load(name,cc={}) {
 const source=fs.readFileSync(new URL(`../../assets/Common/Code/UI/${name}.ts`,import.meta.url),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
 const module={exports:{}};vm.runInNewContext(code,{module,exports:module.exports,require:()=>cc,console});return module.exports;
}
test('resistance is symmetric, bounded and monotone for underfilled dragging',()=>{
 const {resistedOverscroll:r}=load('ScrollResistance');
 assert.equal(r(0,100,50,.5),0);assert.equal(r(-20,100,50,.5),-r(20,100,50,.5));
 assert.ok(r(20,100,50,.5)<r(40,100,50,.5));assert.ok(r(10000,100,50,.5)<=50);
 assert.equal(r(NaN,100,50,.5),0);
});
test('page buffer deduplicates across pages and preserves terminal status',async()=>{
 const {loadSequentialPageBuffer:loadPages}=load('SequentialPageBuffer');const seen=[];
 const result=await loadPages(2,3,async p=>{seen.push(p);return{items:p===2?[{id:1},{id:2}]:[{id:2},{id:3}],done:p===3}},v=>String(v.id));
 assert.deepEqual(seen,[2,3]);assert.deepEqual(Array.from(result.items,v=>v.id),[1,2,3]);assert.equal(result.lastPage,3);assert.equal(result.reachedEnd,true);
});
test('page buffer caps duplicate-only pagination and propagates fetch failures',async()=>{
 const {loadSequentialPageBuffer:loadPages}=load('SequentialPageBuffer');let count=0;
 await assert.rejects(loadPages(1,20,async()=>{count++;return{items:[{id:1}],done:false}},v=>String(v.id),3),/没有新数据/);
 assert.equal(count,2);
 await assert.rejects(loadPages(1,2,async()=>{throw Error('network')},String),/network/);
});
test('infinite trigger invokes only at threshold and removes all event handlers',()=>{
 const events=new Map();const node={isValid:true,getComponent:()=>({height:80}),on:(e,f)=>events.set(e,f),off:(e,f)=>{if(events.get(e)===f)events.delete(e)}};
 const cc={Node:{EventType:{NODE_DESTROYED:'destroy'}},ScrollView:{EventType:{SCROLLING:'scroll',SCROLL_TO_BOTTOM:'end'}}};
 const {InfiniteScrollTrigger}=load('InfiniteScrollTrigger',cc);let y=0,calls=0;
 const scroll={node,content:{isValid:true},vertical:true,getScrollOffset:()=>({x:0,y}),getMaxScrollOffset:()=>({x:0,y:500})};
 const dispose=InfiniteScrollTrigger.bind(scroll,()=>calls++);events.get('scroll')();assert.equal(calls,0);
 y=450;events.get('end')();assert.equal(calls,1);dispose();dispose();assert.equal(events.size,0);
});
