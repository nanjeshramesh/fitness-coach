import {
  HealthSampleBatch,
  KudosResponse,
  SelfReportRequest,
  SuggestionFeedbackRequest,
  SuggestionResultDto,
  UpdateGoalRequest,
  UserProfile,
} from '@fitness-coach/shared';
import { ENV } from '../config/env';

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export type TokenProvider = () => Promise<string | null>;

/**
 * Thin fetch wrapper: attaches the bearer token, JSON-encodes bodies, and
 * throws ApiError on non-2xx so callers can branch on `.status` (e.g. 401
 * to trigger a token refresh) without parsing response bodies themselves.
 */
export class ApiClient {
  constructor(
    private readonly getAccessToken: TokenProvider,
    private readonly baseUrl: string = ENV.API_BASE_URL,
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.getAccessToken();
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new ApiError(response.status, text || `Request failed with status ${response.status}`);
    }

    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }

  getMe(): Promise<UserProfile> {
    return this.request('GET', '/v1/me');
  }

  updateGoal(body: UpdateGoalRequest): Promise<UserProfile> {
    return this.request('PUT', '/v1/me/goal', body);
  }

  submitHealthSamples(body: HealthSampleBatch): Promise<{ stored: number; s3Key: string }> {
    return this.request('POST', '/v1/health-samples', body);
  }

  getHealthAggregates(days = 14): Promise<{ aggregates: unknown[] }> {
    return this.request('GET', `/v1/health-aggregates?days=${days}`);
  }

  submitSelfReport(body: SelfReportRequest): Promise<unknown> {
    return this.request('POST', '/v1/self-report', body);
  }

  getSuggestion(): Promise<SuggestionResultDto> {
    return this.request('GET', '/v1/suggestion');
  }

  submitSuggestionFeedback(body: SuggestionFeedbackRequest): Promise<unknown> {
    return this.request('POST', '/v1/suggestion/feedback', body);
  }

  getFeedbackHistory(): Promise<{ feedback: unknown[] }> {
    return this.request('GET', '/v1/feedback/history');
  }

  getKudos(includeHistory = false): Promise<KudosResponse> {
    return this.request('GET', `/v1/kudos${includeHistory ? '?history=true' : ''}`);
  }
}
