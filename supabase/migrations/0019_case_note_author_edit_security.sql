-- Allow authors to update only their own internal doctor notes.
drop policy if exists "case_note_doctor_notes_update_own" on public.case_note_doctor_notes;
create policy "case_note_doctor_notes_update_own" on public.case_note_doctor_notes
  for update
  using (
    created_by = auth.uid()
    and exists (
      select 1 from public.staff
      where staff.id = auth.uid()
        and staff.status = 'active'
        and staff.role in ('doctor', 'admin')
    )
  )
  with check (
    created_by = auth.uid()
    and exists (
      select 1 from public.staff
      where staff.id = auth.uid()
        and staff.status = 'active'
        and staff.role in ('doctor', 'admin')
    )
  );

drop policy if exists "case_note_doctor_notes_delete_own" on public.case_note_doctor_notes;
create policy "case_note_doctor_notes_delete_own" on public.case_note_doctor_notes
  for delete
  using (
    created_by = auth.uid()
    and exists (
      select 1 from public.staff
      where staff.id = auth.uid()
        and staff.status = 'active'
        and staff.role in ('doctor', 'admin')
    )
  );
