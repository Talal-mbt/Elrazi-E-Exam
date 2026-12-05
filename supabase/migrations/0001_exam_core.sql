-- Independent Elrazi E-Exam schema. Sensitive access is server-only.
create extension if not exists pgcrypto;

create table public.elrazi_faculties (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true
);
create table public.elrazi_departments (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.elrazi_faculties(id),
  name text not null,
  active boolean not null default true,
  unique(faculty_id,name)
);
create table public.elrazi_students (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  student_number text not null unique,
  full_name_en text not null,
  full_name_ar text,
  faculty_id uuid references public.elrazi_faculties(id),
  department_id uuid references public.elrazi_departments(id),
  academic_year smallint not null check(academic_year between 1 and 5),
  photo_path text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index elrazi_students_scope_idx on public.elrazi_students(faculty_id,department_id,academic_year,active);

create table public.elrazi_admins (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  active boolean not null default true,
  auth_epoch integer not null default 1,
  created_at timestamptz not null default now()
);
create table public.elrazi_roles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null
);
create table public.elrazi_permissions (
  id text primary key,
  description text not null
);
create table public.elrazi_role_permissions (
  role_id uuid not null references public.elrazi_roles(id) on delete cascade,
  permission_id text not null references public.elrazi_permissions(id) on delete cascade,
  primary key(role_id,permission_id)
);
create table public.elrazi_admin_roles (
  admin_id uuid not null references public.elrazi_admins(id) on delete cascade,
  role_id uuid not null references public.elrazi_roles(id) on delete cascade,
  scope jsonb not null default '{"university":false}'::jsonb,
  primary key(admin_id,role_id)
);
insert into public.elrazi_roles(slug,name) values
 ('super_admin','Super Administrator'),('exam_manager','Examination Manager'),
 ('question_reviewer','Question Reviewer'),('result_officer','Results Officer'),
 ('faculty_editor','Faculty Editor') on conflict(slug) do nothing;
insert into public.elrazi_permissions(id,description) values
 ('students.read','View student records in assigned scope'),
 ('students.write','Provision students in assigned scope'),
 ('questions.read','View approved and draft questions in assigned scope'),
 ('questions.write','Create and edit draft questions'),
 ('questions.review','Approve or reject questions'),
 ('exams.read','View examinations'),
 ('exams.write','Create and configure examinations'),
 ('exams.activate','Activate an examination'),
 ('attempts.monitor','Monitor active examination sessions'),
 ('results.read','View results in assigned scope'),
 ('results.review','Approve or withhold results'),
 ('results.publish','Publish approved results'),
 ('audit.read','View audit records'),
 ('admins.manage','Manage administrators and permissions')
on conflict(id) do nothing;

create table public.elrazi_subjects (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.elrazi_faculties(id),
  department_id uuid references public.elrazi_departments(id),
  name text not null,
  academic_year smallint not null check(academic_year between 1 and 5),
  semester text not null default '',
  batch text not null default '',
  active boolean not null default true
);
create table public.elrazi_enrollments (
  student_id uuid not null references public.elrazi_students(id) on delete cascade,
  subject_id uuid not null references public.elrazi_subjects(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key(student_id,subject_id)
);

create table public.elrazi_question_bank (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.elrazi_subjects(id),
  stem text not null,
  options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options) in (4,5)),
  correct_option_id text not null,
  explanation text not null default '',
  source_reference text not null default '',
  topic text not null default '',
  difficulty smallint not null default 1 check(difficulty between 1 and 5),
  status text not null default 'draft' check(status in ('draft','submitted','approved','archived')),
  version integer not null default 1 check(version>0),
  created_by uuid references public.elrazi_admins(id),
  reviewed_by uuid references public.elrazi_admins(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index elrazi_questions_subject_idx on public.elrazi_question_bank(subject_id,status,topic);

create or replace function public.elrazi_validate_question()
returns trigger language plpgsql as $$
declare v_count integer; v_unique integer; v_correct boolean;
begin
  if jsonb_typeof(new.options)<>'array' or jsonb_array_length(new.options) not in (4,5) then
    raise exception 'question_requires_four_or_five_options';
  end if;
  select count(*),count(distinct item->>'id'),
    bool_or(item->>'id'=new.correct_option_id and coalesce(item->>'label','')<>'')
    into v_count,v_unique,v_correct
    from jsonb_array_elements(new.options) item
    where coalesce(item->>'id','')<>'' and coalesce(item->>'label','')<>'';
  if v_count<>jsonb_array_length(new.options) or v_unique<>v_count or not coalesce(v_correct,false) then
    raise exception 'invalid_options_or_correct_answer';
  end if;
  return new;
end;
$$;
create trigger elrazi_question_validate before insert or update of options,correct_option_id
on public.elrazi_question_bank for each row execute function public.elrazi_validate_question();

create table public.elrazi_question_versions (
  question_id uuid not null references public.elrazi_question_bank(id) on delete cascade,
  version integer not null,
  content jsonb not null,
  actor_id uuid references public.elrazi_admins(id),
  created_at timestamptz not null default now(),
  primary key(question_id,version)
);

create table public.elrazi_exams (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.elrazi_subjects(id),
  title text not null,
  starts_at timestamptz not null,
  closes_at timestamptz not null,
  duration_minutes integer not null check(duration_minutes between 1 and 1440),
  question_count integer not null default 200 check(question_count=200),
  max_attempts integer not null default 1 check(max_attempts between 1 and 20),
  selection_mode text not null default 'fixed' check(selection_mode in ('fixed','random')),
  randomize_questions boolean not null default true,
  randomize_options boolean not null default true,
  enabled boolean not null default false,
  created_by uuid references public.elrazi_admins(id),
  check(closes_at>starts_at)
);
create table public.elrazi_exam_questions (
  exam_id uuid not null references public.elrazi_exams(id) on delete cascade,
  question_id uuid not null references public.elrazi_question_bank(id),
  position integer not null check(position between 1 and 200),
  primary key(exam_id,question_id),
  unique(exam_id,position)
);
create table public.elrazi_exam_assignments (
  exam_id uuid not null references public.elrazi_exams(id) on delete cascade,
  student_id uuid not null references public.elrazi_students(id) on delete cascade,
  primary key(exam_id,student_id)
);

create table public.elrazi_attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.elrazi_students(id),
  exam_id uuid not null references public.elrazi_exams(id),
  attempt_number integer not null check(attempt_number between 1 and 20),
  status text not null default 'in_progress' check(status in ('in_progress','submitted','expired')),
  started_at timestamptz not null default now(),
  deadline timestamptz not null,
  submitted_at timestamptz,
  version integer not null default 0,
  unique(student_id,exam_id,attempt_number)
);
create index elrazi_attempts_deadline_idx on public.elrazi_attempts(deadline) where status='in_progress';

create table public.elrazi_attempt_questions (
  attempt_id uuid not null references public.elrazi_attempts(id) on delete cascade,
  question_id uuid not null references public.elrazi_question_bank(id),
  position integer not null check(position between 1 and 200),
  stem text not null,
  options jsonb not null,
  correct_option_id text not null,
  explanation text not null default '',
  source_version integer not null,
  primary key(attempt_id,question_id),
  unique(attempt_id,position)
);
create table public.elrazi_attempt_answers (
  attempt_id uuid not null,
  question_id uuid not null,
  option_id text not null,
  request_id uuid not null,
  saved_at timestamptz not null default now(),
  primary key(attempt_id,question_id),
  unique(attempt_id,request_id),
  foreign key(attempt_id,question_id)
    references public.elrazi_attempt_questions(attempt_id,question_id) on delete cascade
);

create table public.elrazi_results (
  attempt_id uuid primary key references public.elrazi_attempts(id),
  student_id uuid not null references public.elrazi_students(id),
  correct integer not null,
  wrong integer not null,
  unanswered integer not null,
  score numeric(5,2) not null check(score between 0 and 100),
  grade text not null check(grade in ('A','B','C','D','F')),
  status text not null default 'pending_approval' check(status in ('pending_approval','approved','published','withheld','under_review')),
  approved_by uuid references public.elrazi_admins(id),
  approved_at timestamptz,
  published_by uuid references public.elrazi_admins(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  check(status<>'published' or (approved_at is not null and published_at is not null))
);
create table public.elrazi_notifications (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.elrazi_students(id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.elrazi_admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid references public.elrazi_admins(id),
  action text not null,
  entity text not null,
  target text not null default '',
  previous_value jsonb,
  new_value jsonb,
  reason text,
  created_at timestamptz not null default now()
);

create or replace function public.elrazi_grade_for_score(p_score numeric)
returns text language sql immutable strict as $$
 select case when p_score>=90 then 'A' when p_score>=80 then 'B'
   when p_score>=70 then 'C' when p_score>=50 then 'D' else 'F' end;
$$;

create or replace function public.elrazi_activate_exam(p_exam_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_exam public.elrazi_exams; v_count integer;
begin
 select * into v_exam from public.elrazi_exams where id=p_exam_id for update;
 if v_exam.id is null then raise exception 'exam_not_found'; end if;
 if v_exam.selection_mode='fixed' then
   select count(*) into v_count from public.elrazi_exam_questions eq
     join public.elrazi_question_bank q on q.id=eq.question_id
     where eq.exam_id=p_exam_id and q.subject_id=v_exam.subject_id and q.status='approved';
 else
   select count(*) into v_count from public.elrazi_question_bank q
     where q.subject_id=v_exam.subject_id and q.status='approved';
 end if;
 if v_count<200 then raise exception 'exam_requires_200_approved_questions'; end if;
 if v_exam.selection_mode='fixed' and v_count<>200 then raise exception 'fixed_exam_requires_exactly_200_questions'; end if;
 update public.elrazi_exams set enabled=true where id=p_exam_id;
 return true;
end;
$$;

create or replace function public.elrazi_start_attempt(p_student_id uuid,p_exam_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_exam public.elrazi_exams; v_student public.elrazi_students;
 v_attempt_id uuid; v_attempt_no integer; v_count integer; v_deadline timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_student_id::text||':'||p_exam_id::text,0));
 select * into v_student from public.elrazi_students where id=p_student_id and active=true;
 if v_student.id is null then raise exception 'student_not_active'; end if;
 select * into v_exam from public.elrazi_exams where id=p_exam_id and enabled=true for update;
 if v_exam.id is null then raise exception 'exam_unavailable'; end if;
 if now()<v_exam.starts_at or now()>=v_exam.closes_at then raise exception 'exam_outside_window'; end if;
 if not exists(select 1 from public.elrazi_enrollments where student_id=p_student_id and subject_id=v_exam.subject_id) then
   raise exception 'student_not_enrolled';
 end if;
 if exists(select 1 from public.elrazi_exam_assignments where exam_id=p_exam_id)
  and not exists(select 1 from public.elrazi_exam_assignments where exam_id=p_exam_id and student_id=p_student_id) then
   raise exception 'exam_not_assigned';
 end if;
 select count(*) into v_count from public.elrazi_attempts where student_id=p_student_id and exam_id=p_exam_id;
 if v_count>=v_exam.max_attempts then raise exception 'attempt_limit_reached'; end if;
 select coalesce(max(attempt_number),0)+1 into v_attempt_no from public.elrazi_attempts
   where student_id=p_student_id and exam_id=p_exam_id;
 v_deadline:=least(now()+make_interval(mins=>v_exam.duration_minutes),v_exam.closes_at);
 insert into public.elrazi_attempts(student_id,exam_id,attempt_number,deadline)
  values(p_student_id,p_exam_id,v_attempt_no,v_deadline) returning id into v_attempt_id;

 if v_exam.selection_mode='fixed' then
  insert into public.elrazi_attempt_questions(attempt_id,question_id,position,stem,options,correct_option_id,explanation,source_version)
  select v_attempt_id,q.id,
   row_number() over(order by case when v_exam.randomize_questions then random() else eq.position::double precision end)::integer,
   q.stem,
   case when v_exam.randomize_options then
     (select jsonb_agg(opt order by random()) from jsonb_array_elements(q.options) opt)
     else q.options end,
   q.correct_option_id,q.explanation,q.version
  from public.elrazi_exam_questions eq join public.elrazi_question_bank q on q.id=eq.question_id
  where eq.exam_id=p_exam_id and q.status='approved' and q.subject_id=v_exam.subject_id;
 else
  insert into public.elrazi_attempt_questions(attempt_id,question_id,position,stem,options,correct_option_id,explanation,source_version)
  select v_attempt_id,q.id,
   row_number() over(order by case when v_exam.randomize_questions then random() end,q.id)::integer,
   q.stem,
   case when v_exam.randomize_options then
     (select jsonb_agg(opt order by random()) from jsonb_array_elements(q.options) opt)
     else q.options end,
   q.correct_option_id,q.explanation,q.version
  from (select * from public.elrazi_question_bank
    where subject_id=v_exam.subject_id and status='approved' order by random() limit 200) q;
 end if;
 get diagnostics v_count=row_count;
 if v_count<>200 then raise exception 'question_snapshot_incomplete'; end if;
 return jsonb_build_object('attemptId',v_attempt_id,'deadline',v_deadline,'serverNow',now());
end;
$$;

create or replace function public.elrazi_read_attempt(p_student_id uuid,p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_attempt public.elrazi_attempts;
begin
 select * into v_attempt from public.elrazi_attempts where id=p_attempt_id and student_id=p_student_id;
 if v_attempt.id is null or v_attempt.status<>'in_progress' then raise exception 'attempt_unavailable'; end if;
 return jsonb_build_object(
  'id',v_attempt.id,'status',v_attempt.status,'deadline',v_attempt.deadline,
  'serverNow',now(),'version',v_attempt.version,
  'questions',(select jsonb_agg(jsonb_build_object(
    'id',q.question_id,'position',q.position,'stem',q.stem,'options',q.options,
    'selectedOptionId',a.option_id) order by q.position)
   from public.elrazi_attempt_questions q left join public.elrazi_attempt_answers a
    on a.attempt_id=q.attempt_id and a.question_id=q.question_id
   where q.attempt_id=p_attempt_id)
 );
end;
$$;

create or replace function public.elrazi_save_answer(
 p_student_id uuid,p_attempt_id uuid,p_question_id uuid,p_option_id text,p_version integer,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_attempt public.elrazi_attempts; v_options jsonb; v_new_version integer;
begin
 select * into v_attempt from public.elrazi_attempts
  where id=p_attempt_id and student_id=p_student_id for update;
 if v_attempt.id is null then raise exception 'attempt_not_found'; end if;
 if exists(select 1 from public.elrazi_attempt_answers where attempt_id=p_attempt_id and request_id=p_request_id) then
  return jsonb_build_object('version',v_attempt.version,'idempotent',true);
 end if;
 if v_attempt.status<>'in_progress' or now()>=v_attempt.deadline then raise exception 'attempt_locked'; end if;
 select options into v_options from public.elrazi_attempt_questions
  where attempt_id=p_attempt_id and question_id=p_question_id;
 if v_options is null then raise exception 'question_not_in_attempt'; end if;
 if not exists(select 1 from jsonb_array_elements(v_options) opt where opt->>'id'=p_option_id) then
  raise exception 'option_not_valid';
 end if;
 update public.elrazi_attempts set version=version+1
  where id=p_attempt_id and version=p_version and status='in_progress' and deadline>now()
  returning version into v_new_version;
 if v_new_version is null then raise exception 'version_conflict_or_attempt_locked'; end if;
 insert into public.elrazi_attempt_answers(attempt_id,question_id,option_id,request_id)
  values(p_attempt_id,p_question_id,p_option_id,p_request_id)
  on conflict(attempt_id,question_id) do update set
   option_id=excluded.option_id,request_id=excluded.request_id,saved_at=now();
 return jsonb_build_object('version',v_new_version,'idempotent',false);
end;
$$;

create or replace function public.elrazi_submit_attempt(p_student_id uuid,p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_attempt public.elrazi_attempts; v_correct integer; v_wrong integer; v_unanswered integer; v_score numeric(5,2); v_grade text;
begin
 select * into v_attempt from public.elrazi_attempts
  where id=p_attempt_id and student_id=p_student_id for update;
 if v_attempt.id is null then raise exception 'attempt_not_found'; end if;
 if v_attempt.status in ('submitted','expired') then return jsonb_build_object('status','pending_approval'); end if;
 if v_attempt.status<>'in_progress' then raise exception 'attempt_not_active'; end if;
 select count(*) filter(where a.option_id=q.correct_option_id),
  count(*) filter(where a.option_id is not null and a.option_id<>q.correct_option_id),
  count(*) filter(where a.option_id is null)
  into v_correct,v_wrong,v_unanswered
  from public.elrazi_attempt_questions q left join public.elrazi_attempt_answers a
   on a.attempt_id=q.attempt_id and a.question_id=q.question_id
  where q.attempt_id=p_attempt_id;
 v_score:=round(v_correct*0.5,2);
 v_grade:=public.elrazi_grade_for_score(v_score);
 update public.elrazi_attempts set status='submitted',submitted_at=now() where id=p_attempt_id;
 insert into public.elrazi_results(attempt_id,student_id,correct,wrong,unanswered,score,grade)
  values(p_attempt_id,p_student_id,v_correct,v_wrong,v_unanswered,v_score,v_grade)
  on conflict(attempt_id) do nothing;
 return jsonb_build_object('status','pending_approval','submittedAt',now());
end;
$$;

create or replace function public.elrazi_expire_attempts()
returns integer language plpgsql security definer set search_path=public as $$
declare v_row record; v_done integer:=0;
begin
 for v_row in select student_id,id from public.elrazi_attempts
  where status='in_progress' and deadline<=now() for update skip locked
 loop
  perform public.elrazi_submit_attempt(v_row.student_id,v_row.id);
  update public.elrazi_attempts set status='expired' where id=v_row.id;
  v_done:=v_done+1;
 end loop;
 return v_done;
end;
$$;

-- Deny all direct browser queries. Server functions use Supabase service_role only.
do $$
declare t text;
begin
 foreach t in array array[
  'elrazi_faculties','elrazi_departments','elrazi_students','elrazi_admins','elrazi_roles',
  'elrazi_permissions','elrazi_role_permissions','elrazi_admin_roles','elrazi_subjects',
  'elrazi_enrollments','elrazi_question_bank','elrazi_question_versions','elrazi_exams',
  'elrazi_exam_questions','elrazi_exam_assignments','elrazi_attempts','elrazi_attempt_questions',
  'elrazi_attempt_answers','elrazi_results','elrazi_notifications','elrazi_admin_audit'
 ] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;

revoke all on function public.elrazi_grade_for_score(numeric) from public,anon,authenticated;
revoke all on function public.elrazi_activate_exam(uuid) from public,anon,authenticated;
revoke all on function public.elrazi_start_attempt(uuid,uuid) from public,anon,authenticated;
revoke all on function public.elrazi_read_attempt(uuid,uuid) from public,anon,authenticated;
revoke all on function public.elrazi_save_answer(uuid,uuid,uuid,text,integer,uuid) from public,anon,authenticated;
revoke all on function public.elrazi_submit_attempt(uuid,uuid) from public,anon,authenticated;
revoke all on function public.elrazi_expire_attempts() from public,anon,authenticated;
grant execute on function public.elrazi_activate_exam(uuid) to service_role;
grant execute on function public.elrazi_start_attempt(uuid,uuid) to service_role;
grant execute on function public.elrazi_read_attempt(uuid,uuid) to service_role;
grant execute on function public.elrazi_save_answer(uuid,uuid,uuid,text,integer,uuid) to service_role;
grant execute on function public.elrazi_submit_attempt(uuid,uuid) to service_role;
grant execute on function public.elrazi_expire_attempts() to service_role;
