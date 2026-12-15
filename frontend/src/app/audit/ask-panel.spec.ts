import { HttpEventType, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { authInterceptor, errorInterceptor } from '../auth/interceptors';
import { AskPanel } from './ask-panel';
import { DocTarget } from './doc-target';

const CITATIONS =
  'event:citations\ndata:[{"ref":1,"chunkId":"k1","chunkIndex":0,"pageNumber":4,"sectionTitle":"Article 9 - Résiliation",' +
  '"content":"Chaque partie peut résilier le contrat avec un préavis de trois mois notifié par lettre recommandée.","score":0.8}]\n\n';

describe('AskPanel', () => {
  let fixture: ComponentFixture<AskPanel>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(() => {
    // the app's own HTTP setup: errors reach the component as ApiError
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AskPanel);
    fixture.componentRef.setInput('contractId', 'c1');
    fixture.componentRef.setInput('ready', true);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  function ask(question: string): TestRequest {
    fixture.componentInstance.question.set(question);
    fixture.componentInstance.ask();
    return backend.expectOne('/api/contracts/c1/ask/stream');
  }

  function stream(req: TestRequest, text: string): void {
    req.event({ type: HttpEventType.DownloadProgress, loaded: text.length, partialText: text });
    fixture.detectChanges();
  }

  it('streams the answer, links its [n] markers to the cited page and shows the run cost', () => {
    const cited: DocTarget[] = [];
    fixture.componentInstance.cite.subscribe((t) => cited.push(t));
    const req = ask('Quel préavis ?');
    expect(req.request.body).toEqual({ question: 'Quel préavis ?' });

    let body = 'event:status\ndata:{"stage":"retrieving"}\n\n';
    stream(req, body);
    expect(el.textContent).toContain('Recherche des passages pertinents');

    body += CITATIONS + 'event:token\ndata:{"text":"Trois mois "}\n\n';
    stream(req, body);
    body += 'event:token\ndata:{"text":"[1]."}\n\n';
    stream(req, body);
    expect(el.querySelector('.answer')?.textContent).toBe('Trois mois 1.');

    req.flush(body + 'event:done\ndata:{"status":"ANSWERED","runId":"r1","promptTokens":1200,"completionTokens":34,"latencyMs":3200,"estimatedCost":0.00054}\n\n');
    fixture.detectChanges();
    const finops = Array.from(el.querySelectorAll('.finops div'))
      .map((d) => `${d.querySelector('dt')!.textContent} ${d.querySelector('dd')!.textContent!.replace(/\s+/g, ' ')}`)
      .join(' · ');
    expect(finops).toContain('Prompt 1 200');
    expect(finops).toContain('Complétion 34');
    expect(finops).toContain('Latence 3,2 s');
    expect(fixture.componentInstance.streaming()).toBe(false);

    (el.querySelector('.answer .ref') as HTMLButtonElement).click();
    expect(cited).toEqual([{ page: 4, quote: 'Chaque partie peut résilier le contrat avec un préavis de' }]);
    fixture.detectChanges();
    expect(el.querySelector('.answer .ref')?.classList).toContain('active');
    expect(el.querySelector('.source')?.classList).toContain('active');
  });

  it('shows the refusal instead of the answer when the document lacks the information', () => {
    const req = ask('Quelle est la loi applicable ?');
    req.flush(
      'event:status\ndata:{"stage":"retrieving"}\n\n' +
        'event:refusal\ndata:{"status":"INSUFFICIENT_EVIDENCE","message":"Information absente ou insuffisamment étayée dans le document."}\n\n' +
        'event:done\ndata:{"status":"INSUFFICIENT_EVIDENCE","runId":null,"promptTokens":0,"completionTokens":0,"latencyMs":400,"estimatedCost":0}\n\n',
    );
    fixture.detectChanges();

    expect(el.querySelector('.refusal')?.textContent).toContain('Information absente du document');
    expect(el.querySelector('.refusal')?.textContent).toContain('Information absente ou insuffisamment étayée dans le document.');
    expect(el.querySelector('.answer')).toBeNull();
    expect(el.textContent).toContain('Aucun appel au modèle');
  });

  it('shows a ProblemDetail refused before the stream', () => {
    const req = ask('Q');
    req.flush('{"status":409,"detail":"Le contrat n’est pas encore indexé : réessayez quand son statut est « Prêt »."}', { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('pas encore indexé');
  });

  it('shows an error event sent mid-stream', () => {
    const req = ask('Q');
    req.flush('event:status\ndata:{"stage":"retrieving"}\n\nevent:error\ndata:{"detail":"Le fournisseur du modèle de langage a renvoyé une erreur. Réessayez plus tard."}\n\n');
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('fournisseur du modèle de langage a renvoyé une erreur');
  });

  it('closes the stream when the component is destroyed', () => {
    const req = ask('Q');
    stream(req, 'event:status\ndata:{"stage":"generating"}\n\n');

    fixture.destroy();

    expect(req.cancelled).toBe(true);
  });
});
