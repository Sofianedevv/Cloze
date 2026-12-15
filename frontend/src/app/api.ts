import { HttpErrorResponse } from '@angular/common/http';

// Mirrors of the backend records (com.cloze.*). Keep field names identical.

export interface LoginResponse {
  token: string;
  expiresAt: string;
  email: string;
}

/** No organizationId nor role: the backend creates a new organization for every sign-up. */
export interface RegisterRequest {
  email: string;
  password: string;
  organizationName: string;
}

export type ContractStatus = 'UPLOADED' | 'PROCESSING' | 'READY' | 'FAILED';

export interface ContractResponse {
  id: string;
  title: string;
  fileName: string;
  status: ContractStatus;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  /** Upload + the organization's retention: the daily purge deletes the contract after it. */
  expiresAt: string;
}

/** OrganizationController.OrganizationResponse: the caller's own organization. */
export interface OrganizationResponse {
  name: string;
  retentionDays: number;
}

export type RiskSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type VerificationStatus = 'VERIFIED' | 'UNVERIFIED';

export interface Citation {
  chunkId: string;
  pageNumber: number | null;
  quote: string;
  verificationStatus: VerificationStatus;
  similarityScore: number;
}

export interface SummaryItem {
  statement: string;
  citation: Citation;
}

export interface ContractSummary {
  parties: SummaryItem[];
  amounts: SummaryItem[];
  deadlines: SummaryItem[];
  penalties: SummaryItem[];
  termination: SummaryItem[];
  intellectualProperty: SummaryItem[];
}

export interface RiskClause {
  ruleCode: string;
  severity: RiskSeverity;
  explanation: string;
  citation: Citation;
}

export interface ContractAnalysisResponse {
  runId: string;
  summary: ContractSummary;
  risks: RiskClause[];
  attempts: number;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  estimatedCostUsd: number;
  /** ISO-8601 instant of the run. */
  createdAt: string;
}

/** RiskRuleController.RiskRuleResponse: the code is fixed once created. */
export interface RiskRule {
  id: string;
  code: string;
  title: string;
  description: string;
  severity: RiskSeverity;
  enabled: boolean;
}

/** RiskRuleController.CreateRiskRuleRequest; the organization comes from the token. */
export interface CreateRiskRule {
  code: string;
  title: string;
  description: string;
  severity: RiskSeverity;
}

/** RiskRuleController.UpdateRiskRuleRequest. */
export interface UpdateRiskRule {
  title: string;
  description: string;
  severity: RiskSeverity;
  enabled: boolean;
}

// Q&A stream: ContractQuestionService events, in order status -> citations -> token* -> done | refusal -> done | error.

export type AnswerStatus = 'ANSWERED' | 'INSUFFICIENT_EVIDENCE';

export interface AnswerSource {
  ref: number;
  chunkId: string;
  chunkIndex: number;
  pageNumber: number | null;
  sectionTitle: string | null;
  content: string;
  score: number;
}

export interface AnswerDone {
  status: AnswerStatus;
  runId: string | null;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  estimatedCost: number;
}

export type AskEvent =
  | { event: 'status'; data: { stage: string } }
  | { event: 'citations'; data: AnswerSource[] }
  | { event: 'token'; data: { text: string } }
  | { event: 'refusal'; data: { status: AnswerStatus; message: string } }
  | { event: 'done'; data: AnswerDone }
  | { event: 'error'; data: { detail: string } };

/** Every failed call ends up as this: the status and a message the user can read. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Reads the RFC 9457 ProblemDetail the backend sends; the body is a string when the request asked for text. */
export function toApiError(e: HttpErrorResponse): ApiError {
  let body: unknown = e.error;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null; // not JSON (proxy or network page): fall back to the status below
    }
  }
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string' && detail) {
    return new ApiError(e.status, detail);
  }
  return new ApiError(e.status, e.status === 0 ? 'Serveur injoignable' : `Erreur ${e.status}`);
}

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Erreur inattendue';
}
