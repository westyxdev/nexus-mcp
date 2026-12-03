import { describe, it, expect } from 'vitest';
import { NexusMcpError, messageForCode, toolErrorText, errorFromHttp } from './errors.js';

describe('messageForCode', () => {
  it('translates known backend error codes to clear messages', () => {
    expect(messageForCode('mcp_reveal_prod_forbidden')).toMatch(/production/i);
    expect(messageForCode('mcp_env_not_allowed')).toMatch(/environment/i);
    expect(messageForCode('mcp_write_not_allowed')).toMatch(/read-only/i);
    expect(messageForCode('not_found')).toMatch(/not found/i);
  });

  it('translates the per-call scope + client-side codes', () => {
    expect(messageForCode('mcp_project_required')).toMatch(/project/i);
    expect(messageForCode('mcp_not_member')).toMatch(/member/i);
    expect(messageForCode('mcp_disabled')).toMatch(/disabled/i);
    expect(messageForCode('not_authenticated')).toMatch(/nexus_login/i);
    expect(messageForCode('project_unresolved')).toMatch(/list_projects/i);
  });

  it('translates the four new mcp_create_* / mcp_delete_* codes', () => {
    expect(messageForCode('mcp_create_not_allowed')).toMatch(/grant/i);
    expect(messageForCode('mcp_create_prod_forbidden')).toMatch(/production/i);
    expect(messageForCode('mcp_delete_not_allowed')).toMatch(/personal dev env/i);
    expect(messageForCode('mcp_delete_prod_forbidden')).toMatch(/production/i);
  });

  it('translates runtime gate refusal codes (423, 429, 410, 402, 403 environment_disabled)', () => {
    expect(messageForCode('service_locked')).toMatch(/lockdown/i);
    expect(messageForCode('rate_limit_exceeded')).toMatch(/rate limit/i);
    expect(messageForCode('tenant_deleted')).toMatch(/deleted/i);
    expect(messageForCode('payment_required')).toMatch(/overdue invoice/i);
    expect(messageForCode('environment_disabled')).toMatch(/disabled/i);
  });

  it('falls back to the provided fallback for unknown codes', () => {
    expect(messageForCode('weird_code', 'raw message')).toBe('raw message');
  });

  it('falls back to a code-bearing message when no fallback is given', () => {
    expect(messageForCode('weird_code')).toBe('Nexus error: weird_code');
  });

  it('surfaces unmapped message-bearing codes (e.g. ab_testing add-on not active) as the raw fallback', () => {
    const rawMsg = 'ab_testing add-on not active';
    expect(messageForCode(rawMsg, rawMsg)).toBe(rawMsg);
  });
});

describe('toolErrorText', () => {
  it('translates a NexusMcpError by its code', () => {
    const err = new NexusMcpError(403, 'mcp_reveal_prod_forbidden', 'mcp_reveal_prod_forbidden');
    expect(toolErrorText(err)).toMatch(/production/i);
  });

  it('includes Retry-After seconds in rate_limit_exceeded tool error text when present', () => {
    const withRetry = new NexusMcpError(429, 'rate_limit_exceeded', 'rate_limit_exceeded', 17);
    expect(toolErrorText(withRetry)).toBe('MCP rate limit exceeded for this key. Retry after 17s.');
    const withoutRetry = new NexusMcpError(429, 'rate_limit_exceeded', 'rate_limit_exceeded');
    expect(toolErrorText(withoutRetry)).toBe('MCP rate limit exceeded for this key. Wait before retrying.');
  });

  it('uses the raw message for a plain Error', () => {
    expect(toolErrorText(new Error('boom'))).toBe('boom');
  });

  it('stringifies non-Error throwables', () => {
    expect(toolErrorText('nope')).toBe('nope');
  });

  it('serializes a non-Error object without the [object Object] trap', () => {
    expect(toolErrorText({ a: 1 })).toBe('{"a":1}');
  });
});

describe('errorFromHttp', () => {
  it('extracts the backend error code from the JSON body', () => {
    const e = errorFromHttp(403, 'Forbidden', JSON.stringify({ error: 'mcp_not_member' }));
    expect(e).toBeInstanceOf(NexusMcpError);
    expect(e.code).toBe('mcp_not_member');
    expect(e.httpStatus).toBe(403);
  });

  it('falls back to http_<status> + raw text on a non-JSON body', () => {
    const e = errorFromHttp(500, 'Server Error', 'boom');
    expect(e.code).toBe('http_500');
    expect(e.message).toBe('boom');
  });

  it('normalizes 402 billing prose body to payment_required while preserving message', () => {
    const e = errorFromHttp(
      402,
      'Payment Required',
      JSON.stringify({ error: 'tenant has overdue invoices; service access suspended', blocked_at: '2026-11-01T00:00:00Z' }),
    );
    expect(e.httpStatus).toBe(402);
    expect(e.code).toBe('payment_required');
    expect(e.message).toBe('tenant has overdue invoices; service access suspended');
    expect(toolErrorText(e)).toMatch(/overdue invoice/i);
  });

  it('parses integer Retry-After headers and ignores malformed values', () => {
    const valid = errorFromHttp(429, 'Too Many Requests', JSON.stringify({ error: 'rate_limit_exceeded' }), '42');
    expect(valid.code).toBe('rate_limit_exceeded');
    expect(valid.retryAfterSeconds).toBe(42);

    const malformed = errorFromHttp(429, 'Too Many Requests', '', 'Wed, 21 Oct 2026 07:28:00 GMT');
    expect(malformed.code).toBe('rate_limit_exceeded');
    expect(malformed.retryAfterSeconds).toBeUndefined();

    expect(errorFromHttp(410, 'Gone', '').code).toBe('tenant_deleted');
    expect(errorFromHttp(423, 'Locked', '').code).toBe('service_locked');
  });

  it('maps cross_umbrella_flags_only and frontend_cannot_use_secrets to clear tool messages (#483)', () => {
    const cross = errorFromHttp(400, 'Bad Request', JSON.stringify({ error: 'cross_umbrella_flags_only' }));
    expect(toolErrorText(cross)).toMatch(/feature flags only/i);

    const fe = errorFromHttp(400, 'Bad Request', JSON.stringify({ error: 'frontend_cannot_use_secrets' }));
    expect(toolErrorText(fe)).toMatch(/frontend services cannot store secrets/i);
  });
});
