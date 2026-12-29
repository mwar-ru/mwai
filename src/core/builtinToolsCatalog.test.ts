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
  // web_search (1) + project_run_command (1) + 3 office tools (read/generate/edit) + memory_learn (1) = 6 disabled
  assert.equal(offCount.total - offCount.active, 6);

  const officeGroup = someOff.find((g) => g.id === 'office');
  assert.ok(officeGroup);
  const toggledOfficeTools = officeGroup.tools.filter((t) => t.name !== 'project_attach_file');
  assert.equal(toggledOfficeTools.length, 3);
  assert.ok(toggledOfficeTools.every((t) => t.availability === 'disabled'));
  const attachTool = officeGroup.tools.find((t) => t.name === 'project_attach_file');
  assert.equal(attachTool?.availability, 'enabled');
});
