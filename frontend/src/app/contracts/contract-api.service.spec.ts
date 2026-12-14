import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AskEvent } from '../api';
import { ContractApi } from './contract-api.service';

describe('ContractApi.ask', () => {
  let api: ContractApi;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(ContractApi);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('posts the question and emits each SSE event as soon as it is complete', () => {
    const events: AskEvent[] = [];
    let completed = false;
    api.ask('c1', 'Quel préavis ?').subscribe({ next: (e) => events.push(e), complete: () => (completed = true) });

    const req = backend.expectOne('/api/contracts/c1/ask/stream');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ question: 'Quel préavis ?' });
    expect(req.request.headers.get('Accept')).toBe('text/event-stream');

    let body = 'event:status\ndata:{"stage":"retrieving"}\n\nevent:token\ndata:{"te';
    req.event({ type: HttpEventType.DownloadProgress, loaded: body.length, partialText: body });
    expect(events).toEqual([{ event: 'status', data: { stage: 'retrieving' } }]);

    body += 'xt":"Trois mois [1]"}\n\n';
    req.event({ type: HttpEventType.DownloadProgress, loaded: body.length, partialText: body });
    body += 'event:done\ndata:{"status":"ANSWERED","runId":"r1","promptTokens":10,"completionTokens":5,"latencyMs":800,"estimatedCost":0.0001}\n\n';
    req.flush(body);

    expect(events.map((e) => e.event)).toEqual(['status', 'token', 'done']);
    expect(events[1]).toEqual({ event: 'token', data: { text: 'Trois mois [1]' } });
    expect(completed).toBe(true);
  });

  it('aborts the request when unsubscribed', () => {
    const subscription = api.ask('c1', 'Q').subscribe();
    const req = backend.expectOne('/api/contracts/c1/ask/stream');

    subscription.unsubscribe();

    expect(req.cancelled).toBe(true);
  });
});
