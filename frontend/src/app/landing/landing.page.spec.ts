import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LandingPage } from './landing.page';

describe('LandingPage mobile menu', () => {
  let fixture: ComponentFixture<LandingPage>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(LandingPage);
    fixture.detectChanges();
    el = fixture.nativeElement;
    document.body.appendChild(el); // focus only works on attached elements
  });

  afterEach(() => el.remove());

  const burger = () => el.querySelector<HTMLButtonElement>('.burger')!;
  const menu = () => el.querySelector('#mobile-menu');

  function open(): void {
    burger().click();
    fixture.detectChanges();
  }

  it('opens on the burger with every section and the login link', () => {
    expect(menu()).toBeNull();
    expect(burger().getAttribute('aria-expanded')).toBe('false');

    open();

    expect(burger().getAttribute('aria-expanded')).toBe('true');
    expect(burger().getAttribute('aria-controls')).toBe('mobile-menu');
    const links = Array.from(menu()!.querySelectorAll('a')).map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    expect(links).toEqual([
      ['Workflow', '#workflow'],
      ['Garde-fous', '#garde-fous'],
      ['Sécurité', '#securite'],
      ['Architecture', '#architecture'],
      ['Connexion', '/login'],
    ]);
  });

  it('closes when a section is chosen', () => {
    open();
    menu()!.querySelector<HTMLAnchorElement>('a[href="#garde-fous"]')!.click();
    fixture.detectChanges();

    expect(menu()).toBeNull();
  });

  it('closes on Escape and gives focus back to the burger', () => {
    open();
    menu()!.querySelector<HTMLAnchorElement>('a')!.focus();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(burger());
  });

  it('closes on a click outside the panel, but not on a click inside it', () => {
    open();
    (menu() as HTMLElement).click(); // the panel itself, between links
    fixture.detectChanges();
    expect(menu()).not.toBeNull();

    el.querySelector<HTMLElement>('.hero h1')!.click();
    fixture.detectChanges();
    expect(menu()).toBeNull();
    expect(burger().getAttribute('aria-expanded')).toBe('false');
  });

  it('still toggles closed from the burger itself', () => {
    open();
    burger().click();
    fixture.detectChanges();
    expect(menu()).toBeNull();
  });
});
