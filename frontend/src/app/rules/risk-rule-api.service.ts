import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { CreateRiskRule, RiskRule, UpdateRiskRule } from '../api';

/** The organization's risk rules; another organization's rule answers 404. */
@Injectable({ providedIn: 'root' })
export class RiskRuleApi {
  private readonly http = inject(HttpClient);

  list(): Observable<RiskRule[]> {
    return this.http.get<RiskRule[]>('/api/risk-rules');
  }

  /** 409 when the code is taken or the organization has reached its rule limit. */
  create(rule: CreateRiskRule): Observable<RiskRule> {
    return this.http.post<RiskRule>('/api/risk-rules', rule);
  }

  update(id: string, rule: UpdateRiskRule): Observable<RiskRule> {
    return this.http.put<RiskRule>(`/api/risk-rules/${id}`, rule);
  }

  delete(id: string): Observable<void> {
    return this.http.delete<void>(`/api/risk-rules/${id}`);
  }
}
