'use strict';

const { identity } = require('../helpers/dbGuard');
const { buildPoolConfig } = require('../../src/repo/pool');

describe('test database guard', () => {
  test('the same database written differently is detected', () => {
    expect(identity('postgresql://u:p@db.abc.supabase.co:5432/postgres')).toBe(
      identity('postgres://u:other@DB.abc.supabase.co/postgres?sslmode=require')
    );
  });

  test('two Supabase projects behind the same pooler host are different', () => {
    const host = 'aws-0-ap-south-1.pooler.supabase.com:5432/postgres';
    expect(identity(`postgresql://postgres.projA:p@${host}`)).not.toBe(identity(`postgresql://postgres.projB:p@${host}`));
  });
});

describe('pool config', () => {
  test('SSL is on, max 5 connections, and sslmode is stripped so it cannot override ssl', () => {
    const cfg = buildPoolConfig('postgresql://u:p@db.abc.supabase.co:5432/postgres?sslmode=require');
    expect(cfg.max).toBe(5);
    expect(cfg.ssl).toEqual({ rejectUnauthorized: false });
    expect(cfg.connectionString).not.toMatch(/sslmode/);
  });

  test('sslmode=disable is an explicit local-only opt-out', () => {
    expect(buildPoolConfig('postgresql://u:p@localhost:5432/db?sslmode=disable').ssl).toBe(false);
  });

  test('a missing URL fails loudly', () => {
    expect(() => buildPoolConfig('')).toThrow(/database URL is required/);
  });
});
