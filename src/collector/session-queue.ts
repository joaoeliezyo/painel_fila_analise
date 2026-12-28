// All sources sharing an authenticated browser context share the same FIFO.
const queues = new WeakMap<object,Promise<void>>();
export async function inSession<T>(context: object, operation: () => Promise<T>): Promise<T> {
  const previous=queues.get(context)??Promise.resolve();
  let release!:()=>void;
  const current=new Promise<void>(resolve=>{release=resolve;});
  queues.set(context,current);
  await previous;
  try{return await operation();}
  finally{release();if(queues.get(context)===current)queues.delete(context);}
}
