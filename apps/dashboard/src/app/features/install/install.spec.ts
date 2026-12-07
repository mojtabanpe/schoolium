import { TestBed } from '@angular/core/testing';
import { Install } from './install';

describe('Install Component', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Install],
    }).compileComponents();
  });

  it('creates the component successfully', () => {
    const fixture = TestBed.createComponent(Install);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('initializes with a valid platform tab', () => {
    const fixture = TestBed.createComponent(Install);
    fixture.detectChanges();
    const tab = fixture.componentInstance['activeTab']();
    expect(['android', 'ios', 'desktop']).toContain(tab);
  });
});
