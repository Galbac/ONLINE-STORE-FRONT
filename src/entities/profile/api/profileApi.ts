import { apiClient, API_ENDPOINTS } from "@/shared/api";
import type {
  AddressCreateRequest,
  AddressListResponse,
  AddressResponse,
  AddressUpdateRequest,
  ProfileMessageResponse,
  ProfileSummaryResponse,
} from "../types";

const getAuthHeaders = (accessToken?: string | null): HeadersInit | undefined => {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};

export const profileApi = {
  getSummary: async (accessToken?: string | null, signal?: AbortSignal): Promise<ProfileSummaryResponse> => {
    return apiClient.get<ProfileSummaryResponse>(
      API_ENDPOINTS.PROFILE.SUMMARY,
      undefined,
      getAuthHeaders(accessToken),
      signal ? { signal } : undefined,
    );
  },

  getAddresses: async (accessToken?: string | null, params?: { limit: number; offset: number }): Promise<AddressListResponse> => {
    return apiClient.get<AddressListResponse>(
      API_ENDPOINTS.PROFILE.ADDRESSES,
      params,
      getAuthHeaders(accessToken),
    );
  },

  getAllAddresses: async (accessToken?: string | null): Promise<AddressResponse[]> => {
    const first = await profileApi.getAddresses(accessToken);
    const items = [...first.items];
    let offset = items.length;
    while (offset < first.total) {
      const page = await profileApi.getAddresses(accessToken, { limit: 100, offset });
      if (!page.items.length) break;
      items.push(...page.items);
      offset += page.items.length;
    }
    return Array.from(new Map(items.map(item => [item.id, item])).values());
  },

  getEntrancePhoto: (addressId: number) =>
    apiClient.get<{ jpeg: string }>(`${API_ENDPOINTS.PROFILE.ADDRESS_BY_ID(addressId)}/entrance-photo`),

  createAddress: async (
    data: AddressCreateRequest,
    accessToken?: string | null,
  ): Promise<AddressResponse> => {
    return apiClient.post<AddressCreateRequest, AddressResponse>(
      API_ENDPOINTS.PROFILE.ADDRESSES,
      data,
      getAuthHeaders(accessToken),
    );
  },

  updateAddress: async (
    addressId: number,
    data: AddressUpdateRequest,
    accessToken?: string | null,
  ): Promise<AddressResponse> => {
    return apiClient.patch<AddressUpdateRequest, AddressResponse>(
      API_ENDPOINTS.PROFILE.ADDRESS_BY_ID(addressId),
      data,
      getAuthHeaders(accessToken),
    );
  },

  deleteAddress: async (
    addressId: number,
    accessToken?: string | null,
  ): Promise<ProfileMessageResponse> => {
    return apiClient.delete<ProfileMessageResponse>(
      API_ENDPOINTS.PROFILE.ADDRESS_BY_ID(addressId),
      undefined,
      getAuthHeaders(accessToken),
    );
  },
};
