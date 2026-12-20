import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMwaiGodotMigration, SAMPLE_MWAI_GODOT_CONFIG } from './migration';
import { SEED_MCP_SERVERS, SEED_PROJECTS, SEED_PROVIDERS, SEED_SLASH_COMMANDS } from '../data/seedData';

test('imports vendors, projects, mcp servers, and slash commands while skipping quest/sandbox', () => {
  const result = parseMwaiGodotMigration(SAMPLE_MWAI_GODOT_CONFIG, {
    providers: SEED_PROVIDERS,
    projects: SEED_PROJECTS,
    mcpServers: SEED_MCP_SERVERS,
    slashCommands: SEED_SLASH_COMMANDS,
  });

  assert.equal(result.report.providersImported, 2);
  assert.equal(result.report.projectsImported, 1);
  assert.equal(result.report.mcpImported, 1);
  assert.equal(result.report.slashImported, 1);
  assert.equal(result.report.warnings.length, 1);

  const importedLocal = result.providers.find((p) => p.name === 'Local llama-swap Workstation');
  assert.ok(importedLocal);
  assert.equal(importedLocal.isOnline, false);
  assert.equal(importedLocal.allowParallel, true);

  const importedCloud = result.providers.find((p) => p.name === 'F5AI Cloud');
  assert.ok(importedCloud);
  assert.equal(importedCloud.isOnline, true);
  assert.equal(importedCloud.apiKeyMasked, 'sk-f••••7766');
});

test('deduplicates already imported entries on second run', () => {
  const first = parseMwaiGodotMigration(SAMPLE_MWAI_GODOT_CONFIG, {
    providers: SEED_PROVIDERS,
    projects: SEED_PROJECTS,
    mcpServers: SEED_MCP_SERVERS,
    slashCommands: SEED_SLASH_COMMANDS,
  });
  const second = parseMwaiGodotMigration(SAMPLE_MWAI_GODOT_CONFIG, first);

  assert.equal(second.report.providersImported, 0);
  assert.equal(second.report.projectsImported, 0);
  assert.equal(second.report.mcpImported, 0);
  assert.equal(second.report.slashImported, 0);
});
