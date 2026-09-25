#!/usr/bin/env node
import { exportReport } from './src/report.js';

const rows = [
  { name: 'alpha', count: 2 },
  { name: 'beta', count: 5 },
];

process.stdout.write(exportReport(rows) + '\n');
