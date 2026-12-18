'use client';
import {TrackingActions} from "./document-actions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {Dialog,DialogContent,DialogTitle} from "@/components/ui/dialog";
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {Search,GripVertical,ArrowUpRight,MapPin,X,Plus} from 'lucide-react';
import {trackingStatuses} from '@/services/tracking-schema';
import {PortalLogo} from './portal-logo';
import {notify} from './snackbar';
import type {TrackedApplication} from './workspace';
const columns=[{name:'Saved',states:['Opened'],target:'Opened',color:'#8b829f'},{name:'Applied',states:['Applied'],target:'Applied',color:'#7954dc'},{name:'Interviews',states:['In interview','Interview closed','HR discussion'],target:'In interview',color:'#c08b32'},{name:'Offers',states:['Offer'],target:'Offer',color:'#348cac'},{name:'Accepted',states:['Accepted'],target:'Accepted',color:'#31936c'},{name:'Closed',states:['Rejected','Withdrawn','Closed'],target:'Closed',color:'#a27887'}];
export function KanbanBoard({applications}:{applications:TrackedApplication[]}){
 const [cards,setCards]=useState(applications),[query,setQuery]=useState(''),[board,setBoard]=useState(''),[dragged,setDragged]=useState(''),[over,setOver]=useState(''),[busy,setBusy]=useState(''),[round,setRound]=useState(''),[pending,setPending]=useState<{id:string;status:string}|null>(null);
 useEffect(()=>setCards(applications),[applications]);
 async function move(id:string,status:string,interviewLevel=''){
  if(busy)return;
  if(status==='In interview'&&!interviewLevel){setRound(cards.find(c=>c.sourceId===id)?.interviewLevel||'');setPending({id,status});return;}
  const previous=cards;setBusy(id);setCards(items=>items.map(c=>c.sourceId===id?{...c,status,interviewLevel}:c));
  try{const r=await fetch('/api/applications/'+id+'/status',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status,interviewLevel})});if(!r.ok)throw new Error();notify('Moved to '+status+'.','success');}catch{setCards(previous);notify('Could not move the card. Please retry.','error')}finally{setBusy('');setPending(null)}
 }
 const visible=cards.filter(c=>(!board||c.board===board)&&[c.title,c.company,c.location,c.status].join(' ').toLowerCase().includes(query.toLowerCase()));
 return <section className="kanban-workspace"><div className="kanban-toolbar"><div><strong>Application board</strong><span>{cards.length} roles</span></div><label className="kanban-search"><Search size={16}/><Input aria-label="Search tracked jobs" placeholder="Search applications" value={query} onChange={e=>setQuery(e.target.value)}/></label><NativeSelect aria-label="Filter tracked job board" value={board} onChange={e=>setBoard(e.target.value)}><option value="">All boards</option>{[...new Set(cards.map(c=>c.board).filter(Boolean))].map(b=><option key={b}>{b}</option>)}</NativeSelect><a className="button compact" href="#add-tracked-job" onClick={()=>{const form=document.getElementById("add-tracked-job");if(form instanceof HTMLDetailsElement)form.open=true}}><Plus size={15}/> Add job</a></div>
 <div className="kanban-scroll"><div className="kanban-columns">{columns.map(column=>{const jobs=visible.filter(c=>column.states.includes(c.status));return <section key={column.name} className={'kanban-column '+(over===column.name?'is-over':'')} onDragOver={e=>{e.preventDefault();setOver(column.name)}} onDragLeave={()=>setOver('')} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(cards.some(c=>c.sourceId===id)&&!column.states.includes(cards.find(c=>c.sourceId===id)!.status))void move(id,column.target);setOver('');setDragged('')}}><header><i style={{background:column.color}}/><h2>{column.name}</h2><span>{jobs.length}</span></header><div className="kanban-card-stack">{jobs.map(card=><Card key={card.sourceId} className={`kanban-card ${dragged===card.sourceId?'is-dragging':''} ${busy===card.sourceId?'is-saving':''}`} draggable={!busy} onDragStart={e=>{e.dataTransfer.setData('text/plain',card.sourceId);e.dataTransfer.effectAllowed='move';setDragged(card.sourceId)}} onDragEnd={()=>{setDragged('');setOver('')}}><div className="kanban-card-top"><PortalLogo name={card.board||'Job'}/><span>{card.company}</span><GripVertical size={15}/><TrackingActions id={card.sourceId} title={card.title} url={card.url}/></div><h3><Link href={'/applications/'+card.sourceId}>{card.title}</Link></h3>{card.location&&<p><MapPin size={12}/>{card.location}</p>}{card.interviewLevel&&<span className="kanban-round">{card.interviewLevel}</span>}<footer><NativeSelect aria-label={'Move '+card.title} value={card.status} disabled={Boolean(busy)} onChange={e=>void move(card.sourceId,e.target.value)}>{trackingStatuses.map(s=><option key={s}>{s}</option>)}</NativeSelect><Link href={'/applications/'+card.sourceId} aria-label={'Open '+card.title}><ArrowUpRight size={16}/></Link></footer></Card>)}{!jobs.length&&<div className="kanban-empty">Drop a role here</div>}</div></section>})}</div></div>
 <Dialog open={Boolean(pending)} onOpenChange={open=>{if(!open)setPending(null)}}><DialogContent className="kanban-round-dialog" showCloseButton={false} aria-describedby={undefined}><form onSubmit={e=>{e.preventDefault();if(pending&&round.trim())void move(pending.id,pending.status,round.trim())}}><header><DialogTitle>Interview round</DialogTitle><Button type="button" className="icon-button" onClick={()=>setPending(null)} aria-label="Cancel"><X size={18}/></Button></header><label>Round or level<Input autoFocus required maxLength={80} value={round} onChange={e=>setRound(e.target.value)} placeholder="e.g. Portfolio review"/></label><Button type="submit" className="button" disabled={Boolean(busy)}>Move to interviews</Button></form></DialogContent></Dialog>
 </section>;
}
