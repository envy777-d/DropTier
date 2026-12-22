const desktop='https://droptier.invalid'
function reply(body,status=200,extra={}){
  return new Response(body,{status,headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':desktop,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Drop-Key, X-Version','Access-Control-Expose-Headers':'X-Version','X-Content-Type-Options':'nosniff',...extra}})
}
async function sync(req,path,env){
  const secret=req.headers.get('X-Drop-Key')||''
  if(!/^[a-f0-9]{32}$/.test(secret)||!/^vault(?:\/[a-f0-9-]{36})?$/.test(path))return reply(null,403)
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))
  const prefix=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
  const name=prefix+'/'+path,bucket=env.BUCKET
  if(req.method==='GET'){
    const obj=await bucket.get(name)
    if(!obj)return reply(null,404)
    return reply(obj.body,200,{'X-Version':obj.etag,'Content-Type':'application/octet-stream'})
  }
  const length=Number(req.headers.get('Content-Length'))
  if(req.method!=='POST'||!length||length>(path==='vault'?16000000:60000100))return reply(null,413)
  const rev=req.headers.get('X-Version')||''
  if(rev&&!/^[a-zA-Z0-9-]{1,80}$/.test(rev))return reply(null,400)
  const obj=await bucket.put(name,req.body,{onlyIf:rev?{etagMatches:rev}:{etagDoesNotMatch:'*'}})
  return obj?reply(null,200,{'X-Version':obj.etag}):reply(null,409)
}
async function music(url){
  const src=new URL(url.searchParams.get('src'))
  if(src.protocol!=='https:'||src.port||src.username||src.password)return reply(null,403)
  const api=src.hostname==='api.deezer.com'&&/^\/(search|track\/\d+)$/.test(src.pathname)
  const image=src.hostname==='cdn-images.dzcdn.net'&&src.pathname.startsWith('/images/cover/')
  const audio=src.hostname.endsWith('.dzcdn.net')&&src.pathname.endsWith('.mp3')
  if(!api&&!image&&!audio)return reply(null,403)
  const res=await fetch(src.href,{redirect:'manual'})
  if(!res.ok)return reply(null,502)
  return reply(res.body,200,{'Content-Type':api?'application/json':audio?'audio/mpeg':'image/jpeg','Cache-Control':image?'public, max-age=86400':'no-store'})
}
export default {async fetch(req,env){
  const url=new URL(req.url),path=url.pathname.slice(1)
  if(req.method==='OPTIONS')return reply(null,204)
  try{
    if(path.startsWith('vault'))return await sync(req,path,env)
    if(path==='music')return await music(url)
    if(!Object.hasOwn(assets,path))return reply(null,404)
    const [mime,body]=assets[path]
    return reply(mime==='image/png'?Uint8Array.from(atob(body),c=>c.charCodeAt(0)):body,200,{'Content-Type':mime,'Referrer-Policy':'no-referrer'})
  }catch{return reply(null,502)}
}}

