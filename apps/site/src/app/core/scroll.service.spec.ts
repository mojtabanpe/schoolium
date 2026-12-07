import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { vi } from 'vitest';
import { ScrollService } from './scroll.service';

describe('ScrollService', () => {
  const scrollTo = vi.fn();
  const navigate = vi.fn(() => Promise.resolve(true));
  const router = { url: '/', navigate };

  beforeEach(() => {
    scrollTo.mockClear();
    navigate.mockClear();
    router.url = '/';

    TestBed.configureTestingModule({
      providers: [
        ScrollService,
        { provide: Router, useValue: router },
        {
          provide: DOCUMENT,
          useValue: {
            defaultView: { scrollTo },
            getElementById: vi.fn(),
          },
        },
      ],
    });
  });

  it('moves the home destination to the very top of the page', () => {
    TestBed.inject(ScrollService).scrollTo('hero');

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('returns home before moving to the top from an inner page', async () => {
    router.url = '/news';

    TestBed.inject(ScrollService).scrollTo('hero');
    await Promise.resolve();

    expect(navigate).toHaveBeenCalledWith(['/']);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });
});
