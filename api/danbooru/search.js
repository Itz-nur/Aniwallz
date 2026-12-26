const {searchDanbooru} = require('../../lib/danbooru-search');

function respondJson(response,status,payload){
  response.status(status).setHeader('Content-Type','application/json; charset=utf-8');
  return response.send(payload);
}

module.exports = async function handler(request,response){
  if(request.method !== 'GET'){
    response.setHeader('Allow','GET');
    return respondJson(response,405,{error:'Method not allowed'});
  }

  const query = typeof request.query.q === 'string' ? request.query.q.trim() : '';
  const page = Number(request.query.page || 1);
  const resolution = typeof request.query.atleast === 'string' ? request.query.atleast : '';
  if(!query || query.length > 120 || !Number.isInteger(page) || page < 1 || page > 100 ||
    (resolution && !['3840x2160','2160x3840'].includes(resolution))){
    return respondJson(response,400,{error:'Invalid wallpaper search parameters'});
  }

  try{
    return respondJson(response,200,await searchDanbooru(query,page,resolution));
  }catch(error){
    console.error('Danbooru search failed:',error.name);
    return respondJson(response,502,{error:'Danbooru search is temporarily unavailable'});
  }
};
