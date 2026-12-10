import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTypeScript } from '../helpers/load-typescript.mjs';
const { xmlRoomCardQuote, withJointDebuggingField, jointDebuggingSelected } = loadTypeScript(new URL('../../assets/Modules/CreateRoom/Code/XmlRoomRuleGroups.ts',import.meta.url));
test('robot submission accepts the Boolean emitted by a single-flag checkbox',()=>{
 for(const value of [true,[true]])assert.equal(jointDebuggingSelected(value),true);
 for(const value of [false,undefined,[],['true'],'true'])assert.equal(jointDebuggingSelected(value),false);
});
const configuration = {ui:{xmlGroupFormat:'chess-groups-v1',roomCardCosts:{208:4,312:6},fields:[
 {key:'xmlGroup_members',defaultValue:0,options:[{value:0,runtimeType:10,parameters:[2,13]},{value:1,runtimeType:10,parameters:[3,13]}]},
 {key:'xmlGroup_rounds',defaultValue:0,options:[{value:0,runtimeType:8,parameters:[8]},{value:1,runtimeType:8,parameters:[12]}]},
]}};
test('XML defaultIndex uses zero-based option indices and players*100+rounds',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(xmlRoomCardQuote(configuration,{}))),{players:2,rounds:8,key:208,amount:4});
 assert.deepEqual(JSON.parse(JSON.stringify(xmlRoomCardQuote(configuration,{xmlGroup_members:1,xmlGroup_rounds:1}))),{players:3,rounds:12,key:312,amount:6});
});
test('unpriced combinations and forged indices do not invent a fee',()=>{
 assert.equal(xmlRoomCardQuote(configuration,{xmlGroup_members:1}),null);
 assert.equal(xmlRoomCardQuote(configuration,{xmlGroup_members:99}),null);
});
test('robot control is limited to the two Chengdu games and defaults off',()=>{
 assert.equal(withJointDebuggingField(2002,[]).length,0);
 const field=withJointDebuggingField(1001,[])[0];assert.equal(field.key,'jointDebugging');assert.equal(field.defaultValue.length,0);
});
test('XML saved indices survive a schema change without changing other preferences',async()=>{
 const {ScopedPreferenceStore}=loadTypeScript(new URL('../../assets/Common/Code/Runtime/core/Storage.ts',import.meta.url));
 const data=new Map();const store=new ScopedPreferenceStore({get:k=>data.get(k)??null,set:(k,v)=>data.set(k,v),remove:k=>data.delete(k)});
 const identity={accountId:'42',gameId:1001,playVersion:'v1',schemaHash:'a'.repeat(64),selectionFormat:'XML_GROUP_INDEX_V1'};
 store.save(identity,{xmlGroup_members:1});assert.equal(store.load({...identity,schemaHash:'b'.repeat(64)}).xmlGroup_members,1);
 assert.equal(store.load({...identity,accountId:'43'}),null);
 assert.equal(store.load({...identity,selectionFormat:undefined,schemaHash:'b'.repeat(64)}),null);
});
