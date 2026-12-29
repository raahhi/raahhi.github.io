import {createHash} from 'node:crypto';

const headerSizes='(max-width:360px) clamp(76px,calc(100vw - 238px),120px), ' +
  '(max-width:640px) clamp(76px,calc(100vw - 268px),145px), (max-width:1099px) 220px, 264px';

// Use the build's pinned Chromium, with no external image service or new
// dependency. Originals remain available for the fallback and high density.
async function variants(page,bytes,widths,quality){
  const images=await page.evaluate(async ({base64,widths,quality})=>{
    const img=new Image();
    img.src='data:image/webp;base64,'+base64;
    await img.decode();
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    const output=[];
    for(const width of widths){
      if(width>=img.naturalWidth)throw Error('Upscaling disabled');
      const height=Math.round(width*img.naturalHeight/img.naturalWidth);
      const bitmap=await createImageBitmap(img,{resizeWidth:width,resizeHeight:height,resizeQuality:'high'});
      canvas.width=width;
      canvas.height=height;
      ctx.drawImage(bitmap,0,0);
      bitmap.close();
      const [format,data]=canvas.toDataURL('image/webp',quality).split(',');
      if(format!=='data:image/webp;base64'||!data)throw Error('WebP encoding failed');
      output.push({width,height,data});
    }
    return {originalWidth:img.naturalWidth,output};
  },{base64:bytes.toString('base64'),widths,quality});
  return {originalWidth:images.originalWidth,output:images.output.map(({width,height,data})=>{
    const bytes=Buffer.from(data,'base64');
    const hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);
    return {width,height,bytes,hash};
  })};
}

export async function responsiveMedia(browser,source,brandFiles,media){
  const page=await browser.newPage();
  try{
    for(const [colour,widths,sizes] of [
      ['navy',[120,160,240,272,320,448,544,800],headerSizes],
      ['gold',[240,480,720],'234px']
    ]){
      const stem='/assets/brand/raahhi-signature-'+colour;
      const src=stem+'.webp';
      const tag='class="brand-signature" src="'+src+'"';
      if(!source.includes(tag))throw Error('Signature markup missing for '+colour);
      const {originalWidth,output}=await variants(page,brandFiles.get(src),widths,1);
      const candidates=output.map(({width,bytes,hash})=>{
        const url=stem+'-'+width+'-'+hash+'.webp';
        brandFiles.set(url,bytes);
        return url+' '+width+'w';
      });
      candidates.push(src+' '+originalWidth+'w');
      const priority=colour==='gold'?' fetchpriority="low"':'';
      source=source.replaceAll(tag,tag+' srcset="'+candidates.join(', ')+'" sizes="'+sizes+'"'+priority);
    }
    // Fill the gap between the 640px card and the largest file for heavy
    // locally licensed photos. Keep the original key, alt, credits and framing.
    for(const {variants:list} of Object.values(media.map)){
      const full=list.at(-1);
      if(!full||full.width<1200||list.some(v=>v.width>=700&&v.width<1000))continue;
      const original=media.files.get(full.url);
      if(original.length<256*1024)continue;
      const {output}=await variants(page,original,[800],0.90);
      const [{width,height,hash,bytes}]=output;
      if(bytes.length>=original.length*0.8)continue;
      const url='/assets/media/preview-'+width+'-'+hash+'.webp';
      media.files.set(url,bytes);
      list.push({width,height,url});
      list.sort((a,b)=>a.width-b.width);
    }
    return source;
  }finally{await page.close()}
}
