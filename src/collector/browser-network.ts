import type { BrowserContext, Page } from '@playwright/test';
import { safeUrl } from './collector.js';

type PausedRequest = {
  requestId: string; frameId: string; resourceType: string;
  request: { url: string; headers: Record<string,string> };
};

/** Keep native static-asset caching without caching process documents or AJAX data. */
export async function configureCollectionPage(context: BrowserContext, page: Page, listingUrl: string, loginUrl?: string) {
  const client = await context.newCDPSession(page);
  const stats = { staticResponses:0, staticCacheHits:0, uncachedDataRequests:0, blockedNavigations:0, sessionRedirects:0 };
  const staticTypes = new Set(['Script','Stylesheet','Image','Font','Media']);
  const types = new Map<string,string>(), counted = new Set<string>();
  const cacheHit = (id: string) => {
    if (staticTypes.has(types.get(id) || '') && !counted.has(id)) { counted.add(id); stats.staticCacheHits++; }
  };
  client.on('Network.requestWillBeSent',event => types.set(event.requestId,event.type || 'Other'));
  client.on('Network.requestServedFromCache',event => cacheHit(event.requestId));
  client.on('Network.responseReceived',event => {
    if (staticTypes.has(event.type)) stats.staticResponses++;
    if (event.response.fromDiskCache || event.response.fromPrefetchCache) cacheHit(event.requestId);
  });
  const clear = ({requestId}:{requestId:string}) => { types.delete(requestId); counted.delete(requestId); };
  client.on('Network.loadingFinished',clear);client.on('Network.loadingFailed',clear);
  await client.send('Network.enable');
  const tree = await client.send('Page.getFrameTree');
  let mainFrame = tree.frameTree.frame.id;
  client.on('Page.frameNavigated', ({frame}) => { if (!frame.parentId) mainFrame = frame.id; });
  await client.send('Page.enable');
  client.on('Fetch.requestPaused', async (event: PausedRequest) => {
    try {
      if (event.resourceType === 'Document' && event.frameId === mainFrame) {
        try { safeUrl(event.request.url,listingUrl); }
        catch {
          stats.blockedNavigations++;
          if(loginUrl){const target=new URL(event.request.url),login=new URL(loginUrl);if(target.origin===login.origin && target.pathname===login.pathname)stats.sessionRedirects++;}
          await client.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'Aborted'}); return; }
      }
      stats.uncachedDataRequests++;
      const headers = Object.entries(event.request.headers)
        .filter(([name]) => !['cache-control','pragma'].includes(name.toLowerCase()))
        .map(([name,value]) => ({name,value}));
      headers.push({name:'Cache-Control',value:'no-cache, no-store'},{name:'Pragma',value:'no-cache'});
      await client.send('Fetch.continueRequest',{requestId:event.requestId,headers});
    } catch { /* Closing or cancelling the session invalidates outstanding requests. */ }
  });
  await client.send('Fetch.enable',{patterns:[
    {resourceType:'Document',requestStage:'Request'},
    {resourceType:'XHR',requestStage:'Request'},
    {resourceType:'Fetch',requestStage:'Request'},
  ]});
  // Unlike Playwright page.route(), this does not disable the HTTP cache globally.
  await client.send('Network.setCacheDisabled',{cacheDisabled:false});
  return stats;
}
