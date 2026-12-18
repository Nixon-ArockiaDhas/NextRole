'use client';
import { Button } from "@/components/ui/button";
import {useEffect,useState,useRef} from 'react';
import type {SearchScope} from '@/services/job-regions';
import {InboxList} from './inbox-list';
import type {MatchResult} from '@/services/match-cache';
export function MatchesLoader({initial}:{initial:MatchResult|null}){
 const [result,setResult]=useState(initial),[waiting,setWaiting]=useState(!initial),[error,setError]=useState(false);
 const generation=useRef(0);
 const [scope,setScope]=useState<SearchScope>({});
 async function refresh(force=false){const current=++generation.current;setWaiting(true);try{const r=await fetch('/api/matches?'+new URLSearchParams({...scope,...(force?{refresh:'1'}:{})}),{cache:'no-store'});if(!r.ok)throw new Error();const data=await r.json();if(current!==generation.current)return;if(data.result)setResult(data.result);setWaiting(data.refreshing);setError(data.error);}catch{if(current!==generation.current)return;setError(true);setWaiting(false);}}
 useEffect(()=>{let active=true;void refresh();const timer=setInterval(()=>{if(active&&!document.hidden)void refresh();},15000);return()=>{active=false;clearInterval(timer)}},[scope]);
 return <><div className="matches-refresh"><span>{waiting?'Updating job boards in the background…':error?'Some job boards are unavailable.':'Your latest matches'}</span><Button className="button secondary compact" disabled={waiting} onClick={()=>refresh(true)}>{waiting?'Updating…':'Refresh jobs'}</Button></div><InboxList {...(result||{jobs:[],reports:[],context:'',lastRun:''})} onSearch={next=>setScope(next)}/></>;
}
