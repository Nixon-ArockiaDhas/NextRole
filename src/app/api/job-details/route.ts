import {createHash} from 'node:crypto';
import {currentAccount,limit} from '@/services/accounts';
import {database} from '@/services/database';
import {scrapeJobFromUrl,validateJobUrl} from '@/services/job-url-scraper';
import {atsMatch,jobMetadata} from '@/services/ats-match';
import {postingDetails} from '@/connectors/greenhouse-jobs';
export async function GET(request:Request){
 const account=await currentAccount();if(!account)return new Response(null,{status:401});
 if(!await limit('job-details:'+account._id,40))return new Response(null,{status:429});
 const raw=new URL(request.url).searchParams.get('url')||'';if(raw.length>2048||!validateJobUrl(raw))return new Response(null,{status:400});
 const {db}=await database();const key=createHash('sha256').update(raw).digest('hex');
 const cached=await db.collection('jobDetailCache').findOne({userId:account._id,key,expiresAt:{$gt:new Date()}});
 let details=cached?.details;
 if(!details){const scraped=await scrapeJobFromUrl(raw);if(!scraped?.description)return Response.json({error:'The board did not provide a readable description.'},{status:422});details={description:scraped.description,location:scraped.location};await db.collection('jobDetailCache').updateOne({userId:account._id,key},{$set:{details,expiresAt:new Date(Date.now()+86400000)}},{upsert:true});}
 const resume=await db.collection('masterResumes').findOne({userId:account._id,text:{$type:'string',$ne:''}},{sort:{uploadedAt:-1},projection:{text:1,extracted:1}});
 const meta=postingDetails(details.description);
 return Response.json({description:meta.description,ats:atsMatch(resume?.text?.trim()||(Object.keys(resume?.extracted||{}).length?JSON.stringify(resume?.extracted):''),meta.description),...jobMetadata(meta.description,details.location,meta.salary),minimumYears:meta.minimumYears},{headers:{'Cache-Control':'private, no-store'}});
}
