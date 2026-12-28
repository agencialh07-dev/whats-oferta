const {get,put,BlobPreconditionFailedError}=require('@vercel/blob')
const access='private'
const timeZone='America/Sao_Paulo'
async function visit(path,increment){
  for(let attempt=0;attempt<7;attempt++){
    const file=await get(path,{access,useCache:false})
    const count=file?Number(await new Response(file.stream).text()):0
    if(!Number.isSafeInteger(count)||count<0)throw Error('Invalid count')
    if(!increment)return count
    try{
      await put(path,String(count+1),{access,addRandomSuffix:false,allowOverwrite:!!file,ifMatch:file?.blob.etag})
      return count+1
    }catch(e){
      if(!(e instanceof BlobPreconditionFailedError)&&!(!file&&/already exists/i.test(e.message)))throw e
      await new Promise(resolve=>setTimeout(resolve,20+Math.random()*100))
    }
  }
  throw Error('Concurrent update limit')
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store')
  if(!['POST','GET'].includes(req.method))return res.status(405).end()
  if(req.headers['sec-fetch-site']==='cross-site')return res.status(403).end()
  const now=new Date()
  const date=now.toLocaleDateString('sv-SE',{timeZone})
  const day=now.toLocaleDateString('en-US',{timeZone,weekday:'long'})
  try{
    const count=await visit('daily/'+date+'.txt',req.method==='POST')
    return res.status(200).json({count,day})
  }catch(e){console.error('Daily visits',e.name);return res.status(503).json({error:'Counter unavailable'})}
}
