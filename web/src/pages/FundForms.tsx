import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { uploadFundFile } from '../lib/fundFiles'
import { Icon } from '../components/Icon'
import { PAY_MODE_LABEL, type PayMode } from '../lib/fees'
import {
  DESCRIPTION_MAX, DOC_TYPES, EXPENSE_CATEGORIES, validateDeposit, validateExpense, validateFile, validateLink, validateReimbursement,
  type DepositForm, type ExpenseForm, type LinkForm, type ReimbursementForm,
} from '../lib/funds'
import './subscription.css'

const today = () => new Date().toISOString().slice(0, 10)

function Errors({ message }: { message: string | null }) {
  return message ? <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{message}</span></p> : null
}

function ModePicker({ value, onChange }: { value: PayMode; onChange: (m: PayMode) => void }) {
  return (
    <label>Mode of payment
      <select value={value} onChange={(e) => onChange(e.target.value as PayMode)}>
        {(Object.keys(PAY_MODE_LABEL) as PayMode[]).map((m) => <option key={m} value={m}>{PAY_MODE_LABEL[m]}</option>)}
      </select>
    </label>
  )
}

function useSubmit(run: () => Promise<string | null>, onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent, precheck: () => string | null) => {
    e.preventDefault()
    const problem = precheck()
    if (problem) { setError(problem); return }
    setBusy(true); setError(null)
    const err = await run()
    setBusy(false)
    if (err) { setError(err); return }
    onDone()
  }
  return { busy, error, submit }
}

/** Admin form: one expense, for an event or for general funds (eventId null). */
export function ExpenseFormView({ eventId, onDone, onCancel }: { eventId: string | null; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState<ExpenseForm>({
    amount: '', spentOn: today(), category: 'supplies', description: '', payee: '', billNo: '', pettyCash: false,
    paidByKind: 'association', mode: 'cash', paidByName: '', reference: '',
  })
  const set = <K extends keyof ExpenseForm>(k: K, v: ExpenseForm[K]) => setF({ ...f, [k]: v })
  const { busy, error, submit } = useSubmit(async () => {
    const { error: err } = await supabase.rpc('record_expense', {
      p_event_id: eventId, p_amount: Number(f.amount), p_spent_on: f.spentOn, p_category: f.category,
      p_description: f.description.trim(), p_paid_by_kind: f.paidByKind, p_method: f.mode, p_paid_by_name: f.paidByName.trim(),
      p_payee: f.payee.trim() || null, p_reference: f.reference.trim() || null, p_bill_no: f.billNo.trim() || null,
      p_petty_cash: f.pettyCash,
    })
    return err ? err.message : null
  }, onDone)

  return (
    <form className="record-form" onSubmit={(e) => submit(e, () => validateExpense(f, today()))}>
      <label>Amount (Rs)
        <input inputMode="numeric" value={f.amount} onChange={(e) => set('amount', e.target.value)} autoFocus />
      </label>
      <label>Date of the spend
        <input type="date" max={today()} value={f.spentOn} onChange={(e) => set('spentOn', e.target.value)} />
      </label>
      <label>Category
        <select value={f.category} onChange={(e) => set('category', e.target.value)}>
          {EXPENSE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <label>What it was for
        <input value={f.description} maxLength={DESCRIPTION_MAX} onChange={(e) => set('description', e.target.value)} />
      </label>
      <label>Paid to (optional)
        <input value={f.payee} onChange={(e) => set('payee', e.target.value)} />
      </label>
      <label>Who paid
        <select value={f.paidByKind} onChange={(e) => set('paidByKind', e.target.value as ExpenseForm['paidByKind'])}>
          <option value="association">The association (Treasurer or RWA account)</option>
          <option value="volunteer">A volunteer, to be paid back later</option>
        </select>
      </label>
      <label>{f.paidByKind === 'volunteer' ? 'Volunteer name' : 'Paid by (name)'}
        <input value={f.paidByName} onChange={(e) => set('paidByName', e.target.value)} />
      </label>
      <ModePicker value={f.mode} onChange={(m) => set('mode', m)} />
      {f.mode !== 'cash' && (
        <label>Bank reference (UTR){f.paidByKind === 'volunteer' ? ' (optional)' : ''}
          <input value={f.reference} onChange={(e) => set('reference', e.target.value)} />
        </label>
      )}
      <label>Bill number (optional)
        <input value={f.billNo} onChange={(e) => set('billNo', e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={f.pettyCash} onChange={(e) => set('pettyCash', e.target.checked)} />
        Petty cash (no bill)
      </label>
      <Errors message={error} />
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Record expense'}</button>
        <button type="button" className="secondary press" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

/** Admin form: pay a volunteer back for one expense. */
export function ReimburseFormView({ expenseId, spentOn, onDone, onCancel }: {
  expenseId: string; spentOn: string; onDone: () => void; onCancel: () => void
}) {
  const [f, setF] = useState<ReimbursementForm>({ paidOn: today(), mode: 'cash', paidByName: '', reference: '' })
  const set = <K extends keyof ReimbursementForm>(k: K, v: ReimbursementForm[K]) => setF({ ...f, [k]: v })
  const { busy, error, submit } = useSubmit(async () => {
    const { error: err } = await supabase.rpc('record_reimbursement', {
      p_expense_id: expenseId, p_paid_on: f.paidOn, p_method: f.mode, p_paid_by_name: f.paidByName.trim(),
      p_reference: f.reference.trim() || null,
    })
    return err ? err.message : null
  }, onDone)
  return (
    <form className="record-form" onSubmit={(e) => submit(e, () => validateReimbursement(f, spentOn, today()))}>
      <label>Date paid back
        <input type="date" min={spentOn} max={today()} value={f.paidOn} onChange={(e) => set('paidOn', e.target.value)} />
      </label>
      <ModePicker value={f.mode} onChange={(m) => set('mode', m)} />
      <label>Paid back by (name)
        <input value={f.paidByName} onChange={(e) => set('paidByName', e.target.value)} />
      </label>
      {f.mode !== 'cash' && (
        <label>Bank reference (UTR)
          <input value={f.reference} onChange={(e) => set('reference', e.target.value)} />
        </label>
      )}
      <Errors message={error} />
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Mark paid back'}</button>
        <button type="button" className="secondary press" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

/** Admin form: cash banked from the Treasurer's hand. */
export function DepositFormView({ eventId, onDone, onCancel }: { eventId: string | null; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState<DepositForm>({ amount: '', depositedOn: today(), reference: '' })
  const set = <K extends keyof DepositForm>(k: K, v: DepositForm[K]) => setF({ ...f, [k]: v })
  const { busy, error, submit } = useSubmit(async () => {
    const { error: err } = await supabase.rpc('record_cash_deposit', {
      p_event_id: eventId, p_amount: Number(f.amount), p_deposited_on: f.depositedOn, p_reference: f.reference.trim(),
    })
    return err ? err.message : null
  }, onDone)
  return (
    <form className="record-form" onSubmit={(e) => submit(e, () => validateDeposit(f, today()))}>
      <label>Amount banked (Rs)
        <input inputMode="numeric" value={f.amount} onChange={(e) => set('amount', e.target.value)} autoFocus />
      </label>
      <label>Deposit date
        <input type="date" max={today()} value={f.depositedOn} onChange={(e) => set('depositedOn', e.target.value)} />
      </label>
      <label>Deposit slip number or bank reference
        <input value={f.reference} onChange={(e) => set('reference', e.target.value)} />
      </label>
      <Errors message={error} />
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? 'Saving…' : 'Record deposit'}</button>
        <button type="button" className="secondary press" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

/** Admin form: attach a Google Drive link (bill, quotation and so on) to an event or one expense. */
export function LinkFormView({ eventId, expenseBatchId, onDone, onCancel }: {
  eventId: string | null; expenseBatchId: string | null; onDone: () => void; onCancel: () => void
}) {
  const [f, setF] = useState<LinkForm>({ title: '', docType: 'bill', url: '' })
  const [how, setHow] = useState<'upload' | 'link'>('upload')
  const [file, setFile] = useState<File | null>(null)
  const set = <K extends keyof LinkForm>(k: K, v: LinkForm[K]) => setF({ ...f, [k]: v })
  const { busy, error, submit } = useSubmit(async () => {
    if (how === 'upload') {
      return uploadFundFile({ file: file!, title: f.title, docType: f.docType, eventId, expenseBatchId })
    }
    const { error: err } = await supabase.rpc('add_fund_link', {
      p_title: f.title.trim(), p_doc_type: f.docType, p_link_url: f.url.trim(),
      p_event_id: expenseBatchId ? null : eventId, p_expense_batch_id: expenseBatchId, p_donation_batch_id: null,
    })
    return err ? err.message : null
  }, onDone)
  return (
    <form className="record-form" onSubmit={(e) => submit(e, () => how === 'upload' ? validateFile({ title: f.title, docType: f.docType, file }) : validateLink(f))}>
      <label>Title
        <input value={f.title} maxLength={120} onChange={(e) => set('title', e.target.value)} autoFocus />
      </label>
      <label>Type
        <select value={f.docType} onChange={(e) => set('docType', e.target.value)}>
          {DOC_TYPES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
      </label>
      <label>How
        <select value={how} onChange={(e) => setHow(e.target.value as 'upload' | 'link')}>
          <option value="upload">Upload a file (PDF or photo)</option>
          <option value="link">Paste a Google Drive link</option>
        </select>
      </label>
      {how === 'upload' ? (
        <label>File (PDF, JPG, PNG or WebP, up to 10 MB)
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      ) : (
        <label>Google Drive link
          <input inputMode="url" value={f.url} onChange={(e) => set('url', e.target.value)} placeholder="https://drive.google.com/..." />
        </label>
      )}
      <Errors message={error} />
      <div className="row">
        <button className="btn-icon press" type="submit" disabled={busy}><Icon name="check" size={18} />{busy ? (how === 'upload' ? 'Uploading…' : 'Saving…') : 'Add document'}</button>
        <button type="button" className="secondary press" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}
