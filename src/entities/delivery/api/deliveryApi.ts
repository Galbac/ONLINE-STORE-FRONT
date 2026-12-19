import { apiClient, API_ENDPOINTS } from "@/shared/api";
import type {
  DeliveryCalculateRequest,
  DeliveryCalculateResponse,
  DeliveryOptionsResponse,
  DeliveryTimeSlotsParams,
  DeliveryTimeSlotsResponse,
  PickupPointDetailResponse,
  PickupPointListParams,
  PickupPointListResponse,
} from "../types";

export const deliveryApi = {
  getOptions: async (): Promise<DeliveryOptionsResponse> => {
    return apiClient.get<DeliveryOptionsResponse>(API_ENDPOINTS.DELIVERY.OPTIONS, undefined, undefined, { cache: "no-store" });
  },

  calculate: async (data: DeliveryCalculateRequest): Promise<DeliveryCalculateResponse> => {
    return apiClient.post<DeliveryCalculateRequest, DeliveryCalculateResponse>(
      API_ENDPOINTS.DELIVERY.CALCULATE,
      data,
    );
  },

  getPickupPoints: async (params: PickupPointListParams = {}, signal?: AbortSignal): Promise<PickupPointListResponse> => {
    return apiClient.get<PickupPointListResponse>(
      API_ENDPOINTS.DELIVERY.PICKUP_POINTS, { ...params }, undefined, signal ? { signal } : undefined,
    );
  },

  getAllPickupPoints: async (
    params: Omit<PickupPointListParams, "limit" | "offset"> = {},
    signal?: AbortSignal,
  ): Promise<PickupPointListResponse> => {
    let page = await deliveryApi.getPickupPoints({ ...params, limit: 100, offset: 0 }, signal);
    const items = [...page.items];
    let offset = page.items.length;
    while (offset < page.total && page.items.length > 0) {
      page = await deliveryApi.getPickupPoints({ ...params, limit: 100, offset }, signal);
      items.push(...page.items);
      offset += page.items.length;
    }
    const uniqueItems = Array.from(new Map(items.map((item) => [item.id, item])).values());
    return { ...page, items: uniqueItems, total: page.total, limit: uniqueItems.length, offset: 0 };
  },

  getPickupPoint: async (pointId: number): Promise<PickupPointDetailResponse> => {
    return apiClient.get<PickupPointDetailResponse>(
      API_ENDPOINTS.DELIVERY.PICKUP_POINT_BY_ID(pointId),
    );
  },

  getTimeSlots: async (params: DeliveryTimeSlotsParams): Promise<DeliveryTimeSlotsResponse> => {
    return apiClient.get<DeliveryTimeSlotsResponse>(API_ENDPOINTS.DELIVERY.TIME_SLOTS, {
      ...params,
    });
  },
};
