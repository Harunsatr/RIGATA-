import 'reflect-metadata'
import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Headers, Inject, Ip, Module, NotFoundException, Param, Post, Res, UnauthorizedException } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Mutation } from '@rigata/shared'
import { MockRegistry, type RegistryAdapter } from './registry'
import { MysqlRegistry } from './mysql-registry'
import { withLiveTelemetry } from './influx-telemetry'
import { devPasswords, emailKey, hashPassword, invalidLogin, LoginLimit, SESSION_MS, signOffline, validEmail, validPassword, verifyPassword } from './authentication'
import { Revamp } from './revamp'

const STORAGE = Symbol('RIGATA_STORAGE')
type Storage = RegistryAdapter & Partial<Pick<MysqlRegistry,'health'|'sessionActor'|'replaceSession'|'credentials'|'revokeSession'|'changePassword'>>
type Session = { id:string; expiresAt:number }
const cookieOptions = {httpOnly:true,secure:true,sameSite:'strict',path:'/api'}
const digest = (value: string) => createHash('sha256').update(value).digest()

const cookieKey = (cookie = '') => /(?:^|;\s*)rigata_auth=([a-f0-9]{64})(?:;|$)/.exec(cookie)?.[1]
const cookieHash = (value: string) => digest(value).toString('hex')

@Controller()
class Api {
  private readonly sessions = new Map<string,Session>()
  private readonly mockPasswords = new Map<string,Promise<string>>()
  private readonly initialPasswords = devPasswords()
  private readonly limits = new LoginLimit()
  private readonly offline = signOffline()
  private readonly telemetry = withLiveTelemetry()
  private readonly registrationLimits = new LoginLimit()
  private readonly revamp: Revamp

  constructor(@Inject(STORAGE) private readonly registry: Storage) {
    this.revamp = new Revamp(registry instanceof MysqlRegistry ? registry : undefined)
  }

  private async scoped(cookie?: string, profile?: string, role?: string) {
    const actor = await this.actor(cookie,profile)
    const snapshot = await this.registry.snapshot(actor.id)
    if (role && snapshot.user.role!==role) throw new ForbiddenException()
    return snapshot
  }

  @Get('revamp/up3')
  @Header('Cache-Control','no-store')
  async mappingUp3(@Headers('cookie') cookie?: string) {
    await this.scoped(cookie,undefined,'developer')
    return this.activeUp3()
  }

  private async activeUp3() {
    return (await this.registry.snapshot('admin')).locations.filter(item=>item.kind==='up3' && item.active)
      .map(({id,name,code})=>({id,name,code}))
  }

  @Post('revamp/register')
  async register(@Ip() ip: string,@Body() body: { name:string;email:string;password:string;up3:string }) {
    if (!validEmail(body?.email) || !validPassword(body?.password) || typeof body.name!=='string' ||
      !body.name.trim() || body.name.length>120 || typeof body.up3!=='string' || body.up3.length>80) {
      throw new BadRequestException('Nama, email, UP3 aktif, dan password 12–256 karakter wajib diisi.')
    }
    const email = emailKey(body.email)
    this.registrationLimits.consume(ip,email)
    const code = body.up3.trim().toUpperCase()
    const unit = (await this.activeUp3()).find(item=>item.code.toUpperCase()===code || item.id.toUpperCase()===code)
    if (!unit) throw new BadRequestException('Kode UP3 registrasi tidak valid.')
    if (await this.credentials(email)) return { pending:true }
    return this.revamp.register({name:body.name.trim(),email,up3:unit.id,passwordHash:await hashPassword(body.password)})
  }

  @Get('revamp/registrations')
  @Header('Cache-Control','no-store')
  async registrations(@Headers('cookie') cookie?: string) {
    await this.scoped(cookie,undefined,'admin')
    return this.revamp.registrations()
  }

  @Post('revamp/registrations/:id')
  async approve(@Headers('cookie') cookie: string|undefined,@Param('id') id: string) {
    const snapshot = await this.scoped(cookie,undefined,'admin')
    return this.revamp.approve(id,async (item,db)=>{
      if (db) {
        const [result] = await db.execute<import('mysql2').ResultSetHeader>(`INSERT INTO users
          (public_id,email,nama,peran,password_hash)
          SELECT ?,?,?,'up3',? FROM up3 WHERE public_id=? AND aktif=TRUE`,[id,item.email,item.name,item.passwordHash,item.up3])
        if (!result.affectedRows) throw new NotFoundException('UP3 tidak aktif.')
        await db.execute(`INSERT INTO user_up3 (user_id,up3_id)
          SELECT u.id,p.id FROM users u JOIN up3 p ON p.public_id=? WHERE u.public_id=?`,[item.up3,id])
        await db.execute(`INSERT INTO audit_logs (public_id,actor_id,actor_name,action,up3_id,terjadi_pada)
          SELECT UUID(),u.id,u.nama,'Setujui registrasi UP3',p.id,UTC_TIMESTAMP(3)
          FROM users u JOIN up3 p ON p.public_id=? WHERE u.public_id=?`,[item.up3,snapshot.user.id])
        return
      }
      if (!(await this.activeUp3()).some(unit=>unit.id===item.up3)) throw new NotFoundException('UP3 tidak aktif.')
      await this.registry.mutate(snapshot.user.id,{key:id,generation:snapshot.generation,command:{type:'user',
        item:{id,name:item.name,email:item.email,role:'up3',up3:[item.up3],active:true,version:0}}})
      this.mockPasswords.set(id,Promise.resolve(item.passwordHash))
    })
  }

  @Get('revamp/progress')
  @Header('Cache-Control','no-store')
  async progress(@Headers('cookie') cookie?: string) {
    return this.revamp.progress(await this.scoped(cookie))
  }

  @Get(['revamp/module/:up3/:module/:version','revamp/module/:up3/:module'])
  @Header('Cache-Control','no-store')
  async module(@Headers('cookie') cookie: string|undefined,@Param() params: {up3:string;module:string;version?:string}) {
    return this.revamp.module(await this.scoped(cookie),params.up3,params.module,params.version)
  }

  @Post('revamp/module/:mode')
  async moduleWrite(@Headers('cookie') cookie: string|undefined,@Headers('x-rigata-profile') profile: string,
    @Param('mode') mode: string,@Body() body: import('@rigata/shared').ModuleUpload) {
    if (!profile) throw new UnauthorizedException()
    if (mode!=='preview' && mode!=='publish') throw new NotFoundException()
    return this.revamp.upload(await this.scoped(cookie,profile,'up3'),body,mode==='preview')
  }

  @Get('revamp/include')
  @Header('Cache-Control','no-store')
  async sources(@Headers('cookie') cookie?: string) {
    await this.scoped(cookie,undefined,'developer')
    return this.revamp.sources()
  }

  @Get('revamp/include/:id/sample/:table')
  @Header('Cache-Control','no-store')
  async sample(@Headers('cookie') cookie: string|undefined,@Param('id') id: string,@Param('table') table: string) {
    await this.scoped(cookie,undefined,'developer')
    return this.revamp.sample(id,table)
  }

  @Post('revamp/include')
  async importFile(@Headers('cookie') cookie: string|undefined,@Body() body: {name?:string;content?:string}) {
    const {user} = await this.scoped(cookie,undefined,'developer')
    return this.revamp.importFile(user.id,body?.name,body?.content)
  }

  @Post('revamp/include/:id/map')
  async map(@Headers('cookie') cookie: string|undefined,@Param('id') id: string,@Body() body: Parameters<Revamp['map']>[1]) {
    await this.scoped(cookie,undefined,'developer')
    return this.revamp.map(id,body,await this.registry.snapshot('admin'))
  }

  @Post('revamp/include/:id/activate')
  async activate(@Headers('cookie') cookie: string|undefined,@Param('id') id: string) {
    const {user} = await this.scoped(cookie,undefined,'developer')
    return this.revamp.activate(user.id,id,await this.registry.snapshot('admin'))
  }

  private async actor(cookie?: string, expected?: string): Promise<Session> {
    const key = cookieKey(cookie)
    const user = key && (this.registry.sessionActor
      ? await this.registry.sessionActor(cookieHash(key))
      : this.sessions.get(key))
    if (!user || user.expiresAt<=Date.now() || (expected && user.id!==expected)) {
      throw new UnauthorizedException('Masuk kembali untuk melanjutkan.')
    }
    return user
  }

  private async credentials(email: string) {
    if (this.registry.credentials) return this.registry.credentials(email)
    const users = (await this.registry.snapshot('admin')).users
    const account = users.find(user=>user.email===email)
    if (!account) return undefined
    let hash = this.mockPasswords.get(account.id)
    if (!hash && this.initialPasswords[email]) {
      hash = hashPassword(this.initialPasswords[email])
      this.mockPasswords.set(account.id,hash)
    }
    return { id:account.id,active:account.active,hash:await hash }
  }

  @Get('health')
  async health() {
    await this.registry.health?.()
    return { status:'ok', adapter:this.registry.health ? 'mysql' : 'mock' }
  }

  @Post('session')
  @Header('Cache-Control','no-store')
  async session(@Body() body: { email: string; password: string }, @Headers('cookie') cookie: string | undefined,
    @Ip() ip: string,
    @Res({ passthrough:true }) response: { cookie: (key: string, value: string, options: Record<string,unknown>) => void }) {
    if (!validEmail(body?.email) || !validPassword(body?.password)) throw invalidLogin()
    const email = emailKey(body.email)
    this.limits.consume(ip,email)
    const account = await this.credentials(email)
    const matches = await verifyPassword(body.password,account?.hash)
    if (!matches || !account?.active || !account.hash) throw invalidLogin()
    this.limits.clear(email)
    const snapshot = await this.registry.snapshot(account.id)
    const previous = cookieKey(cookie)
    const key = randomBytes(32).toString('hex')
    const expiresAt = Date.now()+SESSION_MS
    if (this.registry.replaceSession) {
      await this.registry.replaceSession(cookieHash(key),previous ? cookieHash(previous) : undefined,account.id,expiresAt,account.hash)
    } else {
      if (previous) this.sessions.delete(previous)
      for (const [token,session] of this.sessions) if (session.expiresAt<=Date.now()) this.sessions.delete(token)
      this.sessions.set(key,{id:account.id,expiresAt})
    }
    response.cookie('rigata_auth',key,{ ...cookieOptions,maxAge:SESSION_MS })
    return this.offline(await this.telemetry(snapshot),expiresAt)
  }

  @Post('logout')
  @Header('Cache-Control','no-store')
  async logout(@Headers('cookie') cookie: string | undefined,
    @Res({passthrough:true}) response: { clearCookie: (key:string, options:Record<string,unknown>)=>void }) {
    const token = cookieKey(cookie)
    if (token) {
      if (this.registry.revokeSession) await this.registry.revokeSession(cookieHash(token))
      else this.sessions.delete(token)
    }
    response.clearCookie('rigata_auth',cookieOptions)
    return { ok:true }
  }

  @Post('users/:id/password')
  @Header('Cache-Control','no-store')
  async password(@Param('id') id: string,@Headers('cookie') cookie: string|undefined,@Body() body: {password:string}) {
    const actor = await this.actor(cookie)
    const snapshot = await this.registry.snapshot(actor.id)
    if (snapshot.user.role!=='admin') throw new ForbiddenException()
    if (!snapshot.users.some(user=>user.id===id)) throw new NotFoundException('Akun tidak ditemukan.')
    if (!validPassword(body?.password)) throw new BadRequestException('Gunakan password 12–256 karakter.')
    const hash = await hashPassword(body.password)
    if (this.registry.changePassword) await this.registry.changePassword(actor.id,id,hash)
    else {
      this.mockPasswords.set(id,Promise.resolve(hash))
      for (const [token,session] of this.sessions) if (session.id===id) this.sessions.delete(token)
    }
    return {ok:true}
  }

  @Get('snapshot')
  @Header('Cache-Control','no-store')
  async snapshot(@Headers('cookie') cookie?: string) {
    const actor = await this.actor(cookie)
    return this.offline(await this.telemetry(await this.registry.snapshot(actor.id)),actor.expiresAt)
  }

  @Get('monitoring/devices')
  @Header('Cache-Control','no-store')
  async monitoringDevices(@Headers('authorization') authorization?: string) {
    const key = process.env.RIGATA_MONITORING_BRIDGE_KEY
    if (!key || !authorization || !timingSafeEqual(digest(authorization),digest('Bearer '+key))) {
      throw new UnauthorizedException()
    }
    const snapshot = await this.registry.snapshot('admin')
    return { devices:snapshot.devices.map(({ id,status })=>({ id,status })) }
  }

  @Get('devices/:id')
  @Header('Cache-Control','no-store')
  async detail(@Param('id') id: string, @Headers('cookie') cookie?: string) {
    return this.registry.detail((await this.actor(cookie)).id,id)
  }

  @Post('sync')
  @Header('Cache-Control','no-store')
  async sync(@Headers('cookie') cookie: string | undefined, @Headers('x-rigata-profile') profile: string, @Body() body: Mutation) {
    if (!profile) throw new UnauthorizedException()
    return this.registry.mutate((await this.actor(cookie,profile)).id,body)
  }

  @Post('provision')
  @Header('Cache-Control','no-store')
  async provision(@Headers('cookie') cookie: string | undefined, @Headers('x-rigata-profile') profile: string, @Body() body: { name: string; gardu: string; ct: number }) {
    if (!profile) throw new UnauthorizedException()
    return this.registry.provision((await this.actor(cookie,profile)).id,body)
  }
}

@Module({})
class AppModule {}

export async function startApi(port: number, mode = process.env.RIGATA_STORAGE ?? 'mock') {
  if (mode!=='mock' && mode!=='mysql') throw new Error('RIGATA_STORAGE harus mock atau mysql.')
  const registry: Storage = mode==='mysql' ? new MysqlRegistry() : new MockRegistry()
  const app = await NestFactory.create<NestExpressApplication>({
    module:AppModule,controllers:[Api],providers:[{provide:STORAGE,useValue:registry}],
  },{ logger:['error','warn'] })
  app.use((request: {method:string; headers:Record<string,string|undefined>},
    response: {status:(code:number)=>{ json:(value:unknown)=>void }}, next: ()=>void)=>{
    if (request.method==='POST' && (request.headers['sec-fetch-site']==='cross-site' ||
        request.headers['content-type']?.split(';')[0]!=='application/json')) {
      response.status(403).json({message:'Permintaan harus berasal dari aplikasi lokal dengan JSON.'})
      return
    }
    next()
  })
  app.useBodyParser('json',{limit:'9mb'})
  await registry.health?.()
  await app.listen(port,'127.0.0.1')
  return app
}

if (require.main === module) void startApi(Number(process.env.API_PORT ?? 4000)).catch(()=>{
  console.error('API RIGATA gagal dijalankan. Periksa konfigurasi penyimpanan lokal dan port.')
  process.exit(1)
})
