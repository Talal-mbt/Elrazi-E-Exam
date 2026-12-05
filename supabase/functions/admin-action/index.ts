import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const baseHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff"
};

function json(status: number, payload: Record<string, unknown>, origin?: string) {
  const headers = new Headers(baseHeaders);
  if (origin) {
    headers.set("access-control-allow-origin",origin);
    headers.set("vary","Origin");
  }
  return new Response(JSON.stringify(payload),{status,headers});
}

Deno.serve(async (request: Request) => {
  const expectedOrigin = Deno.env.get("APP_ORIGIN") ?? "";
  const origin = request.headers.get("origin") ?? "";
  if (!expectedOrigin || origin !== expectedOrigin) return json(403,{error:"origin_not_allowed"});
  if (request.method === "OPTIONS") {
    return new Response(null,{status:204,headers:{
      "access-control-allow-origin":origin,
      "access-control-allow-methods":"POST, OPTIONS",
      "access-control-allow-headers":"authorization, content-type",
      "access-control-max-age":"600",
      "vary":"Origin"
    }});
  }
  if (request.method !== "POST") return json(405,{error:"method_not_allowed"},origin);

  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json(401,{error:"authentication_required"},origin);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json(503,{error:"service_not_configured"},origin);

  const server = createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:authData,error:authError} = await server.auth.getUser(authorization.slice(7));
  if (authError || !authData.user) return json(401,{error:"invalid_session"},origin);
  const {data:admin,error:adminError} = await server.from("elrazi_admins")
    .select("id,active").eq("auth_user_id",authData.user.id).eq("active",true).maybeSingle();
  if (adminError || !admin) return json(403,{error:"administrator_access_denied"},origin);

  let body: Record<string,unknown>;
  try {
    const raw = await request.text();
    if (raw.length>16384) return json(413,{error:"request_too_large"},origin);
    body=JSON.parse(raw) as Record<string,unknown>;
  } catch {
    return json(400,{error:"invalid_json"},origin);
  }

  let data: unknown;
  if (body.action==="activateExam" && typeof body.examId==="string") {
    const result=await server.rpc("elrazi_control_activate_exam",{p_admin_id:admin.id,p_exam_id:body.examId});
    if (result.error) return json(403,{error:"exam_activation_denied"},origin);
    data=result.data;
  } else if (
    (body.action==="approveResult" || body.action==="withholdResult" || body.action==="publishResult") &&
    typeof body.attemptId==="string"
  ) {
    const action = body.action==="approveResult" ? "approve" : body.action==="withholdResult" ? "withhold" : "publish";
    const result=await server.rpc("elrazi_control_result_action",{
      p_admin_id:admin.id,p_attempt_id:body.attemptId,p_action:action,
      p_reason:typeof body.reason==="string" ? body.reason.slice(0,1000) : null
    });
    if (result.error) return json(403,{error:"result_action_denied"},origin);
    data=result.data;
  } else {
    return json(400,{error:"invalid_action"},origin);
  }
  return json(200,{data},origin);
});
