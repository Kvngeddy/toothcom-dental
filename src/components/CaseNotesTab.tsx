import { useEffect, useState } from 'react'
import { FileStack, Plus, X, UploadCloud, Loader2, Check, ImagePlus, Pencil, Save } from 'lucide-react'
import { useCaseNotes, createCaseNote, fetchCaseNoteXrays, getSignedReadUrl, uploadCaseNotePage, uploadCaseNoteXray, type CaseNoteXray } from '@/hooks/useCaseNotes'
import { useAuth } from '@/contexts/AuthContext'
import { supabase } from '@/lib/supabaseClient'
import PageViewer from '@/components/PageViewer'
import IntakeSubmissionViewer from '@/components/IntakeSubmissionViewer'
import { GenerateIntakeLinkButton } from '@/components/GeerateIntakeLinkButton'

type DoctorNote = { id: string; case_note_id: string; note: string; created_by: string | null; created_at: string }

export default function CaseNotesTab({ patientId }: { patientId: string }) {
  const { caseNotes, loading, error: caseNotesError, refetch } = useCaseNotes(patientId)
  const { staff } = useAuth()
  const [showNew, setShowNew] = useState(false)
  const [viewing, setViewing] = useState<{ id: string; title: string } | null>(null)
  const [viewingIntake, setViewingIntake] = useState<{ id: string; title: string } | null>(null)
  const [doctorNotes, setDoctorNotes] = useState<DoctorNote[]>([])
  const [xrays, setXrays] = useState<CaseNoteXray[]>([])
  const [xrayUrls, setXrayUrls] = useState<Record<string, string>>({})
  const [uploadingXrayId, setUploadingXrayId] = useState<string | null>(null)
  const [xrayError, setXrayError] = useState<{ id: string; message: string } | null>(null)
  const [doctorNoteDrafts, setDoctorNoteDrafts] = useState<Record<string, string>>({})
  const [savingDoctorNoteId, setSavingDoctorNoteId] = useState<string | null>(null)
  const [doctorNoteError, setDoctorNoteError] = useState<{ id: string; message: string } | null>(null)
  const [authorNames, setAuthorNames] = useState<Record<string, string>>({})
  const [editingDoctorNoteId, setEditingDoctorNoteId] = useState<string | null>(null)
  const [editingDoctorNoteText, setEditingDoctorNoteText] = useState('')

  useEffect(() => {
    let active = true
    const caseNoteIds = caseNotes.map((note) => note.id)
    if (caseNoteIds.length === 0) {
      setDoctorNotes([])
      setXrays([])
      return () => { active = false }
    }

    void Promise.all([
      supabase
        .from('case_note_doctor_notes')
        .select('id, case_note_id, note, created_by, created_at')
        .in('case_note_id', caseNoteIds)
        .order('created_at', { ascending: true }),
      fetchCaseNoteXrays(caseNoteIds),
    ]).then(([notesResult, xraysResult]) => {
      if (!active) return
      setDoctorNotes((notesResult.data as DoctorNote[] | null) ?? [])
      setXrays(xraysResult.data)
    })

    return () => { active = false }
  }, [caseNotes])

  useEffect(() => {
    let active = true
    void Promise.all(xrays.map(async (xray) => {
      const { url } = await getSignedReadUrl(xray.object_path)
      return url ? [xray.id, url] as const : null
    })).then((entries) => {
      if (active) setXrayUrls(Object.fromEntries(entries.filter((entry) => entry !== null)))
    })
    return () => { active = false }
  }, [xrays])

  useEffect(() => {
    let active = true
    const authorIds = Array.from(new Set([
      ...doctorNotes.map((doctorNote) => doctorNote.created_by).filter((id): id is string => Boolean(id)),
      ...caseNotes.map((caseNote) => caseNote.created_by).filter((id): id is string => Boolean(id)),
    ]))

    if (authorIds.length === 0) {
      setAuthorNames({})
      return () => { active = false }
    }

    void supabase.rpc('get_staff_names', { p_staff_ids: authorIds }).then(({ data }) => {
      if (!active) return
      const names = Object.fromEntries(
        ((data ?? []) as Array<{ id: string; full_name: string }>).map((author) => [author.id, author.full_name]),
      )
      setAuthorNames(names)
    })

    return () => { active = false }
  }, [caseNotes, doctorNotes])

  async function handleXrayUpload(caseNoteId: string, files: FileList | null) {
    if (!files || files.length === 0 || !staff || staff.status !== 'active') return
    const selectedFiles = Array.from(files)
    if (selectedFiles.some((file) => !file.type.startsWith('image/'))) {
      setXrayError({ id: caseNoteId, message: 'Select image files only.' })
      return
    }

    setUploadingXrayId(caseNoteId)
    setXrayError(null)
    for (const file of selectedFiles) {
      const { data, error } = await uploadCaseNoteXray({
        caseNoteId,
        patientId,
        file,
        uploadedBy: staff.id,
      })
      if (error) {
        setXrayError({ id: caseNoteId, message: error.message })
        break
      }
      if (data) setXrays((current) => [...current, data])
    }
    setUploadingXrayId(null)
  }

  async function addDoctorNote(caseNoteId: string) {
    const draft = doctorNoteDrafts[caseNoteId]?.trim()
    if (!draft || !staff) return

    setSavingDoctorNoteId(caseNoteId)
    setDoctorNoteError(null)
    const { data, error } = await supabase
      .from('case_note_doctor_notes')
      .insert({ case_note_id: caseNoteId, note: draft, created_by: staff.id })
      .select('id, case_note_id, note, created_by, created_at')
      .single()

    if (error) {
      setDoctorNoteError({ id: caseNoteId, message: error.message })
    } else if (data) {
      setDoctorNotes((notes) => [...notes, data as DoctorNote])
      setDoctorNoteDrafts((drafts) => ({ ...drafts, [caseNoteId]: '' }))
    }
    setSavingDoctorNoteId(null)
  }

  async function updateDoctorNote(doctorNote: DoctorNote) {
    const updated = editingDoctorNoteText.trim()
    if (!updated || !staff || doctorNote.created_by !== staff.id) return

    setSavingDoctorNoteId(doctorNote.id)
    setDoctorNoteError(null)
    const { data, error } = await supabase
      .from('case_note_doctor_notes')
      .update({ note: updated })
      .eq('id', doctorNote.id)
      .eq('created_by', staff.id)
      .select('id, case_note_id, note, created_by, created_at')
      .single()

    if (error) {
      setDoctorNoteError({ id: doctorNote.case_note_id, message: error.message })
    } else if (data) {
      setDoctorNotes((notes) => notes.map((note) => note.id === data.id ? data as DoctorNote : note))
      setEditingDoctorNoteId(null)
      setEditingDoctorNoteText('')
    }
    setSavingDoctorNoteId(null)
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
  {/* Description */}
  <div className="min-w-0">
    <p className="text-sm text-slate-muted leading-5 max-w-xl">
      Scanned case notes for this patient, grouped as they were on paper.
    </p>
  </div>

  {/* Actions */}
  <div className="flex items-center gap-2 shrink-0">
    {/* Generate Intake Link */}
    <GenerateIntakeLinkButton patientId={patientId} />

    {/* New Case Note */}
    <button
      onClick={() => setShowNew(true)}
      className="
        inline-flex items-center gap-2
        bg-[var(--color-clinic-orange)]
        hover:bg-[var(--color-clinic-orange-dark)]
        text-white
        text-sm font-medium
        px-4 py-2.5
        rounded-lg
        transition-colors
        whitespace-nowrap
      "
    >
      <Plus size={16} />
      <span>New Case Note</span>
    </button>
  </div>
</div>

      {caseNotesError && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          Could not load case notes: {caseNotesError}
        </p>
      )}

      {!loading && !caseNotesError && caseNotes.length === 0 && (
        <div className="border border-dashed border-[var(--color-border-soft)] rounded-xl py-10 text-center text-slate-muted text-sm">
          No case notes scanned yet for this patient.
        </div>
      )}

      <div className="space-y-2">
        {caseNotes.map((note) => (
          <div key={note.id} className="rounded-xl border border-[var(--color-border-soft)] bg-white p-4">
            <button
              onClick={() => {
                if (note.intake_submission_id) {
                  setViewingIntake({ id: note.intake_submission_id, title: note.title })
                } else {
                  setViewing({ id: note.id, title: note.title })
                }
              }}
              className="w-full flex items-center gap-4 text-left"
            >
              <div className="w-10 h-10 rounded-lg bg-[var(--color-clinic-orange-tint)] flex items-center justify-center text-[var(--color-clinic-orange-dark)] shrink-0">
                <FileStack size={18} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-slate-text truncate">{note.title}</p>
                <p className="text-xs text-slate-muted">
                  {note.category ? `${note.category} · ` : ''}
                  {note.note_date ?? new Date(note.created_at).toLocaleDateString()} ·{' '}
                  {note.page_count} page{note.page_count === 1 ? '' : 's'}
                </p>
              </div>
            </button>
            <div className="mt-3 border-t border-[var(--color-border-soft)] pt-3">
              <p className="mb-2 text-xs font-medium text-slate-muted">Notes</p>
              <div className="space-y-3">
                {doctorNotes
                  .filter((doctorNote) => doctorNote.case_note_id === note.id)
                  .map((doctorNote) => (
                    <article key={doctorNote.id} className="border-b border-[var(--color-border-soft)] pb-3 last:border-0">
                      {editingDoctorNoteId === doctorNote.id ? (
                        <div className="space-y-2">
                          <textarea
                            value={editingDoctorNoteText}
                            onChange={(event) => setEditingDoctorNoteText(event.target.value)}
                            rows={3}
                            className="w-full rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-clinic-orange)]"
                          />
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => { setEditingDoctorNoteId(null); setEditingDoctorNoteText('') }} className="rounded-lg border border-[var(--color-border-soft)] px-3 py-1.5 text-xs font-medium">Cancel</button>
                            <button type="button" onClick={() => void updateDoctorNote(doctorNote)} disabled={savingDoctorNoteId === doctorNote.id || !editingDoctorNoteText.trim()} className="inline-flex items-center gap-1 rounded-lg bg-[var(--color-clinic-orange)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
                              {savingDoctorNoteId === doctorNote.id ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="whitespace-pre-wrap text-sm text-slate-text">{doctorNote.note}</p>
                          <div className="mt-1 flex items-center justify-between gap-3">
                            <p className="text-xs text-slate-muted">
                              {doctorNote.created_by ? authorNames[doctorNote.created_by] ?? 'Staff member' : 'Unknown staff member'} · {new Date(doctorNote.created_at).toLocaleString()}
                            </p>
                            {staff?.id === doctorNote.created_by && (
                              <button type="button" onClick={() => { setEditingDoctorNoteId(doctorNote.id); setEditingDoctorNoteText(doctorNote.note) }} className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-clinic-orange-dark)]">
                                <Pencil size={12} /> Edit
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </article>
                  ))}
                {note.staff_note?.trim() && !doctorNotes.some((doctorNote) => doctorNote.case_note_id === note.id && doctorNote.note === note.staff_note) && (
                  <article className="border-b border-[var(--color-border-soft)] pb-3 last:border-0">
                    <p className="whitespace-pre-wrap text-sm text-slate-text">{note.staff_note}</p>
                    <p className="mt-1 text-xs text-slate-muted">{new Date(note.created_at).toLocaleString()}</p>
                  </article>
                )}
              </div>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start">
                <textarea
                  id={`doctor-note-${note.id}`}
                  value={doctorNoteDrafts[note.id] ?? ''}
                  onChange={(event) => setDoctorNoteDrafts((drafts) => ({ ...drafts, [note.id]: event.target.value }))}
                  rows={2}
                  placeholder="Add a note..."
                  className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-clinic-orange)]"
                />
                <button
                  onClick={() => void addDoctorNote(note.id)}
                  disabled={savingDoctorNoteId === note.id || !doctorNoteDrafts[note.id]?.trim()}
                  className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-sm font-medium text-slate-text hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingDoctorNoteId === note.id ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
                  Add note
                </button>
              </div>
              {doctorNoteError?.id === note.id && <p className="mt-1 text-xs text-red-600">{doctorNoteError.message}</p>}
            </div>
            {staff?.status === 'active' && (
              <div className="mt-3 border-t border-[var(--color-border-soft)] pt-3">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-xs font-medium text-slate-muted">X-rays</p>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-xs font-medium text-slate-text hover:bg-gray-50">
                    {uploadingXrayId === note.id ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
                    Upload images
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingXrayId === note.id}
                      className="sr-only"
                      onChange={(event) => {
                        void handleXrayUpload(note.id, event.target.files)
                        event.target.value = ''
                      }}
                    />
                  </label>
                </div>
                {xrays.filter((xray) => xray.case_note_id === note.id).length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {xrays.filter((xray) => xray.case_note_id === note.id).map((xray) => (
                      <a
                        key={xray.id}
                        href={xrayUrls[xray.id]}
                        target="_blank"
                        rel="noreferrer"
                        title={xray.file_name}
                        className="block h-20 w-20 overflow-hidden rounded-lg border border-[var(--color-border-soft)] bg-gray-50"
                      >
                        {xrayUrls[xray.id] && <img src={xrayUrls[xray.id]} alt={xray.file_name} className="h-full w-full object-cover" />}
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-muted">No X-rays uploaded.</p>
                )}
                {xrayError?.id === note.id && <p role="alert" className="mt-2 text-xs text-red-600">{xrayError.message}</p>}
              </div>
            )}
          </div>
        ))}
      </div>

      {showNew && (
        <NewCaseNoteModal
          patientId={patientId}
          onClose={() => setShowNew(false)}
          onDone={() => {
            setShowNew(false)
            refetch()
          }}
        />
      )}

      {viewing && (
        <PageViewer
          caseNoteId={viewing.id}
          title={viewing.title}
          onClose={() => setViewing(null)}
        />
      )}

      {viewingIntake && (
        <IntakeSubmissionViewer
          submissionId={viewingIntake.id}
          title={viewingIntake.title}
          onClose={() => setViewingIntake(null)}
        />
      )}
    </div>
  )
}

function NewCaseNoteModal({
  patientId,
  onClose,
  onDone,
}: {
  patientId: string
  onClose: () => void
  onDone: () => void
}) {
  const { staff } = useAuth()
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('')
  const [staffNote, setStaffNote] = useState('')
  const [noteDate, setNoteDate] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [step, setStep] = useState<'details' | 'uploading' | 'done'>('details')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

  function handleFiles(list: FileList | null) {
    if (!list) return
    setFiles(Array.from(list))
  }

  async function handleUpload() {
    if (!title.trim()) {
      setError('Give this case note a title.')
      return
    }
    if (files.length === 0) {
      setError('Add at least one scanned page.')
      return
    }
    if (!staff) return

    setError(null)
    setStep('uploading')

    const { data: note, error: createError } = await createCaseNote({
      patient_id: patientId,
      title: title.trim(),
      category: category || null,
      staff_note: staffNote.trim() || null,
      note_date: noteDate || null,
      created_by: staff.id,
    })

    if (createError || !note) {
      setError(createError?.message ?? 'Could not create case note.')
      setStep('details')
      return
    }

    for (let i = 0; i < files.length; i++) {
      const { error: uploadError } = await uploadCaseNotePage({
        caseNoteId: note.id,
        patientId,
        pageNumber: i + 1,
        file: files[i],
        uploadedBy: staff.id,
      })
      if (uploadError) {
        setError(`Page ${i + 1} failed: ${uploadError.message}`)
        setStep('details')
        return
      }
      setProgress(Math.round(((i + 1) / files.length) * 100))
    }

    setStep('done')
    setTimeout(onDone, 700)
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl w-full max-w-lg p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display font-semibold text-lg">New Case Note</h2>
          <button onClick={onClose} className="text-slate-muted hover:text-slate-text">
            <X size={20} />
          </button>
        </div>

        {step === 'details' && (
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium mb-1">Title</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Initial Consultation - Jan 2024"
                className="w-full rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-clinic-orange)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Date on record</label>
                <input
                  type="date"
                  value={noteDate}
                  onChange={(e) => setNoteDate(e.target.value)}
                  className="w-full rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-clinic-orange)]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Category</label>
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g. Treatment"
                  className="w-full rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-clinic-orange)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Internal staff note <span className="font-normal text-slate-muted">(optional)</span></label>
              <textarea
                value={staffNote}
                onChange={(e) => setStaffNote(e.target.value)}
                rows={2}
                placeholder="Add a note for clinic staff..."
                className="w-full rounded-lg border border-[var(--color-border-soft)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-clinic-orange)]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-1">Scanned pages (image or PDF)</label>
              <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-[var(--color-border-soft)] rounded-xl py-6 cursor-pointer hover:border-[var(--color-clinic-orange)] transition-colors">
                <UploadCloud size={22} className="text-slate-muted" />
                <span className="text-sm text-slate-muted">
                  {files.length > 0 ? `${files.length} file(s) selected` : 'Click to select pages, in order'}
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
              </label>
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium text-slate-muted hover:bg-gray-100">
                Cancel
              </button>
              <button
                onClick={handleUpload}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-[var(--color-clinic-orange)] hover:bg-[var(--color-clinic-orange-dark)] text-white"
              >
                Upload case note
              </button>
            </div>
          </div>
        )}

        {step === 'uploading' && (
          <div className="py-10 flex flex-col items-center gap-3">
            <Loader2 className="animate-spin text-[var(--color-clinic-orange)]" size={28} />
            <p className="text-sm text-slate-muted">Uploading pages… {progress}%</p>
          </div>
        )}

        {step === 'done' && (
          <div className="py-10 flex flex-col items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-green-100 text-green-600 flex items-center justify-center">
              <Check size={20} />
            </div>
            <p className="text-sm text-slate-text">Case note saved.</p>
          </div>
        )}
      </div>
    </div>
  )
}
