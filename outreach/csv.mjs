export function parseCsv(input) {
  const rows=[];let row=[],field='',quoted=false,closed=false;
  const pushField=()=>{row.push(field);field='';closed=false;};
  const pushRow=()=>{pushField();if(row.some(v=>v!=='')) rows.push(row);row=[];};
  for(let i=0;i<input.length;i++) {
    const ch=input[i];
    if(quoted) {if(ch==='"'){if(input[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=ch;continue;}
    if(ch===','){pushField();continue;}
    if(ch==='\n'||ch==='\r'){if(ch==='\r'&&input[i+1]==='\n')i++;pushRow();continue;}
    if(closed) throw new Error('Unexpected character after quoted CSV field');
    if(ch==='"'){if(field) throw new Error('Unexpected CSV quote');quoted=true;}else field+=ch;
  }
  if(quoted) throw new Error('Unclosed CSV quote');
  if(field||row.length||closed) pushRow();
  const headers=rows.shift()?.map(x=>x.replace(/^\uFEFF/,'').trim().toLowerCase())||[];
  if(new Set(headers).size!==headers.length) throw new Error('Duplicate CSV headers');
  return rows.map(r=>{if(r.length!==headers.length)throw new Error('CSV row column mismatch');return Object.fromEntries(headers.map((key,i)=>[key,r[i]]));});
}
export function toCsv(rows) {
  if(!rows.length)return '';
  const keys=Object.keys(rows[0]);
  const quote=v=>{let s=String(v??'');if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  return [keys.map(quote).join(','),...rows.map(r=>keys.map(k=>quote(r[k])).join(','))].join('\n')+'\n';
}
