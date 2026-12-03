// The web app icon: the pixel house on a white background, offered through the manifest and the page heads.
const assert=require('node:assert/strict');
const sharp=require('sharp');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  // Every page head names the manifest and the icons.
  for(const path of ['/login','/experience','/miniroom/start','/experience/qr']){
    const response=await fetch(base+path),html=await response.text();
    assert.equal(response.status,200,path);
    assert.match(html,/<link rel="manifest" href="\/manifest\.webmanifest">/,path);
    assert.match(html,/<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/,path);
    assert.match(html,/<link rel="icon" type="image\/png" href="\/icon-192\.png">/,path);
  }
  const manifestResponse=await fetch(base+'/manifest.webmanifest');
  assert.equal(manifestResponse.status,200);
  assert.match(manifestResponse.headers.get('content-type'),/application\/manifest\+json/);
  const manifest=await manifestResponse.json();
  assert.equal(manifest.background_color,'#ffffff');
  assert.equal(manifest.display,'standalone');
  assert.ok(manifest.icons.length>=2);

  // Each icon: real PNG of its size, white background, and the artwork's own four colors only (never smoothed).
  const palette=new Set(['0,0,0','234,30,97','252,237,211','255,255,255']);
  for(const icon of manifest.icons){
    const response=await fetch(base+icon.src);
    assert.equal(response.status,200,icon.src);
    assert.equal(response.headers.get('content-type'),'image/png');
    const image=sharp(Buffer.from(await response.arrayBuffer())),meta=await image.metadata();
    assert.equal(meta.width+'x'+meta.height,icon.sizes,icon.src);
    const {data}=await image.removeAlpha().raw().toBuffer({resolveWithObject:true});
    const colors=new Set();
    for(let i=0;i<data.length;i+=3)colors.add(data[i]+','+data[i+1]+','+data[i+2]);
    assert.deepEqual([...colors].filter(c=>!palette.has(c)),[],icon.src+' has only the artwork colors on white');
    assert.deepEqual([data[0],data[1],data[2]],[255,255,255],icon.src+' corner is white');
  }
  // The 180px icon is the supplied artwork itself, pixel for pixel, with its transparency turned white.
  const touch=await sharp(Buffer.from(await (await fetch(base+'/apple-touch-icon.png')).arrayBuffer())).raw().toBuffer({resolveWithObject:true});
  assert.equal(touch.info.width,180);assert.equal(touch.info.height,180);
  const at=(x,y)=>[...touch.data.slice((y*180+x)*3,(y*180+x)*3+3)].join(',');
  assert.equal(at(90,110),'252,237,211','the house body');
  console.log('PASS app icon: manifest, page heads, white background, untouched pixel art');
}).catch(e=>{console.error(e);process.exitCode=1});
