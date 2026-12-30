import {test,expect} from '@playwright/test';

const credentials={username:'operador-sintetico',password:'senha-exclusiva-sintetica'};
test('configuração acessível pela URL, calendário recorrente, datas avulsas e senha preservada',async({page,request})=>{
 const before=await(await request.get('/api/config')).json();
 try{
  await page.goto('/');await expect(page.locator('a[href*="dados-config"]')).toHaveCount(0);
  const response=await page.goto('/dados-config');expect(response!.status()).toBe(200);
  expect(response!.headers()['cache-control']).toBe('no-store');expect(response!.headers()['x-robots-tag']).toContain('noindex');
  await expect(page.getByRole('heading',{name:'Configurações do painel'})).toBeVisible();
  await expect(page.getByText('Horário de Fortaleza · UTC−3')).toBeVisible();
  await page.getByLabel('Usuário',{exact:true}).fill(credentials.username);
  await page.getByLabel('Senha',{exact:true}).fill(credentials.password);
  await page.getByLabel('Intervalo em minutos',{exact:true}).fill('30');
  await page.getByLabel('Horário inicial',{exact:true}).fill('09:00');
  await page.getByLabel('Horário final',{exact:true}).fill('17:00');
  await page.getByLabel('Mês do calendário').fill('2027-01');
  await page.getByRole('button',{name:'Ignorar todas as terças-feiras',exact:true}).click();
  await expect(page.getByRole('button',{name:'05/01/2027 · dia da semana ignorado',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'01/01/2027',exact:true}).click();
  await expect(page.getByRole('button',{name:'01/01/2027',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Salvar configurações'}).click();
  await expect(page.getByRole('status')).toHaveText('Configurações salvas e aplicadas.');
  const saved=await(await request.get('/api/config')).json();
  expect(saved.calendar.excludedWeekdays).toContain(2);expect(saved.calendar.holidays).toContain('2027-01-01');expect(saved.autoUpdateMinutes).toBe(30);
  expect(JSON.stringify(saved)).not.toContain(credentials.password);expect(saved.credentials).toEqual({username:credentials.username,hasPassword:true});
  const snapshot=await(await request.get('/api/queue')).json();expect(snapshot.calendar.start).toBe('09:00');
  await page.reload();await expect(page.getByLabel('Senha',{exact:true})).toHaveValue('');
  await expect(page.getByLabel('Usuário',{exact:true})).toHaveValue(credentials.username);
  await page.getByLabel('Intervalo em minutos',{exact:true}).fill('');
  await page.getByRole('button',{name:'Remover exclusão de 01/01/2027'}).click();
  await page.getByRole('button',{name:'Salvar configurações'}).click();
  await expect(page.getByRole('status')).toHaveText('Configurações salvas e aplicadas.');
  expect((await(await request.get('/api/config')).json()).autoUpdateMinutes).toBeNull();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/dados-config-mobile.png',fullPage:true});
 }finally{
  const {credentials:_,...config}=before;await request.put('/api/config',{data:{...config,credentials:{username:credentials.username,password:''}}});
 }
});

test('API recusa outra origem, fuso alterado e horário invertido sem expor a senha',async({request})=>{
 const {credentials:_,...config}=await(await request.get('/api/config')).json();
 expect((await request.put('/api/config',{headers:{Origin:'https://outside.example.test'},data:config})).status()).toBe(403);
 for(const change of [{timezone:'UTC'},{calendar:{...config.calendar,start:'23:00',end:'08:00'}},{autoUpdateMinutes:0}]){
  const response=await request.put('/api/config',{data:{...config,...change,credentials}});expect(response.status()).toBe(400);expect(await response.text()).not.toContain(credentials.password);
 }
 const queue=await(await request.get('/api/queue')).json();expect(queue.timezone).toBe('America/Fortaleza');expect(queue.credentials).toBeUndefined();
});
