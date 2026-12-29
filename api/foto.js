const {parsePhoneNumberFromString}=require('libphonenumber-js/max')
const sharp=require('sharp')
const windows=new Map()
function allowed(ip){
  const now=Date.now()
  for(const [key,item] of windows) if(item.until<=now) windows.delete(key)
  const entry=windows.get(ip)||{until:now+60000,count:0}
  if(entry.count>=3||windows.size>=2000)return false
  entry.count++
  windows.set(ip,entry)
  return true
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  const stop=code=>res.status(code).end()
  if(req.method!=='POST')return stop(405)
  if(req.headers.origin!=='https://'+req.headers.host||req.headers['sec-fetch-site']!=='same-origin')return stop(403)
  if(!req.headers['content-type']?.startsWith('application/json'))return stop(415)
  const {country,number,consent}=req.body||{}
  if(consent!==true||typeof country!=='string'||!/^[A-Z]{2}$/.test(country)||typeof number!=='string'||!/^\d{6,15}$/.test(number))return stop(400)
  const parsed=parsePhoneNumberFromString(number,country)
  if(!parsed?.isValid()||parsed.country!==country)return stop(422)
  if(!process.env.APIFY_TOKEN)return stop(503)
  if(!allowed(req.headers['x-real-ip']||req.socket.remoteAddress))return stop(429)
  try{
    const result=await fetch('https://api.apify.com/v2/acts/cgYe4zvcGbHKT8Cii/run-sync-get-dataset-items?timeout=240',{
      method:'POST',headers:{Authorization:'Bearer '+process.env.APIFY_TOKEN,'Content-Type':'application/json'},
      body:JSON.stringify({phones:[parsed.number]}),signal:AbortSignal.timeout(245000)
    })
    if(!result.ok)return stop(result.status===429?429:502)
    const [row]=await result.json()
    if(!row?._success||row.phone!==parsed.number)return stop(502)
    if(row.photo_status==='unauthorized'){
      res.setHeader('X-Photo-Status','private')
      return stop(204)
    }
    if(['not_set','not_on_whatsapp'].includes(row.photo_status))return stop(204)
    if(row.photo_status!=='ok')return stop(502)
    const url=new URL(row.photo_url)
    if(url.origin!=='https://api.enrich-crm.com'||!url.pathname.startsWith('/wa-photo/'))return stop(502)
    const image=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000)})
    if(!image.ok||!/^image\/(jpeg|png|webp)/i.test(image.headers.get('content-type')))return stop(502)
    let size=0
    const chunks=[]
    for await(const chunk of image.body){
      size+=chunk.length
      if(size>5000000)return stop(502)
      chunks.push(chunk)
    }
    const avatar=await sharp(Buffer.concat(chunks),{limitInputPixels:16000000}).rotate().resize(100,100).jpeg().toBuffer()
    res.setHeader('Content-Type','image/jpeg')
    return res.status(200).end(avatar)
  }catch{return stop(502)}
}
