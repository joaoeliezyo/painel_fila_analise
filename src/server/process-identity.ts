import { readFileSync, readlinkSync } from 'node:fs';

// O PID sozinho pode se repetir ao reiniciar um container ou o próprio host.
export function processIdentity(pid:number):string|null {
 if(process.platform!=='linux')return null;
 try{
  const boot=readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim();
  const namespace=readlinkSync(`/proc/${pid}/ns/pid`);
  const stat=readFileSync(`/proc/${pid}/stat`,'utf8');
  const started=stat.slice(stat.lastIndexOf(')')+2).trim().split(/\s+/)[19];
  return started?`${boot}:${namespace}:${started}`:null;
 }catch{return null;}
}
