import {after} from 'next/server';
import {cachedMatches,refreshMatches} from '@/services/match-cache';
import {MatchesLoader} from './matches-loader';
export async function Inbox({userId}:{userId:string}){
 const snapshot=await cachedMatches(userId);
 if(!snapshot||Date.now()-snapshot.updatedAt.getTime()>15*60000)after(()=>refreshMatches(userId));
 return <MatchesLoader initial={snapshot?.result??null}/>;
}
