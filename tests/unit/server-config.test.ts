import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverConfig } from '../../src/server/config.js';

test('servidor mantém loopback por padrão e permite escuta e origens explícitas no container',()=>{
 const local=serverConfig({});
 assert.equal(local.host,'127.0.0.1');assert.equal(local.port,3001);
 assert(local.allowedOrigins.has('http://localhost:3001'));
 const container=serverConfig({HOST:'0.0.0.0',PORT:'8080',ALLOWED_ORIGINS:'https://painel.example.test, http://10.0.0.5:8080/'});
 assert.equal(container.host,'0.0.0.0');assert.equal(container.port,8080);
 assert(container.allowedOrigins.has('https://painel.example.test'));
 assert(container.allowedOrigins.has('http://10.0.0.5:8080'));
 assert(!container.allowedOrigins.has('https://outro.example.test'));
});

test('configuração recusa portas inválidas, curingas e origens com credenciais ou caminhos',()=>{
 for(const port of ['0','65536','NaN','3001x','3.5'])assert.throws(()=>serverConfig({PORT:port}));
 for(const origin of ['*','null','ftp://example.test','https://user:secret@example.test','https://example.test/painel','https://example.test/?x=1','https://example.test/#x'])assert.throws(()=>serverConfig({ALLOWED_ORIGINS:origin}));
});
