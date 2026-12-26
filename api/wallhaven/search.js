function respondJson(response, status, payload, headers = {}){
  response.status(status).setHeader('Content-Type','application/json; charset=utf-8');
  for(const [name,value] of Object.entries(headers)) response.setHeader(name,value);
  response.send(payload);
}

module.exports = async function handler(request,response){
  if(request.method === 'OPTIONS'){
    response.setHeader('Allow','GET, OPTIONS');
    return response.status(204).end();
  }
  if(request.method !== 'GET'){
    response.setHeader('Allow','GET, OPTIONS');
    return respondJson(response,405,{error:'Method not allowed'});
  }

  const query = typeof request.query.q === 'string' ? request.query.q.trim() : '';
  const page = Number(request.query.page || 1);
  const resolution = typeof request.query.atleast === 'string' ? request.query.atleast : '';
  if(!query || query.length > 120 || !Number.isInteger(page) || page < 1 || page > 1000 ||
    (resolution && !['3840x2160','2160x3840'].includes(resolution))){
    return respondJson(response,400,{error:'Invalid wallpaper search parameters'});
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
    const payload = await upstream.text();
    response.setHeader('Cache-Control','no-store');
    response.setHeader('X-Aniwallz-Proxy','wallhaven');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.status(upstream.status).setHeader('Content-Type','application/json; charset=utf-8');
    return response.send(payload);
  }catch(error){
    console.error('Wallhaven proxy request failed:',error.name);
    return respondJson(response,502,{error:'Wallpaper provider request failed'});
  }
};
