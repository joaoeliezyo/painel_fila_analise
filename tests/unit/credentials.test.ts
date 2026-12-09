import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCredentials } from '../../src/collector/credentials.js';
function file(body: string, check: (path: string) => void) {
 const directory=mkdtempSync(join(tmpdir(),'sigfacil-credentials-'));const path=join(directory,'credentials.json');
 try{writeFileSync(path,body,{mode:0o600});check(path);}finally{rmSync(directory,{recursive:true,force:true});}
}
test('credenciais são lidas do arquivo local e preservam caracteres da senha',()=>{
 file(JSON.stringify({username:' consulta ',password:' senha-ficticia com espaço '}),path=>assert.deepEqual(readCredentials(path),{username:'consulta',password:' senha-ficticia com espaço '}));
});
test('erros de credenciais não incluem o conteúdo do arquivo ou a senha',()=>{
 for(const body of ['{senha-ficticia-secreta',JSON.stringify({username:'consulta',password:''}),JSON.stringify({username:'',password:'senha-ficticia-secreta'}),JSON.stringify({username:'consulta',password:'senha-ficticia-secreta',token:'invalido'})]){
  file(body,path=>assert.throws(()=>readCredentials(path),error=>error instanceof Error&&!error.message.includes('senha-ficticia-secreta')));
 }
});
