import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewYearSeason, NEW_YEAR_BRAND_SNOWFLAKES } from './seasonalTheme';

test('isNewYearSeason activates strictly from Dec 20 through Jan 10 every year', () => {
  assert.equal(isNewYearSeason(new Date(2026, 11, 19, 23, 59)), false); // Dec 19
  assert.equal(isNewYearSeason(new Date(2026, 11, 20, 0, 0)), true);    // Dec 20
  assert.equal(isNewYearSeason(new Date(2026, 11, 31, 12, 0)), true);   // Dec 31
  assert.equal(isNewYearSeason(new Date(2027, 0, 1, 0, 1)), true);      // Jan 1
  assert.equal(isNewYearSeason(new Date(2027, 0, 10, 23, 59)), true);   // Jan 10
  assert.equal(isNewYearSeason(new Date(2027, 0, 11, 0, 0)), false);    // Jan 11
  assert.equal(isNewYearSeason(new Date(2027, 6, 15, 12, 0)), false);   // Jul 15
  assert.equal(isNewYearSeason(new Date(2030, 11, 25, 10, 0)), true);   // Dec 25 future year
  assert.equal(isNewYearSeason(new Date(Number.NaN)), false);
});

test('NEW_YEAR_BRAND_SNOWFLAKES provides deterministic snowflake specs matching CSS indices', () => {
  assert.equal(NEW_YEAR_BRAND_SNOWFLAKES.length, 12);
  NEW_YEAR_BRAND_SNOWFLAKES.forEach((flake, idx) => {
    assert.equal(flake.id, idx + 1);
    assert.ok(flake.leftPct > 0 && flake.leftPct < 100);
    assert.ok(flake.durationSec > 0);
  });
});
