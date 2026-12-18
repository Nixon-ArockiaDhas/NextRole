import {createHash} from 'node:crypto';
import {searchScope,type SearchScope} from './job-regions';
export const scopeKey=(userId:string,scope:SearchScope)=>userId+':'+createHash('sha256').update(JSON.stringify(searchScope(scope))).digest('hex').slice(0,24);
import {randomUUID} from 'node:crypto';
import { database } from './database';
import { discoverMatches } from './discovery';
export type MatchResult=NonNullable<Awaited<ReturnType<typeof discoverMatches>>>;
export async function cachedMatches(userId:string,scope:SearchScope={}) {
 const {db}=await database();
 return db.collection<{_id:string;userId?:string;version?:number;result:MatchResult|null;updatedAt:Date;error?:boolean}>('matchSnapshots').findOne({_id:scopeKey(userId,scope),version:3});
}
export async function refreshMatches(userId:string,scope:SearchScope={}) {
 const {db}=await database();const id=scopeKey(userId,scope);const now=new Date(),owner=randomUUID();const lease=db.collection<{_id:string;until:Date;owner:string}>('matchRefreshLeases');
 try {const lock=await lease.findOneAndUpdate({_id:id,until:{$lte:now}},{$set:{until:new Date(Date.now()+280000),owner}},{upsert:true,returnDocument:'after'});if(!lock)return;}catch(e){if((e as {code?:number}).code===11000)return;throw e;}
 try {const result=await discoverMatches(userId,undefined,scope);await db.collection<{_id:string;userId?:string;version?:number;result?:MatchResult|null;updatedAt:Date;error:boolean}>('matchSnapshots').updateOne({_id:id},{$set:{userId,version:3,result,updatedAt:new Date(),error:false}},{upsert:true});}
 catch {await db.collection<{_id:string;userId?:string;version?:number;result?:MatchResult|null;updatedAt:Date;error:boolean}>('matchSnapshots').updateOne({_id:id},{$set:{userId,version:3,error:true,updatedAt:new Date()}},{upsert:true});}
 finally {await lease.deleteOne({_id:id,owner});}
}
