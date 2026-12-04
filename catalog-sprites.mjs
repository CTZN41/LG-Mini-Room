// The catalog owns the PNG bytes. Models and poses may share the same artwork.
export function ensureSpriteStore(db){
  if(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='view' AND name='reviewed_product_art'").get())return;
  db.exec('SAVEPOINT sprite_schema');
  try{
    db.exec(`CREATE TABLE IF NOT EXISTS catalog_sprite_images(asset TEXT PRIMARY KEY, png BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS catalog_sprite_views(
        product_id INTEGER NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
        view TEXT NOT NULL, asset TEXT NOT NULL REFERENCES catalog_sprite_images(asset),
        meta TEXT NOT NULL DEFAULT '{}', receipt TEXT UNIQUE, PRIMARY KEY(product_id,view));`);
    if(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='reviewed_product_art'").get()){
      db.exec(`INSERT INTO catalog_sprite_images SELECT 'review:'||receipt,png FROM reviewed_product_art;
        INSERT INTO catalog_sprite_views(product_id,view,asset,receipt)
          SELECT product_id,'front','review:'||receipt,receipt FROM reviewed_product_art;
        DROP TABLE reviewed_product_art;`);
    }
    // Older review workers continue to read, replace and remove their own original PNG.
    db.exec(`CREATE VIEW reviewed_product_art AS SELECT v.product_id,v.receipt,i.png
      FROM catalog_sprite_views v JOIN catalog_sprite_images i USING(asset) WHERE v.receipt IS NOT NULL;
      CREATE TRIGGER review_sprite_add INSTEAD OF INSERT ON reviewed_product_art BEGIN
        INSERT INTO catalog_sprite_images VALUES('review:'||NEW.receipt,NEW.png);
        INSERT INTO catalog_sprite_views(product_id,view,asset,receipt) VALUES(NEW.product_id,'front','review:'||NEW.receipt,NEW.receipt);
      END;
      CREATE TRIGGER review_sprite_change INSTEAD OF UPDATE OF png ON reviewed_product_art BEGIN
        UPDATE catalog_sprite_images SET png=NEW.png WHERE asset='review:'||OLD.receipt;
      END;
      CREATE TRIGGER review_sprite_remove INSTEAD OF DELETE ON reviewed_product_art BEGIN
        DELETE FROM catalog_sprite_views WHERE receipt=OLD.receipt;
        DELETE FROM catalog_sprite_images WHERE asset='review:'||OLD.receipt;
      END;
      CREATE TRIGGER review_sprite_cleanup AFTER DELETE ON catalog_sprite_views WHEN OLD.receipt IS NOT NULL BEGIN
        DELETE FROM catalog_sprite_images WHERE asset=OLD.asset;
      END;`);
    db.exec('RELEASE sprite_schema');
  }catch(e){db.exec('ROLLBACK TO sprite_schema; RELEASE sprite_schema');throw e;}
}
