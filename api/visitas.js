const datasets='https://api.apify.com/v2/datasets'
let current, latest
async function call(path,method='GET',body){
  const r=await fetch(datasets+path,{method,body:body??(method==='POST'?'{}':undefined),headers:{Authorization:'Bearer '+process.env.APIFY_TOKEN,'Content-Type':'application/json'},signal:AbortSignal.timeout(4000)})
  if(!r.ok)throw Object.assign(Error('Dataset HTTP '+r.status),{status:r.status})
  if(body)return
  return (await r.json()).data
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store')
  if(!['POST','GET'].includes(req.method))return res.status(405).end()
  if(req.headers['sec-fetch-site']==='cross-site')return res.status(403).end()
  if(!process.env.APIFY_TOKEN)return res.status(503).end()
  const now=new Date(),timeZone='America/Sao_Paulo'
  const date=now.toLocaleDateString('sv-SE',{timeZone})
  const day=now.toLocaleDateString('en-US',{timeZone,weekday:'long'})
  try{
    if(!current||current.date!==date){
      const data=await call('?name=watzly-visits-'+date,'POST')
      current={date,id:data.id}
      latest={date,count:data.itemCount,at:Date.now()}
    }
    const path='/'+current.id
    if(req.method==='POST')await call(path+'/items','POST','{"visit":1}')
    if(req.method==='POST'||latest.date!==date||Date.now()-latest.at>3000){
      const {itemCount}=await call(path)
      if(!Number.isSafeInteger(itemCount))throw Error('Invalid total')
      latest={date,count:Math.max(itemCount,latest.date===date?latest.count:0),at:Date.now()}
    }
    return res.status(200).json({count:latest.count,day})
  }catch(error){console.error(error.message);return res.status(503).json({upstream:error.status||'unavailable'})}
}
