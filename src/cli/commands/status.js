import { buildStatusReport, formatStatusReport } from '../../core/status.js';

export async function runStatus({ projectRoot }) {
  const report = await buildStatusReport(projectRoot);
  for (const line of formatStatusReport(report)) {
    console.log(line);
  }
}
