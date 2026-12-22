/** 这些错误通常可以通过调整 API 设置解决，界面上给出「去设置」入口 */
const API_SETTINGS_ERROR_CODES = new Set([
  'api_key_missing',
  'invalid_api_key',
  'permission_denied',
  'model_or_endpoint_not_found',
  'bad_request',
  'connection_error',
  'timeout',
]);

export function needsApiSettings(code?: string): boolean {
  return Boolean(code && API_SETTINGS_ERROR_CODES.has(code));
}
