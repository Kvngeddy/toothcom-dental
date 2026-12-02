drop policy if exists "case_notes_all_authenticated" on public.case_notes;
drop policy if exists "case_notes_all_active_staff" on public.case_notes;
create policy "case_notes_all_active_staff" on public.case_notes
  for all to authenticated
  using (
    exists (
      select 1
      from public.staff
      where staff.id = auth.uid()
        and staff.status = 'active'
        and staff.role in ('admin', 'doctor', 'nurse', 'front_desk')
    )
  )
  with check (
    exists (
      select 1
      from public.staff
      where staff.id = auth.uid()
        and staff.status = 'active'
        and staff.role in ('admin', 'doctor', 'nurse', 'front_desk')
    )
  );

grant select on public.case_notes to authenticated;
grant select on public.case_note_doctor_notes to authenticated;

drop policy if exists "case_note_doctor_notes_select_authenticated" on public.case_note_doctor_notes;
create policy "case_note_doctor_notes_select_authenticated" on public.case_note_doctor_notes
  for select to authenticated
  using (
    exists (
      select 1
      from public.staff
      where staff.id = auth.uid()
        and staff.status = 'active'
        and staff.role in ('admin', 'doctor', 'nurse', 'front_desk')
    )
  );