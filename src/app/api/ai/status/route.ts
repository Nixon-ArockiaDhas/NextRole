import {currentAccount,limit} from "@/services/accounts";
import {engineStatus} from "@/services/ai/ollama";
export async function GET() {
  const account=await currentAccount();
  if(!account)return new Response(null,{status:401});
  if(!await limit("ai-health:"+account._id,6))return new Response(null,{status:429});
  return Response.json(await engineStatus(),{headers:{"Cache-Control":"no-store"}});
}
