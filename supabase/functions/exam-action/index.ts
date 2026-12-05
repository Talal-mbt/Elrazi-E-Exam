import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const baseHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff"
};

function json(status: number, payload: Record<string, unknown>, origin?: string) {
  const headers = new Headers(baseHeaders);
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "Origin");
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

Deno.serve(async (request: Request) => {
  const expectedOrigin = Deno.env.get("APP_ORIGIN") ?? "";
  const origin = request.headers.get("origin") ?? "";
  if (!expectedOrigin || origin !== expectedOrigin) return json(403, { error: "origin_not_allowed" });

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "600",
      "vary": "Origin"
    }});
  }
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);

  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json(401, { error: "authentication_required" }, origin);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json(503, { error: "service_not_configured" }, origin);

  const server = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await server.auth.getUser(authorization.slice(7));
  if (authError || !authData.user) return json(401, { error: "invalid_session" }, origin);

  const { data: student, error: studentError } = await server
    .from("elrazi_students").select("id")
    .eq("auth_user_id", authData.user.id).eq("active", true).maybeSingle();
  if (studentError || !student) return json(403, { error: "student_access_denied" }, origin);

  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 16384) return json(413, { error: "request_too_large" }, origin);
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return json(400, { error: "invalid_json" }, origin);
  }

  let result: unknown;
  if (body.action === "dashboard") {
    const { data, error } = await server.rpc("elrazi_student_dashboard", { p_student_id: student.id });
    if (error) return json(503, { error: "dashboard_unavailable" }, origin);
    result = data;
  } else if (body.action === "start" && typeof body.examId === "string") {
    const { data, error } = await server.rpc("elrazi_start_attempt", {
      p_student_id: student.id, p_exam_id: body.examId
    });
    if (error) return json(409, { error: "exam_unavailable" }, origin);
    result = data;
  } else if (body.action === "read" && typeof body.attemptId === "string") {
    const { data, error } = await server.rpc("elrazi_read_attempt", {
      p_student_id: student.id, p_attempt_id: body.attemptId
    });
    if (error) return json(404, { error: "attempt_unavailable" }, origin);
    result = data;
  } else if (
    body.action === "save" && typeof body.attemptId === "string" &&
    typeof body.questionId === "string" && typeof body.optionId === "string" &&
    Number.isInteger(body.version) && typeof body.requestId === "string"
  ) {
    const { data, error } = await server.rpc("elrazi_save_answer", {
      p_student_id: student.id, p_attempt_id: body.attemptId, p_question_id: body.questionId,
      p_option_id: body.optionId, p_version: body.version, p_request_id: body.requestId
    });
    if (error) return json(409, { error: "answer_not_saved" }, origin);
    result = data;
  } else if (body.action === "submit" && typeof body.attemptId === "string") {
    const { data, error } = await server.rpc("elrazi_submit_attempt", {
      p_student_id: student.id, p_attempt_id: body.attemptId
    });
    if (error) return json(409, { error: "submission_failed" }, origin);
    result = { status: "submitted", releaseState: data?.status ?? "pending_approval" };
  } else {
    return json(400, { error: "invalid_action" }, origin);
  }
  return json(200, { data: result }, origin);
});
