import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppInput } from '@schoolium/ui';

/**
 * Regression for the duplicate-id / label-association bug: a static consumer id
 * (id="identifier") used to sit on both the <app-input> host and the inner <input>,
 * and inputs without an id all shared the default 'input'. label[for] then pointed
 * at the host, so clicking the label did not focus the input and input.labels was empty.
 */
@Component({
  standalone: true,
  imports: [AppInput],
  template: `
    <app-input label="نام و نام خانوادگی" />
    <app-input label="راه تماس" />
    <app-input label="نام‌کاربری یا ایمیل" id="identifier" />
  `,
})
class TestHost {}

describe('AppInput ids and label association', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHost],
    }).compileComponents();
  });

  function render() {
    const fixture = TestBed.createComponent(TestHost);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    return { fixture, root };
  }

  it('keeps the consumer id off the host and every input id unique', () => {
    const { fixture, root } = render();
    const hosts = Array.from(root.querySelectorAll('app-input'));
    expect(hosts.length).toBe(3);
    for (const host of hosts) {
      expect(host.hasAttribute('id')).toBe(false);
    }
    const ids = Array.from(root.querySelectorAll('input')).map((i) => i.id);
    expect(ids.length).toBe(3);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('identifier');
    fixture.destroy();
    root.remove();
  });

  it('associates each label with its own input (input.labels)', () => {
    const { fixture, root } = render();
    const inputs = Array.from(root.querySelectorAll('input'));
    for (const input of inputs) {
      const labels = Array.from(input.labels ?? []);
      expect(labels.length).toBe(1);
      expect(labels[0].htmlFor).toBe(input.id);
    }
    fixture.destroy();
    root.remove();
  });

  it('resolves label[for] to its own input, not the host (first-match lookup)', () => {
    const { fixture, root } = render();
    const pairs = Array.from(root.querySelectorAll('app-input')).map(
      (host) => ({
        label: host.querySelector('label') as HTMLLabelElement,
        input: host.querySelector('input') as HTMLInputElement,
      }),
    );
    for (const { label, input } of pairs) {
      // This is the lookup the browser uses for label activation; before the fix
      // it returned the <app-input> host for consumer-provided ids.
      expect(root.ownerDocument.getElementById(label.htmlFor)).toBe(input);
    }
    fixture.destroy();
    root.remove();
  });
});
