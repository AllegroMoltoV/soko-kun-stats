// Convert an operator-exported JSON array to SQL. No production access here.
import {readFileSync} from 'node:fs';
import {date,shift,check} from './core.js';

const [warehouse,path]=process.argv.slice(2);
check(['obs','audio'].includes(warehouse));
const rows=JSON.parse(readFileSync(path,'utf8'));
const seen=new Set();
check(Array.isArray(rows) && rows.length>0);
let newest='';
const values=rows.map(({repo,day,total})=>{
  check(Number.isSafeInteger(repo) && repo>0 && Number.isSafeInteger(total) && total>=0);
  check(typeof day==='string' && date(Date.parse(day))===day && !seen.has(repo+':'+day));
  seen.add(repo+':'+day);
  if(day>newest) newest=day;
  return "('"+warehouse+"',"+repo+",'"+day+"',"+total+",'legacy')";
});
for(let i=0;i<values.length;i+=100) {
  console.log("INSERT INTO daily(warehouse,repo,day,total,status) VALUES "+values.slice(i,i+100).join(",")+
    " ON CONFLICT(warehouse,day,repo) DO UPDATE SET total=excluded.total WHERE daily.status='legacy';");
}
// A repeat import cannot reset a live generation.
console.log("INSERT OR IGNORE INTO publication(warehouse,cutoff) VALUES('"+warehouse+"','"+shift(newest,-15)+"');");
