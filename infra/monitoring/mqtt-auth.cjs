const { createHash, createHmac, timingSafeEqual } = require('node:crypto')
const { readFile } = require('node:fs/promises')
const { createServer } = require('node:http')

const TOPIC = 'rigata/data/'
const DEVICE = /^RGT-[A-Za-z0-9-]{1,28}$/

function devicePassword(secret, id) {
  return createHmac('sha256',secret).update('rigata-mqtt:'+id).digest('base64url')
}

function equals(left,right) {
  const hash = value=>createHash('sha256').update(value).digest()
  return typeof left==='string' && typeof right==='string' && !!right && timingSafeEqual(hash(left),hash(right))
}

function policy(env, loadRegistry, now = Date.now) {
  const consumers = new Map([
    ['rigata-telegraf',env.RIGATA_TELEGRAF_PASSWORD],
    ['rigata-consumer',env.RIGATA_CONSUMER_PASSWORD],
  ])
  async function active(id) {
    if (typeof id!=='string' || !DEVICE.test(id) || !env.RIGATA_DEVICE_SECRET) return false
    const snapshot = await loadRegistry()
    return snapshot.expiresAt>now() && snapshot.devices[id]==='aktif'
  }
  return async (path,{username,password,topic,action})=>{
    if (path==='/authenticate') {
      if (consumers.has(username)) return equals(password,consumers.get(username))
      return await active(username) && equals(password,devicePassword(env.RIGATA_DEVICE_SECRET,username))
    }
    if (path==='/authorize') {
      if (consumers.has(username)) return !!consumers.get(username) && action==='subscribe' && topic===TOPIC+'+'
      return action==='publish' && topic===TOPIC+username && await active(username)
    }
    return false
  }
}

function server(check) {
  return createServer(async (request,response)=>{
    let allow = false
    if (request.method==='POST' && ['/authenticate','/authorize'].includes(request.url)) {
      try {
        let body = ''
        for await (const chunk of request) {
          body += chunk
          if (body.length>8192) break
        }
        if (body.length<=8192) allow = await check(request.url,JSON.parse(body))
      } catch {
        // A missing or stale Registry projection denies device access.
      }
    }
    response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
    response.end(JSON.stringify({result:allow?'allow':'deny'}))
  })
}

if (require.main===module) {
  const load = async()=>JSON.parse(await readFile('/registry/devices.json','utf8'))
  server(policy(process.env,load)).listen(8080,'0.0.0.0')
}
module.exports = { devicePassword, policy, server }
