// Sign-in, password reset by an administrator and changing your own password, through the
// real login action, session cookie and guard (only the cookie jar and headers are faked).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { ForbiddenError, getAccount, getActor, requireActor } from "@/server/auth/guard";
import { changeOwnPassword, generateTemporaryPassword, resetUserPassword } from "@/server/modules/users/passwords";
import { createUser } from "@/server/modules/users/service";
import { homeFor } from "@/domain/permissions";
import { asActor, makeMerchant, makeUser, resetDb } from "../helpers";

/** One browser: its cookies. `use(browser)` switches which one makes the next request. */
type Browser = Map<string, string>;
let jar: Browser = new Map();
const use = (b: Browser) => void (jar = b);
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
const { login, logout } = await import("@/app/(auth)/actions");
const { changePasswordAction } = await import("@/app/account/password/actions");
const { setUserActiveAction } = await import("@/app/(app)/employees/actions");
const { GET: exportReport } = await import("@/app/(app)/reports/export/route");

const PW = "original-password-1";
const NEW = "my-own-password-2";

async function person(role: Role) {
  const u = await makeUser(role, role === "MERCHANT" ? (await makeMerchant()).id : undefined);
  await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(PW) } });
  return asActor(u);
}
/** Signs in with the form; returns where it redirected, or the error shown. */
async function signIn(email: string, password: string, next?: string) {
  const f = new FormData();
  f.set("email", email);
  f.set("password", password);
  if (next) f.set("next", next);
  try {
    return (await login({}, f)).error;
  } catch (e) {
    return (e as Error).message;
  }
}
const reset = async (by: Parameters<typeof resetUserPassword>[0], id: string) => {
  const r = await resetUserPassword(by, id);
  if (!r.ok) throw new Error(r.error);
  return r.password;
};

beforeEach(async () => {
  await resetDb();
  use(new Map());
});

describe("Sign-in", () => {
  it("opens the role's home, refuses a wrong password, ignores off-site redirects, and signs out", async () => {
    const u = await person("DATA_ENTRY");
    expect(await signIn(u.email, "wrong-password")).toBe("Incorrect email or password.");
    expect(await signIn("nobody@test.local", PW)).toBe("Incorrect email or password.");
    expect(await getActor()).toBeNull();
    expect(await signIn(u.email, PW, "//evil.example")).toBe(`REDIRECT ${homeFor("DATA_ENTRY")}`);
    expect(await getActor()).toMatchObject({ id: u.id, role: "DATA_ENTRY" });
    await expect(logout()).rejects.toThrow("REDIRECT /login");
    expect(await getActor()).toBeNull();
    expect(await db.session.count()).toBe(0);
  });

  it("refuses a deactivated account and an expired session", async () => {
    const u = await person("WAREHOUSE");
    await signIn(u.email, PW);
    await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await getActor()).toBeNull();
    await db.user.update({ where: { id: u.id }, data: { isActive: false } });
    expect(await signIn(u.email, PW)).toBe("This account is deactivated.");
  });
});

describe("Password reset by an administrator", () => {
  it("signs the person out, replaces the old password, and allows nothing until they choose their own", async () => {
    const admin = await person("SUPER_ADMIN");
    const u = await person("OPS_MANAGER");
    const phone: Browser = new Map();
    use(phone);
    await signIn(u.email, PW);
    const temp = await reset(admin, u.id);
    expect(await getActor()).toBeNull(); // the phone was signed out
    expect(await signIn(u.email, PW)).toBe("Incorrect email or password.");
    expect(await signIn(u.email, temp, "/employees")).toBe("REDIRECT /account/password");

    // Signed in, but every page, server action and download is closed.
    expect(await getAccount()).toMatchObject({ mustChangePassword: true });
    expect(await getActor()).toBeNull();
    await expect(requireActor()).rejects.toThrow("REDIRECT /account/password");
    await expect(setUserActiveAction(admin.id, false)).rejects.toThrow("Not signed in");
    expect((await exportReport({ nextUrl: new URL("http://localhost/reports/export?report=x") } as never)).status).toBe(403);

    expect(await changePasswordAction({ current: temp, next: NEW, confirm: NEW })).toEqual({ ok: true });
    expect(await getActor()).toMatchObject({ id: u.id });
    use(new Map());
    expect(await signIn(u.email, temp)).toBe("Incorrect email or password.");
    expect(await signIn(u.email, NEW)).toBe(`REDIRECT ${homeFor("OPS_MANAGER")}`);
  });

  it("also unlocks someone who was blocked by too many wrong attempts", async () => {
    const admin = await person("SUPER_ADMIN");
    const u = await person("DRIVER");
    for (let i = 0; i < 8; i++) await signIn(u.email, "wrong-password");
    expect(await signIn(u.email, PW)).toMatch(/^Too many attempts/);
    expect(await signIn(u.email, await reset(admin, u.id))).toBe("REDIRECT /account/password");
  });

  it.each(["DATA_ENTRY", "PICKUP", "WAREHOUSE", "DRIVER", "ACCOUNTANT", "MERCHANT"] as const)("%s cannot reset passwords", async (role) => {
    const actor = await person(role);
    const other = await person("DATA_ENTRY");
    await expect(resetUserPassword(actor, other.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await verifyPassword((await db.user.findUniqueOrThrow({ where: { id: other.id } })).passwordHash, PW)).toBe(true);
  });

  it("an Ops Manager can reset staff but not a Super Admin; nobody resets themselves", async () => {
    const admin = await person("SUPER_ADMIN");
    const ops = await person("OPS_MANAGER");
    expect(await resetUserPassword(ops, (await person("PICKUP")).id)).toMatchObject({ ok: true });
    expect(await resetUserPassword(ops, admin.id)).toMatchObject({ ok: false, error: "Only a Super Admin can reset a Super Admin's password" });
    expect(await resetUserPassword(admin, admin.id)).toMatchObject({ ok: false });
    expect(await resetUserPassword(admin, "missing")).toMatchObject({ ok: false, error: "User not found" });
  });

  it("is audited without the password, and temporary passwords are random", async () => {
    const admin = await person("SUPER_ADMIN");
    const u = await person("DRIVER");
    const temp = await reset(admin, u.id);
    const logs = await db.auditLog.findMany({ where: { action: "user.password_reset", entityId: u.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.actorId).toBe(admin.id);
    expect(JSON.stringify(logs)).not.toContain(temp);
    expect(new Set(Array.from({ length: 200 }, generateTemporaryPassword)).size).toBe(200);
    expect(temp).toMatch(/^([a-zA-Z2-9]{4}-){3}[a-zA-Z2-9]{4}$/);
  });

  it("a new user's first password is temporary too", async () => {
    const admin = await person("SUPER_ADMIN");
    await createUser(admin, { name: "New Person", email: "new@test.local", role: "WAREHOUSE", password: "given-by-admin-1" });
    expect(await signIn("new@test.local", "given-by-admin-1")).toBe("REDIRECT /account/password");
  });
});

describe("Changing your own password", () => {
  it.each(["SUPER_ADMIN", "DRIVER", "MERCHANT"] as const)("%s: this device stays signed in, the others are signed out", async (role) => {
    const u = await person(role);
    const [here, other]: Browser[] = [new Map(), new Map()];
    use(other!);
    await signIn(u.email, PW);
    use(here!);
    await signIn(u.email, PW);
    expect(await changePasswordAction({ current: PW, next: NEW, confirm: NEW })).toEqual({ ok: true });
    expect(await getActor()).toMatchObject({ id: u.id });
    use(other!);
    expect(await getActor()).toBeNull();
    expect(await db.auditLog.count({ where: { action: "user.password_change", entityId: u.id } })).toBe(1);
  });

  it("refuses a wrong current password, short, unchanged or mismatched ones, and limits guessing", async () => {
    const u = await person("ACCOUNTANT");
    await signIn(u.email, PW);
    const attempt = (current: string, next: string, confirm = next) => changePasswordAction({ current, next, confirm });
    expect(await attempt(PW, "short")).toMatchObject({ ok: false, field: "next" });
    expect(await attempt(PW, PW)).toMatchObject({ ok: false, field: "next" });
    expect(await attempt(PW, NEW, "something-else")).toMatchObject({ ok: false, field: "confirm" });
    for (let i = 0; i < 8; i++) expect(await attempt("not-my-password", NEW)).toMatchObject({ ok: false, field: "current" });
    expect(await attempt(PW, NEW)).toMatchObject({ ok: false, error: expect.stringMatching(/^Too many attempts/) });
    expect(await verifyPassword((await db.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash, PW)).toBe(true);
  });

  it("needs a signed-in account, and never overrides a reset done at the same moment", async () => {
    await expect(changePasswordAction({ current: PW, next: NEW, confirm: NEW })).rejects.toThrow("REDIRECT /login");
    const admin = await person("SUPER_ADMIN");
    const u = await person("DRIVER");
    await signIn(u.email, PW);
    const account = (await getAccount())!;
    const [change] = await Promise.all([changeOwnPassword(account, { current: PW, next: NEW, confirm: NEW }), resetUserPassword(admin, u.id)]);
    const after = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    // Whichever order they ran in, the administrator's temporary password is what counts.
    expect(after.mustChangePassword).toBe(true);
    expect(await verifyPassword(after.passwordHash, NEW)).toBe(false);
    expect(typeof change.ok).toBe("boolean");
  });
});
