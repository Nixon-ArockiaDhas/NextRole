'use client';
import {useEffect} from 'react';
import {usePathname,useSearchParams} from 'next/navigation';
import {useAppDispatch,useAppSelector} from '@/store/hooks';
import {navigationStarted,navigationFinished} from '@/store/store';
export function NavigationProgress(){
 const pathname=usePathname(),search=useSearchParams(),dispatch=useAppDispatch();const active=useAppSelector(s=>s.navigation);
 useEffect(()=>{dispatch(navigationFinished())},[pathname,search,dispatch]);
 useEffect(()=>{let timer:ReturnType<typeof setTimeout>;const start=()=>{dispatch(navigationStarted());clearTimeout(timer);timer=setTimeout(()=>dispatch(navigationFinished()),35000)};
 const click=(event:MouseEvent)=>{if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;const a=(event.target as Element)?.closest?.('a');if(!a||a.target==='_blank'||a.hasAttribute('download'))return;const u=new URL(a.href,location.href);if(u.origin===location.origin&&!u.pathname.startsWith('/api/')&&(u.pathname!==location.pathname||u.search!==location.search))start()};
 const submit=(event:Event)=>{if(!event.defaultPrevented)start()};
 document.addEventListener('click',click,true);document.addEventListener('submit',submit);
 return()=>{clearTimeout(timer);document.removeEventListener('click',click,true);document.removeEventListener('submit',submit)};
 },[dispatch]);
 return active?<div className="route-progress" role="progressbar" aria-label="Loading page" aria-valuetext="Loading"><span/></div>:null;
}
