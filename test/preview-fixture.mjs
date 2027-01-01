// Only use synthetic credentials in tests. Reject any unexpected Supabase call.
export const settings = {SUPABASE_URL:'https://previewtest.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'}
export function mockAuth() {
  const user = {id:'sample-user-id',email:'preview@example.test',aud:'authenticated',role:'authenticated'}
  const mock = {
    calls:[], unexpected:[],
    profile:{
      user_email:user.email,full_name:'K95 Tester',role_name:'Admin',
      tile_permissions:{account_control:{suspension_reason:'internal'},sale_report:{access:'view',export:true}}
    },
  }
  mock.fetch = async (url,init) => {
    const {origin,pathname,searchParams} = new URL(url)
    const request = (init.method || 'GET')+' '+pathname
    mock.calls.push(request)
    const fail = () => {
      mock.unexpected.push(request)
      return Response.json({message:'Unexpected call'}, {status:400})
    }
    if (origin !== settings.SUPABASE_URL || new Headers(init.headers).get('apikey') !== settings.SUPABASE_PUBLISHABLE_KEY) return fail()
    if (request === 'POST /auth/v1/token' && searchParams.get('grant_type') === 'password') {
      const input = JSON.parse(init.body)
      if (input.email !== user.email || input.password !== 'sample-password')
        return Response.json({error:'invalid_grant',error_description:'Invalid login credentials'}, {status:400})
      return Response.json({user,access_token:'sample-access-token',refresh_token:'sample-refresh-token',token_type:'bearer',expires_in:3600})
    }
    if (new Headers(init.headers).get('authorization') !== 'Bearer sample-access-token') return fail()
    if (request === 'GET /auth/v1/user')
      return mock.expired ? Response.json({message:'Session expired'}, {status:401}) : Response.json(user)
    if (request === 'GET /rest/v1/access_manager' && searchParams.get('user_email') === 'ilike.'+user.email
      && searchParams.get('select') === 'user_email,full_name,role_name,tile_permissions') {
      if (mock.unavailable) return Response.json({message:'Profile service down'},{status:403})
      return Response.json(mock.profile ? [mock.profile] : [])
    }
    if (request === 'POST /auth/v1/logout' && searchParams.get('scope') === 'local') return new Response(null,{status:204})
    return fail()
  }
  return mock
}
