import {beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({refresh:vi.fn(),getUser:vi.fn(),set:vi.fn(),query:vi.fn(),config:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({set:m.set,get:()=>undefined})}));
vi.mock('../../../server/auth/server-client',()=>({AUTH_SESSION_COOKIE:'rts-auth-session',SESSION_COOKIE_MAX_AGE:100,serializeSession:JSON.stringify,createServerClient:()=>({auth:{refreshSession:m.refresh,getUser:m.getUser}})}));
vi.mock('../../../server/services/agent-x-private-config',()=>({privatePilotConfig:m.config,verifiedPrivateActor:vi.fn()}));
import {POST} from '../../../app/api/agent-x/private/awaken-recordings/route';
const origin='https://private.example';
const req=(from=origin)=>new Request(origin+'/api/agent-x/private/awaken-recordings?action=renew',{method:'POST',headers:{origin:from}});
describe('private recording renewal',()=>{
 beforeEach(()=>{vi.resetAllMocks();m.config.mockResolvedValue({trustedOrigin:origin,email:'test@example.com',database:{query:m.query}});m.refresh.mockResolvedValue({access_token:'new',refresh_token:'rotated'});m.getUser.mockResolvedValue({data:{user:{id:'actor',email:'test@example.com'}},error:null});m.query.mockResolvedValue({rowCount:1});});
 it('renews and persists verified rotated session in secure cookie',async()=>{expect((await POST(req())).status).toBe(200);expect(m.set).toHaveBeenCalledWith('rts-auth-session',expect.stringContaining('rotated'),expect.objectContaining({httpOnly:true,secure:true,sameSite:'lax'}));expect(m.query).toHaveBeenCalledWith(expect.any(String),['actor','test@example.com']);});
 it('denies cross-origin renewal before token exchange',async()=>{expect((await POST(req('https://other.example'))).status).toBe(401);expect(m.refresh).not.toHaveBeenCalled();});
 it('rejects revoked refresh tokens',async()=>{m.refresh.mockResolvedValue(null);expect((await POST(req())).status).toBe(401);expect(m.set).not.toHaveBeenCalled();});
 it('rejects unauthorized account',async()=>{m.query.mockResolvedValue({rowCount:0});expect((await POST(req())).status).toBe(401);expect(m.set).not.toHaveBeenCalled();});
});
