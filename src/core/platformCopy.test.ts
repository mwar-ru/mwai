import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getComposerPlaceholder,
  getFeedSearchAriaLabel,
  getQuitToastMessage,
  getSettingsPowerCopy,
  getUpdateUiCopy,
  isDesktopPlatform,
  normalizeRuntimePlatform,
} from './platformCopy';

test('Android update copy omits Shift, installer wizard, and Windows hints', () => {
  const copy = getUpdateUiCopy('android');
  assert.equal(copy.showManualModeToggle, false);
  assert.equal(copy.supportsShiftManual, false);
  const combined = [
    copy.installButtonLabel,
    copy.manualInstallButtonLabel,
    copy.installButtonTitle,
    copy.manualModeTitle,
    copy.manualModeHint,
    copy.platformHint ?? '',
  ].join(' ');
  assert.equal(/shift|windows|мастер|тихо/i.test(combined), false);
  assert.match(copy.installButtonLabel, /APK/i);
});

test('Windows update copy preserves silent install and Shift manual mode', () => {
  const copy = getUpdateUiCopy('windows');
  assert.equal(copy.showManualModeToggle, true);
  assert.equal(copy.supportsShiftManual, true);
  assert.match(copy.installButtonTitle, /Shift/i);
  assert.match(copy.manualModeHint, /Windows/i);
});

test('Linux and macOS update copy omits Windows and Shift hints', () => {
  for (const platform of ['linux', 'macos'] as const) {
    const copy = getUpdateUiCopy(platform);
    assert.equal(copy.showManualModeToggle, false);
    assert.equal(copy.supportsShiftManual, false);
    const combined = `${copy.installButtonTitle} ${copy.platformHint ?? ''}`;
    assert.equal(/shift|windows/i.test(combined), false);
  }
});

test('Settings power copy hides tray, autostart, and hotkeys on Android and uses System title', () => {
  const androidCopy = getSettingsPowerCopy('android', {
    minimizeToTray: true,
    autostartEnabled: true,
  });
  assert.equal(isDesktopPlatform('android'), false);
  assert.equal(androidCopy.hubTitle, 'Система');
  assert.match(androidCopy.hubSubtitle, /Основные пути/);
  assert.equal(/ctrl|трей|автозапуск|пк|хоткеи/i.test(androidCopy.hubSubtitle), false);

  const desktopCopy = getSettingsPowerCopy('windows', {
    minimizeToTray: true,
    autostartEnabled: true,
  });
  assert.equal(isDesktopPlatform('windows'), true);
  assert.equal(desktopCopy.hubTitle, 'Система');
  assert.match(desktopCopy.hubSubtitle, /Пути хранения/i);
  assert.match(desktopCopy.hubSubtitle, /автозапуск вкл\./i);
  assert.match(desktopCopy.hubSubtitle, /трей/i);
});

test('Composer, search label, quit toast, and OS normalization match platform', () => {
  assert.equal(/Enter/.test(getComposerPlaceholder('Чат', 'android')), false);
  assert.equal(/Enter/.test(getComposerPlaceholder('Чат', 'android', 640, false, 'ctrl_enter')), false);
  assert.equal(/Enter/.test(getComposerPlaceholder('Чат', 'android', 640, true, 'ctrl_enter')), false);
  assert.match(getComposerPlaceholder('Чат', 'windows'), /Enter — отправить/);
  assert.match(getComposerPlaceholder('Чат', 'windows', 640, false, 'ctrl_enter'), /Ctrl\+Enter — отправить/);
  assert.match(getComposerPlaceholder('Агент', 'windows', 640, true, 'ctrl_enter'), /Ctrl\+Enter — вклиниться/);
  assert.match(getComposerPlaceholder('Чат', 'macos', 640, false, 'ctrl_enter'), /Cmd\+Enter — отправить/);
  assert.equal(getFeedSearchAriaLabel('android'), 'Поиск по ленте');
  assert.equal(getFeedSearchAriaLabel('linux'), 'Поиск по ленте (Ctrl+F)');
  assert.equal(/Ctrl\+Q/.test(getQuitToastMessage('android')), false);
  assert.match(getQuitToastMessage('windows'), /Ctrl\+Q/);
  assert.equal(normalizeRuntimePlatform('windows'), 'windows');
  assert.equal(normalizeRuntimePlatform('android'), 'android');
  assert.equal(normalizeRuntimePlatform('darwin'), 'macos');
  assert.equal(normalizeRuntimePlatform('linux'), 'linux');
});
