import { DataClient, type AuthSession } from '@schoolium/data-client';

const session = (role: string, fullName: string): AuthSession => ({
  accessToken: `access-${role}`,
  refreshToken: `refresh-${role}`,
  user: {
    id: `id-${role}`,
    email: `${role}@school.internal`,
    username: role.toLowerCase(),
    fullName,
    role,
    permissions: [],
  },
});

const admin = session('SUPER_ADMIN', 'مدیر سامانه');
const teacher = session('TEACHER', 'خانم احمدی');
const student = session('STUDENT', 'علی رضایی');

/** A `Storage` that lives in memory, standing in for one tab's `sessionStorage`. */
function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  } as Storage;
}

/**
 * One browser tab.
 *
 * jsdom gives the whole test file a single `sessionStorage`, but a real browser gives
 * each tab its own — which is the entire mechanism under test. So each tab carries its
 * own storage and installs it while it acts, and they all share one `localStorage`,
 * exactly as tabs of one origin do.
 */
function openTab() {
  const storage = memoryStorage();
  const client = new DataClient('http://localhost:3000/api');
  return {
    use<T>(action: (client: DataClient) => T): T {
      Object.defineProperty(globalThis, 'sessionStorage', {
        value: storage,
        configurable: true,
        writable: true,
      });
      return action(client);
    },
  };
}

const realSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

describe('DataClient session slots', () => {
  beforeEach(() => localStorage.clear());
  afterAll(() => {
    if (realSessionStorage) Object.defineProperty(globalThis, 'sessionStorage', realSessionStorage);
  });

  // The point of the whole thing: one browser, several roles, several tabs.
  it('keeps one session per role instead of overwriting the last one', () => {
    const adminTab = openTab();
    adminTab.use((client) => client.setSession(admin));

    const teacherTab = openTab();
    teacherTab.use((client) => client.setSession(teacher));

    expect(teacherTab.use((client) => client.getSession()?.user.role)).toBe('TEACHER');
    // The admin tab still holds its own account — it was not replaced.
    expect(adminTab.use((client) => client.getSession()?.user.role)).toBe('SUPER_ADMIN');
    expect(localStorage.getItem('schoolium.auth.session.super_admin')).toBeTruthy();
    expect(localStorage.getItem('schoolium.auth.session.teacher')).toBeTruthy();
  });

  it('signs a brand-new tab in as the last role used, so ordinary use is unchanged', () => {
    openTab().use((client) => client.setSession(teacher));
    expect(openTab().use((client) => client.getSession()?.user.role)).toBe('TEACHER');
  });

  it('signs out only the account of the tab that asked', () => {
    const adminTab = openTab();
    adminTab.use((client) => client.setSession(admin));
    const teacherTab = openTab();
    teacherTab.use((client) => client.setSession(teacher));

    teacherTab.use((client) => client.setSession(null));

    expect(teacherTab.use((client) => client.getSession())).toBeNull();
    expect(localStorage.getItem('schoolium.auth.session.teacher')).toBeNull();
    expect(adminTab.use((client) => client.getSession()?.user.role)).toBe('SUPER_ADMIN');
  });

  it('does not let a signed-out tab drift back into another account', () => {
    const adminTab = openTab();
    adminTab.use((client) => client.setSession(admin));
    const teacherTab = openTab();
    teacherTab.use((client) => client.setSession(teacher));

    teacherTab.use((client) => client.setSession(null));

    // The fallback to "last role used" must not apply to a tab that just signed out.
    expect(teacherTab.use((client) => client.getSession())).toBeNull();
    // A tab opened *after* that still finds the account that is still signed in.
    expect(openTab().use((client) => client.getSession()?.user.role)).toBe('SUPER_ADMIN');
  });

  it('detaches a tab for a second sign-in without ending the first', () => {
    const tab = openTab();
    tab.use((client) => client.setSession(teacher));

    tab.use((client) => client.detachTab());

    expect(tab.use((client) => client.getSession())).toBeNull();
    // Still stored, so the other tabs keep working and nothing was revoked.
    expect(localStorage.getItem('schoolium.auth.session.teacher')).toBeTruthy();
  });

  it('switches a tab to another account already signed in here', () => {
    const tab = openTab();
    tab.use((client) => client.setSession(admin));
    tab.use((client) => client.setSession(student));

    expect(tab.use((client) => client.useSlot('super_admin')?.user.role)).toBe('SUPER_ADMIN');
    expect(tab.use((client) => client.getSession()?.user.role)).toBe('SUPER_ADMIN');
    expect(tab.use((client) => client.useSlot('parent'))).toBeNull();
  });

  it('lists the accounts signed in here and marks the one this tab uses', () => {
    const tab = openTab();
    tab.use((client) => client.setSession(admin));
    tab.use((client) => client.setSession(student));

    const slots = tab.use((client) => client.slots());
    expect(slots.map((row) => row.slot).sort()).toEqual(['student', 'super_admin']);
    expect(slots.find((row) => row.active)?.slot).toBe('student');
  });

  // Nobody should be signed out by the deploy that introduces this.
  it('carries a session stored under the old single key into its role slot', () => {
    localStorage.setItem('schoolium.auth.session', JSON.stringify(teacher));

    const tab = openTab();

    expect(tab.use((client) => client.getSession()?.user.role)).toBe('TEACHER');
    expect(localStorage.getItem('schoolium.auth.session')).toBeNull();
    expect(localStorage.getItem('schoolium.auth.session.teacher')).toBeTruthy();
  });

  it('ignores a stored value that is not a session', () => {
    localStorage.setItem('schoolium.auth.session', 'not json');
    localStorage.setItem('schoolium.auth.session.teacher', '{"user":{}}');
    const tab = openTab();
    expect(tab.use((client) => client.getSession())).toBeNull();
    expect(tab.use((client) => client.slots())).toEqual([]);
  });
});
