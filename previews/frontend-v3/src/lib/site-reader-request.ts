const readerSessionCookie = "sansphase_reader_session";
const sessionCookies = new Set([readerSessionCookie, "sansphase_author_session"]);

function selectCookies(incomingCookie: string | null, allowed: ReadonlySet<string>) {
  return incomingCookie?.split(";").map((part) => part.trim()).filter((part) => {
    const separator = part.indexOf("=");
    return separator > 0 && allowed.has(part.slice(0, separator)) && /^[\w.~%-]+$/.test(part.slice(separator + 1));
  }).join("; ");
}

function requestSiteResource(url: URL, cookie: string | undefined, request: typeof fetch) {
  const headers = new Headers({ Accept: "application/json" });
  if (cookie) headers.set("Cookie", cookie);
  return request(url, {
    headers,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
}

/** Read only from the host configured by the application, with existing session cookies. */
export function readSiteContent(origin: string, query: URLSearchParams, incomingCookie: string | null, request = fetch): Promise<Response> {
  const url = new URL("/api/content", origin);
  url.search = query.toString();
  return requestSiteResource(url, selectCookies(incomingCookie, sessionCookies), request);
}

export async function readSiteReaderUid(origin: string, incomingCookie: string | null, request = fetch): Promise<string | null> {
  const cookie = selectCookies(incomingCookie, new Set([readerSessionCookie]));
  if (!cookie) return null;
  try {
    const response = await requestSiteResource(new URL("/api/reader/session", origin), cookie, request);
    if (!response.ok) return null;
    const reader: unknown = await response.json();
    return reader && typeof reader === "object" && "uid" in reader && typeof reader.uid === "string" &&
      /^\d{4,9}$/.test(reader.uid) && Number(reader.uid) > 0 ? reader.uid : null;
  } catch {
    return null;
  }
}
