// Rendering produces pixels only. Qwen reads the document and extracts all facts.
export async function resumeImages(base64:string,mime:string):Promise<string[]> {
 const bytes=Buffer.from(base64,'base64');
 if(mime.startsWith('image/'))return [base64];
 if(mime!=='application/pdf')throw new Error('For AI reading, upload your resume as a PDF or image.');
 const {PDFDocument}=await import("pdf-lib");
 const document=await PDFDocument.load(bytes);
 if(document.getPageCount()>6)throw new Error("AI resumes support up to six PDF pages.");
 if(document.getPages().some(page=>{const {width,height}=page.getSize();return width<1||height<1||height/width>4||width/height>4}))throw new Error("Unsupported PDF page dimensions.");
 const [{PDFParse},{getData}]=await Promise.all([import('pdf-parse'),import('pdf-parse/worker')]);
 PDFParse.setWorker(getData());
 const parser=new PDFParse({data:new Uint8Array(bytes)});
 try{
  let result=await parser.getScreenshot({desiredWidth:1000,first:6,imageDataUrl:false,imageBuffer:true});
  if(result.total>6)throw new Error('AI resumes support up to six PDF pages. Please upload a shorter resume.');
  if(result.pages.reduce((sum,page)=>sum+page.data.length,0)>2700000)result=await parser.getScreenshot({desiredWidth:800,first:6,imageDataUrl:false,imageBuffer:true});
  if(!result.pages.length||result.pages.reduce((sum,page)=>sum+page.data.length,0)>2700000)throw new Error('The rendered PDF is too large. Upload a compressed PDF or individual page images.');
  return result.pages.map(page=>Buffer.from(page.data).toString('base64'));
 }finally{await parser.destroy()}
}
