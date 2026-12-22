import { useMemo } from 'react'
import { api } from '../../api'
import { EmptyState, ErrorNotice, SectionTitle, Table } from '../../components/Common'
import { useLoad } from '../../hooks/useLoad'
import { money } from '../../utils/formatters'

export default function TeacherSummary({ period }) {
  const loader = useMemo(() => {
    const [year, month] = period.split('-').map(Number)
    return api.teacherPaymentSummary(month, year)
  }, [period])
  const { data: teacherSummary, error, busy, run } = useLoad(loader)
  if (error) return <ErrorNotice error={error} onRetry={run} />
  if (busy || !teacherSummary) return <EmptyState>Loading teacher payments…</EmptyState>
  const percentage = Number(teacherSummary.commission_percentage)
  const payoutPercentage = 100 - percentage
  return <>
    <SectionTitle title="Teacher payment summary" count={teacherSummary.teachers.length} />
    <div className="stat-grid teacher-payment-totals">
      <article className="stat-card"><span>Total collected</span><strong>{money(teacherSummary?.totals?.total_collected)}</strong></article>
      <article className="stat-card"><span>System commission ({percentage}%)</span><strong>{money(teacherSummary?.totals?.system_commission)}</strong></article>
      <article className="stat-card"><span>Total teacher payout ({payoutPercentage}%)</span><strong>{money(teacherSummary?.totals?.teacher_payout)}</strong></article>
    </div>
    <SectionTitle title="Payout per teacher" />
    {teacherSummary?.teachers?.length
      ? <Table headers={['Teacher', 'Total collected', `Commission (${percentage}%)`, `Teacher payout (${payoutPercentage}%)`]}>{teacherSummary.teachers.map(teacher => <tr key={teacher.teacher_id}><td className="strong">{teacher.teacher_name}</td><td>{money(teacher.total_collected)}</td><td>{money(teacher.system_commission)}</td><td className="strong">{money(teacher.teacher_payout)}</td></tr>)}</Table>
      : <EmptyState>No teachers have classes yet.</EmptyState>}
    <SectionTitle title="Payment by class" count={teacherSummary?.classes?.length || 0} />
    {teacherSummary?.classes?.length
      ? <Table headers={['Class', 'Subject', 'Teacher', 'Enrolled students', 'Total collected', `Commission (${percentage}%)`, `Teacher payout (${payoutPercentage}%)`]}>{teacherSummary.classes.map(item => <tr key={item.class_id}><td className="strong">{item.class_name}</td><td>{item.subject}</td><td>{item.teacher_name}</td><td>{item.enrolled_students}</td><td>{money(item.total_collected)}</td><td>{money(item.system_commission)}</td><td className="strong">{money(item.teacher_payout)}</td></tr>)}</Table>
      : null}
  </>
}
