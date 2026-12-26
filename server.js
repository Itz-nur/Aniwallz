const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {Readable,pipeline} = require('node:stream');
const {searchDanbooru} = require('./lib/danbooru-search');

const root = __dirname;
const publicFiles = new Set(['index.html','styles.css','scripts.js']);
const allowedResolutions = new Set(['3840x2160', '2160x3840']);
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function respondJson(response, status, payload, headers = {}){
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  response.end(JSON.stringify(payload));
}

function getApiCorsHeaders(request){
  if(!request.headers.origin) return {};
  try{
    const origin = new URL(request.headers.origin);
    const requestHostHeader = request.headers.host || '';
    const requestHost = requestHostHeader.startsWith('[')
      ? (requestHostHeader.match(/^\[([^\]]+)\]/)?.[1] || '')
      : requestHostHeader.split(':')[0];
    const localHosts = new Set(['localhost','127.0.0.1','::1']);
    const localOrigin = ['http:','https:'].includes(origin.protocol) &&
      localHosts.has(origin.hostname) && localHosts.has(requestHost);
    const originCodespace = origin.hostname.match(/^(.+)-\d+\.app\.github\.dev$/);
    const requestCodespace = requestHost.match(/^(.+)-\d+\.app\.github\.dev$/);
    const sameCodespace = origin.protocol === 'https:' && originCodespace &&
      requestCodespace && originCodespace[1] === requestCodespace[1];
    if(!localOrigin && !sameCodespace) return {};
    return {
      'Access-Control-Allow-Origin':origin.origin,
      'Access-Control-Allow-Credentials':'true',
      'Access-Control-Allow-Methods':'GET, OPTIONS',
      'Access-Control-Allow-Headers':'Content-Type',
      'Access-Control-Expose-Headers':'X-Aniwallz-Proxy',
      'Vary':'Origin'
    };
  }catch{
    return {};
  }
}

async function handleWallhavenSearch(request, response, requestUrl){
  const corsHeaders = getApiCorsHeaders(request);
  if(request.method === 'OPTIONS'){
    if(!corsHeaders['Access-Control-Allow-Origin']) return respondJson(response,403,{error:'Origin not allowed'});
    response.writeHead(204,corsHeaders);
    return response.end();
  }
  if(request.method !== 'GET'){
    response.setHeader('Allow','GET');
    return respondJson(response,405,{error:'Method not allowed'},corsHeaders);
  }

  const query = requestUrl.searchParams.get('q')?.trim() || '';
  const page = Number(requestUrl.searchParams.get('page') || 1);
  const resolution = requestUrl.searchParams.get('atleast');
  if(!query || query.length > 120 || !Number.isInteger(page) || page < 1 || page > 1000 ||
    (resolution && !allowedResolutions.has(resolution))){
    return respondJson(response,400,{error:'Invalid wallpaper search parameters'},corsHeaders);
  }

  const upstreamUrl = new URL('https://wallhaven.cc/api/v1/search');
  upstreamUrl.search = new URLSearchParams({
    q: query,
    categories: '010',
    purity: '100',
    sorting: 'relevance',
    page: String(page)
  }).toString();
  if(resolution) upstreamUrl.searchParams.set('atleast',resolution);

  try{
    const upstream = await fetch(upstreamUrl,{signal:AbortSignal.timeout(15000)});
    const body = await upstream.text();
    response.writeHead(upstream.status,{
      'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff',
      'X-Aniwallz-Proxy':'wallhaven',
      ...corsHeaders
    });
    response.end(body);
  }catch(error){
    console.error('Wallhaven proxy request failed:',error.name);
    respondJson(response,502,{error:'Wallpaper provider request failed'},corsHeaders);
  }
}

async function handleDanbooruSearch(request,response,requestUrl){
  if(request.method !== 'GET'){
    response.setHeader('Allow','GET');
    return respondJson(response,405,{error:'Method not allowed'});
  }

  const query = requestUrl.searchParams.get('q')?.trim() || '';
  const page = Number(requestUrl.searchParams.get('page') || 1);
  const resolution = requestUrl.searchParams.get('atleast') || '';
  if(!query || query.length > 120 || !Number.isInteger(page) || page < 1 || page > 100 ||
    (resolution && !allowedResolutions.has(resolution))){
    return respondJson(response,400,{error:'Invalid wallpaper search parameters'});
  }

  try{
    respondJson(response,200,await searchDanbooru(query,page,resolution));
  }catch(error){
    console.error('Danbooru search failed:',error.name);
    respondJson(response,502,{error:'Danbooru search is temporarily unavailable'});
  }
}

async function handleWallhavenDownload(request,response,requestUrl){
  if(request.method !== 'GET'){
    response.setHeader('Allow','GET');
    return respondJson(response,405,{error:'Method not allowed'});
  }

  let imageUrl;
  try{
    imageUrl = new URL(requestUrl.searchParams.get('url'));
  }catch{
    return respondJson(response,400,{error:'Invalid image URL'});
  }
  const imageId = requestUrl.searchParams.get('id') || 'wallpaper';
  const extension = requestUrl.searchParams.get('ext') || 'jpg';
  const wallhavenImage = (imageUrl.hostname === 'wallhaven.cc' || imageUrl.hostname.endsWith('.wallhaven.cc')) &&
    imageUrl.pathname.startsWith('/full/');
  const danbooruImage = imageUrl.hostname === 'cdn.donmai.us' && imageUrl.pathname.startsWith('/original/');
  if(imageUrl.protocol !== 'https:' ||
    (!wallhavenImage && !danbooruImage) ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(imageId) ||
    !/^(jpe?g|png|webp|avif)$/i.test(extension)){
    return respondJson(response,400,{error:'Invalid image download parameters'});
  }

  try{
    const upstream = await fetch(imageUrl,{signal:AbortSignal.timeout(30000),redirect:'error'});
    const contentType = upstream.headers.get('content-type')?.split(';')[0];
    if(!upstream.ok || !upstream.body || !['image/jpeg','image/png','image/webp','image/avif'].includes(contentType)){
      return respondJson(response,502,{error:'Wallpaper image could not be downloaded'});
    }

    response.writeHead(200,{
      'Content-Type':contentType,
      'Content-Disposition':`attachment; filename="aniwallz-${imageId}.${extension.toLowerCase()}"`,
      'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff'
    });
    pipeline(Readable.fromWeb(upstream.body),response,error => {
      if(error) console.error('Wallpaper download stream failed:',error.name);
    });
  }catch(error){
    console.error('Wallhaven image download failed:',error.name);
    if(!response.headersSent) respondJson(response,502,{error:'Wallpaper image could not be downloaded'});
    else response.destroy(error);
  }
}

function serveStaticFile(request,response,requestUrl){
  if(request.method !== 'GET' && request.method !== 'HEAD'){
    response.setHeader('Allow','GET, HEAD');
    return respondJson(response,405,{error:'Method not allowed'});
  }

  let pathname;
  try{
    pathname = decodeURIComponent(requestUrl.pathname);
  }catch{
    return respondJson(response,400,{error:'Invalid URL path'});
  }
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/,'');
  const filePath = path.resolve(root,relativePath);
  const imageRoot = path.resolve(root,'images') + path.sep;
  if(!publicFiles.has(path.relative(root,filePath)) && !filePath.startsWith(imageRoot)){
    return respondJson(response,404,{error:'Not found'});
  }

  fs.stat(filePath,(statError,stat) => {
    if(statError || !stat.isFile()){
      return respondJson(response,404,{error:'Not found'});
    }
    const contentType = contentTypes[path.extname(filePath).toLowerCase()];
    if(!contentType) return respondJson(response,404,{error:'Not found'});

    response.writeHead(200,{
      'Content-Type':contentType,
      'Content-Length':stat.size,
      'X-Content-Type-Options':'nosniff'
    });
    if(request.method === 'HEAD') return response.end();
    fs.createReadStream(filePath).pipe(response);
  });
}

function createAniwallzServer(){
  return http.createServer((request,response) => {
    const requestUrl = new URL(request.url || '/',`http://${request.headers.host || 'localhost'}`);
    if(requestUrl.pathname === '/api/wallhaven/search'){
      void handleWallhavenSearch(request,response,requestUrl);
      return;
    }
    if(requestUrl.pathname === '/api/danbooru/search'){
      void handleDanbooruSearch(request,response,requestUrl);
      return;
    }
    if(requestUrl.pathname === '/api/wallhaven/download'){
      void handleWallhavenDownload(request,response,requestUrl);
      return;
    }
    serveStaticFile(request,response,requestUrl);
  });
}

if(require.main === module){
  const port = Number(process.env.PORT) || 3000;
  createAniwallzServer().listen(port,'0.0.0.0',() => {
    console.log(`ANIWALLZ server listening on port ${port}`);
  });
}

module.exports = {createAniwallzServer};
