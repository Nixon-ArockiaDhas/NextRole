import {load} from 'cheerio';
import {postingDetails} from './greenhouse-jobs';
export async function remoteJobs(role:string){
 const response=await fetch('https://weworkremotely.com/remote-jobs.rss',{next:{revalidate:1800},signal:AbortSignal.timeout(8000),redirect:'error'});
 if(!response.ok)throw new Error('Remote feed unavailable');
 const xml=await response.text();if(xml.length>6000000)throw new Error('Remote feed too large');
 const $=load(xml,{xmlMode:true});const terms=role.toLowerCase().match(/[a-z]{3,}/g)?.filter(t=>!['senior','junior','lead','staff','and','the'].includes(t))||[];
 return $('item').toArray().flatMap(item=>{
  const title=$(item).find('title').text();const raw=$(item).find('link').text();const url=URL.parse(raw);
  if(!url||url.protocol!=='https:'||url.hostname!=='weworkremotely.com'||!url.pathname.startsWith('/remote-jobs/')||!terms.some(t=>title.toLowerCase().includes(t)))return [];
  const split=title.indexOf(':');const detail=postingDetails($(item).find('description').text());
  const date=new Date($(item).find('pubDate').text());
  return [{...detail,id:url.pathname,title:split>0?title.slice(split+1).trim():title,company:split>0?title.slice(0,split).trim():'Company not listed',location:'Remote - see listing for eligible countries',remote:true,url:url.href,portal:'We Work Remotely',postedAt:Number.isNaN(date.getTime())?undefined:date.toISOString(),matchingSkills:[] as string[],score:0}];
 });
}
