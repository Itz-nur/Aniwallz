module.exports = async function handler(request,response){
  if(request.method !== 'GET'){
    response.setHeader('Allow','GET');
    return response.status(405).json({error:'Method not allowed'});
  }

  let imageUrl;
  try{
    imageUrl = new URL(typeof request.query.url === 'string' ? request.query.url : '');
  }catch{
    return response.status(400).json({error:'Invalid image URL'});
  }

  const imageId = typeof request.query.id === 'string' ? request.query.id : 'wallpaper';
  const extension = typeof request.query.ext === 'string' ? request.query.ext : 'jpg';
  const wallhavenImage = (imageUrl.hostname === 'wallhaven.cc' || imageUrl.hostname.endsWith('.wallhaven.cc')) &&
    imageUrl.pathname.startsWith('/full/');
  const danbooruImage = imageUrl.hostname === 'cdn.donmai.us' && imageUrl.pathname.startsWith('/original/');
  if(imageUrl.protocol !== 'https:' ||
    (!wallhavenImage && !danbooruImage) ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(imageId) ||
    !/^(jpe?g|png|webp|avif)$/i.test(extension)){
    return response.status(400).json({error:'Invalid image download parameters'});
  }

  try{
    const upstream = await fetch(imageUrl,{signal:AbortSignal.timeout(30000),redirect:'error'});
    const contentType = upstream.headers.get('content-type')?.split(';')[0];
    if(!upstream.ok || !['image/jpeg','image/png','image/webp','image/avif'].includes(contentType)){
      return response.status(502).json({error:'Wallpaper image could not be downloaded'});
    }

    const bytes = Buffer.from(await upstream.arrayBuffer());
    response.setHeader('Content-Type',contentType);
    response.setHeader('Content-Disposition',`attachment; filename="aniwallz-${imageId}.${extension.toLowerCase()}"`);
    response.setHeader('Cache-Control','no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    return response.status(200).send(bytes);
  }catch(error){
    console.error('Wallhaven image download failed:',error.name);
    return response.status(502).json({error:'Wallpaper image could not be downloaded'});
  }
};
