const allowedResolutions = new Set(['3840x2160','2160x3840']);
const pageSize = 24;

function isDanbooruImageUrl(value){
  try{
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === 'cdn.donmai.us' &&
      url.pathname.startsWith('/original/');
  }catch{
    return false;
  }
}

function toWallpaper(post){
  if(post.rating !== 'g' || post.is_deleted || post.is_banned || !isDanbooruImageUrl(post.file_url)) return null;

  const tags = [post.tag_string_copyright,post.tag_string_character]
    .filter(Boolean)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0,2)
    .map(name => ({name:name.replaceAll('_',' ')}));

  return {
    id:String(post.id),
    path:post.file_url,
    dimension_x:Number(post.image_width),
    dimension_y:Number(post.image_height),
    file_type:`image/${post.file_ext || 'jpg'}`,
    tags,
    source:'danbooru'
  };
}

async function searchDanbooru(query,page,resolution){
  const tag = query.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
  if(!tag) throw new Error('Invalid Danbooru search term');

  const tags = [tag,'rating:g'];
  if(resolution){
    if(!allowedResolutions.has(resolution)) throw new Error('Invalid wallpaper resolution');
    tags.push('((width:>=3840 height:>=2160) or (width:>=2160 height:>=3840))');
  }else{
    tags.push('order:score');
  }

  const url = new URL('https://danbooru.donmai.us/posts.json');
  url.search = new URLSearchParams({
    tags:tags.join(' '),
    limit:String(pageSize),
    page:String(page)
  }).toString();

  const response = await fetch(url,{
    headers:{'User-Agent':'Aniwallz/1.0'},
    signal:AbortSignal.timeout(15000)
  });
  if(!response.ok) throw new Error(`Danbooru returned HTTP ${response.status}`);

  const posts = await response.json();
  if(!Array.isArray(posts)) throw new Error('Danbooru returned an unexpected response');
  const data = posts.map(toWallpaper).filter(Boolean);
  return {
    data,
    meta:{last_page:posts.length === pageSize ? page + 1 : page}
  };
}

module.exports = {searchDanbooru};
