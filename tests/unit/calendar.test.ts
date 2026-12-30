import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_CALENDAR,expandHolidays} from '../../src/shared/calendar.js';
import {workingHoursBetween,parseTimestamp} from '../../src/shared/domain.js';
import {scheduleCollection} from '../../src/server/scheduler.js';
const instant=(value:string,zone='America/Fortaleza')=>Date.parse(parseTimestamp(value,zone)!);
test('sexta às 16h soma duas horas e retoma apenas na segunda às 8h',()=>{
 const start=instant('04/12/2026 16:00:00');
 for(const end of ['04/12/2026 18:00:00','05/12/2026 12:00:00','07/12/2026 08:00:00'])assert.equal(workingHoursBetween(start,instant(end),'America/Fortaleza'),2);
 assert.equal(workingHoursBetween(start,instant('07/12/2026 10:00:00'),'America/Fortaleza'),4);
});
test('feriados simples, intervalos inclusivos e listas são normalizados sem duplicação',()=>{
 assert.deepEqual(expandHolidays(['01/01/27','(02-04)/01/27','(04,06,08)/01/27']),['2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-06','2027-01-08']);
 for(const value of ['31/02/27','29/02/27','(08-02)/01/27','00/12/26','10/13/26','1/01/27','01/01/2027'])assert.throws(()=>expandHolidays([value]));
 assert.deepEqual(expandHolidays(['29/02/28']),['2028-02-29']);
});
test('feriados suspendem todos os intervalos e mudanças do calendário não reutilizam a contagem antiga',()=>{
 const start=instant('04/12/2026 16:00:00'),end=instant('08/12/2026 10:00:00');
 assert.equal(workingHoursBetween(start,end,'America/Fortaleza'),14);
 const calendar={...DEFAULT_CALENDAR,holidays:expandHolidays(['07/12/26'])};
 assert.equal(workingHoursBetween(start,end,'America/Fortaleza',calendar),4);
 assert.equal(workingHoursBetween(start,end,'America/Fortaleza',{...calendar,start:'09:00',end:'17:00'}),2);
 assert.equal(workingHoursBetween(start,end,'America/Fortaleza',{...calendar,excludedWeekdays:[0,2,6]}),2);
});
test('limites de expediente, anos, datas bissextas e fusos com horário de verão',()=>{
 assert.equal(workingHoursBetween(instant('03/12/2026 06:00:00'),instant('03/12/2026 20:00:00'),'America/Fortaleza'),10);
 assert.equal(workingHoursBetween(instant('31/12/2026 16:00:00'),instant('04/01/2027 10:00:00'),'America/Fortaleza',{...DEFAULT_CALENDAR,holidays:expandHolidays(['01/01/27'])}),4);
 assert.equal(workingHoursBetween(instant('28/02/2028 16:00:00'),instant('01/03/2028 10:00:00'),'America/Fortaleza'),14);
 const zone='America/New_York';
 assert.equal(workingHoursBetween(instant('06/03/2026 16:00:00',zone),instant('09/03/2026 10:00:00',zone),zone),4);
});
test('agendamento desativado, primeira execução, ocupação, erros e encerramento',t=>{
 t.mock.timers.enable({apis:['setInterval']});
 let count=0,busy=false,errors=0;
 const disabled=scheduleCollection(null,()=>count++,()=>false);
 t.mock.timers.tick(60000);assert.equal(count,0);disabled();
 const stop=scheduleCollection(2,()=>{count++;if(count===2)throw new Error('ocupado');},()=>busy,()=>errors++);
 t.mock.timers.tick(119999);assert.equal(count,0);
 t.mock.timers.tick(1);assert.equal(count,1);
 busy=true;t.mock.timers.tick(120000);assert.equal(count,1);
 busy=false;t.mock.timers.tick(120000);assert.equal(errors,1);
 t.mock.timers.tick(120000);assert.equal(count,3);
 stop();t.mock.timers.tick(240000);assert.equal(count,3);
});
