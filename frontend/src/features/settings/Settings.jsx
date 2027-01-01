import { useEffect, useState } from 'react'
import { api, subscribeToCacheUpdates } from '../../api'
import { ConfirmModal, EmptyState, ErrorNotice, Field, PageHeading } from '../../components/Common'
import { can } from '../auth/session'
import AuditHistory from './AuditHistory'
import { settingsTimestamp } from './settingsApi'

const blankCredentials = { current_username: '', current_password: '', new_username: '', new_password: '', confirm_new_password: '' }

function Section({ title, description, children }) {
  return <section className="settings-section"><div className="settings-section-heading"><h2>{title}</h2>{description && <p>{description}</p>}</div>{children}</section>
}

export default function Settings({ account, onAccountChange }) {
  const canReadAudit = can(account, 'audit.read')
  const [settings, setSettings] = useState(() => api.settings.getCachedData())
  const [settingsBusy, setSettingsBusy] = useState(() => api.settings.getCachedData() == null)
  const [loadError, setLoadError] = useState('')
  const [credentials, setCredentials] = useState(blankCredentials)
  const [credentialsError, setCredentialsError] = useState('')
  const [credentialsSuccess, setCredentialsSuccess] = useState('')
  const [credentialsBusy, setCredentialsBusy] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [settingsSuccess, setSettingsSuccess] = useState('')
  const [settingsSaving, setSettingsSaving] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [backupError, setBackupError] = useState('')
  const [backupBusy, setBackupBusy] = useState(false)
  const [auditRefresh, setAuditRefresh] = useState(0)

  useEffect(() => {
    const unsubscribe = subscribeToCacheUpdates((key, data) => {
      if (key === api.settings.cacheKey()) setSettings(data)
    })
    api.settings().then(setSettings).catch(error => setLoadError(error.message)).finally(() => setSettingsBusy(false))
    return unsubscribe
  }, [])

  function updateCredential(field, value) {
    setCredentials(current => ({ ...current, [field]: value }))
    setCredentialsError('')
    setCredentialsSuccess('')
  }

  function credentialValidation() {
    if (!credentials.current_username.trim() || !credentials.current_password) return 'Enter your current username and password.'
    if (!credentials.new_username.trim() && !credentials.new_password) return 'Enter a new username or password.'
    if (credentials.new_password && credentials.new_password.length < 12) return 'New password must be at least 12 characters.'
    if (credentials.new_password !== credentials.confirm_new_password) return 'New password and confirmation do not match.'
    return ''
  }

  async function saveCredentials() {
    setCredentialsBusy(true)
    setCredentialsError('')
    try {
      const result = await api.changeCredentials({ ...credentials, new_username: credentials.new_username.trim() })
      setCredentialsSuccess(result.detail)
      if (result.username) onAccountChange?.(result.username)
      setCredentials(blankCredentials)
      setConfirm(null)
    } catch (error) {
      setCredentialsError(error.message)
      setConfirm(null)
    } finally {
      setCredentialsBusy(false)
    }
  }

  async function saveSettings() {
    setSettingsSaving(true)
    setSettingsError('')
    try {
      const updated = await api.saveSettings(settings)
      setSettings(updated)
      setSettingsSuccess('Settings saved successfully.')
      setAuditRefresh(value => value + 1)
      setConfirm(null)
    } catch (error) {
      setSettingsError(error.message)
      setConfirm(null)
    } finally {
      setSettingsSaving(false)
    }
  }

  async function downloadBackup() {
    setBackupBusy(true)
    setBackupError('')
    try {
      await api.download('/settings/backup/', 'tuition-database.sqlite3')
      setConfirm(null)
    } catch (error) {
      setBackupError(error.message)
      setConfirm(null)
    } finally {
      setBackupBusy(false)
    }
  }

  const setSetting = (field, value) => {
    setSettings(current => ({ ...current, [field]: value }))
    setSettingsError('')
    setSettingsSuccess('')
  }

  return <>
    <PageHeading title="Settings" description="Manage your admin account, institute details, and system data." />
    <ErrorNotice error={loadError} onRetry={() => { setSettingsBusy(true); api.settings().then(setSettings).catch(error => setLoadError(error.message)).finally(() => setSettingsBusy(false)) }} />
    {settingsBusy || !settings ? <EmptyState>Loading settings…</EmptyState> : <div className="settings-layout">
      <Section title="Admin account" description="Change the username or password for your signed-in admin account.">
        <form className="settings-form" onSubmit={event => { event.preventDefault(); const error = credentialValidation(); if (error) setCredentialsError(error); else setConfirm('credentials') }} noValidate>
          <div className="settings-fields">
            <Field label="Current username"><input autoComplete="username" value={credentials.current_username} onChange={event => updateCredential('current_username', event.target.value)} required /></Field>
            <Field label="Current password"><input type="password" autoComplete="current-password" value={credentials.current_password} onChange={event => updateCredential('current_password', event.target.value)} required /></Field>
            <Field label="New username"><input autoComplete="username" value={credentials.new_username} onChange={event => updateCredential('new_username', event.target.value)} /></Field>
            <Field label="New password"><input type="password" autoComplete="new-password" value={credentials.new_password} onChange={event => updateCredential('new_password', event.target.value)} /></Field>
            <Field label="Confirm new password"><input type="password" autoComplete="new-password" value={credentials.confirm_new_password} onChange={event => updateCredential('confirm_new_password', event.target.value)} /></Field>
          </div>
          {credentialsError && <p className="form-error" role="alert">{credentialsError}</p>}{credentialsSuccess && <p className="form-success" role="status">{credentialsSuccess}</p>}
          <button className="primary-button" type="submit">Update credentials</button>
        </form>
      </Section>

      <Section title="Institute details" description="These details identify your tuition institute.">
        <div className="settings-form"><div className="settings-fields">
          <Field label="Institute name"><input minLength={2} maxLength={150} value={settings.institute_name} onChange={event => setSetting('institute_name', event.target.value)} required /></Field>
          <Field label="Phone"><input maxLength={20} value={settings.phone || ''} onChange={event => setSetting('phone', event.target.value)} /></Field>
          <Field label="Address"><input maxLength={255} value={settings.address || ''} onChange={event => setSetting('address', event.target.value)} /></Field>
        </div>
          {settingsError && <p className="form-error" role="alert">{settingsError}</p>}{settingsSuccess && <p className="form-success" role="status">{settingsSuccess}</p>}
          <button className="primary-button" type="button" onClick={() => {
            if (!settings.institute_name.trim()) { setSettingsError('Institute name is required.'); return }
            setConfirm('settings')
          }}>Save institute details</button>
        </div>
      </Section>

      <Section title="Fee & commission settings" description="Commission changes apply only to open/live payout previews and do not change already finalized/closed statements.">
        <div className="settings-form">
          <p className="audit-muted">
            Last updated:{' '}
            <time dateTime={settings.updated_at || undefined}>{settingsTimestamp(settings.updated_at)}</time>
          </p>
          <div className="settings-fields">
          <Field label="Default commission (%)"><input type="number" min="0" max="100" step="0.01" value={settings.commission_percentage} onChange={event => setSetting('commission_percentage', event.target.value)} required /></Field>
        </div>
          {settingsError && <p className="form-error" role="alert">{settingsError}</p>}{settingsSuccess && <p className="form-success" role="status">{settingsSuccess}</p>}
          <button className="primary-button" type="button" onClick={() => {
            if (!settings.institute_name.trim()) { setSettingsError('Institute name is required.'); return }
            if (Number(settings.commission_percentage) < 0 || Number(settings.commission_percentage) > 100) { setSettingsError('Commission must be between 0 and 100%.'); return }
            setConfirm('settings')
          }}>Save settings</button>
        </div>
      </Section>

      <Section title="Data & backup" description="Download a copy of your records for reporting or safekeeping.">
        <div className="settings-downloads">
          {['students', 'classes', 'fees'].map(type => <button className="secondary-button" type="button" key={type} onClick={async () => {
            setBackupError('')
            try { await api.download(`/settings/export/?type=${type}`, `tuition-${type}.csv`) } catch (error) { setBackupError(error.message) }
          }}>Export {type === 'fees' ? 'fee records' : type}</button>)}
          <button className="primary-button" type="button" onClick={() => setConfirm('backup')}>Download database backup</button>
        </div>
        {backupError && <p className="form-error" role="alert">{backupError}</p>}
      </Section>

      {canReadAudit && <AuditHistory refreshKey={auditRefresh} />}
    </div>}
    {confirm === 'credentials' && <ConfirmModal title="Confirm credential update" message="Are you sure you want to update your admin credentials?" confirmLabel="Update credentials" busy={credentialsBusy} onConfirm={saveCredentials} onCancel={() => setConfirm(null)} />}
    {confirm === 'settings' && <ConfirmModal title="Save institute settings" message="Are you sure you want to save these institute and commission settings?" confirmLabel="Save settings" busy={settingsSaving} onConfirm={saveSettings} onCancel={() => setConfirm(null)} />}
    {confirm === 'backup' && <ConfirmModal title="Download database backup" message="Download a copy of the current SQLite database? The file may contain sensitive student and payment information." confirmLabel="Download backup" busy={backupBusy} onConfirm={downloadBackup} onCancel={() => setConfirm(null)} />}
  </>
}
