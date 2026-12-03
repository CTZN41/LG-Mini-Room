const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const path=require('node:path');

const db=new DatabaseSync(path.join(__dirname,'data','furniture.sqlite'),{readOnly:true});
let collection,atlas;
try{
  collection=Object.fromEntries(db.prepare('SELECT * FROM furniture ORDER BY rowid').all().map(
    ({sku,name,category,price,width:w,depth:d,detail})=>[sku,{name,category,price,w,d,detail,variants:{}}]));
  for(const {sku,id,name} of db.prepare('SELECT * FROM variants ORDER BY rowid').all())
    collection[sku].variants[id]={name,views:[]};
  for(const {sku,variant,direction,...rect} of db.prepare('SELECT * FROM frames ORDER BY direction').all())
    collection[sku].variants[variant].views[direction]=rect;
  atlas=Buffer.from(db.prepare('SELECT png FROM artwork WHERE id=1').get().png);
}finally{db.close()}
const version=createHash('sha256').update(atlas).digest('hex').slice(0,16);
module.exports={collection,atlas,version};
