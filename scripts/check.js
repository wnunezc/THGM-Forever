import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
for(const dir of ['src','tests','scripts'])for(const file of readdirSync(dir).filter(f=>f.endsWith('.js'))){const p=spawnSync(process.execPath,['--check',`${dir}/${file}`],{stdio:'inherit'});if(p.status!==0)process.exit(p.status??1);}console.log('Sintaxis válida.');
