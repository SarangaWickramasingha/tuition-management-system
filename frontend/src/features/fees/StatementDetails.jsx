import { EmptyState, SectionTitle, Table } from '../../components/Common'
import { amountLabel, monthNames } from '../../utils/formatters'

const dateTimeFormat = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatMoney(value, currency = 'LKR') {
  return `${currency} ${amountLabel(value)}`
}

function formatDateTime(value) {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return dateTimeFormat.format(parsed)
}

function formatPeriod(month, year) {
  const name = monthNames[(month || 1) - 1]
  return name ? `${name} ${year}` : `${month}/${year}`
}

export default function StatementDetails({ statement, children }) {
  const snapshot = statement?.snapshot || {}
  const currency = snapshot.currency || 'LKR'
  const commissionRate = snapshot.commission_percentage ?? '0.00'
  const classes = Array.isArray(snapshot.classes) ? snapshot.classes : []
  const paymentIds = Array.isArray(snapshot.payment_ids) ? snapshot.payment_ids : []
  const adjustments = Array.isArray(statement?.adjustments) ? statement.adjustments : []
  const teacherName = statement?.teacher_name || snapshot.teacher_name || `Teacher #${statement?.teacher_id}`

  return (
    <article className="settings-section" aria-label={`Finalized statement for ${teacherName}`}>
      <div className="section-title">
        <h2>{teacherName} <span className="badge paid">Finalized</span></h2>
        <span>{formatPeriod(statement.month, statement.year)}</span>
      </div>

      <div className="detail-list">
        <p><span>Statement ID</span><strong>#{statement.id}</strong></p>
        <p><span>Teacher</span><strong>{teacherName} (#{statement.teacher_id})</strong></p>
        <p><span>Billing period</span><strong>{formatPeriod(statement.month, statement.year)}</strong></p>
        <p><span>Commission rate</span><strong>{commissionRate}%</strong></p>
        <p><span>Currency</span><strong>{currency}</strong></p>
        <p><span>Finalized by</span><strong>{statement.finalized_by || 'System / removed'}</strong></p>
        <p><span>Finalized at</span><strong><time dateTime={statement.finalized_at}>{formatDateTime(statement.finalized_at)}</time></strong></p>
        <p><span>Payment references</span><strong>{paymentIds.length ? paymentIds.map(id => `#${id}`).join(', ') : 'None'}</strong></p>
      </div>

      <div className="stat-grid teacher-payment-totals">
        <article className="stat-card">
          <span>Recorded collections</span>
          <strong>{formatMoney(snapshot.total_collected, currency)}</strong>
        </article>
        <article className="stat-card">
          <span>Recorded commission ({commissionRate}%)</span>
          <strong>{formatMoney(snapshot.system_commission, currency)}</strong>
        </article>
        <article className="stat-card">
          <span>Recorded amount due</span>
          <strong>{formatMoney(snapshot.teacher_payout, currency)}</strong>
        </article>
      </div>

      <SectionTitle title="Recorded class breakdown" count={classes.length} />
      {classes.length
        ? <Table headers={['Class', 'Subject', 'Enrolled students', 'Total collected', `Commission (${commissionRate}%)`, 'Teacher payout']}>
            {classes.map(item => (
              <tr key={item.class_id}>
                <td className="strong">{item.class_name}</td>
                <td>{item.subject}</td>
                <td>{item.enrolled_students}</td>
                <td>{formatMoney(item.total_collected, currency)}</td>
                <td>{formatMoney(item.system_commission, currency)}</td>
                <td className="strong">{formatMoney(item.teacher_payout, currency)}</td>
              </tr>
            ))}
          </Table>
        : <EmptyState>No class rows captured in this statement.</EmptyState>}

      <SectionTitle title="Adjustment history" count={adjustments.length} />
      {adjustments.length
        ? <Table headers={['Date & time', 'Amount', 'Reason', 'Requested by', 'Request key']}>
            {adjustments.map(adjustment => (
              <tr key={adjustment.id}>
                <td><time dateTime={adjustment.created_at}>{formatDateTime(adjustment.created_at)}</time></td>
                <td className="strong">{formatMoney(adjustment.amount, currency)}</td>
                <td>{adjustment.reason}</td>
                <td>{adjustment.requester || 'System / removed'}</td>
                <td>{adjustment.request_key}</td>
              </tr>
            ))}
          </Table>
        : <EmptyState>No adjustments recorded for this statement.</EmptyState>}

      {children}
    </article>
  )
}
