-- Scoped administrator authorization and auditable result approval/publication.
create or replace function public.elrazi_admin_has_permission(
  p_admin_id uuid,
  p_permission text,
  p_faculty_id uuid default null,
  p_department_id uuid default null
) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(
    select 1
    from public.elrazi_admins a
    join public.elrazi_admin_roles ar on ar.admin_id=a.id
    join public.elrazi_role_permissions rp on rp.role_id=ar.role_id
    where a.id=p_admin_id and a.active=true and rp.permission_id=p_permission
      and (
        ar.scope->>'university'='true'
        or (p_faculty_id is not null and coalesce(ar.scope->'faculty_ids','[]'::jsonb) ? p_faculty_id::text)
        or (p_department_id is not null and coalesce(ar.scope->'department_ids','[]'::jsonb) ? p_department_id::text)
      )
  );
$$;

create or replace function public.elrazi_control_activate_exam(p_admin_id uuid,p_exam_id uuid)
returns jsonb
language plpgsql security definer set search_path=public as $$
declare v_faculty uuid; v_department uuid;
begin
  select s.faculty_id,s.department_id into v_faculty,v_department
  from public.elrazi_exams e
  join public.elrazi_subjects s on s.id=e.subject_id
  where e.id=p_exam_id;
  if v_faculty is null then raise exception 'exam_not_found'; end if;
  if not public.elrazi_admin_has_permission(p_admin_id,'exams.activate',v_faculty,v_department) then
    raise exception 'permission_denied';
  end if;
  perform public.elrazi_activate_exam(p_exam_id);
  insert into public.elrazi_admin_audit(admin_id,action,entity,target,new_value)
    values(p_admin_id,'exam.activate','exam',p_exam_id::text,jsonb_build_object('enabled',true));
  return jsonb_build_object('examId',p_exam_id,'enabled',true);
end;
$$;

create or replace function public.elrazi_control_result_action(
  p_admin_id uuid,
  p_attempt_id uuid,
  p_action text,
  p_reason text default null
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_result public.elrazi_results;
  v_faculty uuid;
  v_department uuid;
  v_new_status text;
begin
  select r.* into v_result
  from public.elrazi_results r
  where r.attempt_id=p_attempt_id
  for update;
  if v_result.attempt_id is null then raise exception 'result_not_found'; end if;

  select s.faculty_id,s.department_id into v_faculty,v_department
  from public.elrazi_students s where s.id=v_result.student_id;
  if p_action in ('approve','withhold') then
    if not public.elrazi_admin_has_permission(p_admin_id,'results.review',v_faculty,v_department) then
      raise exception 'permission_denied';
    end if;
    if v_result.status not in ('pending_approval','under_review') then
      raise exception 'result_not_reviewable';
    end if;
    if p_action='approve' then
      v_new_status:='approved';
    else
      v_new_status:='withheld';
    end if;
    update public.elrazi_results set status=v_new_status,approved_by=p_admin_id,approved_at=now()
      where attempt_id=p_attempt_id;
  elsif p_action='publish' then
    if not public.elrazi_admin_has_permission(p_admin_id,'results.publish',v_faculty,v_department) then
      raise exception 'permission_denied';
    end if;
    if v_result.status<>'approved' or v_result.approved_at is null then
      raise exception 'result_must_be_approved_before_publication';
    end if;
    v_new_status:='published';
    update public.elrazi_results set status='published',published_by=p_admin_id,published_at=now()
      where attempt_id=p_attempt_id;
  else
    raise exception 'invalid_result_action';
  end if;

  insert into public.elrazi_admin_audit(admin_id,action,entity,target,previous_value,new_value,reason)
    values(
      p_admin_id,'result.'||p_action,'result',p_attempt_id::text,
      jsonb_build_object('status',v_result.status),
      jsonb_build_object('status',v_new_status),
      nullif(left(coalesce(p_reason,''),1000),'')
    );
  return jsonb_build_object('attemptId',p_attempt_id,'status',v_new_status);
end;
$$;

revoke all on function public.elrazi_admin_has_permission(uuid,text,uuid,uuid) from public,anon,authenticated;
revoke all on function public.elrazi_control_activate_exam(uuid,uuid) from public,anon,authenticated;
revoke all on function public.elrazi_control_result_action(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.elrazi_admin_has_permission(uuid,text,uuid,uuid) to service_role;
grant execute on function public.elrazi_control_activate_exam(uuid,uuid) to service_role;
grant execute on function public.elrazi_control_result_action(uuid,uuid,text,text) to service_role;
