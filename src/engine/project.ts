// What a reel is made of, after the user's edits. The engine knows nothing about exports.
import type { Mode } from '../timeline/geo';
import type { LL } from './math';

export type Stop = { id: string; name: string; sub: string; lat: number; lon: number };
export type ReelLeg = { trip: number; tripId: string; from: string; to: string; mode: Mode; km: number; date: string; path: LL[] | null };
export type Project = { title: [string, string]; home: string; stops: Record<string, Stop>; legs: ReelLeg[] };
