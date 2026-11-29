import { volunteerErrorMessage } from "./apiResult";

const ENDPOINT = "/api/volunteer/operations";

export type PublicOperationsSession = {
  data: { session: { access_token: string } | null };
};

/**
 * The public group-operations page is signed in with the Supabase browser session.
 * The request has to carry that access token. The admin helper would ask the admin
 * BFF for a token instead, and a volunteer who is not staff would be told they are
 * signed out after they had just signed in.
 */
export async function fetchPublicVolunteerOperations<T>(
  command: object,
  options: {
    turnstileToken?: string;
    signal?: AbortSignal;
    readSession: () => Promise<PublicOperationsSession>;
    fetchImpl?: typeof fetch;
  },
): Promise<T> {
  const { data } = await options.readSession();
  const token = data.session?.access_token;
  if (!token) throw new Error(volunteerErrorMessage({}, 401));
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(ENDPOINT, {
    method: "POST",
    signal: options.signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      command,
      turnstileToken: options.turnstileToken || undefined,
    }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(volunteerErrorMessage(body, response.status));
  return body as T;
}
