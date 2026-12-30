export function serverConfig(env:NodeJS.ProcessEnv=process.env) {
 const rawPort=env.PORT||'3001';
 const port=Number(rawPort);
 if(!/^\d+$/.test(rawPort)||!Number.isInteger(port)||port<1||port>65535)throw new Error('PORT deve ser uma porta entre 1 e 65535.');
 const host=env.HOST?.trim()||'127.0.0.1';
 const allowedOrigins=new Set([`http://127.0.0.1:${port}`,`http://localhost:${port}`,'http://127.0.0.1:5173','http://localhost:5173']);
 for(const value of (env.ALLOWED_ORIGINS||'').split(',').map(value=>value.trim()).filter(Boolean)) {
  let url:URL;
  try{url=new URL(value);}catch{throw new Error('ALLOWED_ORIGINS deve conter origens HTTP/HTTPS separadas por vírgulas.');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('ALLOWED_ORIGINS aceita somente origens HTTP/HTTPS, sem credenciais, caminhos ou parâmetros.');
  allowedOrigins.add(url.origin);
 }
 return {host,port,allowedOrigins};
}
