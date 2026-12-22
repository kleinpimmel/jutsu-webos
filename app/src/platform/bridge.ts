// Service bridge: Luna (PalmServiceBridge) on the TV, `POST /api/<method>` in the desktop dev server.
import { SERVICE_ID } from "../../../shared/api";
import type { MethodName, Params, Result } from "../../../shared/api";
import type { ErrorCode, Session } from "../../../shared/types";
import { isDev, isWebOS, queryFlag } from "./env";
import { fakeTransport } from "./fake";
import { storage } from "./storage";

export const CALL_TIMEOUT_MS = 30000;
/** progress saves and manual marking: the service may retry the site for up to ~63 s before it answers */
export const LONG_CALL_TIMEOUT_MS = 90000;
/** the end of an episode is two site requests (its save, then the end mark), each retried for up to ~63 s */
export const END_CALL_TIMEOUT_MS = 150000;
const LONG_CALLS: string[] = ["progress", "markWatched"];

export function timeoutFor(method: string): number {
  if (method === "markEnded") return END_CALL_TIMEOUT_MS;
  return LONG_CALLS.indexOf(method) >= 0 ? LONG_CALL_TIMEOUT_MS : CALL_TIMEOUT_MS;
}

export class ServiceError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "ServiceError";
    // ES5-style subclassing of Error loses the prototype chain
    Object.setPrototypeOf(this, ServiceError.prototype);
  }
}

export function isServiceError(e: unknown): e is ServiceError {
  return !!e && typeof e === "object" && (e as ServiceError).name === "ServiceError";
}

/** One raw service reply (Luna adds returnValue). */
interface RawReply {
  returnValue?: boolean;
  ok?: boolean;
  data?: unknown;
  code?: ErrorCode;
  message?: string;
  session?: Session;
  errorText?: string;
  errorCode?: number;
}

type Transport = (method: string, params: Record<string, unknown>) => Promise<RawReply>;

function lunaTransport(method: string, params: Record<string, unknown>): Promise<RawReply> {
  return new Promise((resolve, reject) => {
    const Bridge = window.PalmServiceBridge;
    if (!Bridge) {
      reject(new ServiceError("internal", "no PalmServiceBridge"));
      return;
    }
    const bridge = new Bridge();
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try {
        bridge.cancel();
      } catch {
        /* ignore */
      }
      reject(new ServiceError("network", "timeout"));
    }, timeoutFor(method));
    bridge.onservicecallback = (msg: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(msg) as RawReply);
      } catch {
        reject(new ServiceError("internal", "bad reply from service"));
      }
    };
    bridge.call("luna://" + SERVICE_ID + "/" + method, JSON.stringify(params));
  });
}

function httpTransport(method: string, params: Record<string, unknown>): Promise<RawReply> {
  const req = fetch("/api/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  }).then(
    (r) => r.json() as Promise<RawReply>,
    () => {
      throw new ServiceError("network", "dev server unreachable");
    },
  );
  const timeout = new Promise<RawReply>((_res, rej) => {
    setTimeout(() => rej(new ServiceError("network", "timeout")), timeoutFor(method));
  });
  return Promise.race([req, timeout]);
}

let transportOverride: Transport | null = null;
/** tests and `?fake=1` */
export function setTransport(t: Transport | null): void {
  transportOverride = t;
}

function pickTransport(): Transport {
  if (transportOverride) return transportOverride;
  return isWebOS ? lunaTransport : httpTransport;
}

export function initBridge(): void {
  if (isDev && !isWebOS && queryFlag("fake")) {
    setTransport(fakeTransport); // tree-shaken from production builds (__DEV__ is false there)
  }
}

function toError(reply: RawReply): ServiceError {
  if (reply.returnValue === false && reply.ok === undefined) {
    return new ServiceError("internal", reply.errorText || "service error " + String(reply.errorCode));
  }
  return new ServiceError(reply.code || "internal", reply.message || "");
}

async function rawCall<M extends MethodName>(method: M, params: Params<M>): Promise<Result<M>> {
  const full: Record<string, unknown> = { ...(params as Record<string, unknown>) };
  if (!full.session) {
    const s = storage.getSession();
    if (s) full.session = s;
  }
  if (!full.ua) full.ua = navigator.userAgent;
  const gen = storage.generation();
  const reply = await pickTransport()(method, full);
  // a failed login never leaves a session behind; a reply that was in flight when the user signed out (clearAll bumps
  // the generation) must not write the old session back
  if (reply.session && storage.generation() === gen && (method !== "login" || reply.ok === true))
    storage.setSession(reply.session);
  if (reply.ok === true) return reply.data as Result<M>;
  throw toError(reply);
}

let relogin: Promise<boolean> | null = null;

/** Silent re-login with stored credentials; concurrent callers share one attempt. */
function silentLogin(): Promise<boolean> {
  const cred = storage.getCred();
  if (!cred) return Promise.resolve(false);
  if (!relogin) {
    const gen = storage.generation();
    relogin = rawCall("login", { login: cred.login, password: cred.password, session: { cookies: [] } }).then(
      (r) => {
        const s = storage.getSession();
        if (s && !s.login && storage.generation() === gen) storage.setSession({ ...s, login: r.login });
        relogin = null;
        return true;
      },
      () => {
        relogin = null;
        return false;
      },
    );
  }
  return relogin;
}

/** Call a service method. Rejects with ServiceError. `login_required` → one silent re-login + one retry. */
export async function call<M extends MethodName>(
  method: M,
  params: Params<M> = {} as Params<M>,
): Promise<Result<M>> {
  try {
    return await rawCall(method, params);
  } catch (e) {
    if (method !== "login" && isServiceError(e) && e.code === "login_required" && (await silentLogin())) {
      const retry: Record<string, unknown> = { ...(params as Record<string, unknown>) };
      delete retry.session; // the re-login produced a fresh stored session
      return rawCall(method, retry as Params<M>);
    }
    throw e;
  }
}

/** Login helper: stores the login name next to the cookies. */
export async function loginWith(login: string, password: string): Promise<void> {
  const gen = storage.generation();
  const r = await call("login", { login, password, session: { cookies: [] } });
  if (storage.generation() !== gen) return; // signed out meanwhile
  const s = storage.getSession();
  storage.setSession({ cookies: s ? s.cookies : [], login: r.login || login });
  storage.setAnon(false);
}

/** Luna subscription (keepAlive). Returns the unsubscribe function. Dev: no-op. */
export function subscribe(
  method: string,
  params: Record<string, unknown>,
  onReply: (reply: unknown) => void,
): () => void {
  if (!isWebOS || !window.PalmServiceBridge) return () => undefined;
  const bridge = new window.PalmServiceBridge();
  let active = true;
  bridge.onservicecallback = (msg: string) => {
    if (!active) return;
    try {
      onReply(JSON.parse(msg));
    } catch {
      /* ignore malformed */
    }
  };
  bridge.call("luna://" + SERVICE_ID + "/" + method, JSON.stringify({ ...params, subscribe: true }));
  return () => {
    active = false;
    try {
      bridge.cancel();
    } catch {
      /* ignore */
    }
  };
}
