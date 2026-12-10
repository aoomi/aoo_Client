import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const localTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8-aoo-verified/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(localTypeScript) ? localTypeScript : creatorTypeScript);
const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const flush = async () => { for (let index = 0; index < 12; index += 1) await Promise.resolve(); };
class Button { static EventType = { CLICK: 'click' }; }
class Component {} class EditBox { string = ''; } class ScrollView {} class Label {} class Layout { updateLayout() {} }
class Node {
 static EventType = { PARENT_CHANGED: 'parent-changed' };
 constructor(name) { this.name=name; this.children=[]; this.components=new Map(); this.events=new Map(); this.active=true; this.isValid=true; }
 addChild(n) { if(n.parent) n.parent.children.splice(n.parent.children.indexOf(n),1); this.children.push(n); n.parent=this; }
 getChildByName(name) { return this.children.find(child=>child.name===name)??null; }
 getComponent(t) { return this.components.get(t) ?? null; }
 getPathInHierarchy() { return `${this.parent ? this.parent.getPathInHierarchy()+'/' : ''}${this.name}`; }
 on(e,f) { const a=this.events.get(e)??[]; a.push(f); this.events.set(e,a); }
 off(e,f) { this.events.set(e,(this.events.get(e)??[]).filter(x=>x!==f)); }
 destroy() { this.destroyed=true; if(this.parent) this.parent.children.splice(this.parent.children.indexOf(this),1); }
}
const cc={Node,Button,Component,EditBox,ScrollView,Label,Layout,isValid:n=>!n.destroyed};
function load(path) {
 const r=ts.transpileModule(read(path),{reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 assert.equal(r.diagnostics.length,0); const module={exports:{}};
 vm.runInNewContext(`(function(require,module,exports){${r.outputText}\n})(require,module,module.exports)`,{module,require:n=>n==='cc'?cc:{coverClubViewportOverlay:()=>{},setClubDynamicLabel:(label,name,text)=>{if(label)label.string=text;}},console}); return module.exports;
}
function fixture(path) {
 const data=JSON.parse(read(path)), nodes=new Map();
 data.forEach((r,i)=>{if(r.__type__==='cc.Node')nodes.set(i,new Node(r._name));});
 const types={'cc.Button':Button,'cc.EditBox':EditBox,'cc.ScrollView':ScrollView,'cc.Label':Label,'cc.Layout':Layout};
 for(const [i,n] of nodes) {
  for(const c of data[i]._children??[])n.addChild(nodes.get(c.__id__));
  for(const ref of data[i]._components??[]) {const r=data[ref.__id__], T=types[r.__type__]; if(T){const c=new T(); if(T===ScrollView)c.content=nodes.get(r._content?.__id__);n.components.set(T,c);}}
 }
 return {node:[...nodes.values()].find(n=>!n.parent)};
}
const Admin=load('assets/Club/Code/Runtime/ClubSetController.ts').ClubSetController;
test('ClubSet four authored background buttons map one-to-one to the current background assets',()=>{
 const data=JSON.parse(read('assets/Club/Prefab/ClubSet.prefab'));const nodes=new Map();
 data.forEach((entry,index)=>{if(entry?.__type__==='cc.Node')nodes.set(index,entry);});
 const bg=[...nodes].find(([,node])=>node._name==='Bg'&&node._children?.length===4)?.[1];assert.ok(bg);
 const expected=['b10f5b59-05fd-4f39-8781-d113f4d1d3bf@f9941','941443a1-7000-4857-8e15-cbb0146c5416@f9941','4d65807f-c65f-49c2-9aa1-9d10272cf827@f9941','a275791f-afce-420a-8cbb-574760ac2427@f9941'];
 assert.deepEqual(bg._children.map(({__id__},index)=>{const node=nodes.get(__id__);assert.equal(node._name,String(index));const sprite=(node._components??[]).map(ref=>data[ref.__id__]).find(component=>component?.__type__==='cc.Sprite');return sprite?._spriteFrame?.__uuid__;}),expected);
 const main=read('assets/Club/Code/Runtime/LegacyClubMainController.ts');
 for(const uuid of expected)assert.match(main,new RegExp(uuid.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
 assert.doesNotMatch(main,/this\.selectBackground\(index\);\s*this\.selectTable\(index\);/);
 assert.match(main,/this\.activeForm\?\.node\.getChildByName\('Bg'\)/);
 assert.match(main,/aoo\.club\.background\.v1\.\$\{this\.playerId\}\.\$\{clubId\}/);
});
test('ClubSet saved controls merge management and club skin selection with one binding',async()=>{
 const registrations=new Map(),closed=[];
 const forms={register:(p,v)=>registrations.set(p,v),close:p=>closed.push(p)};
 const c=new Admin(forms,{request:async()=>({})},1);c.install();const life=registrations.get('ui/club/ClubSet').lifecycle;
 const f=fixture('assets/Club/Prefab/ClubSet.prefab');
 const close=c.requiredButton(f.node,'Btn_Close');const nested=new Node('nested');f.node.addChild(nested);nested.addChild(close);const selected=[];
 for(let i=0;i<3;i++) {life.onShow(f,{id:7,minister:2,mode:'club',onApplySkin:value=>selected.push(value)});assert.equal(close.events.get('click').length,1);assert.equal(c.requiredButton(f.node,'Btn_OutClub').active,false);assert.equal(c.requiredButton(f.node,'Btn_DissolveClub').active,true);c.requiredButton(f.node,'2').events.get('click')[0]();await Promise.resolve();assert.equal(selected.at(-1),2);close.events.get('click')[0]();assert.equal(closed.at(-1),'ui/club/ClubSet');life.onClose(f);assert.equal(close.events.get('click').length,0);assert.equal(c.requiredButton(f.node,'2').events.get('click').length,0);}
 const dup=new Node('Btn_Close');dup.components.set(Button,new Button());f.node.addChild(dup);
 assert.throws(()=>life.onShow(f,{}),e=>e.message.includes('nested/Btn_Close')&&e.message.includes('ClubSet/Btn_Close'));
 assert.equal(close.events.get('click').length,0);
});
test('ClubSet verifies the authoritative union background and keeps the existing table setting',async()=>{
 const registrations=new Map(), shown=[], packets=[];let resolveSkin;
 const client={request:(route,body)=>{packets.push([route,body]);return route==='club.CGetClubListById' ? Promise.resolve({id:7,unionId:9,skinTable:2}) : new Promise(resolve=>{resolveSkin=resolve;});}};
 const forms={register:(p,v)=>registrations.set(p,v),close:()=>{},show:async(...args)=>{shown.push(args);return null;}};
 const c=new Admin(forms,client,1);c.install();const life=registrations.get('ui/club/ClubSet').lifecycle;const f=fixture('assets/Club/Prefab/ClubSet.prefab');const applied=[];
 life.onShow(f,{clubId:7,unionId:9,unionPostType:3,mode:'union',canSyncUnionBackground:true,onApplySkin:value=>applied.push(value)});
 c.requiredButton(f.node,'1').events.get('click')[0]();c.requiredButton(f.node,'1').events.get('click')[0]();await flush();
 assert.equal(JSON.stringify(packets),JSON.stringify([['club.CGetClubListById',{clubId:7}],['union.CUnionChangeSkin',{unionId:9,clubId:7,skinTable:2,skinBackColor:1}]]));assert.deepEqual(applied,[]);
 resolveSkin({clubId:7,unionId:9,skinBackColor:1});await flush();assert.deepEqual(applied,[1]);
 // The sync flag cannot promote a club owner or union administrator.
 const personal=[];
 for(const [mode,unionPostType,minister] of [['club',0,0],['club',0,2],['union',0,0],['union',1,2],['union',2,1]]){
  life.onShow(f,{clubId:7,unionId:mode==='union'?9:0,unionPostType,minister,mode,canSyncUnionBackground:true,onApplySkin:(value,scope)=>personal.push([value,scope])});
  for(const name of ['0','1','2','3']){const button=c.requiredButton(f.node,name);assert.equal(button.active,true);assert.equal(button.events.get('click').length,1);}
  c.requiredButton(f.node,'2').events.get('click')[0]();await flush();
  assert.deepEqual(personal.at(-1),[2,'personal']);assert.equal(packets.length,2);
 }
 life.onShow(f,{clubId:0,mode:'club',onApplySkin:value=>applied.push(value)});for(const name of ['Btn_OutClub','Btn_DissolveClub','0','1','2','3'])assert.equal(c.requiredButton(f.node,name).active,false);assert.equal(packets.length,2);
 client.request=async(route)=>{assert.equal(route,'club.CGetClubListById');return {id:7,unionId:9,skinTable:-1};};life.onShow(f,{clubId:7,unionId:9,unionPostType:3,mode:'union',canSyncUnionBackground:true,onApplySkin:value=>applied.push(value)});c.requiredButton(f.node,'0').events.get('click')[0]();await flush();assert.match(shown.at(-1)[3],/当前无法单独保存背景/);assert.deepEqual(applied,[1]);
 let rejectSkin;client.request=(route,body)=>{packets.push([route,body]);return new Promise((_,reject)=>{rejectSkin=reject;});};
 life.onShow(f,{clubId:7,unionId:9,unionPostType:3,mode:'union',canSyncUnionBackground:true,onApplySkin:value=>applied.push(value)});c.requiredButton(f.node,'3').events.get('click')[0]();life.onClose();rejectSkin(new Error('server refused'));await flush();assert.deepEqual(applied,[1]);
});
test('ClubSet close and dispose release stale skin ownership without letting old settlements affect a new request',async()=>{
 const registrations=new Map(), deferred=[], applied=[];
 const client={request:(route,body)=>route==='club.CGetClubListById' ? Promise.resolve({id:7,unionId:9,skinTable:2}) : new Promise((resolve,reject)=>deferred.push({route,body,resolve,reject}))};
 const forms={register:(p,v)=>registrations.set(p,v),close:()=>{},show:async()=>null};
 const c=new Admin(forms,client,1);c.install();const life=registrations.get('ui/club/ClubSet').lifecycle;const f=fixture('assets/Club/Prefab/ClubSet.prefab');
 const context=label=>({clubId:7,unionId:9,unionPostType:3,mode:'union',canSyncUnionBackground:true,onApplySkin:index=>applied.push(`${label}:${index}`)});
 life.onShow(f,context('old-close'));c.requiredButton(f.node,'0').events.get('click')[0]();await flush();assert.equal(deferred.length,1);life.onClose();
 life.onShow(f,context('new-close'));c.requiredButton(f.node,'1').events.get('click')[0]();await flush();assert.equal(deferred.length,2);deferred[0].resolve({clubId:7,unionId:9,skinBackColor:0});await flush();assert.deepEqual(applied,[]);c.requiredButton(f.node,'2').events.get('click')[0]();assert.equal(deferred.length,2);deferred[1].resolve({clubId:7,unionId:9,skinBackColor:1});await flush();assert.deepEqual(applied,['new-close:1']);
 life.onShow(f,context('old-dispose'));c.requiredButton(f.node,'2').events.get('click')[0]();await flush();assert.equal(deferred.length,3);life.onDestroy();
 life.onShow(f,context('new-dispose'));c.requiredButton(f.node,'3').events.get('click')[0]();await flush();assert.equal(deferred.length,4);deferred[2].reject(new Error('late old error'));await flush();assert.deepEqual(applied,['new-close:1']);c.requiredButton(f.node,'0').events.get('click')[0]();assert.equal(deferred.length,4);deferred[3].resolve({clubId:7,unionId:9,skinBackColor:3});await flush();assert.deepEqual(applied,['new-close:1','new-dispose:3']);
});
test('ClubSet uses the current Message buttons: cancel never mutates, confirm is single-shot, and failure can retry',async()=>{
 const registrations=new Map(),closed=[],packets=[],tips=[];let attempt=0;
 const confirmations=[];
 const makeConfirmation=()=>{const form=fixture('assets/Common/Prefab/Message.prefab');new Node('Canvas').addChild(form.node);confirmations.push(form);return form;};
 const forms={register:(p,v)=>registrations.set(p,v),close:p=>closed.push(p),show:async(path,_id,_args,message)=>{if(path==='UIMessage')return makeConfirmation();tips.push(message);return null;}};
 const client={request:async(route,body)=>{packets.push([route,body]);attempt++;if(attempt===1)throw new Error('server refused');return{closed:true};}};
 const controller=new Admin(forms,client,1);controller.install();const life=registrations.get('ui/club/ClubSet').lifecycle;const form=fixture('assets/Club/Prefab/ClubSet.prefab');
 life.onShow(form,{clubId:7,minister:2,mode:'club'});
 controller.requiredButton(form.node,'Btn_DissolveClub').events.get('click')[0]();await flush();
 const first=confirmations.at(-1);assert.ok(first.node.getChildByName('Btn_Sure').getComponent(Button));assert.ok(first.node.getChildByName('Btn_Cancel').getComponent(Button));assert.ok(first.node.getChildByName('Btn_Close').getComponent(Button));
 first.node.getChildByName('Btn_Cancel').events.get('click')[0]();await flush();assert.equal(packets.length,0);assert.equal(closed.at(-1),'UIMessage');
 controller.requiredButton(form.node,'Btn_DissolveClub').events.get('click')[0]();await flush();const second=confirmations.at(-1);const accept=second.node.getChildByName('Btn_Sure').events.get('click')[0];accept();accept();await flush();
 assert.equal(JSON.stringify(packets),JSON.stringify([['club.CClubClose',{clubId:7}]]));assert.equal(tips.at(-1),'俱乐部解散失败');assert.equal(closed.includes('ui/club/ClubSet'),false);
 controller.requiredButton(form.node,'Btn_DissolveClub').events.get('click')[0]();await flush();confirmations.at(-1).node.getChildByName('Btn_Sure').events.get('click')[0]();await flush();
 assert.equal(JSON.stringify(packets),JSON.stringify([['club.CClubClose',{clubId:7}],['club.CClubClose',{clubId:7}]]));assert.equal(tips.at(-1),'俱乐部已解散');assert.ok(closed.includes('ui/club/ClubSet'));
 life.onClose();for(const name of ['Btn_Sure','Btn_Cancel','Btn_Close'])assert.equal((confirmations.at(-1).node.getChildByName(name).events.get('click')??[]).length,0);
});
test('ClubSet mapping and source retire old interface path only',()=>{
 const registry=load('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');assert.equal(registry.resolveModulePrefabAsset('ui/club/ClubSet').asset,'Prefab/ClubSet');
 for(const path of ['assets/Club/Code/Runtime/ClubSetController.ts','assets/Club/Code/Runtime/LegacyClubMainController.ts'])assert.doesNotMatch(read(path),/ui\/club\/ClubManage['"]/);
 assert.doesNotMatch(read('assets/Club/Code/Runtime/ClubSetController.ts'),/btn_diamond/);
});
