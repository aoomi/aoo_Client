import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTypeScript } from '../helpers/load-typescript.mjs';
const { projectPdkAuthoritativeView } = loadTypeScript(new URL('../../assets/Games/Poker/PDK/Common/Code/Runtime/PdkAuthoritativeViewAdapter.ts',import.meta.url));
test('shape-comparing attachments remain available in the legacy operation UI',()=>{
 const ruleOptions={mustBeatWhenPossible:false,tripleAttachmentMode:'EITHER_MATCH_SHAPE',fourAttachmentMode:'SINGLES',tripleWithoutAttachmentTiming:'FINAL_ONLY',specialTripleBombRanks:[]};
 const packet={roomId:123456,ownerId:42,family:'PDK',playVersion:'chengdu2001-v1.0.0',playerCount:2,stateVersion:1,phase:'WAITING',currentSeat:-1,seats:{0:{playerId:42,cards:[]},1:{playerId:43,cards:[]}},ruleOptions};
 const {snapshot}=projectPdkAuthoritativeView(packet,42);
 for(const flag of [1,2,3])assert.ok(snapshot.cfg.paixing.includes(flag));
 assert.equal(snapshot.cfg.ruleOptions.tripleAttachmentMode,'EITHER_MATCH_SHAPE');
});
