import { describe, it, expect } from 'vitest';
import { resolveEnv, resolveBaseUrl } from './config.js';

describe('resolveEnv', () => {
  it('defaults to prod', () => {
    expect(resolveEnv([], {})).toBe('prod');
  });

  it('selects dev when --dev is passed', () => {
    expect(resolveEnv(['node', 'server', '--dev'], {})).toBe('dev');
  });

  it('selects dev when NEXUS_ENV=dev', () => {
    expect(resolveEnv([], { NEXUS_ENV: 'dev' })).toBe('dev');
  });

  it('ignores NEXUS_ENV values other than dev', () => {
    expect(resolveEnv([], { NEXUS_ENV: 'staging' })).toBe('prod');
  });
});

describe('resolveBaseUrl', () => {
  it('maps prod to api.westyx.dev (= CLI endpoint.go)', () => {
    expect(resolveBaseUrl('prod', {})).toBe('https://api.westyx.dev');
  });

  it('maps dev to api.westyx.cloud', () => {
    expect(resolveBaseUrl('dev', {})).toBe('https://api.westyx.cloud');
  });

  it('NEXUS_BASE_URL overrides the built-in host', () => {
    expect(resolveBaseUrl('prod', { NEXUS_BASE_URL: 'http://localhost:8080' })).toBe('http://localhost:8080');
  });

  it('strips a trailing slash from the override', () => {
    expect(resolveBaseUrl('dev', { NEXUS_BASE_URL: 'https://api.example.com/' })).toBe('https://api.example.com');
  });
});
