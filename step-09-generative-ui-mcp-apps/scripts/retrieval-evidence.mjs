import {readFileSync} from 'node:fs';
import pg from 'pg';
import {loadEnvFile} from './env.ts';
loadEnvFile('.env.test');loadEnvFile('.dev.vars');
const org='org_demo_stockroom';
const c=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:15000});
async function embed(text){const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/baai/bge-m3`,{method:'POST',headers:{Authorization:`Bearer ${process.env.WORKERS_AI_API_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({text:[text]})});if(!r.ok)throw Error(`AI HTTP ${r.status}`);return JSON.stringify((await r.json()).result.data[0]);}
try{
 await c.connect();
 const vector=await embed('Find products for a grocery retailer');
 const sql=readFileSync('evals/index-explain.sql','utf8').replaceAll(":'org_id'",`'${org}'`).replaceAll(":'query_vector'",`'${vector}'`);
 for(const statement of sql.split(';').filter(s=>s.trim())){
  const r=await c.query(statement);
  if(r.rows.length) console.log(JSON.stringify(r.rows,null,2).replace(/'\[[0-9eE+.,\s-]+\]'::vector/g, "'[1024-dimensional query vector omitted]'::vector"));
 }
 await c.query('BEGIN');await c.query('SET LOCAL ROLE stockroom_connector');await c.query("SELECT set_config('app.tenant_id',$1,true)",[org]);
 const products=(await c.query('SELECT product_id,name FROM products WHERE org_id=$1 ORDER BY product_id LIMIT 3',[org])).rows;
 for(const p of products){
  const question=`Find product ${p.product_id}`;const v=await embed(question);
  const word=(await c.query('SELECT product_id,name FROM products WHERE org_id=$1 AND (product_id ILIKE $2 OR name ILIKE $2) ORDER BY product_id LIMIT 3',[org,`%${p.product_id}%`])).rows;
  const meaning=(await c.query("SELECT product_id,name,1-(description_embedding <=> $2::vector) score FROM products WHERE org_id=$1 AND description_embedding IS NOT NULL AND description_embedding_model_id='@cf/baai/bge-m3' ORDER BY description_embedding <=> $2::vector LIMIT 3",[org,v])).rows;
  console.log(JSON.stringify({question,expected:p.product_id,word,meaning,meaningAboveThreshold:meaning.filter(r=>r.score>=0.5)},null,2));
 }
 await c.query('ROLLBACK');
}catch(e){console.error('Evidence failed:',e.code??e.name);process.exitCode=1;}finally{await c.end();}
