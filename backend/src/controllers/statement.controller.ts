import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import { getStatementData, generateCsvStatement, generatePdfStatement } from '../services/statementService';
import { HttpError } from '../utils/http';
export const getStatement = async (req: AuthRequest, res: Response) => {
  const format = req.query.format ?? 'pdf', period = req.query.month;
  if (typeof format !== 'string' || !['pdf', 'csv', 'excel', 'json'].includes(format)) throw new HttpError(400, 'Unsupported statement format');
  if (period !== undefined && (typeof period !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(period))) throw new HttpError(400, 'Use a month in YYYY-MM format');
  const [year, month] = typeof period === 'string' ? period.split('-').map(Number) : [];
  const data = await getStatementData(req.params.id, year, month);
  if (!data) throw new HttpError(404, 'Group not found');
  if (format === 'json') return res.json(data);
  const filename = data.group.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const csv = format === 'csv' || format === 'excel';
  res.setHeader('Content-Type', csv ? 'text/csv; charset=utf-8' : 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '_' + (period || 'all-time') + (csv ? '.csv' : '.pdf') + '"');
  if (csv) return res.send(generateCsvStatement(data));
  generatePdfStatement(data, res);
};
