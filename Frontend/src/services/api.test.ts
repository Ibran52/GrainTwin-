import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { describe, expect, it } from "vitest";
import { api, ApiError, normalizeApiError } from "./api";

const requestConfig: InternalAxiosRequestConfig = {
  headers: new AxiosHeaders(),
};

function responseError(status: number, error?: unknown): AxiosError<{ error?: unknown }> {
  return new AxiosError("Request failed", "ERR_BAD_REQUEST", requestConfig, undefined, {
    status,
    statusText: "Request failed",
    headers: new AxiosHeaders(),
    config: requestConfig,
    data: { error },
  });
}

describe("normalizeApiError", () => {
  it("uses backend field messages from a validation response", () => {
    const result = normalizeApiError(responseError(422, {
      formErrors: [],
      fieldErrors: { email: ["Enter a valid email address"] },
    }));

    expect(result).toBeInstanceOf(ApiError);
    expect(result).toMatchObject({
      message: "Enter a valid email address",
      status: 422,
      code: "ERR_BAD_REQUEST",
    });

  });

  it("provides a status-aware message for an otherwise empty response", () => {
    expect(normalizeApiError(responseError(403)).message)
      .toBe("Request failed (403).");
  });

  it("preserves ordinary errors and identifies a network failure", () => {
    expect(normalizeApiError(new Error("invalid input")).message).toBe("invalid input");
    expect(normalizeApiError(new AxiosError("Network Error", "ERR_NETWORK", requestConfig)).message)
      .toBe("The backend is unavailable. Check your connection and try again.");
  });
});

describe("public API requests", () => {
  it("does not attach a bearer token even if an old session token remains in storage", async () => {
    window.sessionStorage.setItem("graintwin_token", "stale-token");
    const response = await api.get("/health", {
      adapter: async (config) => ({
        config,
        data: {},
        headers: new AxiosHeaders(),
        status: 200,
        statusText: "OK",
      }),
    });
    expect(response.config.headers.Authorization).toBeUndefined();
    window.sessionStorage.removeItem("graintwin_token");
  });
});
