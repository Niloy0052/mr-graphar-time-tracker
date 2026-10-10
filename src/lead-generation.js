// Isolated request storage. No attendance tables or outbound services are touched.
export function validateLeadRequest(input) {
  const keyword = typeof input.keyword === 'string' ? input.keyword.trim() : '';
  const brief = typeof input.brief === 'string' ? input.brief.trim() : '';
  const target = Number(input.target);
  if (!keyword || keyword.length > 160) throw Error('Enter a keyword of 1–160 characters.');
  if (!['US', 'DE'].includes(input.country)) throw Error('Choose US or DE.');
  if (!Number.isInteger(target) || target < 1 || target > 200) throw Error('Target must be 1–200.');
  if (brief.length > 2000) throw Error('Brief must be at most 2000 characters.');
  return { keyword, brief, country: input.country, target, status: 'Awaiting worker', mode: 'draft-only' };
}
const response = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function handleLeadRequests(request, env, auth) {
  if (auth?.role !== 'admin') return response({error:'Administrator access required'},403);
  if (!['GET','POST'].includes(request.method)) return response({error:'Method not allowed'},405);
  let entry;
  if (request.method === 'POST') {
    const text = await request.text();
    if (text.length > 12000) return response({error:'Request too large'},413);
    try { entry = validateLeadRequest(JSON.parse(text)); }
    catch (error) { return response({error:error.message},400); }
  }
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS lead_generation_requests (id VARCHAR(36) PRIMARY KEY, created_at VARCHAR(32) NOT NULL, data_json TEXT NOT NULL)').run();
  if (entry) {
    entry.id = crypto.randomUUID(); entry.created_at = new Date().toISOString();
    await env.DB.prepare('INSERT INTO lead_generation_requests (id, created_at, data_json) VALUES (?, ?, ?)').bind(entry.id,entry.created_at,JSON.stringify(entry)).run();
    return response({request:entry},201);
  }
  const rows = await env.DB.prepare('SELECT data_json FROM lead_generation_requests ORDER BY created_at DESC LIMIT 100').all();
  return response({requests:rows.results.map(row=>JSON.parse(row.data_json)),workerConnected:false});
}
