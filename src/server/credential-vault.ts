import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {dirname} from 'node:path';
import type {Credentials} from '../collector/credentials.js';

export class CredentialVault {
  constructor(private keyPath:string){}
  private key(create=false):Buffer {
    if(create){
      mkdirSync(dirname(this.keyPath),{recursive:true,mode:0o700});
      try{writeFileSync(this.keyPath,randomBytes(32),{flag:'wx',mode:0o600});}
      catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw new Error('Não foi possível criar a chave de proteção das credenciais.');}
    }
    try{
      const key=readFileSync(this.keyPath);
      if(key.length!==32||(statSync(this.keyPath).mode&0o077)!==0)throw new Error();
      return key;
    }catch{throw new Error('Chave de proteção ausente, inválida ou sem permissão restrita. Restaure a chave original.');}
  }
  encrypt(credentials:Credentials):string {
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key(true),iv);
    const ciphertext=Buffer.concat([cipher.update(JSON.stringify(credentials),'utf8'),cipher.final()]);
    return JSON.stringify({version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')});
  }
  decrypt(value:string):Credentials {
    const key=this.key();
    try{
      const envelope=JSON.parse(value);
      if(envelope.version!==1)throw new Error();
      const iv=Buffer.from(envelope.iv,'base64'),tag=Buffer.from(envelope.tag,'base64');
      if(iv.length!==12||tag.length!==16)throw new Error();
      const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAuthTag(tag);
      const plain=Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]);
      const credentials=JSON.parse(plain.toString('utf8'));
      if(typeof credentials.username!=='string'||!credentials.username.trim()||typeof credentials.password!=='string'||!credentials.password.trim())throw new Error();
      return credentials;
    }catch{throw new Error('Não foi possível ler as credenciais protegidas. Verifique o banco e a chave original.');}
  }
}
