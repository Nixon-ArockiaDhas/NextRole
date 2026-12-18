import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument,StandardFonts} from 'pdf-lib';
import {resumeImages} from '../src/services/resume-vision.ts';
test('PDF rendering produces page images for AI reading without a text extraction pass',async()=>{
 const pdf=await PDFDocument.create();pdf.addPage().drawText('Synthetic candidate',{font:await pdf.embedFont(StandardFonts.Helvetica),size:20});
 const pages=await resumeImages(Buffer.from(await pdf.save()).toString('base64'),'application/pdf');assert.equal(pages.length,1);assert.equal(Buffer.from(pages[0],'base64').subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 await assert.rejects(()=>resumeImages('','application/msword'),/PDF or image/);
});
