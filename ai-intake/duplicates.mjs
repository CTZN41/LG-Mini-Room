import {scanModel} from '../catalog.mjs';

const fold = code => code.toUpperCase().replace(/[OIBS]/g, c=>({O:'0',I:'1',B:'8',S:'5'})[c]);

function related(a,b){
  if(a===b)return '동일 모델명';
  const x=fold(a),y=fold(b);
  if(x===y)return '영문·숫자 오인식 가능';
  const [base,longer]=x.length<y.length?[x,y]:[y,x];
  if(base.length>=4 && longer.startsWith(base) && /^(?:[-.][A-Z0-9-]{1,12}|AK0R|AKR)$/.test(longer.slice(base.length)))
    return '접미 코드 차이';
  if(x.replaceAll('-','')===y.replaceAll('-',''))return '구분 기호 차이';
}

// Candidates never become aliases without an explicit decision in the review queue.
export function duplicateCandidates(db,row){
  const evidence=JSON.parse(row.evidence||'{}');
  const excluded=new Set(evidence.distinctIds||[]);
  const matches=new Map();
  const rows=db.prepare('SELECT p.product_id id,p.model_name code,p.product_name name,p.fridge_display_name display,i.sha256 hash FROM products p LEFT JOIN images i USING(image_id) WHERE p.category=? ORDER BY p.product_id').all(row.category);
  const byCode=new Map();
  for(const {label,model_code} of db.prepare('SELECT label,model_code FROM camera_label').all()){
    const reason=related(row.code,label);
    if(reason)byCode.set(model_code,reason);
  }
  for(const product of rows){
    const {id,code,hash}=product;
    if(excluded.has(id)||matches.has(code))continue;
    const reason=related(row.code,code)||byCode.get(code);
    // Series names and gallery photos are shared across models. The hash only
    // protects the review action against changes to an already matched item.
    if(!reason)continue;
    const target=scanModel(code);
    if(target.status!=='collectible'||target.id!==id||target.category!==row.category)continue;
    matches.set(code,{id,code,name:product.display||product.name,reasons:[reason],hash});
  }
  return [...matches.values()];
}
