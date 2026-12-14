import { ContractStatus, RiskSeverity } from './api';

export const STATUS_LABEL: Record<ContractStatus, string> = {
  UPLOADED: 'Reçu',
  PROCESSING: 'Indexation',
  READY: 'Prêt',
  FAILED: 'Échec',
};

export const SEVERITIES: readonly RiskSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

export const SEVERITY_LABEL: Record<RiskSeverity, string> = {
  CRITICAL: 'Critique',
  HIGH: 'Élevée',
  MEDIUM: 'Moyenne',
  LOW: 'Faible',
};

export function isPending(status: ContractStatus): boolean {
  return status === 'UPLOADED' || status === 'PROCESSING';
}

const integer = new Intl.NumberFormat('fr-FR');
const seconds = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumSignificantDigits: 3 });
const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

/** "4 812 tokens · 12,4 s · 0,00712 $US" */
export function runMeta(tokens: number, latencyMs: number, costUsd: number): string {
  return `${integer.format(tokens)} tokens · ${seconds.format(latencyMs / 1000)} s · ${usd.format(costUsd)}`;
}

export function formatSeconds(latencyMs: number): string {
  return `${seconds.format(latencyMs / 1000)} s`;
}

export function formatDate(iso: string): string {
  return date.format(new Date(iso));
}
