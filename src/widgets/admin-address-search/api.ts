import { adminApiClient, API_ENDPOINTS } from "@/shared/api";
import type { Suggestion } from "@/features/address-search";

export const names = { yandex: "Яндекс", photon: "Photon (OpenStreetMap)", dadata: "DaData" };
export const channels = { website: "Сайт магазина", admin: "Админка" };
export type Provider = keyof typeof names;
export type Channel = keyof typeof channels;
export const providers = Object.keys(names) as Provider[];
export const sections = Object.keys(channels) as Channel[];
export type Route = { primary: Provider; automatic: boolean; first: Provider | null; second: Provider | null };
export type Preferences = Record<Channel, Route>;
export type Status = "ok" | "hint" | "filtered" | "empty" | "unconfigured" | "timeout" | "error" | "limit";
type State = {
  configured: boolean;
  status: Status | null;
  checked_at: string | null;
  elapsed_ms: number | null;
  requests: number;
  measured: number;
  successful: number;
  rejected: number;
  average_ms: number;
};
type Usage = {
  searches: number;
  hits: number[];
  attempts: number[];
  misses: number;
  average_ms: number;
  reasons: Record<string, number>;
};
type DailyUsage = {
  day: string;
  requests: Partial<Record<Provider, number>>;
  dadata_used: number | null;
  dadata_remaining: number | null;
  synced_at: string | null;
};
export type Overview = {
  preferences: Preferences;
  providers: Record<Provider, State>;
  channels: Record<Channel, Usage>;
  daily: DailyUsage[];
  quota_status: "unconfigured" | "error" | "ok" | "pending";
};
export type Change = {
  id: number;
  login: string;
  created_at: string;
  current: Preferences;
  previous: Preferences | null;
};
type Candidate = { title: string; decision: "accepted" | "hint" | "rejected"; reason: string };
export type Check = { candidates?: Candidate[]; provider: Provider; status: Status; items: Suggestion[]; elapsed_ms: number };
export type CheckQuery = { query: string; provider: Provider | null; kind: "city" | "address" };

const url = API_ENDPOINTS.ADMIN.ADDRESS_SEARCH;
export const getOverview = (days: number, token?: string, refreshQuota = false) =>
  adminApiClient.get<Overview>(url, { days, refresh_quota: refreshQuota }, token ? { Authorization: "Bearer " + token } : undefined);
export const savePreferences = (data: Preferences) => adminApiClient.patch<Preferences, Preferences>(url, data);
export const checkProviders = (data: CheckQuery) => adminApiClient.post<CheckQuery, Check[]>(url + "/check", data);
export const getHistory = (limit: number, before?: number) =>
  adminApiClient.get<Change[]>(url + "/history", { limit, before });

export type Review = Suggestion & {
  id: number; entrance: string; reason: string; attempts: number;
  deliveries: number; updated_date: string; verified: boolean;
};
export const getReviews = (verified: boolean, offset: number) =>
  adminApiClient.get<Review[]>(url + "/reviews", { verified, offset });
export const verifyPoint = (review: Review, point: Suggestion) =>
  adminApiClient.patch<Pick<Review, "latitude" | "longitude" | "updated_date">, Review>(
    url + "/reviews/" + review.id,
    { updated_date: review.updated_date, latitude: point.latitude, longitude: point.longitude },
  );
