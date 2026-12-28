module.exports = async function handler(req,res){
  res.setHeader('Cache-Control','no-store')
  if(!['POST','GET'].includes(req.method)) return res.status(405).end()
  if(req.headers['sec-fetch-site']==='cross-site') return res.status(403).end()
  const url=process.env.UPSTASH_REDIS_REST_URL
  const token=process.env.UPSTASH_REDIS_REST_TOKEN
  if(!url || !token) return res.status(503).end()
  const now=new Date(),timeZone='America/Sao_Paulo'
  const key='watzly:visitas:'+now.toLocaleDateString('sv-SE',{timeZone})
  const day=now.toLocaleDateString('pt-BR',{timeZone,weekday:'long'})
  const commands=req.method==='POST'?[['INCR',key],['EXPIRE',key,172800]]:[['GET',key]]
  try {
    const r=await fetch(url+'/pipeline',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(commands),signal:AbortSignal.timeout(5000)})
    if(!r.ok) throw Error()
    const rows=await r.json()
    const count=Number(rows[0].result)
    if(rows.some(x=>x.error)||!Number.isSafeInteger(count)||count<0) throw Error()
    return res.status(200).json({count,day})
  } catch {return res.status(503).end()}
}
