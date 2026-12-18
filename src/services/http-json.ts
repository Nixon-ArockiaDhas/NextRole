export async function boundedJson(request:Request, maximum=4096) {
 const reader=request.body?.getReader();if(!reader)throw new Error('Missing body');
 const parts:Uint8Array[]=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maximum){await reader.cancel();throw new Error('Body too large')}parts.push(value)}
 return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
