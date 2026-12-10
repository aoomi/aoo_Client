import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const require=createRequire(import.meta.url);
const ts=require('../../../Admin/node_modules/typescript');
const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
class Component{}
class Button extends Component{static EventType={CLICK:'click'};}
class Toggle extends Component{static EventType={TOGGLE:'toggle'};isChecked=false;}
class Label extends Component{string='';}
class RichText extends Label{}
class EditBox extends Label{}
class Layout extends Component{updateLayout(){}}
class ScrollView extends Component{scrollToTop(){}}
class Node {
    constructor(name){this.name=name;this.children=[];this.components=new Map();this.events=new Map();this.active=true;this.isValid=true;}
    addChild(node){node.removeFromParent();this.children.push(node);node.parent=this;}
    removeFromParent(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
    getComponent(type){return this.components.get(type)??null;}
    on(e,fn){this.events.set(e,[...(this.events.get(e)??[]),fn]);}
    off(e,fn){this.events.set(e,(this.events.get(e)??[]).filter(f=>f!==fn));}
    emit(e){for(const fn of this.events.get(e)??[])fn();}
    destroy(){this.removeFromParent();this.isValid=false;}
}
function instantiate(original){
    const out=new Node(original.name);out.active=original.active;
    for(const [type,c] of original.components)out.components.set(type,Object.assign(new type(),c));
    for(const child of original.children)out.addChild(instantiate(child));
    return out;
}
const cc={Component,Button,Toggle,Label,RichText,EditBox,Layout,ScrollView,Node,instantiate};
const prefab=JSON.parse(read('assets/Club/Prefab/ClubMsg.prefab'));
const source=read('assets/Club/Code/Runtime/ClubDynamicController.ts');
const compiled=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
assert.equal(compiled.diagnostics.length,0);
function fixture(){
    const local={exports:{}}, registrations=new Map(), calls=[], responses=[];
    const ccModules=name=>name==='cc'?cc:name.endsWith('InfiniteScrollTrigger')?{
        InfiniteScrollTrigger:{bind:(scroll,cb)=>{scroll.next=cb;return()=>{scroll.next=null;};}},
    }:{coverClubViewportOverlay:()=>{}};
    vm.runInNewContext(compiled.outputText,{require:ccModules,exports:local.exports,console,Intl,Error});
    const client={request:async (action,packet)=>{
        calls.push([action,packet]);return await responses.shift()?.();
    }};
    const forms={register:(path,option)=>registrations.set(path,option),close:()=>{},show:async()=>{}};
    const controller=new local.exports.ClubDynamicController(forms,client);controller.install();
    const nodes=new Map(), kinds={'cc.Button':Button,'cc.Toggle':Toggle,'cc.Label':Label,'cc.RichText':RichText,'cc.EditBox':EditBox,'cc.ScrollView':ScrollView,'cc.Layout':Layout};
    for(const [i,row] of prefab.entries())if(row.__type__==='cc.Node')nodes.set(i,new Node(row._name));
    for(const [i,node] of nodes) {
        node.active=prefab[i]._active!==false;
        for(const child of prefab[i]._children??[])node.addChild(nodes.get(child.__id__));
        for(const entry of prefab[i]._components??[]) {
            const row=prefab[entry.__id__],type=kinds[row.__type__];
            if(!type)continue;
            const c=new type();
            if(type===ScrollView)c.content=nodes.get(row._content?.__id__);
            if(type===Label)c.string=row._string;
            node.components.set(type,c);
        }
    }
    const root=[...nodes.values()].find(node=>!node.parent);
    const msg=registrations.get('ui/club/ClubMsg').lifecycle;
    return {controller,node:root,msg,calls,responses};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const reply=(clubId,items,hasMore=false)=>({clubId,items,hasMore});
const event=(kind,overrides={})=>({kind,occurredAt:'2026-12-10T16:02:00Z',targetDisplayId:'7103',targetName:'&夹具',operatorDisplayId:'7104',operatorName:'夹具管理',...overrides});
test('authored ClubMsg window renders actual joins/leaves, Shanghai time and ID/remark filters',async()=>{
    const f=fixture();
    f.responses.push(()=>reply(8,[event('JOIN_ACCEPTED')],true));
    f.msg.onShow(f,{id:8,unionId:41});await tick();
    const c=f.controller, b=c.msgBindings;
    assert.equal(f.calls[0][0],'club.CClubMemberLifecycleMessages');
    assert.equal(f.calls[0][1].clubId,8);
    assert.equal('unionId' in f.calls[0][1],false);
    assert.equal(c.msgRows.length,1);
    assert.equal(c.msgNode(c.msgRows[0],'Msg',RichText).getComponent(RichText).string,'&amp;夹具（ID:7103）接受邀请加入亲友圈');
    assert.match(c.msgNode(c.msgRows[0],'Time',Label).getComponent(Label).string,/12\/11/);
    b.target.string='未提交';
    f.responses.push(()=>reply(8,[event('REMOVED')]));
    b.scroll.next();await tick();
    assert.equal(f.calls.at(-1)[1].pid,'','unsubmitted edits must not mix pages');
    assert.equal(c.msgRows.length,2);
    b.scroll.next();assert.equal(f.calls.length,2);
    b.target.string='圈内备注';b.operator.string='7104';
    f.responses.push(()=>reply(8,[event('EXIT_SELF')]));
    const exit=c.msgNode(f.node,'Btn_Exit',Toggle);exit.getComponent(Toggle).isChecked=true;exit.emit('toggle');await tick();
    assert.equal(f.calls.at(-1)[1].kind,2);
    assert.equal(f.calls.at(-1)[1].pid,'圈内备注');
    assert.equal(f.calls.at(-1)[1].execPid,'7104');
    assert.equal(c.msgRows.length,1);
    assert.match(c.msgNode(c.msgRows[0],'Msg',RichText).getComponent(RichText).string,/主动退出/);
    f.msg.onClose();
    assert.equal(c.msgRows.length,0);
});
test('true empty, cross-club payload and authorization failure are distinguishable',async()=>{
    const f=fixture();const c=f.controller;
    const status=()=>c.msgNode(c.msgStatusNode,'Msg',RichText).getComponent(RichText).string;
    f.responses.push(()=>reply(8,[]));f.msg.onShow(f,{clubId:8});await tick();
    assert.match(status(),/没有成员加入/);
    const find=c.msgNode(f.node,'Btn_Find',Button);
    f.responses.push(()=>reply(9,[event('JOIN_SELF')]));find.emit('click');await tick();
    assert.equal(c.msgRows.length,0);assert.match(status(),/暂时无法读取/);
    f.responses.push(()=>{throw new Error('manager required');});find.emit('click');await tick();
    assert.match(status(),/没有权限查看/);
    f.msg.onClose();assert.equal(c.msgStatusNode,null);
});
