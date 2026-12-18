import {installAiHomeLights} from './install-ai-home-lights.mjs';
import {installSprites} from './install-product-sprites.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {link, open, readFile, unlink} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';

const bundle = new URL('../data/dev-catalog/', import.meta.url);
const target = fileURLToPath(new URL('../data/lg_appliances.db', import.meta.url));
const digest = data => createHash('sha256').update(data).digest('hex');

async function existingCatalog(manifest) {
  let handle;
  try {
    handle = await open(target, 'r');
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  try {
    const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({autoClose:false})) hash.update(chunk);
    const installed = hash.digest('hex');
    if (installed === manifest.sha256) {
      console.log('개발용 제품 DB가 이미 설치되어 있습니다.', manifest.version);
    } else if (installed === '9d34b47a6b3c2bd223d28009dda00c02e420640bc1e5c5f1ae39788f909617eb') {
      throw Error('이전 팀 개발 DB(2026-11-30.1)가 설치돼 있습니다. 설치방법.md의 “기존 팀 개발 DB 갱신”을 따라 주세요.');
    } else {
      const db = new DatabaseSync(target, {readOnly:true});
      try {
        const row = db.prepare('SELECT count(*) AS n FROM products').get();
        if (!row.n) throw Error('기존 제품 DB에 제품이 없습니다.');
        if (installed === '27de1927b2c8e5b2a512fb0a4908a6d93cd7418e2caab5c63ac3f84b485fdb3c' ||
            installed === 'ee462d61012be013b3aae6d2dddf8d2ccd90d2658bb3c0a2b2b171cd35b75415' ||
            installed === '586a16ae9e737a439358220c5a9987849c95a2ac8df158fd8038f0d4f4270e86' ||
            installed === 'f19e14de2986046e6a504e3c2852d1f2397566a6dc7f678b05beb34fde7c057e' ||
            installed === '7912d28e8fb8fc220d35a6e71252efd03a10c6d59be9249472b40159a15106a5' ||
            installed === 'afcafcca67a88470562b1236b94e0255c91a1b3cb595902e0e67d8a3c4d818a4') {
          console.warn('이전 팀 개발 DB입니다. 제품 목록을 갱신하려면 설치방법.md의 “기존 팀 개발 DB 갱신”을 따라 주세요.');
        }
        console.log('기존 제품 DB를 유지합니다. 제품', row.n, '행. 개발판으로 교체하려면 기존 파일을 먼저 다른 경로에 보관하세요.');
      } finally {
        db.close();
      }
    }
    return true;
  } finally {
    await handle.close();
  }
}

async function setup() {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', bundle), 'utf8'));
  if (await existingCatalog(manifest)) {
    const check=new DatabaseSync(target,{readOnly:true});
    let installed;
    try{installed=check.prepare("SELECT 1 FROM sqlite_schema WHERE name='catalog_product_types'").get()}finally{check.close()}
    if(!installed){
      const sql=await readFile(new URL('./catalog-product-types.sql',import.meta.url),'utf8');
      const db=new DatabaseSync(target);
      try{db.exec(sql)}finally{db.close()}
    }
    return;
  }
  const compressed = await readFile(new URL('catalog.sqlite.gz', bundle));
  if (digest(compressed) !== manifest.archiveSha256) throw Error('압축 파일 SHA-256 불일치');
  const bytes = gunzipSync(compressed, {maxOutputLength:manifest.bytes});
  if (bytes.length !== manifest.bytes || digest(bytes) !== manifest.sha256) throw Error('개발 DB SHA-256 불일치');
  const temp = target + '.' + randomUUID() + '.tmp';
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    // Publish only the complete file and never replace a concurrent install.
    try {
      await link(temp, target);
    } catch (error) {
      if (error.code === 'EEXIST' && await existingCatalog(manifest)) return;
      throw error;
    }
    console.log('개발용 제품 DB 설치 완료', manifest.version, '·', manifest.products, '행 · 사진', manifest.images, '장');
  } finally {
    await unlink(temp);
  }
}

setup().then(()=>installAiHomeLights(target)).then(()=>console.log('제품 도트',installSprites(target))).catch(error => { console.error('제품 DB 설치 실패:', error.message); process.exitCode = 1; });
