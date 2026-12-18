import {timingSafeEqual} from "node:crypto";
import {database} from "@/services/database";
import {registeredEngineOrigin} from "@/services/ai/registration";
export async function POST(request:Request) {
  const expected=process.env.AI_ENGINE_TOKEN || "",provided=request.headers.get("x-engine-key") || "";
  if(!expected || Buffer.byteLength(expected)!==Buffer.byteLength(provided) || !timingSafeEqual(Buffer.from(expected),Buffer.from(provided)))return new Response(null,{status:401});
  if(process.env.AI_ENGINE_DYNAMIC_HOST!=="true")return new Response(null,{status:403});
  if(Number(request.headers.get("content-length"))>4096)return new Response(null,{status:413});
  let origin:string;
  try {
    const reader=request.body?.getReader();
    if(!reader)return new Response(null,{status:400});
    const chunks:Uint8Array[]=[];
    let size=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>4096){await reader.cancel();return new Response(null,{status:413})}
      chunks.push(value);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    origin=registeredEngineOrigin(body.origin);
  }catch{return new Response(null,{status:400})}
  try {
    const response=await fetch(origin+"/api/tags",{headers:{"X-Engine-Key":expected},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!response.ok)return new Response(null,{status:503});
    const data=await response.json();
    const available=new Set((data.models || []).map((model:{name:string})=>model.name));
    if(!available.has("qwen2.5vl:7b") || !available.has("mxbai-embed-large:latest"))return new Response(null,{status:409});
    const {db}=await database();
    await db.collection<{_id:string;origin:string;expiresAt:Date}>("aiEngineHosts").updateOne({_id:"active"},{$set:{origin,expiresAt:new Date(Date.now()+10*60000)}},{upsert:true});
    return Response.json({registered:true},{headers:{"Cache-Control":"no-store"}});
  }catch{return new Response(null,{status:503})}
}
