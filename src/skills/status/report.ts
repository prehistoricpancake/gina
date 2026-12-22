import { ProjectStatusResult } from './projectStatus';
import { DeliveryRiskFinding } from '../deliveryRisk/check';

export interface ProjectStatusReportRow {
    projectKey: string;
    status: ProjectStatusResult;
    risks: DeliveryRiskFinding[];
}

function csvField(value: unknown): string {
    const text = value === undefined || value === null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const SUMMARY_COLUMNS = ['Project', 'Total Issues', 'To Do', 'In Progress', 'Done', 'Overdue', 'Unassigned', 'Code Status'];
const RISK_COLUMNS = ['Project', 'Issue', 'Risk', 'Reason'];

// One combined, human-readable export covering every selected project's
// status summary and its delivery risks - two sections in one file (a
// summary table, then a risk-detail table) rather than forcing both into
// one flat schema, since that's how a status report naturally reads even
// though it isn't one single table.
export function toProjectStatusReportCsv(rows: ProjectStatusReportRow[]): string {
    const summaryRows = rows.map((r) => [
        r.projectKey,
        r.status.totalIssues,
        r.status.byStatusCategory.toDo,
        r.status.byStatusCategory.inProgress,
        r.status.byStatusCategory.done,
        r.status.overdueCount,
        r.status.unassignedCount,
        r.status.codeStatusMessage,
    ].map(csvField).join(','));

    const riskRows = rows.flatMap((r) => r.risks.map((risk) => [
        r.projectKey,
        risk.issueKey,
        risk.risk,
        risk.reason,
    ].map(csvField).join(',')));

    return [
        'Project Status Summary',
        SUMMARY_COLUMNS.join(','),
        ...summaryRows,
        '',
        'Delivery Risks',
        RISK_COLUMNS.join(','),
        ...(riskRows.length > 0 ? riskRows : ['(none)']),
    ].join('\n');
}
