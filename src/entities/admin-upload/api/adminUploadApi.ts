import { adminApiClient, API_ENDPOINTS } from "@/shared/api";
import type {
  AdminUploadDeleteResponse,
  AdminUploadFileResponse,
  AdminUploadListResponse,
  AdminUploadEntityType,
  AdminUploadImageRequest,
} from "../types";

export const adminUploadApi = {
  getList: (
    params: {
      page: number;
      limit: number;
      entity_type?: AdminUploadEntityType | undefined;
      q?: string | undefined;
      kind?: "image" | "video" | undefined;
    },
    accessToken?: string | null,
    signal?: AbortSignal,
  ): Promise<AdminUploadListResponse> =>
    adminApiClient.get(API_ENDPOINTS.ADMIN.UPLOADS, params, getAuthHeaders(accessToken), signal),

  uploadImage: async (
    data: AdminUploadImageRequest,
    accessToken?: string | null,
  ): Promise<AdminUploadFileResponse> => {
    const formData = new FormData();
    formData.set("file", data.file);

    if (data.entity_type) {
      formData.set("entity_type", data.entity_type);
    }

    return adminApiClient.postForm<AdminUploadFileResponse>(
      API_ENDPOINTS.ADMIN.UPLOAD_IMAGE,
      formData,
      getAuthHeaders(accessToken),
    );
  },

  uploadStoryVideo: (file: File, accessToken: string): Promise<AdminUploadFileResponse> => {
    const data = new FormData();
    data.set("file", file);
    return adminApiClient.postForm<AdminUploadFileResponse>(
      API_ENDPOINTS.ADMIN.UPLOAD_STORY_VIDEO,
      data,
      getAuthHeaders(accessToken),
    );
  },

  getById: async (
    fileId: number,
    accessToken?: string | null,
  ): Promise<AdminUploadFileResponse> => {
    return adminApiClient.get<AdminUploadFileResponse>(
      API_ENDPOINTS.UPLOAD.BY_ID(fileId),
      undefined,
      getAuthHeaders(accessToken),
    );
  },

  deleteById: async (
    fileId: number,
    accessToken?: string | null,
    confirmCampaignImage = false,
  ): Promise<AdminUploadDeleteResponse> => {
    return adminApiClient.delete<AdminUploadDeleteResponse>(
      API_ENDPOINTS.ADMIN.UPLOAD_BY_ID(fileId) + (confirmCampaignImage ? "?confirm_campaign_image=true" : ""),
      getAuthHeaders(accessToken),
    );
  },
};

const getAuthHeaders = (accessToken?: string | null): HeadersInit | undefined => {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
};
