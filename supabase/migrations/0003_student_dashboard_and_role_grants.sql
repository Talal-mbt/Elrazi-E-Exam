-- Add university role grants, immutable exam definitions and student-safe portal data.
-- This migration contains no seeded students, exams, question content or result records.

insert into public.elrazi_role_permissions(role_id,permission_id)
select r.id,p.id from public.elrazi_roles r cross join public.elrazi_permissions p
where r.slug='super_admin'
on conflict do nothing;

with grants(role_slug,permission_id) as (
  values
  ('exam_manager','students.read'),
  ('exam_manager','questions.read'),
  ('exam_manager','questions.review'),
  ('exam_manager','exams.read'),
  ('exam_manager','exams.write'),
  ('exam_manager','exams.activate'),
  ('exam_manager','attempts.monitor'),
  ('exam_manager','results.read'),
  ('question_reviewer','questions.read'),
  ('question_reviewer','questions.write'),
  ('question_reviewer','questions.review'),
  ('result_officer','results.read'),
  ('result_officer','results.review'),
  ('result_officer','results.publish'),
  ('result_officer','audit.read'),
  ('faculty_editor','students.read'),
  ('faculty_editor','questions.read'),
  ('faculty_editor','questions.write'),
  ('faculty_editor','exams.read'),
  ('faculty_editor','exams.write'),
  ('faculty_editor','attempts.monitor'),
  ('faculty_editor','results.read')
)
insert into public.elrazi_role_permissions(role_id,permission_id)
select r.id,p.id from grants g
join public.elrazi_roles r on r.slug=g.role_slug
join public.elrazi_permissions p on p.id=g.permission_id
on conflict do nothing;

alter table public.elrazi_exams
  add column if not exists result_policy text not null default 'latest'
    check (result_policy in ('first','latest','highest')),
  add column if not exists pdf_allowed boolean not null default false;

-- Once an exam has attempts, its definition becomes historical and cannot be edited.
create or replace function public.elrazi_guard_exam_history()
returns trigger language plpgsql set search_path=public as $$
begin
  if exists(select 1 from public.elrazi_attempts a where a.exam_id=old.id) then
    raise exception 'exam_definition_locked_after_first_attempt';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists elrazi_exam_history_guard on public.elrazi_exams;
create trigger elrazi_exam_history_guard
before update or delete on public.elrazi_exams
for each row execute function public.elrazi_guard_exam_history();

create or replace function public.elrazi_guard_exam_question_history()
returns trigger language plpgsql set search_path=public as $$
begin
  if exists(select 1 from public.elrazi_attempts a where a.exam_id=old.exam_id) then
    raise exception 'exam_question_set_locked_after_first_attempt';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
drop trigger if exists elrazi_exam_question_history_guard on public.elrazi_exam_questions;
create trigger elrazi_exam_question_history_guard
before update or delete on public.elrazi_exam_questions
for each row execute function public.elrazi_guard_exam_question_history();

-- The student dashboard response contains only the student's own records and published grades.
create or replace function public.elrazi_student_dashboard(p_student_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_student public.elrazi_students;
  v_payload jsonb;
begin
  select * into v_student
  from public.elrazi_students
  where id=p_student_id and active=true;
  if v_student.id is null then raise exception 'student_not_active'; end if;

  select jsonb_build_object(
    'student',jsonb_build_object(
      'id',v_student.id,
      'studentNumber',v_student.student_number,
      'fullNameEn',v_student.full_name_en,
      'fullNameAr',v_student.full_name_ar,
      'academicYear',v_student.academic_year,
      'facultyId',v_student.faculty_id,
      'departmentId',v_student.department_id
    ),
    'subjects',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',s.id,'name',s.name,'academicYear',s.academic_year,
        'semester',s.semester,'batch',s.batch,
        'faculty',f.name,'department',d.name
      ) order by s.academic_year,s.name)
      from public.elrazi_enrollments en
      join public.elrazi_subjects s on s.id=en.subject_id and s.active=true
      join public.elrazi_faculties f on f.id=s.faculty_id
      left join public.elrazi_departments d on d.id=s.department_id
      where en.student_id=p_student_id
    ),'[]'::jsonb),
    'exams',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',e.id,'title',e.title,'subjectId',s.id,'subject',s.name,
        'academicYear',s.academic_year,'startsAt',e.starts_at,
        'closesAt',e.closes_at,'durationMinutes',e.duration_minutes,
        'questionCount',e.question_count,'maxAttempts',e.max_attempts,
        'resultPolicy',e.result_policy,'pdfAllowed',e.pdf_allowed
      ) order by e.starts_at)
      from public.elrazi_enrollments en
      join public.elrazi_subjects s on s.id=en.subject_id
      join public.elrazi_exams e on e.subject_id=s.id and e.enabled=true
      where en.student_id=p_student_id
        and (
          not exists(select 1 from public.elrazi_exam_assignments ea where ea.exam_id=e.id)
          or exists(select 1 from public.elrazi_exam_assignments ea
            where ea.exam_id=e.id and ea.student_id=p_student_id)
        )
    ),'[]'::jsonb),
    'attempts',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',a.id,'examId',a.exam_id,'attemptNumber',a.attempt_number,
        'status',a.status,'startedAt',a.started_at,'deadline',a.deadline,
        'submittedAt',a.submitted_at
      ) order by a.started_at desc)
      from public.elrazi_attempts a where a.student_id=p_student_id
    ),'[]'::jsonb),
    'publishedResults',coalesce((
      select jsonb_agg(jsonb_build_object(
        'attemptId',r.attempt_id,'correct',r.correct,'wrong',r.wrong,
        'unanswered',r.unanswered,'score',r.score,'grade',r.grade,
        'publishedAt',r.published_at,'examId',e.id,'examTitle',e.title,
        'subject',s.name,'academicYear',s.academic_year
      ) order by r.published_at desc)
      from public.elrazi_results r
      join public.elrazi_attempts a on a.id=r.attempt_id
      join public.elrazi_exams e on e.id=a.exam_id
      join public.elrazi_subjects s on s.id=e.subject_id
      where r.student_id=p_student_id and r.status='published'
        and r.approved_at is not null and r.published_at is not null
    ),'[]'::jsonb),
    'notifications',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',n.id,'title',n.title,'body',n.body,
        'readAt',n.read_at,'createdAt',n.created_at
      ) order by n.created_at desc)
      from public.elrazi_notifications n where n.student_id=p_student_id
    ),'[]'::jsonb),
    'serverNow',now()
  ) into v_payload;
  return v_payload;
end;
$$;

revoke all on function public.elrazi_student_dashboard(uuid) from public,anon,authenticated;
grant execute on function public.elrazi_student_dashboard(uuid) to service_role;
