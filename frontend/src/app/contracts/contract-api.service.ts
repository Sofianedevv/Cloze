import { HttpClient, HttpEventType } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, defer, from, mergeMap } from 'rxjs';
import { AskEvent, ContractAnalysisResponse, ContractResponse } from '../api';
import { parseSse } from '../sse';

@Injectable({ providedIn: 'root' })
export class ContractApi {
  private readonly http = inject(HttpClient);

  list(): Observable<ContractResponse[]> {
    return this.http.get<ContractResponse[]>('/api/contracts');
  }

  get(id: string): Observable<ContractResponse> {
    return this.http.get<ContractResponse>(`/api/contracts/${id}`);
  }

  upload(file: File): Observable<ContractResponse> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<ContractResponse>('/api/contracts', body);
  }

  /** 204; the stored file, chunks and analyses go with it. */
  delete(id: string): Observable<void> {
    return this.http.delete<void>(`/api/contracts/${id}`);
  }

  file(id: string): Observable<Blob> {
    return this.http.get(`/api/contracts/${id}/file`, { responseType: 'blob' });
  }

  /** The latest completed analysis, read without a model call; null (204) when the contract was never analyzed. */
  latestAnalysis(id: string): Observable<ContractAnalysisResponse | null> {
    return this.http.get<ContractAnalysisResponse | null>(`/api/contracts/${id}/analysis`);
  }

  /** Synchronous on the server: answers once the model's citations are grounded (can take a minute). */
  analyze(id: string): Observable<ContractAnalysisResponse> {
    return this.http.post<ContractAnalysisResponse>(`/api/contracts/${id}/analysis`, null);
  }

  /**
   * POST SSE read through HttpClient (fetch backend): same interceptors as every call,
   * and unsubscribing aborts the request, which closes the stream on the server.
   */
  ask(id: string, question: string): Observable<AskEvent> {
    return defer(() => {
      let offset = 0;
      // each progress event carries the whole body so far: only the new complete events are parsed
      const parse = (text: string) => {
        const { events, next } = parseSse(text, offset);
        offset = next;
        return from(events);
      };
      return this.http
        .post(`/api/contracts/${id}/ask/stream`, { question }, {
          observe: 'events',
          responseType: 'text',
          reportProgress: true,
          headers: { Accept: 'text/event-stream' },
        })
        .pipe(
          mergeMap((e) => {
            if (e.type === HttpEventType.DownloadProgress) return parse(e.partialText ?? '');
            if (e.type === HttpEventType.Response) return parse(e.body ?? '');
            return from([]);
          }),
        );
    });
  }
}
