-- Harden answer idempotency and finalize expired attempts on the next authenticated read.
create or replace function public.elrazi_save_answer(
  p_student_id uuid,
  p_attempt_id uuid,
  p_question_id uuid,
  p_option_id text,
  p_version integer,
  p_request_id uuid
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_attempt public.elrazi_attempts;
  v_options jsonb;
  v_new_version integer;
  v_existing public.elrazi_attempt_answers;
begin
  select * into v_attempt
  from public.elrazi_attempts
  where id=p_attempt_id and student_id=p_student_id
  for update;
  if v_attempt.id is null then raise exception 'attempt_not_found'; end if;

  select * into v_existing
  from public.elrazi_attempt_answers
  where attempt_id=p_attempt_id and request_id=p_request_id;

  if v_existing.request_id is not null then
    if v_existing.question_id<>p_question_id or v_existing.option_id<>p_option_id then
      raise exception 'idempotency_conflict';
    end if;
    return jsonb_build_object('version',v_attempt.version,'idempotent',true);
  end if;

  if v_attempt.status<>'in_progress' or now()>=v_attempt.deadline then
    raise exception 'attempt_locked';
  end if;

  select options into v_options
  from public.elrazi_attempt_questions
  where attempt_id=p_attempt_id and question_id=p_question_id;
  if v_options is null then raise exception 'question_not_in_attempt'; end if;
  if not exists(
    select 1 from jsonb_array_elements(v_options) opt
    where opt->>'id'=p_option_id
  ) then raise exception 'option_not_valid'; end if;

  update public.elrazi_attempts
  set version=version+1
  where id=p_attempt_id and version=p_version
    and status='in_progress' and deadline>now()
  returning version into v_new_version;
  if v_new_version is null then raise exception 'version_conflict_or_attempt_locked'; end if;

  insert into public.elrazi_attempt_answers(attempt_id,question_id,option_id,request_id)
  values(p_attempt_id,p_question_id,p_option_id,p_request_id)
  on conflict(attempt_id,question_id) do update set
    option_id=excluded.option_id,
    request_id=excluded.request_id,
    saved_at=now();

  return jsonb_build_object('version',v_new_version,'idempotent',false);
end;
$$;

create or replace function public.elrazi_read_attempt(p_student_id uuid,p_attempt_id uuid)
returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_attempt public.elrazi_attempts;
begin
  select * into v_attempt
  from public.elrazi_attempts
  where id=p_attempt_id and student_id=p_student_id
  for update;

  if v_attempt.id is null then raise exception 'attempt_not_found'; end if;
  if v_attempt.status<>'in_progress' then raise exception 'attempt_unavailable'; end if;

  -- Without a scheduled worker, the next authenticated read finalizes an expired attempt.
  if now()>=v_attempt.deadline then
    perform public.elrazi_submit_attempt(p_student_id,p_attempt_id);
    update public.elrazi_attempts set status='expired' where id=p_attempt_id;
    return jsonb_build_object(
      'id',v_attempt.id,
      'status','expired',
      'deadline',v_attempt.deadline,
      'serverNow',now(),
      'version',v_attempt.version,
      'questions','[]'::jsonb
    );
  end if;

  return jsonb_build_object(
    'id',v_attempt.id,
    'status',v_attempt.status,
    'startedAt',v_attempt.started_at,
    'deadline',v_attempt.deadline,
    'serverNow',now(),
    'version',v_attempt.version,
    'questions',(
      select jsonb_agg(jsonb_build_object(
        'id',q.question_id,
        'position',q.position,
        'stem',q.stem,
        'options',q.options,
        'selectedOptionId',a.option_id
      ) order by q.position)
      from public.elrazi_attempt_questions q
      left join public.elrazi_attempt_answers a
        on a.attempt_id=q.attempt_id and a.question_id=q.question_id
      where q.attempt_id=p_attempt_id
    )
  );
end;
$$;

revoke all on function public.elrazi_save_answer(uuid,uuid,uuid,text,integer,uuid)
  from public,anon,authenticated;
revoke all on function public.elrazi_read_attempt(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.elrazi_save_answer(uuid,uuid,uuid,text,integer,uuid)
  to service_role;
grant execute on function public.elrazi_read_attempt(uuid,uuid)
  to service_role;
