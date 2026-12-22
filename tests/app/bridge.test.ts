import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { call, isServiceError, loginWith, ServiceError, setTransport } from "../../app/src/platform/bridge";
import { storage } from "../../app/src/platform/storage";

type Sent = { method: string; params: Record<string, unknown> };

beforeEach(() => localStorage.clear());
afterEach(() => {
  setTransport(null);
  vi.useRealTimers();
});

function script(replies: Array<(s: Sent) => unknown>): Sent[] {
  const sent: Sent[] = [];
  setTransport((method, params) => {
    const s = { method, params };
    sent.push(s);
    const r = replies[Math.min(sent.length - 1, replies.length - 1)];
    return Promise.resolve(r(s) as never);
  });
  return sent;
}

describe("call", () => {
  it("injects the stored session and the user agent, returns data and saves the new session", async () => {
    storage.setSession({ cookies: [{ name: "a", value: "1", domain: "jut.su", path: "/" }], login: "d" });
    const sent = script([
      () => ({ ok: true, data: { loggedIn: true }, session: { cookies: [], login: "d" } }),
    ]);
    const home = await call("home", {});
    expect(home).toEqual({ loggedIn: true });
    expect(sent[0].params.ua).toBe(navigator.userAgent);
    expect((sent[0].params.session as { login: string }).login).toBe("d");
    expect(storage.getSession()).toEqual({ cookies: [], login: "d" });
  });

  it("an explicit ua / session wins", async () => {
    storage.setSession({ cookies: [], login: "stored" });
    const sent = script([() => ({ ok: true, data: {} })]);
    await call("home", { ua: "X", session: { cookies: [], login: "explicit" } });
    expect(sent[0].params.ua).toBe("X");
    expect((sent[0].params.session as { login: string }).login).toBe("explicit");
  });

  it("rejects with ServiceError(code, message)", async () => {
    script([() => ({ ok: false, code: "cloudflare", message: "challenge" })]);
    const err = await call("home", {}).catch((e) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect(isServiceError(err)).toBe(true);
    expect(err.code).toBe("cloudflare");
    expect(err.message).toBe("challenge");
  });

  it("a bus error (returnValue false) becomes internal", async () => {
    script([() => ({ returnValue: false, errorText: "Service does not exist" })]);
    const err = await call("home", {}).catch((e) => e);
    expect(err.code).toBe("internal");
    expect(err.message).toContain("does not exist");
  });

  it("saves the session of an error reply too", async () => {
    script([() => ({ ok: false, code: "auth_failed", message: "x", session: { cookies: [] } })]);
    await call("home", {}).catch(() => undefined);
    expect(storage.getSession()).toEqual({ cookies: [] });
  });

  it("times out after 30 s as `network`", async () => {
    vi.useFakeTimers();
    // the real transports own the timer; emulate a hung transport guarded the same way
    setTransport(
      () =>
        new Promise((_res, rej) => {
          setTimeout(() => rej(new ServiceError("network", "timeout")), 30000);
        }),
    );
    const p = call("home", {}).catch((e) => e);
    vi.advanceTimersByTime(30001);
    const err = await p;
    expect(err.code).toBe("network");
  });
});

describe("silent re-login", () => {
  it("login_required + stored credentials: logs in once and retries once", async () => {
    storage.setCred({ login: "d", password: "pw" });
    const sent = script([
      () => ({ ok: false, code: "login_required", message: "" }),
      () => ({
        ok: true,
        data: { login: "d" },
        session: { cookies: [{ name: "c", value: "2", domain: "jut.su", path: "/" }] },
      }),
      () => ({ ok: true, data: { loggedIn: true } }),
    ]);
    const r = await call("home", {});
    expect(r).toEqual({ loggedIn: true });
    expect(sent.map((s) => s.method)).toEqual(["home", "login", "home"]);
    expect(sent[1].params).toMatchObject({ login: "d", password: "pw" });
    expect((sent[2].params.session as { login: string; cookies: unknown[] }).login).toBe("d");
    expect((sent[2].params.session as { cookies: unknown[] }).cookies.length).toBe(1);
  });

  it("no retry loop: a second login_required is returned to the caller", async () => {
    storage.setCred({ login: "d", password: "pw" });
    const sent = script([
      () => ({ ok: false, code: "login_required", message: "" }),
      () => ({ ok: true, data: { login: "d" } }),
      () => ({ ok: false, code: "login_required", message: "" }),
    ]);
    const err = await call("home", {}).catch((e) => e);
    expect(err.code).toBe("login_required");
    expect(sent.length).toBe(3);
  });

  it("without stored credentials, login_required goes straight to the caller", async () => {
    const sent = script([() => ({ ok: false, code: "login_required", message: "" })]);
    const err = await call("home", {}).catch((e) => e);
    expect(err.code).toBe("login_required");
    expect(sent.length).toBe(1);
  });

  it("failed re-login: the original login_required is reported", async () => {
    storage.setCred({ login: "d", password: "pw" });
    script([
      () => ({ ok: false, code: "login_required", message: "" }),
      () => ({ ok: false, code: "auth_failed", message: "" }),
    ]);
    const err = await call("home", {}).catch((e) => e);
    expect(err.code).toBe("login_required");
  });

  it("concurrent calls share one login", async () => {
    storage.setCred({ login: "d", password: "pw" });
    let logins = 0;
    setTransport((method) => {
      if (method === "login") {
        logins++;
        return Promise.resolve({ ok: true, data: { login: "d" }, session: { cookies: [] } } as never);
      }
      const hasSession = !!storage.getSession();
      return Promise.resolve(
        (hasSession ? { ok: true, data: {} } : { ok: false, code: "login_required", message: "" }) as never,
      );
    });
    await Promise.all([call("home", {}), call("home", {}), call("home", {})]);
    expect(logins).toBe(1);
  });
});

describe("loginWith", () => {
  it("stores the login name with the cookies and leaves anonymous mode", async () => {
    storage.setAnon(true);
    script([
      () => ({
        ok: true,
        data: { login: "viewer" },
        session: { cookies: [{ name: "dle_user_id", value: "1", domain: "jut.su", path: "/" }] },
      }),
    ]);
    await loginWith("viewer", "pw");
    expect(storage.getSession()?.login).toBe("viewer");
    expect(storage.getSession()?.cookies.length).toBe(1);
    expect(storage.getAnon()).toBe(false);
  });
});

describe("session safety", () => {
  it("a failed login reply never stores its session", async () => {
    script([
      () => ({ ok: false, code: "auth_failed", message: "x", session: { cookies: [], login: "evil" } }),
    ]);
    await call("login", { login: "a", password: "b", session: { cookies: [] } }).catch(() => undefined);
    expect(storage.getSession()).toBeNull();
  });

  it("a reply in flight when the user signs out does not write the old session back", async () => {
    storage.setSession({ cookies: [], login: "d" });
    let release: (r: unknown) => void = () => undefined;
    setTransport(() => new Promise((res) => (release = res as (r: unknown) => void)));
    const p = call("home", {}).catch(() => undefined);
    storage.clearAll();
    release({ ok: true, data: {}, session: { cookies: [], login: "d" } });
    await p;
    expect(storage.getSession()).toBeNull();
    expect(storage.generation()).toBeGreaterThan(0);
    // calls started after the sign-out store normally
    script([() => ({ ok: true, data: {}, session: { cookies: [], login: "e" } })]);
    await call("home", {});
    expect(storage.getSession()?.login).toBe("e");
  });
});

describe("call timeouts (real http transport)", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const hang = () => {
    globalThis.fetch = (() => new Promise(() => undefined)) as unknown as typeof fetch;
  };

  it("progress waits 90 s, markEnded (two site requests) 150 s, others 30 s", async () => {
    vi.useFakeTimers();
    hang();
    let progressDone = false;
    let endDone = false;
    let homeErr: unknown = null;
    const pr = call("progress", {} as never).catch(() => {
      progressDone = true;
    });
    const en = call("markEnded", {} as never).catch(() => {
      endDone = true;
    });
    const hm = call("home", {}).catch((e) => {
      homeErr = e;
    });
    await vi.advanceTimersByTimeAsync(30001);
    await hm;
    expect((homeErr as ServiceError).code).toBe("network");
    expect(progressDone).toBe(false);
    await vi.advanceTimersByTimeAsync(60001);
    await pr;
    expect(progressDone).toBe(true);
    expect(endDone).toBe(false);
    await vi.advanceTimersByTimeAsync(60001);
    await en;
    expect(endDone).toBe(true);
  });
});
