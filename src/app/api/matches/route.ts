import {searchScope} from '@/services/job-regions';
import {database} from '@/services/database';
import {after} from 'next/server';
import {currentAccount,limit} from '@/services/accounts';
import {cachedMatches,refreshMatches,scopeKey} from '@/services/match-cache';
export const maxDuration=300;
export async function GET(request:Request){
 const account=await currentAccount();if(!account)return new Response(null,{status:401});
 if(!await limit('matches:'+account._id,100))return new Response(null,{status:429});
 const params=new URL(request.url).searchParams;const scope=searchScope({country:params.get("country")||"",location:params.get("location")||"",query:params.get("query")||""});
 const snapshot=await cachedMatches(account._id,scope);
 const {db}=await database();
 const lease=await db.collection<{_id:string;until:Date}>('matchRefreshLeases').findOne({_id:scopeKey(account._id,scope),until:{$gt:new Date()}});
 const stale=!snapshot||Date.now()-snapshot.updatedAt.getTime()>15*60000;
 const force=new URL(request.url).searchParams.get('refresh')==='1';
 if(stale||force)after(()=>refreshMatches(account._id,scope));
 return Response.json({result:snapshot?.result??null,ready:Boolean(snapshot),refreshing:stale||force||Boolean(lease),error:snapshot?.error||false},{headers:{'Cache-Control':'private, no-store'}});
}
