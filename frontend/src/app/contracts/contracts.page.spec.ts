import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ContractResponse } from '../api';
import { authInterceptor, errorInterceptor } from '../auth/interceptors';
import { ContractsPage } from './contracts.page';

const contract = (id: string, status: ContractResponse['status']): ContractResponse => ({
  id,
  title: `Contrat ${id}`,
  fileName: `${id}.pdf`,
  status,
  failureReason: null,
  createdAt: '2026-12-14T10:00:00Z',
  updatedAt: '2026-12-14T10:00:00Z',
  expiresAt: '2027-12-14T10:00:00Z',
});

/** jsdom has no DragEvent: the page only reads these two members. */
const drop = (file: File | null) =>
  ({ preventDefault: vi.fn(), dataTransfer: { files: file ? [file] : [] } }) as unknown as DragEvent;

describe('ContractsPage', () => {
  let fixture: ComponentFixture<ContractsPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ContractsPage);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  afterEach(() => backend.verify());

  it('shows skeleton rows until the list arrives, then one row per contract with its status', () => {
    expect(el.querySelectorAll('.skeleton-row')).toHaveLength(4);

    backend.expectOne('/api/contracts').flush([contract('a', 'READY'), contract('b', 'PROCESSING')]);
    fixture.detectChanges();

    expect(el.querySelector('.skeleton-row')).toBeNull();
    const statuses = Array.from(el.querySelectorAll('a.contract-row .status')).map((s) => s.textContent?.trim());
    expect(statuses).toEqual(['Prêt', 'Indexation']);
    // end of the retention period, from the server's expiresAt
    expect(el.querySelector('a.contract-row > span:last-child')?.textContent).toContain('2027');
  });

  it('guides the user when there is no contract yet', () => {
    backend.expectOne('/api/contracts').flush([]);
    fixture.detectChanges();

    expect(el.querySelector('.empty-state')?.textContent).toContain('Aucun contrat pour l’instant');
  });

  it('uploads a dropped file, shows it is sending, then opens its audit', () => {
    backend.expectOne('/api/contracts').flush([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const file = new File(['%PDF-'], 'bail.pdf', { type: 'application/pdf' });

    const over = drop(file);
    fixture.componentInstance.onDragOver(over);
    expect(over.preventDefault).toHaveBeenCalled();
    fixture.detectChanges();
    expect(el.querySelector('.dropzone')?.classList).toContain('over');

    fixture.componentInstance.onDrop(drop(file));
    fixture.detectChanges();
    expect(el.querySelector('.dropzone')?.classList).not.toContain('over');
    expect(el.querySelector('.dropzone')?.textContent).toContain('Envoi de bail.pdf');

    // a second drop while sending is ignored: one request only
    fixture.componentInstance.onDrop(drop(file));
    const req = backend.expectOne('/api/contracts');
    expect(req.request.method).toBe('POST');
    expect((req.request.body as FormData).get('file')).toBe(file);
    req.flush(contract('n1', 'UPLOADED'));

    expect(navigate).toHaveBeenCalledWith(['/contracts', 'n1']);
  });

  it('shows the server refusal and lets the user drop again', () => {
    backend.expectOne('/api/contracts').flush([]);

    fixture.componentInstance.onDrop(drop(new File(['x'], 'notes.txt')));
    backend
      .expectOne('/api/contracts')
      .flush({ status: 415, detail: 'Seuls les fichiers PDF et DOCX sont acceptés.' }, { status: 415, statusText: 'Unsupported Media Type' });
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('Seuls les fichiers PDF et DOCX sont acceptés.');
    expect(fixture.componentInstance.uploading()).toBeNull();
  });

  describe('deletion', () => {
    beforeEach(() => {
      backend.expectOne('/api/contracts').flush([contract('a', 'READY'), contract('b', 'FAILED')]);
      fixture.detectChanges();
    });

    const titles = () => Array.from(el.querySelectorAll('a.contract-row .title')).map((t) => t.textContent?.trim());
    const button = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('.contract-list button')).find(
        (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
      )!;

    function askToDelete(title: string): void {
      button(`Supprimer ${title}`).click();
      fixture.detectChanges();
    }

    it('deletes a contract only once confirmed, then removes its row', () => {
      askToDelete('Contrat a');
      backend.expectNone('/api/contracts/a');
      expect(el.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Supprimer Contrat a ?');

      button('Supprimer').click();
      fixture.detectChanges();
      const req = backend.expectOne('/api/contracts/a');
      expect(req.request.method).toBe('DELETE');
      expect(button('Suppression…').disabled).toBe(true);

      req.flush(null, { status: 204, statusText: 'No Content' });
      fixture.detectChanges();
      expect(titles()).toEqual(['Contrat b']);
      expect(el.textContent).toContain('1 document');
    });

    it('cancels without any request', () => {
      askToDelete('Contrat a');
      button('Annuler').click();
      fixture.detectChanges();

      expect(el.querySelector('[role=group]')).toBeNull();
      expect(titles()).toEqual(['Contrat a', 'Contrat b']);
    });

    it('keeps the row and shows the error when the deletion fails', () => {
      askToDelete('Contrat a');
      button('Supprimer').click();
      backend.expectOne('/api/contracts/a').flush({ status: 500, detail: 'Erreur inattendue.' }, { status: 500, statusText: 'Server Error' });
      fixture.detectChanges();

      expect(el.querySelector('[role=alert]')?.textContent).toContain('Erreur inattendue.');
      expect(titles()).toEqual(['Contrat a', 'Contrat b']);
      expect(button('Supprimer').disabled).toBe(false);
    });

    it('drops the row of a contract already deleted elsewhere', () => {
      askToDelete('Contrat b');
      button('Supprimer').click();
      backend.expectOne('/api/contracts/b').flush({ status: 404, detail: 'Contrat introuvable.' }, { status: 404, statusText: 'Not Found' });
      fixture.detectChanges();

      expect(titles()).toEqual(['Contrat a']);
      expect(el.querySelector('[role=alert]')).toBeNull();
    });
  });
});
