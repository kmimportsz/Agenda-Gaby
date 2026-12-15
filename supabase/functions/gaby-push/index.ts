import postgres from "npm:postgres@3.4.7"
import {generateVAPIDKeys,generateRequestDetails} from "npm:web-push@4.0.0"

// Resolve the namespace from the deployed function name, never from the request body.
const root=Deno.env.get('SUPABASE_URL')!
const hml=false // replaced with true in the isolated staging build
const ns=hml?'agenda_gaby_hml':'agenda_gaby'
const db=postgres(Deno.env.get('SUPABASE_DB_URL')!,{prepare:false,max:2,idle_timeout:10,connect_timeout:6})
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type, apikey, authorization','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Cache-Control':'no-store'}
const response=(data:unknown,status=200)=>Response.json(data,{headers,status})
const endpointOK=(s:string)=>/^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)\//.test(s)
async function keys(){
 const [stored]=await db`select public_key,private_key from ${db(ns)}.push_keys`
 if(stored)return stored
 const pair=generateVAPIDKeys()
 await db`insert into ${db(ns)}.push_keys(public_key,private_key) values(${pair.publicKey},${pair.privateKey}) on conflict do nothing`
 const [created]=await db`select public_key,private_key from ${db(ns)}.push_keys`
 return created
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers})
 try{
  if(req.method==='GET')return response({publicKey:(await keys()).public_key})
  if(req.method!=='POST')return response({},405)
  const ticket=(await req.json()).ticket
  if(typeof ticket!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ticket))return response({},403)
  // Each capability authorizes only one existing event. Never accept an endpoint or text from the caller.
  const [event]=await db`update ${db(ns)}.alerts set sent=true where delivery=${ticket}::uuid and not sent and created>now()-interval '5 minutes' returning id`
  if(!event)return response({},403)
  const {public_key,private_key}=await keys()
  const devices=await db`select d.subscription from ${db(ns)}.devices d join ${db(ns)}.access_links l on d.owner_id=l.id
   where l.role='admin' and l.revoked_at is null and (l.expires_at is null or l.expires_at>now())`
  let failed=false
  for(const {subscription} of devices){
   if(!endpointOK(subscription.endpoint))continue
   try{
    const job=generateRequestDetails(subscription,'agenda',{TTL:600,vapidDetails:{subject:root,publicKey:public_key,privateKey:private_key}})
    const result=await fetch(subscription.endpoint,{method:'POST',headers:job.headers,body:job.body,redirect:'error',signal:AbortSignal.timeout(6500)})
    if([404,410].includes(result.status))await db`delete from ${db(ns)}.devices where endpoint=${subscription.endpoint}`
    else if(!result.ok)failed=true
    await result.body?.cancel()
   }catch{failed=true}
  }
  if(failed)await db`update ${db(ns)}.alerts set sent=false where id=${event.id}`
  return response({ok:!failed},failed?503:200)
 }catch{return response({ok:false},500)}
})
