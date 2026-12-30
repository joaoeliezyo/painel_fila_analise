export interface WorkCalendar {
  start: string;
  end: string;
  excludedWeekdays: number[];
  holidays: string[];
}
export const DEFAULT_CALENDAR: WorkCalendar = {start:'08:00',end:'18:00',excludedWeekdays:[0,6],holidays:[]};

export function expandHolidays(entries: unknown): string[] {
  if (!Array.isArray(entries) || entries.some(value=>typeof value!=='string')) throw new Error('holidays deve ser uma lista de datas.');
  const result = new Set<string>();
  for (const entry of entries as string[]) {
    const match=/^(\d{2}|\(\d{2}-\d{2}\)|\(\d{2}(?:,\d{2})+\))\/(\d{2})\/(\d{2})$/.exec(entry.trim());
    if (!match) throw new Error(`Feriado inválido: ${entry}. Use dd/mm/aa, (dd-dd)/mm/aa ou (dd,dd)/mm/aa.`);
    const [,days,month,year]=match;
    let values:number[];
    if (days.includes('-')) {
      const [first,last]=days.slice(1,-1).split('-').map(Number);
      if(first>last)throw new Error(`Intervalo de feriado invertido: ${entry}.`);
      values=Array.from({length:last-first+1},(_,index)=>first+index);
    } else values=days.replace(/[()]/g,'').split(',').map(Number);
    for(const day of values){
      const date=new Date(Date.UTC(2000+Number(year),Number(month)-1,day));
      if(date.getUTCFullYear()!==2000+Number(year)||date.getUTCMonth()!==Number(month)-1||date.getUTCDate()!==day)throw new Error(`Data de feriado inexistente: ${entry}.`);
      result.add(date.toISOString().slice(0,10));
    }
  }
  return [...result].sort();
}
