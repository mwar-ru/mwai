import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBuiltinToolsCatalog, countBuiltinTools } from './builtinToolsCatalog';

test('buildBuiltinToolsCatalog reflects live settings toggles and active tool counts', () => {
  const allOn = buildBuiltinToolsCatalog({
    webSearchEnabled: true,
    allowLocalShellTool: true,
    officeDocumentToolsEnabled: true,
    autoSelfLearn: true,
  });
  const onCount = countBuiltinTools(allOn);
  assert.equal(allOn.length, 6);
  assert.equal(onCount.active, onCount.total);

  const someOff = buildBuiltinToolsCatalog({
    webSearchEnabled: false,
    allowLocalShellTool: false,
    officeDocumentToolsEnabled: false,
    autoSelfLearn: false,
  });
  const offCount = countBuiltinTools(someOff);
  assert.equal(offCount.total, onCount.total);
  // web_search (1) + project_run_command (1) + 2 office tools + memory_learn (1) = 5 disabled
  assert.equal(offCount.total - offCount.active, 5);

  const officeGroup = someOff.find((g) => g.id === 'office');
  assert.ok(officeGroup);
  assert.ok(officeGroup.tools.every((t) => t.availability === 'disabled'));
});
