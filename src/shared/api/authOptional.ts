import { isApiErrorStatus } from "./client";

export const fallbackOnUnauthorized = async <TResponse>(
  accessToken: string | undefined,
  request: (token: string) => Promise<TResponse>,
  fallback: TResponse,
): Promise<TResponse> => {
  if (!accessToken) return fallback;

  try {
    return await request(accessToken);
  } catch (error) {
    if (isApiErrorStatus(error, 401)) {
      return fallback;
    }

    throw error;
  }
};
