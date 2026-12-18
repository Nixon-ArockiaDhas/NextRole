// A transparent resume/JD coverage estimate, not an employer's private ATS result.
const stop = new Set('about above after again against also among and any are because been before being between both but can candidate candidates company could day days does each for from full good great has have having help how into its job jobs join like looking many more most must new not now our out over per position preferred qualifications required requirements role she should skills some such team teams than that the their them then there these they this those through time use used using very was way well were what when where which who will with work working would you your years year experience including ability responsibilities strong excellent opportunity'.split(' '));
const norm=(text:string)=>text.replace(/https?:\/\/[^\s<>]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,' ').replace(/<[^>]*>|&[a-z0-9#]+;/gi,' ').toLowerCase().replace(/[^a-z0-9+#.]+/g,' ').replace(/\.(?=\s|$)/g,'').trim();
export function atsMatch(resume:string, description:string) {
 if(!resume.trim() || description.trim().length<80)return {score:null,matched:[] as string[],missing:[] as string[],terms:[] as string[]};
 const frequencies=new Map<string,number>();
 for(const token of norm(description).split(' '))if(token.length>=3&&!stop.has(token)&&!/^\d/.test(token))frequencies.set(token,(frequencies.get(token)||0)+1);
 const terms=[...frequencies].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([term])=>term);
 const content=' '+norm(resume)+' ';
 const matched=terms.filter(term=>content.includes(' '+term+' '));
 const missing=terms.filter(term=>!matched.includes(term));
 const total=terms.reduce((sum,term)=>sum+Math.min(frequencies.get(term)!,3),0);
 const covered=matched.reduce((sum,term)=>sum+Math.min(frequencies.get(term)!,3),0);
 return {score:total?Math.round(100*covered/total):null,matched,missing:missing.slice(0,10),terms};
}
export function jobMetadata(description:string,location='',provided?:{currency:string;minimum:number;maximum:number}|null, remote=false) {
 const salary=provided || null;
 const mode=/\bhybrid\b/i.test(description+' '+location)?'Hybrid':remote||/\bremote\b/i.test(description+' '+location)?'Remote':/\bon[ -]?site\b|in[ -]?office/i.test(description)?'On-site':'Unspecified';
 const employment=/\bpart[ -]?time\b/i.test(description)?'Part-time':/\bintern(ship)?\b/i.test(description)?'Internship':/\bcontract\b/i.test(description)?'Contract':/\bfull[ -]?time\b/i.test(description)?'Full-time':'Unspecified';
 return {salary,mode,employment};
}
