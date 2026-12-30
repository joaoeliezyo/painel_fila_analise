import type {WorkCalendar} from './calendar.js';
export const PANEL_TIMEZONE='America/Fortaleza';
export interface PanelConfig {
  loginUrl:string;
  listingUrl:string;
  timezone:string;
  autoUpdateMinutes:number|null;
  calendar:WorkCalendar;
}
export interface ConfigView extends PanelConfig {
  credentials:{username:string;hasPassword:boolean};
}
