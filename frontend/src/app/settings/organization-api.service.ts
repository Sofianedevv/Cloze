import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { OrganizationResponse } from '../api';

/** The caller's own organization: the backend takes it from the token, no id travels. */
@Injectable({ providedIn: 'root' })
export class OrganizationApi {
  private readonly http = inject(HttpClient);

  get(): Observable<OrganizationResponse> {
    return this.http.get<OrganizationResponse>('/api/organization');
  }

  /** 30 to 3650 days; applies at once to every contract of the organization. */
  updateRetention(retentionDays: number): Observable<OrganizationResponse> {
    return this.http.put<OrganizationResponse>('/api/organization/retention', { retentionDays });
  }

  /** 204 once everything is erased; 403 wrong password, 400 name that does not match. */
  deleteOrganization(password: string, organizationName: string): Observable<void> {
    return this.http.post<void>('/api/organization/deletion', { password, organizationName });
  }

  /** The last member takes the organization with them; 409 if other members remain. */
  deleteAccount(password: string): Observable<void> {
    return this.http.post<void>('/api/account/deletion', { password });
  }
}
