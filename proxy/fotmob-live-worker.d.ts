export const TTL: { live: number; soon: number; idle: number; other: number; blocked: number; maxStale: number };
export const dates: (now: number) => string[];
export const ymd: (ms: number) => string;
export const url: (d: string) => string;
export interface Ev { id: string; l: string; h: string; a: string; hs: number | null; as: number | null; st: 'pre' | 'in' | 'post'; utc: string; x: boolean; min?: string }
export function normalize(raw: unknown): Ev[];
export function ttlFor(events: { st: string; x: boolean; utc: string }[], isToday: boolean, now: number, liveTtl?: number): number;
declare const worker: { fetch(request: Request, env: Record<string, string | undefined>, ctx?: unknown, deps?: object): Promise<Response> };
export default worker;
