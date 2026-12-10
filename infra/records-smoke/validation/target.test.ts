// Tests for the target helpers. Run: node --test infra/records-smoke/validation/target.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { psqlScript } from './target.ts';

test('psqlScript sends SQL on stdin, so a huge insert never hits the argument limit', () => {
  const sql = "insert into t values ('it''s $HOME `x`');";
  const script = psqlScript(sql, 'cd /x && ');
  assert.ok(script.startsWith('cd /x && docker compose exec -T postgres psql'));
  assert.ok(script.includes(`<<'VTT_SQL_END'\n${sql}\nVTT_SQL_END`));
  assert.ok(!script.split('\n')[0]!.includes('-c '), 'the SQL is not an argument');
});

test('psqlScript picks a delimiter the SQL does not contain', () => {
  const script = psqlScript('select 1;\nVTT_SQL_END\nselect 2;', '');
  assert.ok(script.endsWith('\nVTT_SQL_END_X'));
});
