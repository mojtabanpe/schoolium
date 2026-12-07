import { Layout } from './layout';

describe('Layout', () => {
  function setDesktop(matches: boolean) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches }),
    });
  }

  it('fully opens and closes the sidebar on desktop', () => {
    setDesktop(true);
    const layout = new Layout() as unknown as {
      desktopOpen: () => boolean;
      mobileOpen: () => boolean;
      toggleSidebar(): void;
    };

    layout.toggleSidebar();
    expect(layout.desktopOpen()).toBe(false);
    expect(layout.mobileOpen()).toBe(false);

    layout.toggleSidebar();
    expect(layout.desktopOpen()).toBe(true);
  });

  it('fully opens and closes the sidebar drawer on mobile', () => {
    setDesktop(false);
    const layout = new Layout() as unknown as {
      desktopOpen: () => boolean;
      mobileOpen: () => boolean;
      toggleSidebar(): void;
    };

    layout.toggleSidebar();
    expect(layout.mobileOpen()).toBe(true);
    expect(layout.desktopOpen()).toBe(true);

    layout.toggleSidebar();
    expect(layout.mobileOpen()).toBe(false);
  });
});
