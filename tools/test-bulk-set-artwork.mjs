import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { assignBulkArtwork, validateBulkImage, validProductIds } from '../src/lib/server/bulk-set-artwork.js';

const image = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]).buffer;
const makeFixture = () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE products(id INTEGER PRIMARY KEY,slug TEXT,image_key TEXT,updated_at TEXT,published INTEGER);
    CREATE TABLE tcg_products(product_id INTEGER PRIMARY KEY,logo_url TEXT,artwork_enabled INTEGER);
    CREATE TABLE cards(id INTEGER PRIMARY KEY,product_id INTEGER);
    INSERT INTO products VALUES (51,'manual','sets/original.jpg',NULL,1),(52,'logo',NULL,NULL,1),(53,'disabled-logo',NULL,NULL,0);
    INSERT INTO tcg_products VALUES(52,'https://example.test/logo.png',1),(53,'https://example.test/logo.png',0);
    INSERT INTO cards VALUES(1,1);
  `);
  for(let i=1;i<=50;i++)sqlite.prepare('INSERT INTO products VALUES(?,?,NULL,NULL,?)').run(i,'set-'+i,i%2);
  const db = {
    prepare(sql) {
      const stmt=sqlite.prepare(sql);
      return {bind(...args) {return {
        async all(){return {results:stmt.all(...args)};},
        async first(){return stmt.get(...args)||null;},
        async run(){return {success:true,meta:{changes:Number(stmt.run(...args).changes)}};}
      };}};
    }
  };
  const objects=new Map([['sets/original.jpg','original']]);
  const bucket={
    async put(key,buffer,opts){objects.set(key,{buffer,opts});},
    async delete(key){objects.delete(key);}
  };
  return {sqlite,db,bucket,objects};
};

test('50 sets get independent photos; existing artwork, cards and publication stay intact',async()=>{
  const {sqlite,db,bucket,objects}=makeFixture();
  let updates=[];
  for(let i=1;i<=50;i+=10){
    updates.push(...await assignBulkArtwork(db,bucket,Array.from({length:10},(_,k)=>i+k),'image/png',image));
  }
  assert.equal(updates.filter(r=>r.status==='updated').length,50);
  assert.equal(new Set(updates.map(r=>r.imageKey)).size,50);
  assert.equal(objects.size,51);
  for(const row of sqlite.prepare('SELECT * FROM products WHERE id<=50').all()){
    assert.ok(objects.has(row.image_key));
    assert.equal(row.published,row.id%2);
  }
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM cards').get().count,1);
  const check=await assignBulkArtwork(db,bucket,[1,51,52,53,999],'image/png',image);
  assert.deepEqual(check.map(row=>row.status),['skipped','skipped','skipped','updated','skipped']);
  assert.equal(sqlite.prepare('SELECT image_key FROM products WHERE id=51').get().image_key,'sets/original.jpg');
  assert.equal(sqlite.prepare('SELECT image_key FROM products WHERE id=52').get().image_key,null);
  assert.equal(objects.size,52);
  await bucket.delete(updates[0].imageKey);
  assert.ok(objects.has(updates[1].imageKey));
  assert.equal(sqlite.prepare('SELECT image_key FROM products WHERE id=2').get().image_key,updates[1].imageKey);
});

test('art added mid-upload is not overwritten; unused copy is removed',async()=>{
  const {sqlite,db,bucket,objects}=makeFixture();
  const put=bucket.put;
  bucket.put=async(key,buffer,opts)=>{
    await put(key,buffer,opts);
    sqlite.prepare('UPDATE products SET image_key=? WHERE id=1').run('sets/new-photo.jpg');
  };
  const [result]=await assignBulkArtwork(db,bucket,[1],'image/png',image);
  assert.equal(result.status,'skipped');
  assert.equal(sqlite.prepare('SELECT image_key FROM products WHERE id=1').get().image_key,'sets/new-photo.jpg');
  assert.equal(objects.size,1);
});

test('failed upload does not stop remaining sets; retry updates only missing sets',async()=>{
  const {sqlite,db,bucket}=makeFixture();
  const put=bucket.put;
  bucket.put=async(key,buffer,opts)=>{
    if(key.startsWith('sets/set-1-'))throw Error('simulated upload failure');
    await put(key,buffer,opts);
  };
  const result=await assignBulkArtwork(db,bucket,[1,2],'image/png',image);
  assert.deepEqual(result.map(r=>r.status),['failed','updated']);
  assert.equal(sqlite.prepare('SELECT image_key FROM products WHERE id=1').get().image_key,null);
  bucket.put=put;
  const retry=await assignBulkArtwork(db,bucket,[1,2],'image/png',image);
  assert.deepEqual(retry.map(r=>r.status),['updated','skipped']);
});

test('validates image signatures and bounded unique IDs',()=>{
  assert.equal(validateBulkImage('image/png',image),'png');
  assert.throws(()=>validateBulkImage('image/jpeg',image));
  assert.throws(()=>validateBulkImage('image/svg+xml',image));
  assert.throws(()=>validateBulkImage('image/png',new ArrayBuffer(0)));
  assert.equal(validProductIds([1,2]),true);
  for(const ids of [[],[1,1],['1'],[0],Array.from({length:11},(_,i)=>i+1)])assert.equal(validProductIds(ids),false);
});
