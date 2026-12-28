/** Decode PNGs to RGBA in the same pinned Chromium environment. No private
 * Playwright modules or external image comparator dependencies are required. */
export async function comparePixels(page, expected, actual) {
  const result = await page.evaluate(async ({expected,actual})=>{
    async function read(encoded) {
      const img = new Image()
      img.src = 'data:image/png;base64,' + encoded
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d',{willReadFrequently:true})
      ctx.drawImage(img,0,0)
      return {width:canvas.width,height:canvas.height,pixels:ctx.getImageData(0,0,canvas.width,canvas.height).data}
    }
    const a=await read(expected), b=await read(actual)
    const width=Math.max(a.width,b.width),height=Math.max(a.height,b.height)
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
    const ctx=canvas.getContext('2d'), diff=ctx.createImageData(width,height)
    let changed=0
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const ai=(y*a.width+x)*4, bi=(y*b.width+x)*4, di=(y*width+x)*4
      const inA=x<a.width&&y<a.height,inB=x<b.width&&y<b.height
      const different=!inA||!inB||[0,1,2,3].some(c=>a.pixels[ai+c]!==b.pixels[bi+c])
      if(different){
        changed++
        diff.data.set([255,0,153,255],di)
      } else {
        const gray=Math.round((b.pixels[bi]+b.pixels[bi+1]+b.pixels[bi+2])/3)
        diff.data.set([gray,gray,gray,255],di)
      }
    }
    ctx.putImageData(diff,0,0)
    return {changed,total:width*height,expectedSize:[a.width,a.height],actualSize:[b.width,b.height],
      equal:a.width===b.width&&a.height===b.height&&changed===0,
      diff:canvas.toDataURL('image/png').split(',')[1]}
  },{expected:expected.toString('base64'),actual:actual.toString('base64')})
  return {...result,diff:Buffer.from(result.diff,'base64')}
}
