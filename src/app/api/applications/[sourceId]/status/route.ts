import {boundedJson} from "@/services/http-json";
import {currentAccount,limit} from '@/services/accounts';
import {applicationOrigin} from '@/services/request-origin';
import {trackingUpdate} from '@/services/tracking-schema';
import {database,audit} from '@/services/database';
export async function PATCH(request:Request,{params}:{params:Promise<{sourceId:string}>}){
 if(request.headers.get('origin')!==applicationOrigin(request))return new Response(null,{status:403});
 const account=await currentAccount();if(!account)return new Response(null,{status:401});
 if(!await limit('kanban:'+account._id,120))return new Response(null,{status:429});
 if(Number(request.headers.get('content-length'))>4096)return new Response(null,{status:413});
 let input;try{input=trackingUpdate.safeParse({...await boundedJson(request),sourceId:(await params).sourceId})}catch{return new Response(null,{status:400})}
 if(!input.success)return Response.json({error:'Choose a status and provide an interview round.'},{status:400});
 const {client,db}=await database();
 try{await client.withSession(s=>s.withTransaction(async()=>{
 const key={userId:account._id,sourceId:input.data.sourceId,removed:{$ne:true}};
 const previous=await db.collection('applications').findOne(key,{session:s});if(!previous)throw new Error('missing');
 const now=new Date();await db.collection('applications').updateOne(key,{$set:{status:input.data.status,interviewLevel:input.data.status==='In interview'?input.data.interviewLevel:'',updatedAt:now,...(input.data.status==='Applied'&&!previous.appliedAt?{appliedAt:now}:{})}},{session:s});
 await db.collection('applicationEvents').insertOne({userId:account._id,sourceId:input.data.sourceId,previousStatus:previous.status,status:input.data.status,interviewLevel:input.data.interviewLevel,at:now,actor:'USER'},{session:s});
 await audit(account._id,'Application status updated',input.data.sourceId,'USER',s,{previousStatus:previous.status,status:input.data.status});
 }));return Response.json({saved:true,status:input.data.status},{headers:{'Cache-Control':'no-store'}});}catch{return Response.json({error:'Could not move this application.'},{status:409})}
}
