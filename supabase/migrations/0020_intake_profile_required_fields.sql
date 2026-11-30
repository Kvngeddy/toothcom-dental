-- Require every intake field that can populate the main patient personal-info profile.
create or replace function public.submit_intake(
  p_token text,
  p_registration jsonb,
  p_medical_history jsonb,
  p_dental_history jsonb,
  p_consent_name text
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_link public.patient_intake_links%rowtype;
  v_submission_id uuid;
  v_date_of_birth date;
begin
  select * into v_link
  from public.patient_intake_links
  where token = p_token
  for update;

  if not found then raise exception 'This intake link is invalid.'; end if;
  if v_link.expires_at < now() then raise exception 'This intake link has expired. Please ask the clinic for a new one.'; end if;
  if v_link.used_at is not null then raise exception 'This intake form has already been submitted.'; end if;

  if p_consent_name is null or btrim(p_consent_name) = '' then
    raise exception 'A consent signature name is required.';
  end if;
  if nullif(btrim(p_registration->>'dateOfBirth'), '') is null then
    raise exception 'Date of birth is required.';
  end if;
  if nullif(btrim(p_registration->>'sex'), '') is null then
    raise exception 'Sex is required.';
  end if;
  if nullif(btrim(p_registration->>'homeAddress'), '') is null then
    raise exception 'Home address is required.';
  end if;
  if nullif(btrim(p_registration->>'email'), '') is null then
    raise exception 'Email address is required.';
  end if;
  if nullif(btrim(p_registration->>'whatsappNo'), '') is null
     and nullif(btrim(p_registration->>'officePhone'), '') is null then
    raise exception 'A WhatsApp or office phone number is required.';
  end if;
  if nullif(btrim(p_registration->>'nextOfKinName'), '') is null then
    raise exception 'Next-of-kin name is required.';
  end if;
  if nullif(btrim(p_registration->>'nextOfKinPhone'), '') is null then
    raise exception 'Next-of-kin phone is required.';
  end if;

  v_date_of_birth := (p_registration->>'dateOfBirth')::date;
  if v_date_of_birth > current_date then
    raise exception 'Date of birth cannot be in the future.';
  end if;

  insert into public.patient_intake_submissions (
    link_id, patient_id, registration, medical_history, dental_history, consent_name
  ) values (
    v_link.id, v_link.patient_id, p_registration, p_medical_history, p_dental_history, btrim(p_consent_name)
  ) returning id into v_submission_id;

  update public.patients
  set date_of_birth = v_date_of_birth,
      gender = nullif(btrim(p_registration->>'sex'), ''),
      address = nullif(btrim(p_registration->>'homeAddress'), ''),
      email = nullif(btrim(p_registration->>'email'), ''),
      phone = coalesce(
        nullif(btrim(p_registration->>'whatsappNo'), ''),
        nullif(btrim(p_registration->>'officePhone'), ''),
        phone
      ),
      emergency_contact_name = nullif(btrim(p_registration->>'nextOfKinName'), ''),
      emergency_contact_phone = nullif(btrim(p_registration->>'nextOfKinPhone'), ''),
      updated_at = now()
  where id = v_link.patient_id;

  insert into public.case_notes (
    patient_id, intake_submission_id, title, note_date, category, page_count, location_id
  )
  select patient.id, v_submission_id, 'Completed Patient Intake', current_date, 'Intake Form', 0, patient.location_id
  from public.patients as patient
  where patient.id = v_link.patient_id;

  update public.patient_intake_links set used_at = now() where id = v_link.id;
  return v_submission_id;
end;
$function$;
