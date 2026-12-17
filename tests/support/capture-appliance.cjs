const assert=require('node:assert/strict');
const camera='https://lg-camera-lab.pages.dev';
const label=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

// Only the external reader is simulated. The file input, iframe and catalog are real.
module.exports=async function capture(page,item,button='#scanDream',reply){
  const endpoint=camera+'/scan?embed=1';
  const result=reply||(item?{status:'registered',item}:{status:'cancelled'});
  const html=`<script>
    const origin=new URL(document.referrer).origin;
    addEventListener('message',event=>{
      if(event.source!==parent || event.origin!==origin || event.data?.type!=='lgcam.photo')return;
      if(!(event.data.file instanceof Blob) || event.data.file.size!==${label.length})return;
      parent.postMessage({type:'lgcam.result',...${JSON.stringify(result)}},origin);
    });
    parent.postMessage({type:'lgcam.ready'},origin);
  </script>`;
  const handler=route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html});
  await page.route(endpoint,handler);
  try{
    const before=page.url();
    if(button==='#scanDream')await page.waitForFunction(()=>typeof document.getElementById('libraryButton')?.onclick==='function');
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.locator(button).tap().then(()=>page.locator('.camera-entry .capture').tap())]);
    assert.equal(await picker.element().getAttribute('capture'),'environment');
    const frameLoaded=page.waitForResponse(endpoint);
    await picker.setFiles({name:'label.png',mimeType:'image/png',buffer:label});
    await frameLoaded;
    await page.locator('dialog.camera-frame').waitFor({state:'detached'});
    if(button==='#scanDream')assert.equal(page.url(),before);
  }finally{await page.unroute(endpoint,handler)}
};
