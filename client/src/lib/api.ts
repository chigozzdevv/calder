// The static build calls the hosted API; the server build calls its own routes.
const base = (process.env.NEXT_PUBLIC_CALDER_API_URL ?? "").replace(/\/$/, "");

export const api = (path: string) => `${base}${path}`;
